window.Jumper = window.Jumper || {};

// Игровой canvas есть не на всех страницах (например, в редакторе
// паттернов), поэтому контекст может отсутствовать.
Jumper.canvas = document.getElementById('canvas');
Jumper.ctx = Jumper.canvas ? Jumper.canvas.getContext('2d', { alpha: false }) : null;

(() => {
  // --- Размеры и физика ---
  // FIELD_ROWS — высота стены блоков в рядах. Задана числами, а не долей
  // экрана: иначе на телефоне стена была бы вдвое выше, и уровень отличался
  // бы от десктопного. Теперь уровень одинаков на всех устройствах.
  // 12 рядов — это ровно та стена, что была на десктопе при окне 800 px:
  // геймплей и уровни десктопа не изменились.
  const FIELD_ROWS = 12;
  // GROUND_EMPTY_ROWS — сколько пустых рядов остаётся под стеной.
  const GROUND_EMPTY_ROWS = 4;
  const BLOCK_SIZE = 15;
  const BLOCK_GAP = 2;
  // Базовые пропорции клетки: блок занимает 15/17 клетки, зазор — 2/17.
  // Мир всегда живёт в этой клетке: физика, уровень и камера считаются
  // в ней, поэтому геймплей одинаков на любом устройстве. Экран лишь
  // показывает этот мир крупнее или мельче (см. viewScaleFor).
  const BASE_CELL = BLOCK_SIZE + BLOCK_GAP;
  const BLOCK_CELL_RATIO = BLOCK_SIZE / BASE_CELL;
  const GRAVITY = 0.45;
  const MAX_FALL_SPEED = 40;
  const JUMP_VELOCITY = -18;
  const MAX_AIR_SPEED = 8;
  const AIR_CONTROL = 0.05;
  const AIR_DAMPING = 0.98;
  const MAX_JUMPS = 4;

  // --- Масштаб кадра ---
  // Мир не меняется: клетка всегда BASE_CELL. Меняется только то, как
  // кадр его показывает. На альбомном экране (десктоп) масштаб 1:1 —
  // всё как было. На вертикальном (телефон) кадр отдаляется: блоки
  // мельче, зато в кадр помещается больше мира.
  // Клетка на экране в самом вертикальном экране.
  const SCALE_PORTRAIT_CELL_MIN = 11;
  // На этой вертикальности экрана кадр уже отдалён до конца.
  // Типичный телефон (высота вдвое больше ширины) переходит сразу сюда.
  const PORTRAIT_FULL_SCALE = 0.3;
  // Высота прыжка в пикселях: с каждым прыжком скорость падает.
  const jumpHeightPx = (index) => {
    const strength = 1 - (0.2 * index) / (MAX_JUMPS - 1);
    const v = -JUMP_VELOCITY * strength;
    return (v * v) / (2 * GRAVITY);
  };
  // Третий прыжок — по нему и считается масштаб.
  const THIRD_JUMP_HEIGHT_PX = jumpHeightPx(2);
  // Насколько экран вертикальный: 0 — альбомный, 1 — высокий и узкий.
  const portraitness = (w, h) => Math.max(0, Math.min(1, (h - w) / h));
  // Размер клетки на экране в пикселях (для диагностики).
  const scaleCellFor = (w, h) => {
    // Альбомный экран: всё как было.
    if (h <= w) return BASE_CELL;
    // Вертикальный: чем уже экран, тем мельче клетка.
    const t = Math.min(1, portraitness(w, h) / PORTRAIT_FULL_SCALE);
    return Math.max(
      SCALE_PORTRAIT_CELL_MIN,
      Math.round(BASE_CELL - (BASE_CELL - SCALE_PORTRAIT_CELL_MIN) * t)
    );
  };
  // Масштаб кадра: во сколько раз мир на экране меньше эталонного.
  const viewScaleFor = (w, h) => scaleCellFor(w, h) / BASE_CELL;
  // Размер блока и зазора внутри клетки: блок — 15/17 клетки, зазор — остаток.
  const blockSizeFor = (cell) => Math.max(3, Math.round(cell * BLOCK_CELL_RATIO));
  const blockGapFor = (cell) => cell - blockSizeFor(cell);
  // Радиус шарика в клетках: базовые 22 пикселя при клетке 17.
  const BALL_RADIUS_CELLS = 22 / BASE_CELL;
  const ballRadiusFor = (cell) => cell * BALL_RADIUS_CELLS;

  // --- Отскоки от опоры: после каждого захода в воздух при касании пола/блока
  const BOUNCE_COUNT = 2;
  const BOUNCE_RESTITUTION = 0.4;
  const BOUNCE_MIN_SPEED = 3;

  // --- Накопленная сила (0..5): растёт по мере подъёма шарика и фиксируется
  const POWER_MIN = 0;
  const POWER_MAX = 5;
  // Высота цепочки прыжков над землёй: элемент i — высота, на которую
  // шарик поднимается после (i + 1) прыжков. Прыжки накладываются друг
  // на друга, поэтому каждый следующий добавляет свой, а не заменяет.
  const JUMP_CHAIN_HEIGHT = (() => {
    const heights = [];
    let h = 0;
    for (let i = 0; i < MAX_JUMPS; i++) {
      const strength = 1 - (0.2 * i) / (MAX_JUMPS - 1);
      const v = -JUMP_VELOCITY * strength;
      h += (v * v) / (2 * GRAVITY);
      heights.push(h);
    }
    return heights;
  })();
  const POWER_REF_HEIGHT = JUMP_CHAIN_HEIGHT[MAX_JUMPS - 1];

  // --- Игровой цикл: фиксированный шаг физики, независимый от частоты кадров.
  const FIXED_STEP_MS = 1000 / 60;
  const MAX_STEPS_PER_FRAME = 5;

  // --- Камера: плавно следует за шариком по вертикали.
  const CAMERA_LERP = 0.12;
  const CAMERA_TOP_MARGIN = 50;
  // Камера едет за шариком мягко. Коэффициент один для всех экранов:
  // поведение камеры в клетках одинаково на любом устройстве.
  const CAMERA_SOFT_FOLLOW = 0.22;
  // Эталонная высота кадра: по ней задаётся поведение камеры, одинаковое
  // на всех устройствах. Мир не меняется — меняется только кадр.
  const CAMERA_REF_CANVAS_H = 800;
  // Запас до жёсткого ведения: сколько шарик может подняться над землёй,
  // прежде чем камера начнёт вести его к верхнему краю кадра. Считается от
  // эталонного кадра: стена с пустыми рядами и два радиуса шарика, минус
  // отступ сверху. Отсчёт идёт от земли, а не от нуля мира: ноль мира
  // стоит на разной высоте над полем в зависимости от высоты экрана.
  const CAMERA_HEADROOM =
    CAMERA_REF_CANVAS_H
    - (FIELD_ROWS + GROUND_EMPTY_ROWS) * BASE_CELL
    - ballRadiusFor(BASE_CELL) * 2
    - CAMERA_TOP_MARGIN;

  // --- Камера по горизонтали: карта шире экрана, камера едет за шариком.
  const CAMERA_X_LERP = 0.15;
  const CAMERA_X_EDGE_MARGIN = 56;
  // Запас камеры за краем карты: у края поля шарик не упирается в край
  // экрана, поэтому рядом с ним можно поставить палец. Запас большой,
  // чтобы у края карты было где нажать.
  const CAMERA_X_MAP_MARGIN_RATIO = 0.18;
  const CAMERA_X_MAP_MARGIN_MIN = 96;
  const CAMERA_X_MAP_MARGIN_MAX = 240;

  // --- Уровень и размер карты: ширина карты задаётся в клетках и не зависит
  // от размера окна: 50 клеток на первом уровне и 300 на последнем.
  // Рост равномерный: примерно пять клеток за уровень.
  const LEVEL_MIN = 1;
  const LEVEL_MAX = 50;
  const MAP_COLS_MIN = 50;
  const MAP_COLS_MAX = 300;

  // Ширина карты в клетках для уровня: 50 на первом, 300 на последнем.
  // Чистая функция: используется и при сборке уровня, и в редакторе
  // (чтобы оценить, сколько паттернов влезет на уровень).
  function mapColsForLevel(levelNumber) {
    const span = LEVEL_MAX - LEVEL_MIN;
    const n = Math.trunc(Number(levelNumber));
    const level = Number.isFinite(n) ? n : LEVEL_MIN;
    const t = span > 0 ? Math.min(1, Math.max(0, (level - LEVEL_MIN) / span)) : 0;
    return Math.max(1, Math.round(MAP_COLS_MIN + (MAP_COLS_MAX - MAP_COLS_MIN) * t));
  }

  // --- Острова: неразрушаемые колонны во всю высоту области блоков.
  // Ширина каждого острова выбирается случайно в диапазоне, чтобы острова
  // не выглядели одинаковыми.
  const ISLAND_WIDTH_MIN_CELLS = 6;
  const ISLAND_WIDTH_MAX_CELLS = 8;
  const ISLAND_EDGE_MARGIN_CELLS = 3;
  const ISLAND_MIN_GAP_CELLS = 14;
  // Вокруг острова остаются пустые колонки: иначе блоки вплотную к стене
  // неудобно уничтожать — шарик туда не залезает.
  const ISLAND_BLOCK_GAP_CELLS = 2;
  // Остров на каждые ISLAND_CELLS_PER_ISLAND клеток карты, но не больше
  // ISLAND_MAX_COUNT: на широкой карте островов больше, но не слишком много.
  const ISLAND_CELLS_PER_ISLAND = 60;
  const ISLAND_MAX_COUNT = 4;
  const COLOR_ISLAND = '#3f4a57';
  const COLOR_ISLAND_EDGE = '#6b7788';

  // --- Бонусы-усиления кратера ---
  // Радиус бонуса задан в клетках: базовые 16 пикселей при клетке 17.
  const BONUS_RADIUS_CELLS = 16 / BASE_CELL;
  const bonusRadiusFor = (cell) => cell * BONUS_RADIUS_CELLS;
  // Низ полосы появления бонусов — над стеной блоков, задан в клетках:
  // на любом устройстве бонус появляется на одной и той же высоте над
  // стеной. Верх полосы — высота цепочки прыжков (JUMP_CHAIN_HEIGHT):
  // выше шарик всё равно не допрыгнет.
  const BONUS_ZONE_BOTTOM_CELLS = 18;
  const BONUS_MIN_DIST_TO_BLOCKS = 60;
  const BONUS_MAX_ACTIVE = 3;
  // Бонусы раскидываются по слотам, чтобы не появляться друг в друге.
  const BONUS_SLOT_COUNT = 3;
  const BONUS_MIN_DIST_PX = 160;
  const BONUS_SPAWN_MIN_MS = 4000;
  const BONUS_SPAWN_MAX_MS = 8000;
  const BONUS_MULTIPLIERS = [1.5, 2, 2.3];
  // Сколько прыжков нужно шарику, чтобы долететь до высоты множителя:
  // x2 — второй прыжок, x3 — третий, x4 — четвёртый. Чем больше
  // коэффициент, тем выше появляется усилитель.
  const BONUS_MULTIPLIER_JUMPS = [2, 3, 4];
  // Доля случаев, когда усилитель появляется ровно на высоте своего
  // прыжка; в остальных случаях он ниже, но всё ещё в своей полосе.
  const BONUS_HEIGHT_PEAK_PROB = 0.65;
  // Вероятности появления множителей: сильный выпадает реже.
  const BONUS_MULTIPLIER_WEIGHTS = [0.45, 0.33, 0.22];
  // Время жизни усилителя: если его не взяли, он исчезает. Перед
  // исчезновением усилитель мигает, как техно-ящик перед сменой цвета.
  const BONUS_LIFETIME_MS = 12000;
  const BONUS_EXPIRE_WARN_MS = 3000;
  const BONUS_TYPES = [
    { id: 'both',   color: '#ffd34e', label: 'обе оси' },
    { id: 'width',  color: '#5eb8ff', label: 'в ширину' },
    { id: 'height', color: '#5effb8', label: 'в высоту' },
  ];
  const BONUS_SPAWN_POOL = ['both'];
  const BONUS_LABELS = ['x2', 'x3', 'x4'];
  const BONUS_TYPE_BY_ID = new Map(BONUS_TYPES.map((t) => [t.id, t]));

  // --- Кратер от удара: чем больше энергия — тем шире и глубже воронка ---
  // Итоговый радиус воронки (по вертикали) линейно растёт от минимального
  // значения (сила 1) до максимального (сила 5). Значения — в пикселях
  // мира: минимумы и максимумы заданы таблицей, между ними прямая.
  // Индекс — по усилителю: 0 — без усилителя, дальше по порядку
  // BONUS_MULTIPLIERS (x2, x3, x4).
  const CRATER_RADIUS_MIN_PX = [17, 34, 34, 34];
  const CRATER_RADIUS_MAX_PX = [90, 120, 150, 180];

  // Итоговый радиус воронки (px мира): сила 1 — минимум, сила 5 — максимум,
  // между ними линейно. Сила 0 — удар совсем без воронки.
  const craterRadiusPx = (power, index) => {
    if (power <= POWER_MIN) return 0;
    const i = Math.min(
      CRATER_RADIUS_MIN_PX.length - 1,
      Math.max(0, Math.trunc(Number(index)) || 0)
    );
    const min = CRATER_RADIUS_MIN_PX[i];
    const max = CRATER_RADIUS_MAX_PX[i];
    const t = Math.min(1, Math.max(0, (power - 1) / (POWER_MAX - 1)));
    return min + (max - min) * t;
  };

  // Радиусы воронки по осям: по вертикали — итоговый радиус, по горизонтали
  // — на половину клетки меньше, как было раньше. bonusPx — прибавка от
  // улучшения «увеличитель радиуса»: она идёт по обеим осям.
  const craterRadiiPx = (power, rxIndex, ryIndex, cell, bonusPx = 0) => {
    const bonus = Math.max(0, Number(bonusPx) || 0);
    const ry = craterRadiusPx(power, ryIndex) + bonus;
    const rx = Math.max(0, craterRadiusPx(power, rxIndex) - cell / 2 + bonus);
    return { rx, ry };
  };

  // --- Улучшения игрока (меню в углу экрана) ---
  // Уровни улучшений: от 1 до 10.
  const UPGRADE_LEVEL_MIN = 1;
  const UPGRADE_LEVEL_MAX = 10;
  // Увеличитель радиуса: каждый пункт добавляет к радиусу воронки столько
  // пикселей (на десятом пункте — +40 px).
  const RADIUS_UPGRADE_STEP_PX = 4;

  // --- Абилка «снайпер»: круг-портал и выстрелы ---
  // Включается в меню улучшений отдельным переключателем.
  // Круг-портал: шарик залетает в него и превращается в квадрат.
  const ABILITY_CIRCLE_RADIUS_CELLS = 2.5;
  // Через сколько миллисекунд круг появляется заново после использования.
  const ABILITY_CIRCLE_RESPAWN_MS = 5000;
  // Сколько выстрелов даёт один круг.
  const ABILITY_SHOTS = 3;
  // Снаряд — вчетверо меньше шарика.
  const ABILITY_PROJECTILE_RADIUS_RATIO = 0.25;
  // Дальность замаха: столько мировых пикселей соответствует полной силе.
  const ABILITY_DRAG_MAX_PX = 320;
  // Слишком короткий замах выстрелом не считается: доля от полного замаха.
  // Порог маленький: короткий замах тоже должен стрелять, иначе игрок
  // думает, что выстрел не сработал.
  const ABILITY_DRAG_MIN_RATIO = 0.05;
  // Кривая силы: сила = ABILITY_POWER_GAIN × (доля замаха) ^ ABILITY_POWER_CURVE.
  // Показатель меньше единицы — сила растёт быстрее, чем длина замаха:
  // чем дальше оттянул палец, тем заметнее сильнее выстрел. Множитель
  // добавляет к этому ещё и рост силы в 2.5 раза: четверть замаха уже
  // даёт больше сорока процентов максимума.
  //
  // Сила сверху не ограничена единицей: чем дальше оттянут палец, тем
  // сильнее выстрел. Раньше сила насыщалась на четверти замаха, и сильный
  // замах выглядел ровно так же, как средний: прицел почти не менялся.
  const ABILITY_POWER_CURVE = 0.6;
  const ABILITY_POWER_GAIN = 2.5;
  // Предельная сила замаха: столько даёт самый дальний замах.
  const ABILITY_POWER_MAX = ABILITY_POWER_GAIN;
  // Скорость снаряда при слабом и при полном замахе.
  //
  // Снаряд летит медленно: тяжесть должна успевать выгибать дугу, иначе
  // прицел выглядит прямой линией, а полёт — уходом за карту.
  const ABILITY_SHOT_SPEED_MIN = 4;
  const ABILITY_SHOT_SPEED_MAX = 24;
  // Скорость снаряда по силе замаха. Сила сверху не ограничена единицей,
  // поэтому скорость считается по доле от предельной силы: слабый замах
  // даёт медленный снаряд, сильный — быстрый.
  const abilityShotSpeed = (power) =>
    ABILITY_SHOT_SPEED_MIN
    + (Math.max(0, power) / ABILITY_POWER_MAX)
      * (ABILITY_SHOT_SPEED_MAX - ABILITY_SHOT_SPEED_MIN);
  // Точки прицела: шаг между кружочками (в мировых пикселях) и их
  // радиус на экране. Шаг постоянный: точки не слипаются на короткой
  // дуге и не растягиваются на длинной. Точки рисуются в экранных
  // координатах, поэтому прицел остаётся читаемым на любой высоте.
  //
  // Радиус кружков растёт с замахом: сильный замах должен быть виден
  // сразу, по самому прицелу, а не только по следующему разряду.
  const ABILITY_AIM_DOT_STEP = 28;
  const ABILITY_AIM_DOT_RADIUS_MIN = 2;
  const ABILITY_AIM_DOT_RADIUS_MAX = 6;
  // Толщина резинки прицела: тоже растёт с замахом.
  const ABILITY_AIM_BAND_WIDTH_MIN = 2;
  const ABILITY_AIM_BAND_WIDTH_MAX = 7;
  // Сколько кружочков в прицеле и какая видимость у последнего:
  // прозрачность падает от первой точки к последней.
  const ABILITY_AIM_DOT_COUNT = 20;
  const ABILITY_AIM_DOT_MIN_ALPHA = 0.05;
  // Сколько шагов просчитывается для дуги траектории: этого хватает на
  // весь полёт снаряда вместе с отскоками от краёв карты.
  const ABILITY_TRAJECTORY_MAX_STEPS = 480;
  // Подскок вверх, когда режим снайпера заканчивается: шарик не просто
  // падает, а коротко подпрыгивает на месте.
  const ABILITY_EXIT_HOP_SPEED = 7;
  // Если снаряд не упал за это время, он исчезает.
  const ABILITY_PROJECTILE_LIFE_MS = 7000;
  // Отскок снаряда от краёв карты: он не улетает за них, а отскакивает.
  // Доля скорости, которая остаётся после отскока.
  const ABILITY_BOUNCE_RESTITUTION = 0.8;
  // Хвост маленького шара: сколько точек в нём, сколько живёт точка и
  // какой толщины линия (доля радиуса шара). Хвост такой же, как у
  // основного шарика, только втрое тоньше.
  const ABILITY_BALL_TRAIL_LENGTH = 36;
  const ABILITY_BALL_TRAIL_DURATION = 900;
  const ABILITY_BALL_TRAIL_WIDTH_RATIO = 0.16;
  // Маленький шар снайпера при падении отскакивает, а не замирает на
  // первом касании: сколько отскоков у него есть, какая доля скорости
  // остаётся после удара и какой минимум скорости у отскока. Отскоки
  // слабые: шар лишь слегка отлетает от места удара, а не прыгает по
  // стене. Минимум скорости нужен, чтобы отскок был виден: шар не
  // должен просто дрожать.
  const ABILITY_BALL_BOUNCE_COUNT = 3;
  const ABILITY_BALL_BOUNCE_RESTITUTION = 0.35;
  const ABILITY_BALL_BOUNCE_MIN_SPEED = 2;
  // Сколько миллисекунд после удара не считается новым касанием: иначе
  // шар цепляет тот же блок снова и отскок превращается в дрожание.
  const ABILITY_BALL_IGNORE_MS = 150;
  // Сколько камера стоит на месте после полной остановки шара: игрок
  // должен увидеть, куда шар упал.
  const ABILITY_BALL_SETTLE_HOLD_MS = 500;
  // Молния между шарами: сколько длится анимация.
  const ABILITY_LIGHTNING_MS = 1500;
  // Зигзаг разряда: через сколько мировых px идёт следующий зубец и
  // насколько глубокий он. Число зубцов зависит от длины пути, а не от
  // разницы высот между шарами: зубцы идут через одинаковое расстояние,
  // поэтому разряд выглядит одинаково и на коротком, и на длинном пути.
  const ABILITY_LIGHTNING_ZIG_SPACING = 46;
  // Сколько зубцов может быть на участке пути: меньше одного зуба не
  // делает (тогда разряд — прямая), больше ста двадцати — слишком часто.
  // Верхней границы хватает на весь разряд через карту.
  const ABILITY_LIGHTNING_ZIG_MIN = 1;
  const ABILITY_LIGHTNING_ZIG_MAX = 120;
  // Глубина зуба зигзага: она одинакова на всём разряде.
  const ABILITY_LIGHTNING_ZIG_AMP = 12;
  // Ширина коридора вокруг разряда: ломаются блоки, которых разряд
  // касается, и узкая полоса вокруг него. Коридор тонкий: молния
  // выжигает след, а не вырубает стену. Ширина покрывает дрожание
  // разряда на экране, поэтому видимый след совпадает с выжженным.
  const ABILITY_LIGHTNING_BLOCK_RADIUS = 4;
  // Предел силы молнии: больше этого числа блоков она не ломает.
  const ABILITY_LIGHTNING_MAX_BLOCKS = 240;
  // Камера перед молнией: отъезжает так, чтобы все шары вошли в кадр.
  // Запас вокруг шаров, минимальный отъезд и то, сколько камера
  // возвращается к квадрату после разряда.
  const ABILITY_FIT_MARGIN_PX = 60;
  const ABILITY_MIN_ZOOM = 0.3;
  // Пауза перед разрядом: камера отъезжает под все шары, и разряд
  // начинается не сразу. Без паузы молния бьёт в тот же кадр, в который
  // камера только отъехала, — игрок не успевает увидеть, куда бьёт.
  const ABILITY_ZOOM_HOLD_MS = 900;
  // Возврат камеры к квадрату после разряда: медленный, чтобы кадр не
  // менялся рывком.
  const ABILITY_RETURN_MS = 1300;
  // Где стоит квадрат снайпера на экране: доля высоты кадра сверху.
  // Квадрат стоит на трети высоты экрана сверху: по центру по горизонтали
  // и выше середины по вертикали — под ним видна дуга полёта и стена,
  // в которую целится игрок.
  const ABILITY_CAMERA_TOP_RATIO = 1 / 3;
  // Запас достижимости для усилителей: бонус должен быть достижим не
  // впритык, а с запасом — игрок редко жмёт в самых вершинах прыжков.
  const BONUS_REACH_SAFETY = 0.9;

  // --- Ящики: геометрия ---
  const BOX_CELLS = 3;
  // Минимальная дистанция между центрами ящиков — доля ширины карты:
  // на узкой карте ящики стоят ближе друг к другу, на широкой — дальше.
  const BOX_MIN_DIST_FRACTION = 0.08;
  const BOX_MIN_DIST_MIN_CELLS = 6;
  const BOX_EDGE_MARGIN_CELLS = 2;
  // Число ящиков на уровне: один ящик на BOX_CELLS_PER_BOX клеток карты,
  // но не меньше двух и не больше BOX_COUNT_MAX.
  const BOX_CELLS_PER_BOX = 40;
  const BOX_COUNT_MIN = 2;
  const BOX_COUNT_MAX = 8;
  // Насколько далеко от своей зоны ящик может встать, если в зоне нет места
  // (например, её перекрыл остров).
  const BOX_ZONE_SEARCH_CELLS = 15;
  const BOX_COLOR_FILL = '#16233f';
  const BOX_COLOR_BORDER = '#3b6fd4';
  const BOX_COLOR_INNER = '#2c4a8c';
  const BOX_COLOR_ACCENT = '#6fb1ff';

  // --- Ящики: смена цвета, если ящик вовремя не взяли ---
  // Через BOX_COLOR_CHANGE_MS ящик меняет цвет и тип, а за
  // BOX_COLOR_WARN_MS до этого начинает мигать предупреждением.
  // Смена цвета намеренно редкая: ящик должен дать время на размышление.
  const BOX_COLOR_CHANGE_MS = 15000;
  // Сколько ещё живёт ящик поверх базового времени: у каждого ящика своё
  // время до смены, поэтому ящики стареют не одновременно и не мигают
  // в унисон.
  const BOX_COLOR_CHANGE_RANDOM_MS = 10000;
  const BOX_COLOR_WARN_MS = 10000;
  // Типы, в которые ящик может превратиться: любой тип, кроме текущего.
  // Бомба и «последний удар» тоже выпадают случайно.
  const BOX_COLOR_CHANGE_POOL = [
    'miniballs', 'glow', 'teleport', 'infection', 'purple', 'brown', 'white', 'black',
    'bomb', 'last',
  ];
  // Мигание идёт собственным цветом ящика, просто заметно темнее.
  const BOX_BLINK_FACTOR = 0.55;
  // Фон и внутренняя рамка в фазе предупреждения чуть темнее обычных.
  const BOX_DIM_FACTOR = 0.75;
  // Период мигания: половина периода ящик показывает обычный цвет,
  // половину — затемнённый. В начале окна предупреждения мигание редкое,
  // к моменту смены типа период сжимается — мигание ускоряется.
  // Темп задаётся числом миганий в секунду: в начале окна редко
  // (0,75 раза в секунду), за секунду до смены — быстро (3 раза в секунду).
  const BOX_BLINK_RATE_SLOW = 0.75;
  const BOX_BLINK_RATE_FAST = 3;
  // За сколько миллисекунд до конца окна предупреждения темп становится
  // быстрым.
  const BOX_BLINK_FAST_AT_MS = 1000;
  // Насколько нелинейно ускоряется мигание: 2 — в начале окна ящик почти
  // не мигает, основное ускорение приходится на последние секунды.
  const BOX_BLINK_CURVE = 2;
  // Темп мигания (раз в секунду) внутри окна предупреждения: в начале
  // редко, к концу быстро. Тем же законом мигают усилители перед
  // исчезновением. Темп не превышает быстрый: за секунду до конца окна
  // он равен BOX_BLINK_RATE_FAST и дальше не растёт.
  const blinkRate = (elapsedMs, warnMs) => {
    const span = Math.max(1, warnMs - BOX_BLINK_FAST_AT_MS);
    const t = Math.min(1, Math.max(0, elapsedMs) / span);
    return BOX_BLINK_RATE_SLOW +
      (BOX_BLINK_RATE_FAST - BOX_BLINK_RATE_SLOW) * Math.pow(t, BOX_BLINK_CURVE);
  };

  // --- Прокачка ящиков: уровни от 1 до 10 (телепорт не прокачивается) ---
  const BOX_LEVEL_MIN = 1;
  const BOX_LEVEL_MAX = 10;
  // Счётчики (число срабатываний, заражённых блоков, шариков) растут от
  // уровня ящика целиком, а размеры и длительности — вдвое медленнее.
  const BOX_LEVEL_POWER_STEP = 0.15;
  // Множитель силы эффекта для уровня ящика: 1 на первом уровне,
  // примерно 2.35 на десятом.
  const boxLevelPower = (level) => {
    const lv = Math.min(
      BOX_LEVEL_MAX,
      Math.max(BOX_LEVEL_MIN, Math.trunc(Number(level)) || BOX_LEVEL_MIN)
    );
    return 1 + (lv - BOX_LEVEL_MIN) * BOX_LEVEL_POWER_STEP;
  };
  // Множитель размеров и длительностей: растёт вдвое медленнее счётчиков.
  const boxLevelSizeScale = (level) => 1 + (boxLevelPower(level) - 1) * 0.5;
  // Доля прокачки: 0 на первом уровне, 1 на десятом.
  // По ней считаются собственные кривые усиления отдельных ящиков.
  const boxLevelProgress = (level) => {
    const lv = Math.min(
      BOX_LEVEL_MAX,
      Math.max(BOX_LEVEL_MIN, Math.trunc(Number(level)) || BOX_LEVEL_MIN)
    );
    return (lv - BOX_LEVEL_MIN) / (BOX_LEVEL_MAX - BOX_LEVEL_MIN);
  };

  // --- Фиолетовый режим (ящик): на 20 секунд шарик становится «сквозным».
  const PURPLE_DURATION_MS = 20000;
  const PURPLE_RADIUS_CELLS = 3;
  const purpleRadiusFor = (cell) => PURPLE_RADIUS_CELLS * cell;
  const COLOR_PURPLE = '#9c27b0';
  const COLOR_PURPLE_RING_BG = 'rgba(255, 255, 255, 0.15)';
  const PURPLE_BOUNCE_HEIGHT_JUMPS = 3.5;
  // Прыжок от нижней границы в фиолетовом режиме: чем выше прокачка,
  // тем ниже прыжок. На десятом уровне высота вдвое меньше, чем на первом.
  const PURPLE_BOUNCE_HEIGHT_FACTOR_MIN = 0.5;
  const purpleBounceHeightJumps = (level) =>
    PURPLE_BOUNCE_HEIGHT_JUMPS *
    (1 - (1 - PURPLE_BOUNCE_HEIGHT_FACTOR_MIN) * boxLevelProgress(level));
  const purpleBounceVelocity = (level) =>
    -Math.abs(JUMP_VELOCITY) * Math.sqrt(purpleBounceHeightJumps(level));

  // --- Коричневый режим (ящик): на время уровня при каждом разрушающем ударе
  const ARCADE_MAX_BALLS = 25;
  const ARCADE_TOTAL_BALLS = 15;
  // Шариков всегда ARCADE_TOTAL_BALLS: прокачка не добавляет шариков,
  // а делает их крупнее, быстрее и разрушительнее.
  const ARCADE_BALL_RADIUS_CELLS_MIN = 8 / BASE_CELL;
  const ARCADE_BALL_RADIUS_CELLS_MAX = 12 / BASE_CELL;
  const arcadeBallRadiusFor = (cell, progress) =>
    (ARCADE_BALL_RADIUS_CELLS_MIN
      + (ARCADE_BALL_RADIUS_CELLS_MAX - ARCADE_BALL_RADIUS_CELLS_MIN) * progress) * cell;
  const ARCADE_BALL_SPEED_MIN = 10;
  const ARCADE_BALL_SPEED_MAX = 16;
  // Радиус воронки от удара шарика (в клетках): на первом уровне шар
  // ломает только блок, которого коснулся, на десятом — область вокруг.
  const ARCADE_BLAST_CELLS_MIN = 0;
  const ARCADE_BLAST_CELLS_MAX = 1.5;
  const ARCADE_ANGLE_MIN_DEG = 75;
  const ARCADE_ANGLE_MAX_DEG = 105;
  const COLOR_BROWN = '#8d5524';
  const COLOR_ARCADE_BALL = '#a0522d';
  const COLOR_ARCADE_BALL_STROKE = '#5c3317';

  // --- Белый режим (ящик): проникновение до половины радиуса перед взрывом.
  const WHITE_MODE_CHARGES = 12;
  const WHITE_RADIUS_MULTIPLIER = 1.25;
  const WHITE_PENETRATION_RATIO = 0.5;
  const WHITE_PENETRATION_EASING = 0.85;
  const WHITE_PENETRATION_STOP_DISTANCE = 0.5;
  const WHITE_DOT_RADIUS = 4;
  const COLOR_WHITE = '#ffffff';

  // --- Бурение белого режима: бур уничтожает блоки, через которые проходит шар.
  const WHITE_DRILL_LEAD = 4;             // вылет бура вперёд от низа шарика (px)
  const WHITE_DRILL_HALF_WIDTH = 7;       // половина ширины бура (px)
  const WHITE_DRILL_MAX_STEP = 8;         // максимальный ход бура за шаг (px)
  const WHITE_DRILL_SPARKS = 2;           // искр из бура за кадр
  const WHITE_DRILL_SPARK_SPEED = 90;     // скорость разлёта искр (px/кадр)
  const WHITE_DRILL_SPARK_LIFE = 320;     // время жизни искры (ms)
  const WHITE_DRILL_GLOW_RADIUS = 16;     // радиус свечения на конце бура (px)

  // --- Чёрный ящик: дополнительная жизнь и неразрушаемая платформа.
  // Жизнь всегда одна, с прокачкой растёт только ширина платформы.
  const BLACK_PLATFORM_BLOCKS_MIN = 3;
  const BLACK_PLATFORM_BLOCKS_MAX = 13;
  const BLACK_BOUNCE_VELOCITY = -20;
  const COLOR_BLACK = '#000000';
  const COLOR_HEART = '#ff4d6d';
  const COLOR_PLATFORM = '#ffffff';
  const COLOR_PLATFORM_COLUMN = 'rgba(255, 255, 255, 0.18)';

  // --- Бомба (ящик): мигает 3 секунды, затем взрывается белыми кругами.
  const BOMB_FUSE_MS = 3000;
  const BOMB_BLINK_MAX_MS = 420;       // период мигания в начале фитиля
  const BOMB_BLINK_MIN_MS = 70;        // период мигания перед взрывом
  const BOMB_CIRCLE_COUNT = 9;         // сколько кругов разлетается на базовом уровне
  // Интервал между появлениями кругов: с ростом прокачки кругов становится
  // много, поэтому шаг меньше — иначе волна растягивалась бы на секунды.
  const BOMB_CIRCLE_INTERVAL_MS = 12;  // интервал между появлениями кругов
  const BOMB_CIRCLE_JITTER_MS = 8;     // разброс задержки между кругами
  const BOMB_CIRCLE_LIFE_MS = 380;     // время жизни одного круга
  const BOMB_CIRCLE_RADIUS_RATIO = 0.22; // радиус круга от радиуса взрыва
  const BOMB_CIRCLE_SIZE_MIN = 0.7;    // самый маленький круг от базового радиуса
  const BOMB_CIRCLE_SIZE_MAX = 1;      // самый большой круг от базового радиуса
  // За сколько круг выходит на полный радиус: рост отделён от жизни,
  // поэтому круг разлетается мгновенно, а потом быстро гаснет.
  const BOMB_CIRCLE_GROWTH_MS = 130;
  // Показатель быстрого разлёта круга: радиус растёт по закону
  // 1 − (1 − t)^exp, поэтому круг почти сразу выходит на полный размер,
  // как у настоящего взрыва. Больше показатель — резче старт.
  const BOMB_CIRCLE_GROWTH_EXP = 3;
  const BOMB_FRAGMENT_SPREAD_X_CELLS = 14; // разброс кругов по горизонтали (клетки)
  const BOMB_FRAGMENT_SPREAD_Y_CELLS = 6;  // разброс кругов по вертикали (клетки)
  // Насколько каждый дополнительный круг растягивает облако поражения.
  // Область поражения расширяется по горизонтали именно за счёт числа
  // кругов, поэтому шаг разброса считается от их количества.
  const BOMB_SPREAD_COUNT_SCALE = 0.85;
  // Радиус взрыва задан в клетках мира: одинаков на любом устройстве.
  const BOMB_BLAST_RADIUS_CELLS = 24;
  const BOMB_SHARD_COUNT = 4;          // осколков от одного круга (всего — круги × это)
  const BOMB_SHARD_SPEED_MIN = 5;      // минимальная скорость в конце полёта
  const BOMB_SHARD_SPEED_MAX = 8;      // максимальная скорость в конце полёта
  const BOMB_SHARD_SPEED_BOOST_MIN = 4; // минимальный стартовый разгон
  const BOMB_SHARD_SPEED_BOOST_MAX = 8; // максимальный стартовый разгон
  const BOMB_SHARD_SPEED_RAMP_MS = 850; // за сколько ракета сбрасывает разгон
  const BOMB_SHARD_CULL_MARGIN = 100;   // запас за краем экрана, прежде чем осколок пропадёт
  // Осколки летят по всему кругу, но влево и вправо их вдвое больше,
  // чем вверх и вниз: столько задаёт этот коэффициент.
  const BOMB_SHARD_HORIZONTAL_BIAS = 2;
  // Насколько широк боковой сектор осколков (в градусах от горизонтали).
  // Чем он уже, тем боковые осколки летят строго вбок и выжигают
  // в стене длинные горизонтальные коридоры.
  const BOMB_SHARD_SIDE_SPREAD_DEG = 30;
  // Осколки вылетают не из самой точки взрыва, а со смещением: вверх-вниз
  // и вбок. Смещение задано в клетках мира, поэтому одинаково на всех
  // устройствах.
  const BOMB_SHARD_SPAWN_OFFSET_CELLS = 2.5;
  const BOMB_SHARD_ANGLE_JITTER = 0.09; // случайный сдвиг направления ракеты (рад)
  const BOMB_SHARD_SCATTER_RADIUS_RATIO = 1.25; // радиус разлёта от ширины карты
  const BOMB_SHARD_DESTRUCTION_RADIUS = 7; // радиус разрушения блоков вдоль полёта
  const BOMB_SHARD_LIFE_MS = 30000;    // страховка: осколок живёт, пока не улетит за экран
  const BOMB_SHARD_FADE_MS = 120;      // осколок проявляется после взрыва
  const BOMB_SHARD_SIZE = 9;           // осколки заметные
  const BOMB_FLASH_MS = 260;           // длительность белой вспышки взрыва
  const BOMB_STUN_MS = 1200;           // сколько шарик лежит оглушённым
  // Насколько сильнее бомба на максимальной прокачке: в 2 раза.
  const BOMB_LEVEL_MAX_STRENGTH = 2;
  const bombLevelStrength = (level) =>
    1 + (BOMB_LEVEL_MAX_STRENGTH - 1) * boxLevelProgress(level);
  const COLOR_BOMB = '#00f5d4';
  const COLOR_BOMB_CIRCLE = '#ffffff';

  // --- Последний удар (ящик): перед экраном завершения идёт дождь бомб.
  const LAST_STRIKE_START_DELAY_MS = 150;        // пауза перед первым стеком
  const LAST_STRIKE_SECTOR_CELLS = 28;            // сколько клеток карты приходится на один сектор (широкий шрам)
  const LAST_STRIKE_COVERAGE = 0.58;              // доля ширины карты, которую съедают все секторы
  const LAST_STRIKE_PAN_MS = 4000;                // за сколько камера проезжает карту во время дождя
  const LAST_STRIKE_CELLS_PER_STACK = 5;          // сколько клеток приходится на один стек сектора
  const LAST_STRIKE_STACK_HALF_WIDTH_MIN = 1.5;   // минимальная половина ширины стека (клетки)
  const LAST_STRIKE_STACK_HALF_WIDTH_MAX = 4.0;   // максимальная половина ширины стека (клетки)
  const LAST_STRIKE_BOMBS_PER_STACK = 12;         // сколько бомб в каждом стеке
  const LAST_STRIKE_STACK_STEP_MIN_MS = 140;      // пауза между бомбами внутри стека
  const LAST_STRIKE_STACK_STEP_MAX_MS = 210;      // максимальная пауза между бомбами стека
  const LAST_STRIKE_STACK_SPREAD_MAX_MS = 800;    // разброс старта стеков
  const LAST_STRIKE_STACK_MERGE = 0.9;            // насколько полосы стеков слипаются (1 — вплотную)
  const LAST_STRIKE_BOMB_SPEED_MIN = 10;          // минимальная скорость падения (px/кадр)
  const LAST_STRIKE_BOMB_SPEED_MAX = 18;          // максимальная скорость падения (px/кадр)
  const LAST_STRIKE_BOMB_RADIUS = 11;             // радиус падающей бомбы
  const LAST_STRIKE_EDGE_JITTER = 0.9;            // неровность краёв полосы (клетки)
  const LAST_STRIKE_FUSE_MIN_MS = 320;           // минимальный фитиль бомбы
  const LAST_STRIKE_FUSE_MAX_MS = 1600;          // максимальный фитиль бомбы
  const LAST_STRIKE_BLAST_LIFE_MS = 220;         // время жизни вспышки взрыва
  const COLOR_LAST_BOX = '#3f454e';             // цвет ящика «Последний удар»
  const COLOR_LAST_BOMB = '#00f5d4';            // цвет падающих бомб

  // --- Подсветка экрана после взятия ящика: колонки, где вся вертикаль
  const BOX_GLOW_HITS = 12;
  const BOX_GLOW_RED_COLOR = [255, 70, 70];
  const BOX_GLOW_RED_MAX_ALPHA = 0.25;
  const BOX_GLOW_RED_MIN_ALPHA = 0.10;

  // --- Заражение (ящик-зараза): при открытии заражаются INFECTION_MAX
  const INFECTION_MAX = 13;
  const INFECTION_STEP_MIN_MS = 1000;
  const INFECTION_STEP_MAX_MS = 3000;
  const COLOR_INFECTED = '#ff1744';

  // --- Частицы (эффекты при открытии ящиков и т.п.) ---
  const PARTICLE_LIFE_MS = 700;
  const PARTICLE_COLORS = ['#6fb1ff', '#3b6fd4', '#ffffff', '#ffd34e'];
  const PARTICLE_GRAVITY = 0.25;
  const PARTICLE_TIME_SCALE = 1 / 16.7;

  // --- Мини-шары (девайс из ящика): при каждом прыжке основной шарик
  const MINI_BALLS_ACTIVATIONS = 20;
  const MINI_BALL_COUNT = 2;
  const MINI_BALL_RADIUS = 8;
  const MINI_BALL_BLAST_RADIUS_CELLS = 3.0;
  const MINI_BALL_SPEEDS = [30, 18];
  const MINI_BALL_SPAWN_STEP_MS = 50;

  // --- Телепорт: вся перестановка блоков выполняется мгновенно, за один
  // кадр. Все блоки карты собираются в один пул во всю высоту области
  // блоков, с центром в колонке ящика.

  // --- Хвост шарика в воздухе (векторная цепочка точек) ---
  const TRAIL_LENGTH = 56;
  const TRAIL_DURATION = 1200;
  const TRAIL_FADE_ON_LAND = 4;

  // --- Индикатор силы: декоративный сглаженный радиус (px), плавно догоняет
  const INDICATOR_SMOOTHING = 0.08;

  // --- Промежуточный экран между уровнями ---
  const LEVEL_SCREEN_SMOOTHING = 0.05;

  // --- Палитра ---
  const COLOR_BG = '#101419';
  const COLOR_BLOCK = '#7d858f';
  // Полоса за краем карты: за неё шарик не вылетает, но палец там ставить
  // можно. Цвет чуть отличается от фона, чтобы край был виден.
  const COLOR_MAP_EDGE = '#171d26';
  const COLOR_MAP_EDGE_LINE = 'rgba(255, 255, 255, 0.07)';
  // Фоновые полосы высоты: по ним видно, как меняется высота, когда на
  // экране нет ничего, кроме шарика. Базовый цвет белый, прозрачность
  // задаётся для каждой полосы отдельно (см. STRIPE_BOTTOM_ALPHA).
  const COLOR_STRIPE = '#ffffff';

  // --- Фоновые полосы высоты: шкала высоты ---
  // Шкала идёт от низа экрана вверх и заканчивается на высоте пятого
  // прыжка: самая нижняя полоса — самая толстая, выше полосы тоньше, а
  // выше самой тонкой полосы уже пусто.
  // Параллакс: полосы — дальний план, поэтому они едут за камерой медленнее
  // мира. 1 — без параллакса, меньше — полосы отстают сильнее. Отставание
  // одинаковое для всех полос, поэтому шкала не расползается.
  const STRIPE_PARALLAX = 0.72;
  // Прозрачность полос: снизу полоса прозрачная на 96%, к верхней
  // прозрачность уходит к 99% — самая тонкая верхняя полоса самая
  // незаметная и отмечает конец шкалы.
  const STRIPE_BOTTOM_TRANSPARENCY = 0.96;
  const STRIPE_TOP_TRANSPARENCY = 0.99;
  // Толщина полос шкалы: снизу самая толстая, сверху самая тонкая.
  // Задана в клетках мира, поэтому на любом устройстве выглядит одинаково.
  const STRIPE_BOTTOM_HEIGHT_CELLS = 8;
  const STRIPE_TOP_HEIGHT_CELLS = 0.4;
  // Полос столько, чтобы промежуток между ними получился вдвое больше
  // прежнего, а шкала при этом уместилась в ту же высоту — до вершины
  // пятого прыжка.
  const STRIPE_COUNT = 11;
  // Высота пятого прыжка — вся цепочка прыжков (POWER_REF_HEIGHT). На этой
  // высоте камера стоит на CAM_PEAK: жёсткое ведение начинается раньше
  // мягкого, поэтому берём большее из двух.
  const STRIPE_CAM_PEAK = Math.max(
    POWER_REF_HEIGHT * CAMERA_SOFT_FOLLOW,
    POWER_REF_HEIGHT - CAMERA_HEADROOM
  );
  // Отступ шкалы от низа экрана: стена с пустыми рядами и два радиуса
  // шарика — столько места от низа экрана до шарика в покое.
  const STRIPE_REST_OFFSET =
    (FIELD_ROWS + GROUND_EMPTY_ROWS) * BASE_CELL + ballRadiusFor(BASE_CELL) * 2;
  // Высота шкалы в мире полос: от низа экрана до вершины пятого прыжка.
  // Полосы отстают от мира на (1 - STRIPE_PARALLAX) от сдвига камеры,
  // поэтому в мире полос шкала короче на столько же.
  const STRIPE_SCALE_HEIGHT_PX =
    STRIPE_REST_OFFSET + POWER_REF_HEIGHT - (1 - STRIPE_PARALLAX) * STRIPE_CAM_PEAK;
  // Раскладка шкалы снизу вверх: толщина полосы, промежуток до следующей и
  // смещение низа полосы от низа шкалы (в мировых пикселях).
  const STRIPE_LAYOUT = (() => {
    const count = STRIPE_COUNT;
    const bottomHeight = STRIPE_BOTTOM_HEIGHT_CELLS * BASE_CELL;
    const topHeight = STRIPE_TOP_HEIGHT_CELLS * BASE_CELL;
    // Толщина убывает геометрически: снизу толстая, сверху тонкая.
    const ratio = Math.pow(topHeight / bottomHeight, 1 / (count - 1));
    const heights = [];
    let heightsSum = 0;
    for (let i = 0; i < count; i++) {
      const height = bottomHeight * Math.pow(ratio, i);
      heights.push(height);
      heightsSum += height;
    }
    // Промежуток между полосами одинаковый: шкала ровно вписана в свою
    // высоту и читается как линейка.
    const gap = (STRIPE_SCALE_HEIGHT_PX - heightsSum) / (count - 1);
    // Градиент прозрачности идёт от низа шкалы до верха верхней полосы:
    // нижняя полоса наполовину прозрачная, верхняя совсем непрозрачная.
    const alphaSpan = STRIPE_SCALE_HEIGHT_PX - heights[count - 1];
    const layout = [];
    let offset = 0;
    for (let i = 0; i < count; i++) {
      // Прозрачность меняется равномерно по высоте шкалы: снизу полоса
      // прозрачнее, к верхней почти непрозрачная.
      const t = offset / alphaSpan;
      const transparency =
        STRIPE_BOTTOM_TRANSPARENCY
        + (STRIPE_TOP_TRANSPARENCY - STRIPE_BOTTOM_TRANSPARENCY) * t;
      layout.push({
        height: heights[i],
        gap,
        offset,
        transparency,
        alpha: 1 - transparency,
      });
      offset += heights[i] + gap;
    }
    return layout;
  })();
  const COLOR_BALL_FILL = '#ff3b3b';
  const COLOR_BALL_STROKE = '#cc0000';
  const COLOR_MINI_BALL_FILL = '#ff9f1c';
  const COLOR_MINI_BALL_STROKE = '#cc6a00';
  const COLOR_TRAIL = 'rgba(255, 90, 78, 0.55)';
  const COLOR_TRAIL_FADE = 'rgba(255, 90, 78, 0)';
  // Ступенчатое затухание хвоста: восемь отрезков сплошного цвета.
  // Плавный градиент создавался заново на каждом кадре, и для каждого
  // нового градиента Chrome строил новый шейдер — хвост стоил в разы
  // дороже остальных штрихов. Прозрачность отрезков повторяет градиент:
  // первый отрезок прозрачный, последний — основной цвет хвоста.
  const TRAIL_SEGMENTS = 8;
  const TRAIL_SEGMENT_COLORS = [
    COLOR_TRAIL_FADE,
    'rgba(255, 90, 78, 0.07)',
    'rgba(255, 90, 78, 0.14)',
    'rgba(255, 90, 78, 0.21)',
    'rgba(255, 90, 78, 0.28)',
    'rgba(255, 90, 78, 0.35)',
    'rgba(255, 90, 78, 0.42)',
    COLOR_TRAIL,
  ];
  const COLOR_JUMP_DOT_ON = '#ffd34e';
  const COLOR_JUMP_DOT_OFF = '#3a3f47';
  const COLOR_INDICATOR = '#ffd34e';
  const COLOR_BONUS_BG = 'rgba(16, 20, 25, 0.85)';
  // Абилка «снайпер»: круг-портал, квадрат вместо шарика и снаряд.
  const COLOR_ABILITY_CIRCLE = '#5effb8';
  const COLOR_ABILITY_CIRCLE_FILL = 'rgba(94, 255, 184, 0.16)';
  const COLOR_ABILITY_AIM = 'rgba(255, 255, 255, 0.75)';
  const COLOR_ABILITY_PROJECTILE = '#5eb8ff';
  const COLOR_ABILITY_PROJECTILE_STROKE = '#1d5f96';
  // Молния между шарами: яркая сердцевина и мягкое свечение вокруг неё.
  const COLOR_ABILITY_LIGHTNING = '#ffffff';
  const COLOR_ABILITY_LIGHTNING_GLOW = 'rgba(150, 225, 255, 0.5)';
  const COLOR_ABILITY_SQUARE = '#ffd34e';
  const COLOR_ABILITY_SQUARE_STROKE = '#c79a12';
  const COLOR_OVERLAY = 'rgba(10, 13, 17, 0.72)';
  const COLOR_RING_BG = 'rgba(255, 255, 255, 0.15)';
  const COLOR_TEXT = '#ffffff';
  const COLOR_HINT = 'rgba(255, 255, 255, 0.75)';
  const COLOR_HUD_MAIN = 'rgba(255, 255, 255, 0.9)';
  const COLOR_HUD_TOTAL = 'rgba(255, 255, 255, 0.5)';
  // --- Панель настройки уровней ящиков на экране завершения уровня ---
  const COLOR_PANEL_BG = 'rgba(13, 17, 24, 0.96)';
  const COLOR_PANEL_BORDER = 'rgba(255, 255, 255, 0.18)';
  const COLOR_BUTTON_BG = 'rgba(255, 255, 255, 0.08)';
  const COLOR_BUTTON_BORDER = 'rgba(255, 255, 255, 0.3)';
  const COLOR_BUTTON_TEXT = '#ffffff';

  // --- Прочные блоки: прочность от 2 до 10 (у обычного блока прочность 1) ---
  const DURABLE_HP_MIN = 2;
  const DURABLE_HP_MAX = 10;
  // Палитра прочности: индекс 0 — обычный блок, дальше по прочности 2..10.
  // Прочный блок светлее обычного серого: палитра идёт от светлого
  // холодного тона к розово-красному, прочность видно по цвету, без цифр.
  const COLOR_DURABLE = [
    '#7d858f',
    '#a3adb8',
    '#aeacb2',
    '#b8a9ae',
    '#c2a4a8',
    '#cb9da2',
    '#d3959b',
    '#da8b93',
    '#e07f8a',
    '#e57181',
  ];
  // Цвета искр при повреждении прочного блока.
  const DURABLE_SPARK_COUNT = 5;
  const DURABLE_SPARK_LIFE_MS = 320;
  const DURABLE_SPARK_SPEED_MIN = 40;
  const DURABLE_SPARK_SPEED_MAX = 110;

  // Цвет блока по его прочности: 1 — обычный серый, 2..10 — свои оттенки.
  const durableColor = (hp) => {
    const index = Math.min(COLOR_DURABLE.length - 1, Math.max(0, Math.trunc(Number(hp)) || 1) - 1);
    return COLOR_DURABLE[index];
  };

  // --- Урон по прочным блокам ---
  // Обычный удар снимает одну прочность: блок с прочностью N ломается
  // с N-го попадания.
  const DAMAGE_CRATER = 1;
  const DAMAGE_DRILL = 1;
  const DAMAGE_INFECTION = 1;
  // Бомбы и «последний удар» ломают прочные блоки сразу.
  const DAMAGE_INSTANT = Infinity;

  // --- Паттерны: сетка и раскладка по уровням ---
  const PATTERN_GRID_COLS = 12;
  const PATTERN_GRID_ROWS = 6;
  // Частота паттерна: сколько копий паттерна ставится на уровне, где
  // он попадает в окно появления. 1 — одна копия, 10 — десять копий
  // (сколько влезет по ширине карты).
  const PATTERN_FREQUENCY_MIN = 1;
  const PATTERN_FREQUENCY_MAX = 10;
  const PATTERN_FREQUENCY_DEFAULT = 3;
  // Варианты рисунка паттерна: сколько их может быть у одного паттерна.
  // Варианты нужны, чтобы копии паттерна не выглядели одинаково.
  const PATTERN_VARIANTS_MAX = 10;
  // Зазор между копиями паттернов (в клетках) и потолок на один уровень.
  const PATTERN_GAP_CELLS = 4;
  const PATTERN_MAX_PER_LEVEL = 12;
  // Якорь паттерна: с какого края стены он начинается.
  //   top    — сверху: паттерн ложится на поверхность стены;
  //   bottom — снизу: паттерн уходит вглубь стены;
  //   random — где получится.
  const PATTERN_ANCHOR_TOP = 'top';
  const PATTERN_ANCHOR_BOTTOM = 'bottom';
  const PATTERN_ANCHOR_RANDOM = 'random';
  // Ключ черновика паттернов в localStorage.
  const PATTERNS_DRAFT_KEY = 'jumper.patterns.draft';
  const PATTERNS_FILE_NAME = 'patterns.js';

  // --- Редактор паттернов ---
  const EDITOR_CELL_SIZE = 34;
  const EDITOR_GRID_BG = '#1b2129';
  const EDITOR_GRID_LINE = '#2c3540';
  const EDITOR_GRID_LINE_STRONG = '#3d4956';
  const EDITOR_CANVAS_BG = '#0d1116';
  // Клетка-дыра в редакторе: пустой фон и крестик.
  const EDITOR_HOLE_BG = '#12161c';
  const EDITOR_HOLE_MARK = '#59636f';
  // Сортировка списка паттернов в редакторе:
  //   order       — как добавлены (порядок файла);
  //   window-start — по началу окна появления;
  //   window-end  — по концу окна появления;
  //   frequency   — по частоте;
  //   levels      — по первому точечному уровню;
  //   name        — по названию.
  const EDITOR_SORT_ORDER = 'order';
  const EDITOR_SORT_WINDOW_START = 'window-start';
  const EDITOR_SORT_WINDOW_END = 'window-end';
  const EDITOR_SORT_FREQUENCY = 'frequency';
  const EDITOR_SORT_LEVELS = 'levels';
  const EDITOR_SORT_NAME = 'name';
  // Полоска активности паттерна в списке редактора — как таймлайн
  // в After Effects: окно появления, точки и исключения.
  const EDITOR_STRIPE_WIDTH = 720;
  const EDITOR_STRIPE_HEIGHT = 28;
  const EDITOR_STRIPE_PAD = 8;
  // Высота полосы окна (верх) и дорожки точек/исключений (низ).
  const EDITOR_STRIPE_BAR_H = 10;
  const EDITOR_STRIPE_TRACK_H = 8;
  const EDITOR_STRIPE_GAP = 4;
  // Ширина захвата края окна при перетаскивании (в пикселях).
  const EDITOR_STRIPE_EDGE = 7;
  // Цвета полоски.
  const EDITOR_STRIPE_BG = '#0d1116';
  const EDITOR_STRIPE_TRACK = '#1b2129';
  const EDITOR_STRIPE_TICK = '#3d4956';
  const EDITOR_STRIPE_TICK_STRONG = '#6b7887';
  const EDITOR_STRIPE_WINDOW_EDGE = '#ffd34e';
  const EDITOR_STRIPE_LEVEL = '#6fb1ff';
  const EDITOR_STRIPE_EXCLUDE = '#ff7b72';
  const EDITOR_STRIPE_TEXT = 'rgba(255, 255, 255, 0.55)';
  const EDITOR_STRIPE_BAR = 'rgba(255, 211, 78, 0.28)';
  const EDITOR_STRIPE_BAR_ACTIVE = 'rgba(255, 211, 78, 0.5)';
  // Высота линейки уровней над списком паттернов.
  const EDITOR_STRIPE_RULER_H = 16;

  Jumper.config = { FIXED_STEP_MS, MAX_STEPS_PER_FRAME, FIELD_ROWS, GROUND_EMPTY_ROWS, BLOCK_SIZE, BLOCK_GAP, BASE_CELL, BLOCK_CELL_RATIO, GRAVITY, MAX_FALL_SPEED, JUMP_VELOCITY, MAX_AIR_SPEED, AIR_CONTROL, AIR_DAMPING, MAX_JUMPS, BOUNCE_COUNT, BOUNCE_RESTITUTION, BOUNCE_MIN_SPEED, POWER_MIN, POWER_MAX, POWER_REF_HEIGHT, JUMP_CHAIN_HEIGHT, CRATER_RADIUS_MIN_PX, CRATER_RADIUS_MAX_PX, craterRadiusPx, craterRadiiPx, UPGRADE_LEVEL_MIN, UPGRADE_LEVEL_MAX, RADIUS_UPGRADE_STEP_PX, ABILITY_CIRCLE_RADIUS_CELLS, ABILITY_CIRCLE_RESPAWN_MS, ABILITY_SHOTS, ABILITY_PROJECTILE_RADIUS_RATIO, ABILITY_DRAG_MAX_PX, ABILITY_DRAG_MIN_RATIO, ABILITY_POWER_CURVE, ABILITY_POWER_GAIN, ABILITY_POWER_MAX, abilityShotSpeed, ABILITY_SHOT_SPEED_MIN, ABILITY_SHOT_SPEED_MAX, ABILITY_AIM_DOT_STEP, ABILITY_AIM_DOT_RADIUS_MIN, ABILITY_AIM_DOT_RADIUS_MAX, ABILITY_AIM_BAND_WIDTH_MIN, ABILITY_AIM_BAND_WIDTH_MAX, ABILITY_AIM_DOT_COUNT, ABILITY_AIM_DOT_MIN_ALPHA, ABILITY_TRAJECTORY_MAX_STEPS, ABILITY_EXIT_HOP_SPEED, ABILITY_PROJECTILE_LIFE_MS, ABILITY_BOUNCE_RESTITUTION, ABILITY_BALL_TRAIL_LENGTH, ABILITY_BALL_TRAIL_DURATION, ABILITY_BALL_TRAIL_WIDTH_RATIO, ABILITY_BALL_BOUNCE_COUNT, ABILITY_BALL_BOUNCE_RESTITUTION, ABILITY_BALL_BOUNCE_MIN_SPEED, ABILITY_BALL_IGNORE_MS, ABILITY_BALL_SETTLE_HOLD_MS, ABILITY_LIGHTNING_MS, ABILITY_LIGHTNING_ZIG_SPACING, ABILITY_LIGHTNING_ZIG_MIN, ABILITY_LIGHTNING_ZIG_MAX, ABILITY_LIGHTNING_ZIG_AMP, ABILITY_LIGHTNING_BLOCK_RADIUS, ABILITY_LIGHTNING_MAX_BLOCKS, ABILITY_FIT_MARGIN_PX, ABILITY_MIN_ZOOM, ABILITY_ZOOM_HOLD_MS, ABILITY_RETURN_MS, ABILITY_CAMERA_TOP_RATIO, BONUS_REACH_SAFETY, SCALE_PORTRAIT_CELL_MIN, PORTRAIT_FULL_SCALE, portraitness, jumpHeightPx, THIRD_JUMP_HEIGHT_PX, scaleCellFor, viewScaleFor, blockSizeFor, blockGapFor, ballRadiusFor, CAMERA_LERP, CAMERA_TOP_MARGIN, CAMERA_SOFT_FOLLOW, CAMERA_REF_CANVAS_H, CAMERA_HEADROOM, CAMERA_X_LERP, CAMERA_X_EDGE_MARGIN, CAMERA_X_MAP_MARGIN_RATIO, CAMERA_X_MAP_MARGIN_MIN, CAMERA_X_MAP_MARGIN_MAX, STRIPE_PARALLAX, STRIPE_BOTTOM_TRANSPARENCY, STRIPE_TOP_TRANSPARENCY, STRIPE_BOTTOM_HEIGHT_CELLS, STRIPE_TOP_HEIGHT_CELLS, STRIPE_COUNT, STRIPE_CAM_PEAK, STRIPE_REST_OFFSET, STRIPE_SCALE_HEIGHT_PX, STRIPE_LAYOUT, LEVEL_MIN, LEVEL_MAX, MAP_COLS_MIN, MAP_COLS_MAX, mapColsForLevel, ISLAND_WIDTH_MIN_CELLS, ISLAND_WIDTH_MAX_CELLS, ISLAND_EDGE_MARGIN_CELLS, ISLAND_MIN_GAP_CELLS, ISLAND_BLOCK_GAP_CELLS, ISLAND_CELLS_PER_ISLAND, ISLAND_MAX_COUNT, COLOR_ISLAND, COLOR_ISLAND_EDGE, BONUS_RADIUS_CELLS, bonusRadiusFor, BONUS_ZONE_BOTTOM_CELLS, BONUS_MIN_DIST_TO_BLOCKS, BONUS_MAX_ACTIVE, BONUS_SLOT_COUNT, BONUS_MIN_DIST_PX, BONUS_SPAWN_MIN_MS, BONUS_SPAWN_MAX_MS, BONUS_MULTIPLIERS, BONUS_MULTIPLIER_JUMPS, BONUS_HEIGHT_PEAK_PROB, BONUS_MULTIPLIER_WEIGHTS, BONUS_LIFETIME_MS, BONUS_EXPIRE_WARN_MS, BONUS_TYPES, BONUS_SPAWN_POOL, BONUS_LABELS, BONUS_TYPE_BY_ID, BOX_CELLS, BOX_MIN_DIST_FRACTION, BOX_MIN_DIST_MIN_CELLS, BOX_EDGE_MARGIN_CELLS, BOX_CELLS_PER_BOX, BOX_COUNT_MIN, BOX_COUNT_MAX, BOX_ZONE_SEARCH_CELLS, BOX_COLOR_FILL, BOX_COLOR_BORDER, BOX_COLOR_INNER, BOX_COLOR_ACCENT, BOX_COLOR_CHANGE_MS, BOX_COLOR_CHANGE_RANDOM_MS, BOX_COLOR_WARN_MS, BOX_COLOR_CHANGE_POOL, BOX_BLINK_FACTOR, BOX_DIM_FACTOR, BOX_BLINK_RATE_SLOW, BOX_BLINK_RATE_FAST, BOX_BLINK_FAST_AT_MS, BOX_BLINK_CURVE, blinkRate, BOX_LEVEL_MIN, BOX_LEVEL_MAX, BOX_LEVEL_POWER_STEP, boxLevelPower, boxLevelSizeScale, boxLevelProgress, PURPLE_DURATION_MS, PURPLE_RADIUS_CELLS, purpleRadiusFor, COLOR_PURPLE, COLOR_PURPLE_RING_BG, PURPLE_BOUNCE_HEIGHT_JUMPS, PURPLE_BOUNCE_HEIGHT_FACTOR_MIN, purpleBounceHeightJumps, purpleBounceVelocity, ARCADE_MAX_BALLS, ARCADE_TOTAL_BALLS, ARCADE_BALL_RADIUS_CELLS_MIN, ARCADE_BALL_RADIUS_CELLS_MAX, arcadeBallRadiusFor, ARCADE_BALL_SPEED_MIN, ARCADE_BALL_SPEED_MAX, ARCADE_BLAST_CELLS_MIN, ARCADE_BLAST_CELLS_MAX, ARCADE_ANGLE_MIN_DEG, ARCADE_ANGLE_MAX_DEG, COLOR_BROWN, COLOR_ARCADE_BALL, COLOR_ARCADE_BALL_STROKE, WHITE_MODE_CHARGES, WHITE_RADIUS_MULTIPLIER, WHITE_PENETRATION_RATIO, WHITE_PENETRATION_EASING, WHITE_PENETRATION_STOP_DISTANCE, WHITE_DOT_RADIUS, COLOR_WHITE, WHITE_DRILL_LEAD, WHITE_DRILL_HALF_WIDTH, WHITE_DRILL_MAX_STEP, WHITE_DRILL_SPARKS, WHITE_DRILL_SPARK_SPEED, WHITE_DRILL_SPARK_LIFE, WHITE_DRILL_GLOW_RADIUS, BLACK_PLATFORM_BLOCKS_MIN, BLACK_PLATFORM_BLOCKS_MAX, BLACK_BOUNCE_VELOCITY, COLOR_BLACK, COLOR_HEART, COLOR_PLATFORM, COLOR_PLATFORM_COLUMN, BOMB_FUSE_MS, BOMB_BLINK_MAX_MS, BOMB_BLINK_MIN_MS, BOMB_CIRCLE_COUNT, BOMB_CIRCLE_INTERVAL_MS, BOMB_CIRCLE_JITTER_MS, BOMB_CIRCLE_LIFE_MS, BOMB_CIRCLE_GROWTH_MS, BOMB_CIRCLE_RADIUS_RATIO, BOMB_CIRCLE_SIZE_MIN, BOMB_CIRCLE_SIZE_MAX, BOMB_CIRCLE_GROWTH_EXP, BOMB_FRAGMENT_SPREAD_X_CELLS, BOMB_FRAGMENT_SPREAD_Y_CELLS, BOMB_SPREAD_COUNT_SCALE, BOMB_BLAST_RADIUS_CELLS, BOMB_SHARD_COUNT, BOMB_SHARD_SPEED_MIN, BOMB_SHARD_SPEED_MAX, BOMB_SHARD_SPEED_BOOST_MIN, BOMB_SHARD_SPEED_BOOST_MAX, BOMB_SHARD_SPEED_RAMP_MS, BOMB_SHARD_CULL_MARGIN, BOMB_SHARD_HORIZONTAL_BIAS, BOMB_SHARD_SIDE_SPREAD_DEG, BOMB_SHARD_SPAWN_OFFSET_CELLS, BOMB_SHARD_ANGLE_JITTER, BOMB_SHARD_SCATTER_RADIUS_RATIO, BOMB_SHARD_DESTRUCTION_RADIUS, BOMB_SHARD_LIFE_MS, BOMB_SHARD_FADE_MS, BOMB_SHARD_SIZE, BOMB_FLASH_MS, BOMB_STUN_MS, BOMB_LEVEL_MAX_STRENGTH, bombLevelStrength, COLOR_BOMB, COLOR_BOMB_CIRCLE, LAST_STRIKE_START_DELAY_MS, LAST_STRIKE_SECTOR_CELLS, LAST_STRIKE_COVERAGE, LAST_STRIKE_PAN_MS, LAST_STRIKE_CELLS_PER_STACK, LAST_STRIKE_BOMBS_PER_STACK, LAST_STRIKE_STACK_STEP_MIN_MS, LAST_STRIKE_STACK_STEP_MAX_MS, LAST_STRIKE_STACK_SPREAD_MAX_MS, LAST_STRIKE_STACK_MERGE, LAST_STRIKE_BOMB_SPEED_MIN, LAST_STRIKE_BOMB_SPEED_MAX, LAST_STRIKE_BOMB_RADIUS, LAST_STRIKE_STACK_HALF_WIDTH_MIN, LAST_STRIKE_STACK_HALF_WIDTH_MAX, LAST_STRIKE_EDGE_JITTER, LAST_STRIKE_FUSE_MIN_MS, LAST_STRIKE_FUSE_MAX_MS, LAST_STRIKE_BLAST_LIFE_MS, COLOR_LAST_BOX, COLOR_LAST_BOMB, BOX_GLOW_HITS, BOX_GLOW_RED_COLOR, BOX_GLOW_RED_MAX_ALPHA, BOX_GLOW_RED_MIN_ALPHA, INFECTION_MAX, INFECTION_STEP_MIN_MS, INFECTION_STEP_MAX_MS, COLOR_INFECTED, PARTICLE_LIFE_MS, PARTICLE_COLORS, PARTICLE_GRAVITY, PARTICLE_TIME_SCALE, MINI_BALLS_ACTIVATIONS, MINI_BALL_COUNT, MINI_BALL_RADIUS, MINI_BALL_BLAST_RADIUS_CELLS, MINI_BALL_SPEEDS, MINI_BALL_SPAWN_STEP_MS, TRAIL_LENGTH, TRAIL_DURATION, TRAIL_FADE_ON_LAND, TRAIL_SEGMENTS, TRAIL_SEGMENT_COLORS, INDICATOR_SMOOTHING, LEVEL_SCREEN_SMOOTHING, COLOR_BG, COLOR_BLOCK, COLOR_MAP_EDGE, COLOR_MAP_EDGE_LINE, COLOR_STRIPE, COLOR_BALL_FILL, COLOR_BALL_STROKE, COLOR_MINI_BALL_FILL, COLOR_MINI_BALL_STROKE, COLOR_TRAIL, COLOR_TRAIL_FADE, COLOR_JUMP_DOT_ON, COLOR_JUMP_DOT_OFF, COLOR_INDICATOR, COLOR_BONUS_BG, COLOR_ABILITY_CIRCLE, COLOR_ABILITY_CIRCLE_FILL, COLOR_ABILITY_AIM, COLOR_ABILITY_PROJECTILE, COLOR_ABILITY_PROJECTILE_STROKE, COLOR_ABILITY_LIGHTNING, COLOR_ABILITY_LIGHTNING_GLOW, COLOR_ABILITY_SQUARE, COLOR_ABILITY_SQUARE_STROKE, COLOR_OVERLAY, COLOR_RING_BG, COLOR_TEXT, COLOR_HINT, COLOR_HUD_MAIN, COLOR_HUD_TOTAL, COLOR_PANEL_BG, COLOR_PANEL_BORDER, COLOR_BUTTON_BG, COLOR_BUTTON_BORDER, COLOR_BUTTON_TEXT, DURABLE_HP_MIN, DURABLE_HP_MAX, COLOR_DURABLE, DURABLE_SPARK_COUNT, DURABLE_SPARK_LIFE_MS, DURABLE_SPARK_SPEED_MIN, DURABLE_SPARK_SPEED_MAX, durableColor, DAMAGE_CRATER, DAMAGE_DRILL, DAMAGE_INFECTION, DAMAGE_INSTANT, PATTERN_GRID_COLS, PATTERN_GRID_ROWS, PATTERN_FREQUENCY_MIN, PATTERN_FREQUENCY_MAX, PATTERN_FREQUENCY_DEFAULT, PATTERN_VARIANTS_MAX, PATTERN_GAP_CELLS, PATTERN_MAX_PER_LEVEL, PATTERN_ANCHOR_TOP, PATTERN_ANCHOR_BOTTOM, PATTERN_ANCHOR_RANDOM, PATTERNS_DRAFT_KEY, PATTERNS_FILE_NAME, EDITOR_CELL_SIZE, EDITOR_GRID_BG, EDITOR_GRID_LINE, EDITOR_GRID_LINE_STRONG, EDITOR_CANVAS_BG, EDITOR_HOLE_BG, EDITOR_HOLE_MARK, EDITOR_STRIPE_WIDTH, EDITOR_STRIPE_HEIGHT, EDITOR_STRIPE_PAD, EDITOR_STRIPE_BAR_H, EDITOR_STRIPE_TRACK_H, EDITOR_STRIPE_GAP, EDITOR_STRIPE_EDGE, EDITOR_STRIPE_BG, EDITOR_STRIPE_TRACK, EDITOR_STRIPE_TICK, EDITOR_STRIPE_TICK_STRONG, EDITOR_STRIPE_WINDOW_EDGE, EDITOR_STRIPE_LEVEL, EDITOR_STRIPE_EXCLUDE, EDITOR_STRIPE_TEXT, EDITOR_STRIPE_BAR, EDITOR_STRIPE_BAR_ACTIVE, EDITOR_STRIPE_RULER_H, EDITOR_SORT_ORDER, EDITOR_SORT_WINDOW_START, EDITOR_SORT_WINDOW_END, EDITOR_SORT_FREQUENCY, EDITOR_SORT_LEVELS, EDITOR_SORT_NAME };
})();
