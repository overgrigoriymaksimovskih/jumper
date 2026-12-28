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
  // Базовое число рядов поля: тело стены плюс ряд полоски поверх неё.
  // Полоска занимает верхний ряд поля, поэтому поле на ряд длиннее тела.
  const FIELD_ROWS_BASE = FIELD_ROWS + 1;
  // Каждые FIELD_ROWS_STEP уровней стена становится на ряд выше: блоков
  // в ней больше, и уровень от этого сложнее.
  const FIELD_ROWS_STEP = 5;
  // Полоска поверх стены: она накрывает все прочные блоки (юниты) — их
  // верх не торчит — и добавляет сверху случайные блоки ради декора.
  // Из-за этого верх стены неровный: перепад в один блок.
  // Доля колонок с декоративными блоками (у колонок с юнитами блок
  // стоит всегда).
  const WALL_CAP_DECOR_SHARE = 0.3;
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

  // --- Плотность пикселей экрана ---
  // Canvas рисуется в device-пикселях: сколько пикселей экрана приходится
  // на один CSS-пиксель. Иначе на телефоне (DPR 2–3) браузер растянет
  // готовую картинку в 2–3 раза — весь кадр станет мыльным, а шарик с его
  // гладкими переходами — особенно.
  // Потолок плотности: устройство может иметь DPR 3, но вчетверо большая
  // заливка экрана на слабом телефоне съест кадры. Поэтому 2.
  const RENDER_DPR_MAX = 2;
  // Ниже единицы не опускаем: 1 — картинка ровно в CSS-пикселях.
  const RENDER_DPR_MIN = 1;
  // Кадр длиннее этого (мс) считается «тяжёлым».
  const RENDER_DPR_SLOW_FRAME_MS = 22;
  // Окно замера темпа: не меньше этого времени (мс) и не меньше этого числа
  // кадров. Окно по времени, а не по числу кадров: на слабой машине кадр
  // идёт по 200 мс, и окно по кадрам набиралось бы десятки секунд.
  const RENDER_DPR_WINDOW_MS = 1200;
  const RENDER_DPR_WINDOW_FRAMES = 12;
  // Потолок числа device-пикселей буфера canvas (~4.5 млн ≈ 2560×1760).
  // На большом окне с масштабированием Windows (DPR 1.25–1.5) буфер иначе
  // раздувается в 1.5–2.25 раза по площади: заливки неба и земли, сетка и
  // шкала высоты стоят в dpr² раз дороже — и кадр проседает.
  const RENDER_MAX_DEVICE_PIXELS = 4500000;
  // Ширина экрана (CSS-пиксели), ниже которой плотность не режется ниже 2:
  // на телефоне важна резкость, там буфер и так маленький.
  const RENDER_DPR_SMALL_SCREEN_MAX_W = 640;
  // Ступени понижения плотности при устойчивой просадке кадров.
  const RENDER_DPR_STEPS = [1.5, 1.25, 1];
  // Насколько должен упасть средний кадр (доля), чтобы снижение плотности
  // считать удачным. Если не помогло — плотность возвращается, а авто-тюнинг
  // выключается: дальше снижать бессмысленно.
  const RENDER_DPR_PROBE_IMPROVE = 0.1;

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

  // Высота стены блоков в рядах для уровня: каждые FIELD_ROWS_STEP
  // уровней стена становится на ряд выше — блоков больше, уровень
  // сложнее. Чистая функция: ею считается и высота области блоков, и
  // высота полоски поверх стены.
  function fieldRowsForLevel(levelNumber) {
    const n = Math.trunc(Number(levelNumber));
    const level = Number.isFinite(n) ? n : LEVEL_MIN;
    const extra = Math.floor(Math.max(0, level - LEVEL_MIN) / FIELD_ROWS_STEP);
    return FIELD_ROWS + extra;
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
  const COLOR_ISLAND = '#232a32';
  const COLOR_ISLAND_EDGE = '#6b7788';
  // Тень от острова: треугольник от основания острова к точке схода у
  // горизонта — той же, к которой сходятся вертикальные линии сетки (центр
  // кадра). Раньше тень сводилась к невидимой дальней копии острова с
  // параллаксом; копия удалена, тень уходит прямо в точку схода.
  // Рисуется только в режиме Liquid Glass: там есть линия горизонта,
  // к которой тень привязана. Слой — за стеной: блоки её не затеняют,
  // а видна она в зазорах вокруг острова и там, где стена разрушена.
  const COLOR_ISLAND_SHADOW = '#0a0512';
  // Прозрачность тени: 0.167 — на треть меньше прежних 0.25, тень плотнее.
  const ISLAND_SHADOW_ALPHA = 0.167;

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

  // --- Абилка «молния»: шарики молнии, метки и разряд ---
  // Молнию включает ящик «Молния»: он выдаёт шарику три шарика молнии.
  // Отдельного переключателя в меню улучшений нет.
  // Сколько длится действие шариков на первом и на последнем уровне
  // прокачки ящика: 20 с на первом, 40 с на десятом. Таймер запускается
  // с момента постановки третьего шарика.
  const ABILITY_BOX_DURATION_MIN_MS = 20000;
  const ABILITY_BOX_DURATION_MAX_MS = 40000;
  // Сколько шариков молнии выдаёт ящик: по одному за каждый удар шарика.
  const ABILITY_LIGHTNING_MARKS = 3;
  // Метка — маленький шарик с молнией: во столько раз меньше основного.
  const ABILITY_MARK_RADIUS_RATIO = 0.3;
  // За сколько миллисекунд до конца действия метки начинают мигать.
  const ABILITY_MARK_WARN_MS = 2000;
  // Частота ударов: пауза между ударами на первом и на десятом уровне
  // прокачки ящика. На десятом молния бьёт втрое чаще.
  const ABILITY_STRIKE_INTERVAL_SLOW_MS = 1000;
  const ABILITY_STRIKE_INTERVAL_FAST_MS = 300;
  // Молния между метками: сколько длится анимация одного удара.
  const ABILITY_LIGHTNING_MS = 400;
  // Сколько миллисекунд разряд, дойдя до последней метки, держится на
  // месте. Без этого молния гаснет за пару кадров до последнего
  // шарика, и кажется, что она до него не доходит.
  const ABILITY_LIGHTNING_LINGER_MS = 220;
  // Зигзаг разряда: через сколько мировых px идёт следующий зубец и
  // насколько глубокий он. Число зубцов зависит от длины пути, а не от
  // разницы высот между шарами: зубцы идут через одинаковое расстояние,
  // поэтому разряд выглядит одинаково и на коротком, и на длинном пути.
  const ABILITY_LIGHTNING_ZIG_SPACING = 24;
  // Сколько зубцов может быть на участке пути: меньше одного зуба не
  // делает (тогда разряд — прямая), больше двухсот шестидесяти — слишком
  // часто. Верхней границы хватает на весь разряд через карту.
  const ABILITY_LIGHTNING_ZIG_MIN = 1;
  const ABILITY_LIGHTNING_ZIG_MAX = 260;
  // Глубина зуба зигзага: она одинакова на всём разряде. На первом
  // уровне ящика зубец неглубокий, на десятом — втрое глубже: прокачка
  // ящика расширяет область поражения.
  const ABILITY_LIGHTNING_ZIG_AMP_MIN = 12;
  const ABILITY_LIGHTNING_ZIG_AMP_MAX = 39;
  // Ширина коридора вокруг разряда: ломаются блоки, которых разряд
  // касается, и полоса вокруг него. Коридор тонкий: молния выжигает
  // след, а не вырубает стену. Ширина покрывает дрожание разряда на
  // экране, поэтому видимый след совпадает с выжженным. На десятом
  // уровне ящика коридор вдвое шире.
  const ABILITY_LIGHTNING_BLOCK_RADIUS_MIN = 4;
  const ABILITY_LIGHTNING_BLOCK_RADIUS_MAX = 9;
  // Предел силы молнии: больше этого числа блоков она не ломает.
  const ABILITY_LIGHTNING_MAX_BLOCKS = 240;
  // Пауза перед первым ударом: метки стоят на своих местах, и разряд
  // начинается не сразу. Без паузы молния бьёт в тот же кадр, в который
  // поставили третью метку, — игрок не успевает увидеть, куда бьёт.
  const ABILITY_STRIKE_HOLD_MS = 700;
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
  // Бомба, «молния» и «последний удар» тоже выпадают случайно.
  const BOX_COLOR_CHANGE_POOL = [
    'miniballs', 'glow', 'teleport', 'infection', 'purple', 'brown', 'white', 'black',
    'bomb', 'lightning', 'last',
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
  // Ящик «Молния»: цвет рамки ящика совпадает с цветом меток молнии.
  const COLOR_LIGHTNING_BOX = '#ffd34e';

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

  // --- Круги взрыва: показывают, какой радиус был у взрыва ---
  // Взрыв рисуется кольцами: яркий край и более тусклая середина —
  // получается ореол с мягким центром. Все кольца появляются
  // одновременно. Самое большое медленно сжимается и гаснет, среднее
  // слегка расходится, маленькое — заметно сильнее: чем меньше круг,
  // тем сильнее он растёт.
  const BLAST_LIFE_MS = 800;
  // Сколько кругов входит в область взрыва.
  const BLAST_CIRCLE_COUNT = 3;
  // Доля радиуса самого внутреннего круга.
  const BLAST_CIRCLE_INNER_RATIO = 0.33;
  // Когда появляется круг (доли от начала взрыва): все — сразу.
  const BLAST_CIRCLE_START = [0, 0, 0];
  // Сколько живёт круг (доли от начала взрыва): чем круг больше, тем дольше.
  const BLAST_CIRCLE_LIFE = [0.7, 0.45, 0.3];
  // До какой доли своего радиуса круг доживает: большой сжимается
  // (медленно — на всю свою долгую жизнь), средний растёт заметно
  // сильнее (в конце жизни он заметно больше, чем был), маленькое —
  // сильнее всего.
  const BLAST_CIRCLE_KEEP = [0.85, 1.45, 1.4];
  // Яркость каждого круга: чем круг больше, тем ярче.
  const BLAST_CIRCLE_ALPHA = [1.45, 1.15, 0.9];
  // Прозрачность заливки середины круга: она заметно тусклее края.
  const BLAST_FILL_ALPHA = 0.1;
  // Прозрачность яркого края — кольца по краю круга.
  const BLAST_RING_ALPHA = 0.5;
  // Самое большое кольцо — вдвое прозрачнее прежнего (и край, и середина):
  // оно держится толщиной, а не яркостью. Значения отдельные, а не
  // массивом: старый render.js из кэша не должен сломаться на новом типе
  // настройки (смешанный кэш — см. AGENTS.md).
  const BLAST_BIG_RING_ALPHA = 0.25;
  const BLAST_BIG_FILL_ALPHA = 0.05;
  // Толщина кольца — в мировых пикселях, а не доля радиуса: у каждого
  // круга своя толщина, и за время жизни кольца она не меняется —
  // меняется только радиус. Иначе большое кольцо, оседающее при сжатии,
  // становилось бы всё тоньше. Самое большое кольцо — втрое тоньше
  // прежнего (было 8, стало 2.7), а потом ещё вдвое толще (2.7 → 5.4
  // мировых пикселя).
  const BLAST_RING_WIDTH_PX = [5.4, 18, 14];
  // Старый способ задавать толщину — долей радиуса. Оставлен для
  // смешанного кэша: старый render.js из кэша берёт толщину отсюда.
  const BLAST_RING_SHARE = [0.07, 0.19, 0.3];
  // Как быстро круг появляется (доля его жизни).
  const BLAST_FADE_IN_SHARE = 0.12;
  // Запасной цвет области взрыва (старый кэш config.js): настоящая
  // палитра кругов — как у хвоста (см. BLAST_COLORS ниже).
  const COLOR_BLAST = '#ffffff';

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
  // Одиночный блок стены: это юнит 1×1, поэтому цвет совпадает с его
  // цветом в палитре юнитов (см. UNIT_TIERS).
  const COLOR_BLOCK = '#c3c7cc';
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
  // мира. 1 — без параллакса, меньше — полосы отстают сильнее.
  // Это максимум коэффициента — для самой нижней полосы. К верхней полосе
  // коэффициент падает до нуля: верхняя полоса не двигается совсем.
  const STRIPE_PARALLAX = 0.72;
  // Форма кривой параллакса: 1 — линейно (промежуток между полосами
  // растёт одинаково снизу и сверху), больше 1 — коэффициент падает
  // резче внизу, и промежуток между нижними полосами растягивается
  // сильнее, чем между верхними: там полосы тонкие, и равномерный рост
  // промежутка читался как «сильнее меняются верхние».
  const STRIPE_PARALLAX_CURVE = 2;
  // Прозрачность полос (обычный режим): снизу полоса прозрачная на 96%,
  // к верхней прозрачность уходит к 99%.
  // Меньше значение — меньше прозрачность и выше видимость.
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
    (FIELD_ROWS_BASE + GROUND_EMPTY_ROWS) * BASE_CELL + ballRadiusFor(BASE_CELL) * 2;
  // Высота шкалы в мире полос: от низа экрана до вершины пятого прыжка.
  // Верхняя полоса не двигается совсем, поэтому шкала в мире полос короче
  // на весь сдвиг камеры: когда камера стоит на CAM_PEAK, вершина шкалы
  // попадает ровно на вершину пятого прыжка.
  const STRIPE_SCALE_HEIGHT_PX =
    STRIPE_REST_OFFSET + POWER_REF_HEIGHT - STRIPE_CAM_PEAK;
  // Высота шкалы для поля в fieldRows рядов.
  // В обычном режиме шкала привязана к высоте прыжка. В режиме Liquid Glass
  // земля занимает чуть меньше трети экрана, а небо — чуть больше двух третей.
  function stripeScaleHeightFor(fieldRows) {
    const ui = Jumper.state && Jumper.state.ui;
    const isLiquid = ui && ui.visualMode === 'liquid';
    const w = Jumper.state && Jumper.state.world;
    const canvasH = w && w.canvasH ? w.canvasH : 0;
    if (isLiquid && canvasH > 0) return Math.round(canvasH * 0.32);
    return STRIPE_SCALE_HEIGHT_PX + ((Number(fieldRows) || FIELD_ROWS_BASE) - FIELD_ROWS_BASE) * BASE_CELL;
  }
  // Раскладка шкалы снизу вверх: толщина полосы, промежуток до следующей и
  // смещение низа полосы от низа шкалы (в мировых пикселях).
  // Считается функцией: высота шкалы зависит от высоты стены, а стена
  // растёт с уровнем, поэтому раскладку приходится пересобирать.
  // fit — шкала целиком занимает отведённую высоту: полосы и промежутки
  // масштабируются в одном соотношении (так в режиме Liquid Glass, где
  // высота шкалы задана долей экрана). Без fit толщина полос фиксирована,
  // а лишнее место уходит в промежутки.
  function stripeLayoutFor(scaleHeight, fit) {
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
    if (fit === undefined) {
      const st = Jumper.state && Jumper.state.ui;
      fit = !!(st && st.visualMode === 'liquid');
    }
    // Промежуток между полосами одинаковый: шкала ровно вписана в свою
    // высоту и читается как линейка.
    let gap = (scaleHeight - heightsSum) / (count - 1);
    if (fit) {
      // Шкала ровно занимает отведённую высоту: полосы и промежутки
      // масштабируются в одном соотношении, поэтому полосы не наезжают
      // друг на друга, а верх шкалы стоит ровно на линии горизонта.
      const refGap = (STRIPE_SCALE_HEIGHT_PX - heightsSum) / (count - 1);
      const k = scaleHeight / (heightsSum + refGap * (count - 1));
      for (let i = 0; i < count; i++) heights[i] *= k;
      gap = refGap * k;
    } else if (gap < 0) {
      // Шкала ниже суммы толщин: полосы сжимаются, промежутков нет.
      // Иначе полосы наезжают друг на друга и вылезают выше горизонта.
      const k = Math.max(0, scaleHeight) / heightsSum;
      for (let i = 0; i < count; i++) heights[i] *= k;
      gap = 0;
    }
    // Градиент прозрачности идёт от низа шкалы до верха верхней полосы:
    // нижняя полоса наполовину прозрачная, верхняя совсем непрозрачная.
    const alphaSpan = Math.max(1, scaleHeight - heights[count - 1]);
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
        // Доля параллакса полосы: снизу полоса едет полностью, к верхней
        // коэффициент падает до нуля — верхняя полоса стоит. Падение идёт
        // по кривой STRIPE_PARALLAX_CURVE: чем она круче, тем резче
        // коэффициент падает внизу, и промежуток между нижними полосами
        // растягивается сильнее, чем между верхними.
        parallax: count > 1
          ? Math.pow((count - 1 - i) / (count - 1), STRIPE_PARALLAX_CURVE)
          : 1,
      });
      offset += heights[i] + gap;
    }
    return layout;
  }
  const STRIPE_LAYOUT = stripeLayoutFor(STRIPE_SCALE_HEIGHT_PX);

  // --- Сетка на земле (режим Liquid Glass) ---
  // Только вертикальные линии, но с перспективой: они сходятся к точке
  // схода у горизонта и замощают всю видимую землю. Шаг берётся из мировой
  // текстуры (GRID_CELL_PX), поэтому узор едет вместе с миром.
  const GRID_COLOR = '#ff5ec4';
  // Прозрачность самых центральных линий сетки — тех, что у середины
  // карты. У каждой линии своя и задаётся один раз: у середины карты —
  // GRID_ALPHA (100 %), у краёв зоны профиля — ноль (полностью
  // прозрачная). Во время игры прозрачность линии не меняется.
  const GRID_ALPHA = 1;
  // Насколько быстро растёт прозрачность линии по мере удаления от
  // середины карты. 1 — линейно (старое поведение: прозрачность растёт от
  // 0 в центре до 100 % у края зоны), 2 — прозрачность растёт как off²:
  // вдвое медленнее (в середине зоны 25 % вместо 50 %), но у самого края
  // линии всё равно гаснут полностью.
  const GRID_ALPHA_FALLOFF = 2;
  // Шаг вертикальных линий в мировых пикселях (18 клеток мира). Задаёт
  // расстояние между соседними линиями: на экране у нижнего края кадра
  // получается около 275 px — линии редкие и хорошо читаются.
  const GRID_CELL_PX = 306;
  // Ширина зоны, по которой гаснет прозрачность линий, — фиксированное
  // число шагов сетки: столько линий рисуется на любом уровне. Расстояние
  // между линиями задаёт GRID_CELL_PX и не меняется — при расширении зоны
  // линий просто становится больше, а шаг остаётся прежним. Раньше зона
  // считалась от ширины карты, а карта растёт с уровнем (50 → 300 клеток),
  // поэтому на поздних уровнях линий у горизонта было в разы больше.
  // 25 шагов — зона заметно шире прежней (20): линий больше, и они
  // уходят далеко за края кадра — земля замощена ими по всей ширине.
  const GRID_PROFILE_STEPS = 25;
  // Старое правило ширины зоны (карта, растянутая в GRID_SPAN_RATIO раз).
  // Оставлено для старого render.js из кэша телефона: новый рендер зону
  // считает по GRID_PROFILE_STEPS.
  const GRID_SPAN_RATIO = 3;
  // Сжатие верха линий к точке схода: 0 — все линии сходятся в одну точку
  // у горизонта (классическая перспектива), больше — верх линий
  // раздвигается в полосу. 0.04 — линии идут к горизонту и сходятся
  // втрое сильнее, чем при 0.12 (размах их верха у горизонта сжимается
  // втрое), но всё равно не в одну точку: земля читается как перспективная
  // сетка, а не как лучи из точки.
  const GRID_FAR_RATIO = 0.04;
  // На сколько ширин кадра линии выходят за края экрана. Нужно, чтобы
  // «касательные» линии приходили из-под горизонта у краёв кадра и
  // замостить всю видимую землю: одних линий в пределах экрана хватает
  // только на центральный клин. В новом рендере не используется: зона
  // профиля (GRID_PROFILE_STEPS) и так шире кадра, а за её краями линии
  // всё равно погашены. Оставлено для старого render.js из кэша.
  const GRID_REACH_W = 8;
  // Толщина линий у нижнего края кадра (в мировых пикселях). К точке схода
  // у горизонта линия сужается, но не исчезает: там остаётся GRID_TAPER_MIN
  // от её толщины.
  const GRID_LINE_WIDTH = 1.5;
  // Доля толщины линии, которая остаётся у горизонта: 0 — сужение до нуля
  // (линия сходит в точку схода), 1 — без сужения. Слишком малые значения
  // прячут сетку у горизонта, поэтому берём умеренные.
  const GRID_TAPER_MIN = 0.6;
  // Свечение под линиями: широкий бледный клин, который рисуется вторым
  // проходом по той же траектории. Дёшево (два fill по одному пути) и
  // даёт неоновый вид без дорогого shadowBlur.
  const GRID_GLOW_WIDTH = 4.5;
  const GRID_GLOW_ALPHA = 0.22;
  const COLOR_BALL_FILL = '#ff3b3b';
  const COLOR_BALL_STROKE = '#cc0000';
  // SVG-шарик: путь к файлу с вектором. Это кадр 0 — шар у земли.
  // Формат файла: квадрат BALL_FRAME_CELL (272) × BALL_FRAME_CELL, круг шара
  // радиусом 136 в центре. Так его рисует «Экспорт шара (272×272)» в
  // редакторе (src/svgeditor). Если файл не квадратный, шар вписывается
  // в квадрат по пропорциям и не растягивается.
  const BALL_SVG_URL = 'src/models/ball.svg';
  // Кадры шарика. Шар отражает окружение: чем выше он над землёй, тем ниже
  // уходит светлая «стальная» зона (купол, стальная полоса, блики), сверху
  // прорастает отражение чёрного неба, а корпус сжимается.
  // Спрайт — сетка квадратных клеток BALL_FRAME_CELL (272): BALL_FRAME_COLS
  // (5) колонок и столько рядов, сколько нужно. Кадр 0 лежит отдельным
  // файлом ball.svg, кадры 1..N — в спрайте. Спрайта может не быть — тогда
  // шар рисуется одним кадром на любой высоте.
  // Собрать спрайт: «Экспорт кадров (спрайт)» в редакторе.
  const BALL_FRAMES_SVG_URL = 'src/models/ball_frames.svg';
  // Сколько кадров у шара, когда спрайта нет (запасное значение).
  // Со спрайтом число кадров считается по его клеткам.
  const BALL_FRAME_COUNT = 11;
  const BALL_FRAME_CELL = 272;
  const BALL_FRAME_COLS = 5;
  // Струя воздуха за шариком («back burn»). Спрайт из редактора: клетка
  // BACK_BURN_FRAME_CELL (272) × BACK_BURN_FRAME_CELL, BACK_BURN_FRAME_COLS
  // (4) колонок. В клетке нарисован шар (нижняя полусфера) и струя над ним:
  // шар совмещается с шариком игры и полностью прячется под ним, а струя
  // торчит сзади. Угол поворота — как у красного хвоста: струя смотрит
  // туда, откуда шар пришёл.
  const BACK_BURN_SVG_URL = 'src/models/back_burn.svg';
  const BACK_BURN_FRAME_CELL = 272;
  const BACK_BURN_FRAME_COLS = 4;
  // Как часто меняется кадр струи (кадров в секунду).
  const BACK_BURN_FRAME_FPS = 14;
  // Прозрачность струи целиком. Своя прозрачность у каждой фигуры уже
  // записана в спрайте (30–46 %, по кадрам чередуется), поэтому тут
  // общий множитель. Он меньше единицы: пламя за шариком — воздух, а не
  // огонь, и оно не должно перекрывать хвост.
  const BACK_BURN_ALPHA = 0.7;
  // Струя — только на быстром падении: шар летит вниз и уже набрал
  // скорость (в пикселях за шаг). Это пятая часть максимальной
  // скорости падения (MAX_FALL_SPEED = 40): струя появляется, когда
  // шар пролетел около 90 px вниз, и пропадает у земли.
  const BACK_BURN_MIN_FALL_SPEED = 8;
  // Маленькая фигура струи — отдельный спрайт: она появляется быстрее
  // большой, поэтому у неё свой кадр и своя сила.
  const BACK_BURN_SMALL_SVG_URL = 'src/models/back_burn_small.svg';
  // Как часто меняется кадр маленькой фигуры: вдвое чаще большой.
  const BACK_BURN_SMALL_FRAME_FPS = 28;
  // Прозрачность маленькой фигуры целиком (общий множитель) — как у большой:
  // пламя за шариком дышит, а не горит.
  const BACK_BURN_SMALL_ALPHA = 0.7;
  // Порог появления маленькой фигуры: она выходит на падении заметно
  // раньше большой (у большой — BACK_BURN_MIN_FALL_SPEED = 8).
  const BACK_BURN_SMALL_MIN_FALL_SPEED = 4;
  // Скорость падения, при которой маленькая фигура выходит на полную
  // силу: она появляется раньше большой.
  const BACK_BURN_SMALL_FULL_FALL_SPEED = 10;
  // Скорость падения, при которой струя выходит на полную силу: между
  // порогом и этой скоростью она нарастает плавно, без щелчка.
  const BACK_BURN_FULL_FALL_SPEED = 16;
  // За сколько мировых пикселей до земли струя гаснет: у земли она
  // исчезает плавно, а не рывком.
  const BACK_BURN_GROUND_FADE_PX = 140;
  // Геометрия шара внутри клетки спрайта (в клетках спрайта): центр и
  // радиус. По этим числам шар в спрайте совмещается с шариком игры.
  const BACK_BURN_BALL_CX = 135;
  const BACK_BURN_BALL_CY = 182;
  const BACK_BURN_BALL_R = 90;
  const COLOR_MINI_BALL_FILL = '#ff9f1c';
  const COLOR_MINI_BALL_STROKE = '#cc6a00';
  // --- Хвост шарика: лента-плазма ---
  // Хвост — не ровная «колбаса», а лента: ширина плавно сужается от
  // шарика к концу следа, поэтому след читается как хвост кометы.
  // Затухание плавное: у каждого отрезка ленты свой кэшированный
  // градиент (см. render.js), а на стыке отрезков цвет совпадает.
  // Цветов на один больше, чем отрезков: это ступени затухания.
  // **Оба конца ленты прозрачные:** и у шарика (лента растворяется в шаре,
  // а не кончается обрезом), и на конце следа (хвост гаснет в ноль).
  // Палитра — под цвета шара и мира: сине-фиолетовый хвост, пурпур,
  // розовый и белый у самой яркой ступени.
  // Порядок ступеней: индекс 0 — конец следа (хвост), индекс 8 — шарик.
  // Прозрачность ступеней задаёт профиль ленты: у шарика лента гаснет
  // **долго** — переход от прозрачного к непрозрачному занимает пять
  // отрезков из восьми (раньше был один), поэтому лента вытекает из
  // шара постепенно, а не обрушивается в него обрезом. Пик яркости —
  // на третьем отрезке от хвоста. **Вся лента втрое прозрачнее**
  // (пик 0.45 → 0.15): след читается как призрачный плазменный шлейф.
  const TRAIL_SEGMENTS = 8;
  const TRAIL_SEGMENT_COLORS = [
    'rgba(64, 52, 255, 0)',
    'rgba(74, 54, 255, 0.01)',
    'rgba(88, 58, 255, 0.04)',
    'rgba(106, 62, 255, 0.15)',
    'rgba(128, 68, 253, 0.13)',
    'rgba(156, 76, 251, 0.10)',
    'rgba(188, 86, 248, 0.05)',
    'rgba(222, 104, 246, 0.02)',
    'rgba(255, 196, 246, 0)',
  ];
  // Тонкое ядро хвоста — **своя палитра прозрачности**: цвета те же, но
  // прозрачность у шарика гаснет **раньше**. У широкого шлейфа переход от
  // прозрачного к непрозрачному занимает пять отрезков из восьми, и тонкая
  // нить внутри шлейфа терялась в этой длинной растушёвке. Здесь плато идёт
  // до шестой ступени, и нить выходит из шара заметно ближе — растушёвка у
  // шарика занимает **два отрезка вместо трёх-четырёх**, а конец нити у
  // шарика всё равно прозрачный (лента растворяется в шаре, а не кончается
  // обрезом).
  const TRAIL_CORE_COLORS = [
    'rgba(64, 52, 255, 0)',
    'rgba(74, 54, 255, 0.01)',
    'rgba(88, 58, 255, 0.04)',
    'rgba(106, 62, 255, 0.15)',
    'rgba(128, 68, 253, 0.15)',
    'rgba(156, 76, 251, 0.15)',
    'rgba(188, 86, 248, 0.14)',
    'rgba(222, 104, 246, 0.06)',
    'rgba(255, 196, 246, 0)',
  ];
  // Средняя полоса хвоста — **третья и самая широкая**: она лежит
  // **снаружи шлейфа** (рисуется под ним), поэтому хвост читается тремя
  // полосами: ореол (0.48), шлейф (0.72) и тонкое ядро (0.24).
  // Ступени затухания — те же, что у шлейфа и ядра (девять ступеней, от
  // конца следа к шарику), но сама полоса **ярче шлейфа** (пик 0.33 против
  // 0.15): ореол должен быть виден, а не тонуть в шлейфе. **Пик яркости —
  // у начала ореола** (восьмая ступень), там же, где ореол самый широкий:
  // широкая «головка» плазмы сидит за концом заднего спрайта, а к хвосту
  // полоса гаснет длинным мягким переходом. Цвет ореола — **сине-фиолетовый**,
  // как у шлейфа: синий у хвоста, пурпур к шарику и розовый на пике.
  const TRAIL_MID_COLORS = [
    'rgba(64, 52, 255, 0)',
    'rgba(74, 54, 255, 0.03)',
    'rgba(88, 58, 255, 0.09)',
    'rgba(106, 62, 255, 0.15)',
    'rgba(128, 68, 253, 0.21)',
    'rgba(156, 76, 251, 0.27)',
    'rgba(188, 86, 248, 0.30)',
    'rgba(222, 104, 246, 0.33)',
    'rgba(255, 196, 246, 0)',
  ];
  // --- Перекраска хвоста в жёлтый при падении ---
  // Когда шар начинает падать, **весь хвост** (широкий шлейф, ореол и тонкое
  // ядро) постепенно меняет палитру с сине-фиолетовой на жёлтую:
  // будто плазма в шара раскаляется. Палитры ниже — те же девять ступеней
  // (индекс 0 — конец следа, индекс 8 — шар), но **плотнее** базовых:
  // жёлтый хвост должен читаться, а не тонуть в темноте. Прозрачности у жёлтых
  // палитр заметно выше, чем у сине-фиолетовых (пик шлейфа 0.50 против
  // 0.15, пик ядра 0.57 против 0.15, пик ореола 0.56 против 0.33): меняется
  // не только цвет, но и плотность следа.
  // **Цвет по всей ленте — насыщенное золото, без бледно-кремовых ступеней.**
  // Полупрозрачное бледное золото на тёмном небе читается как серо-оливковая
  // пелена (а не как огонь), и такая пелена закрывала собой весь след: ступени
  // у шара (5–8) были бледными и полупрозрачными, поэтому жёлтая лента у
  // шара выглядела серой. Теперь и последняя ступень (прозрачность 0) —
  // насыщенное золото: интерполяция между ступенями не выбеливает
  // цвет, и след остаётся золотым до самого шара.
  // Прозрачность, наоборот, поднята к шару: хвост раскаляется ярче у шара и
  // гаснет к концу следа (плюс последняя ступень — прозрачная, чтобы лента
  // растворялась в шаре, как и в базовой палитре). При этом след **не должен
  // быть ярче самого шара**: слишком плотное золото (пик 0.82 и выше) читалось
  // как неоновая лента через весь экран, поэтому плотность снижена — хвост
  // светится, но остаётся полупрозрачной вуалью, а не сплошной полосой.
  // **Цвет — тёплое золото, а не светлое:** верхние ступени приглушены по
  // зелёно-синей части (255, 174, 58 вместо 255, 182, 66), поэтому след
  // читается как раскалённый металл, а не как блик.
  const TRAIL_FALL_COLORS = [
    'rgba(255, 96, 0, 0)',
    'rgba(255, 108, 4, 0.09)',
    'rgba(255, 122, 12, 0.20)',
    'rgba(255, 138, 22, 0.31)',
    'rgba(255, 152, 32, 0.40)',
    'rgba(255, 164, 44, 0.48)',
    'rgba(255, 174, 58, 0.50)',
    'rgba(255, 184, 72, 0.45)',
    'rgba(255, 192, 84, 0)',
  ];
  // Ядро хвоста в жёлтом: та же линия цвета, своя прозрачность — нить ярче
  // шлейфа и выходит из шара заметно ближе.
  const TRAIL_FALL_CORE_COLORS = [
    'rgba(255, 96, 0, 0)',
    'rgba(255, 108, 4, 0.12)',
    'rgba(255, 124, 12, 0.26)',
    'rgba(255, 142, 22, 0.39)',
    'rgba(255, 156, 32, 0.50)',
    'rgba(255, 168, 44, 0.57)',
    'rgba(255, 178, 58, 0.55)',
    'rgba(255, 188, 72, 0.48)',
    'rgba(255, 196, 86, 0)',
  ];
  // Ореол в жёлтом: те же ступени, что у базовой палитры ореола, но
  // плотнее — ореол рисуется поверх шлейфа и своей широкой полосой перекрывает
  // его. Плотность повышена, но не до единицы (пик 0.56): при базовой (0.33)
  // ореол превращал жёлтый след в тусклую пелену, а при почти непрозрачной —
  // в сплошную яркую ленту. Теперь он мягко подсвечивает шлейф, а цвет —
  // насыщенное золото по всей длине.
  const TRAIL_FALL_MID_COLORS = [
    'rgba(255, 96, 0, 0)',
    'rgba(255, 110, 4, 0.15)',
    'rgba(255, 124, 12, 0.26)',
    'rgba(255, 138, 22, 0.36)',
    'rgba(255, 150, 30, 0.43)',
    'rgba(255, 162, 42, 0.50)',
    'rgba(255, 172, 54, 0.56)',
    'rgba(255, 182, 68, 0.53)',
    'rgba(255, 190, 80, 0)',
  ];
  // Длительность перекраски хвоста: за это время хвост полностью переходит
  // на жёлтую палитру (и так же возвращается к сине-фиолетовой, когда шар
  // снова летит вверх). Переход **медленный**: за 240 мс цвет менялся рывком —
  // шар будто переключали; 600 мс всё ещё читалось как быстрый переключатель.
  // 800 мс — плавная переливка: золото успевает нарастать по всему следу.
  const TRAIL_FALL_TRANSITION_MS = 800;
  // Половина ширины ленты у шарика — доля радиуса шарика.
  const TRAIL_WIDTH_RATIO = 0.72;
  // Тонкое ядро: тот же след, но втрое уже — нить внутри широкого
  // призрачного шлейфа. Доля радиуса шарика (TRAIL_WIDTH_RATIO / 3).
  const TRAIL_CORE_WIDTH_RATIO = 0.24;
  // Средняя полоса (ореол) — **между** двумя частями основного шлейфа: шире
  // тонкого ядра (0.24), но уже широкого шлейфа (0.72). Поэтому ореол — мягкий
  // ореол вокруг следа, а не «жирная колбаса» (прежние 3.84 — вчетверо
  // шире шейфа — читались именно так).
  // Это доля радиуса шарика в **самом широком месте** ореола (у вершины).
  const TRAIL_MID_WIDTH_RATIO = 0.64;
  // Бока ореола остаются узкими: прежняя ширина (0.48). Полоса шире боков
  // только у самой вершины — коротким «горбом» радиусом TRAIL_MID_HEAD_RADIUS.
  const TRAIL_MID_FLANK_RATIO = 0.48;
  // Радиус «головки» — половина ширины широкого горба у вершины, в радиусах
  // шара: в этом радиусе вокруг вершины ореол ещё шире боков.
  const TRAIL_MID_HEAD_RADIUS = 0.8;
  // Длина ореола — доля длины следа: ореол занимает **ближнюю половину**
  // следа (а не весь след, как раньше).
  const TRAIL_MID_LENGTH_RATIO = 0.5;
  // Затухание ореола после спрайтов струи: доля силы, которая остаётся
  // через секунду после исчезновения спрайтов (0.03 — ореол гаснет за
  // примерно секунду, а не пропадает разом).
  const TRAIL_HALO_FADE = 0.03;
  // Порог по силе струи, ниже которого ореол не включается: ореол появляется
  // **позже по времени падения**, когда струя разгорелась. Сила ореола
  // считается от превышения порога: 0 на пороге, 1 при полной струе.
  const TRAIL_HALO_MIN_STRENGTH = 0.45;
  // Разгон ореола: ореол появляется сразу, но с половинной прозрачностью
  // (TRAIL_HALO_START_FACTOR), а за TRAIL_HALO_DELAY_MS набирает текущую.
  const TRAIL_HALO_DELAY_MS = 50;
  // Стартовая доля прозрачности ореола при появлении: 1/2 от текущей.
  const TRAIL_HALO_START_FACTOR = 0.5;
  // Где у ореола самая широкая точка — **абсолютное расстояние от центра
  // шара** (в радиусах шара), а не доля пути по следу: иначе на длинном
  // реальном следе вершина уезжала далеко от шара. Там же самый яркий
  // участок палитры, поэтому ореол — вытянутая линза: узко у хвоста,
  // широко **у шара**, снова узко.
  const TRAIL_MID_PEAK_DIST = 3.0;
  // Где у ореола **нижняя точка** (у шара) — расстояние от центра шара в
  // радиусах шара. Ореол не тянется от шара: он начинается чуть выше, так
  // что его нижний конец стоит ближе к самой широкой точке, а ореол
  // читается компактной «лупой» за шариком.
  const TRAIL_MID_NEAR_DIST = 1.5;
  // Прозрачность ореола — общий множитель для всей полосы: чем меньше,
  // тем бледнее ореол (пик палитры 0.22 × этот множитель). 1 — полная
  // яркость палитры (поднято с 0.6, чтобы ореол был заметнее).
  const TRAIL_MID_ALPHA = 1;
  // Вогнутость боков ореола: степень профиля (1 − t)^q, где t — доля
  // расстояния от вершины на своей стороне. **Меньше 1 — бока вогнутые:**
  // график лежит выше хорды, полоса держит ширину и схлопывается у самых
  // концов. Больше 1 — бока выпуклые, получается «яйцо» (было 1.6).
  const TRAIL_MID_CONCAVE_POWER = 0.6;
  // Насколько круто лента сужается к хвосту: больше — тоньше и длиннее.
  const TRAIL_TAPER_POWER = 1.2;
  // RGB-цвет ступени палитры ленты: 'rgba(64, 52, 255, 0)' → 'rgb(64, 52, 255)'.
  // Через неё цвета взрывов и струи берутся из той же палитры, что и хвост:
  // так они не расходятся при правке хвоста.
  function paletteRgbAt(index) {
    return paletteRgbOf(TRAIL_SEGMENT_COLORS, index);
  }
  // То же, но для произвольной палитры: нужна жёлтая палитра хвоста.
  function paletteRgbOf(palette, index) {
    const m = String((palette || [])[index] || '').match(
      /rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/);
    return m ? `rgb(${m[1]}, ${m[2]}, ${m[3]})` : '#ffffff';
  }
  // Палитра кругов ящика-бомбы — по размеру круга: большой белый,
  // средний фиолетовый (ступень 3), маленький розовый (ступень 8).
  const BLAST_COLORS = ['#ffffff', paletteRgbAt(3), paletteRgbAt(8)];
  // Палитра **колец** области взрыва: большое кольцо белое (как было),
  // среднее розовое (ступень 8 — цвет у шарика), маленькое фиолетовое
  // (ступень 3) — среднее и маленькое поменяны местами относительно
  // кругов бомбы.
  const BLAST_RING_COLORS = ['#ffffff', paletteRgbAt(8), paletteRgbAt(3)];
  // Тонировка струи воздуха за шариком — **как у хвоста**: конец струи
  // (дальше от шара) — сине-фиолетовый, у шара — розовый. Цвет ложится
  // поверх белого спрайта (см. tintSprite в render.js), поэтому своя
  // прозрачность каждого кадра спрайта сохраняется.
  const BACK_BURN_TINT_COLORS = [paletteRgbAt(0), paletteRgbAt(8)];
  // Тонировка струи **в жёлтом** — по жёлтой палитре хвоста: конец струи
  // (дальше от шара) — насыщенное золото, у шара — светлое золото. Спрайт
  // тонируется дважды: один раз базовой палитрой, второй — жёлтой, а на
  // кадре обе версии смешиваются кросс-фейдом (см. render.js).
  const BACK_BURN_FALL_TINT_COLORS = [
    paletteRgbOf(TRAIL_FALL_COLORS, 0),
    paletteRgbOf(TRAIL_FALL_COLORS, 6),
  ];
  // Плотность жёлтой струи: спрайт кладётся в картинку несколько раз
  // режимом 'lighter', поэтому белое пламя в жёлтой версии горит **плотнее
  // и ярче**. В базовой версии оно полупрозрачное (30–46 %), и на тёмном
  // небе даже чистый золотой цвет читался тусклым оранжевым. Значение —
  // плотность (число проходов, дробная часть даёт неполный проход):
  // 1 — как у базовой струи, 3.4 — пламя почти плотное. Здесь 1.8: пламя
  // остаётся полупрозрачным, как базовая струя, — хвост должен быть ярче
  // спрайта, а не наоборот.
  const BACK_BURN_FALL_DENSITY = 1.8;
  // Индикатор оставшихся прыжков — кольцевая шкала прямо на шарике.
  // Кольцо концентрично с шаром и целиком помещается на нём: внешний радиус
  // меньше радиуса шарика, поэтому шкала лежит на самом шаре. Размеры заданы
  // долями радиуса шарика: индикатор масштабируется вместе с ним.
  const JUMP_GAUGE_RADIUS_RATIO = 0.8;
  const JUMP_GAUGE_WIDTH_RATIO = 0.28;
  const JUMP_GAUGE_SECTOR_GAP_DEG = 12;
  // Секторы шкалы — лампочки: тёмная панель-ободок, «стекло» с закруглёнными
  // концами и горячее ядро (нить накала) внутри. Блик — маленькая светлая
  // точка у внешнего края стекла. Объём дают вложенные плоские слои:
  // ни градиентов, ни наложений.
  const JUMP_GAUGE_BEZEL_RATIO = 0.28;
  const JUMP_GAUGE_CORE_INSET_RATIO = 0.3;
  const JUMP_GAUGE_GLINT_RATIO = 0.12;
  const COLOR_JUMP_LAMP_BEZEL = '#171b22';
  // Стекло лампочки — **оранжевое**: по краям нити накала лампочка читается
  // как раскалённый металл, а не как белое пятно. Ядро (нить) — тёплый
  // белый: горячее ядро внутри оранжевого стекла.
  const COLOR_JUMP_LAMP_ON = '#ff9c1a';
  const COLOR_JUMP_LAMP_ON_CORE = '#fff2cf';
  const COLOR_JUMP_LAMP_OFF = '#39404a';
  const COLOR_JUMP_LAMP_OFF_CORE = '#4a515c';
  const COLOR_JUMP_LAMP_GLINT = '#ffffff';
  // Свечение включённых лампочек — жёлтый неоновый ореол вокруг «стекла».
  // Сделано несколькими плоскими обводками, а не градиентом и не
  // shadowBlur: дёшево на телефоне, а ступенчатый переход читается как
  // мягкий ореол. Ширины — долями толщины полосы (от широкой к узкой),
  // прозрачности — в том же порядке.
  const JUMP_GAUGE_GLOW_WIDTHS = [1.9, 1.25, 0.8];
  const JUMP_GAUGE_GLOW_ALPHAS = [0.07, 0.14, 0.22];
  // Ореол смещён наружу от «стекла»: внутренняя половина свечения всё равно
  // закрыта непрозрачной лампочкой, а наружная уходит за край шкалы.
  const JUMP_GAUGE_GLOW_OUTWARD = 0.5;
  // Лёгкое мерцание неона: амплитуда мала, счёт прыжков остаётся читаемым.
  const JUMP_GAUGE_GLOW_FLICKER = 0.08;
  const COLOR_JUMP_LAMP_GLOW = '#ffa42a';
  // Вспышка жёлтым после разрушения: блоки, что остались вокруг воронки,
  // и те, что выдержали удар (с прочностью), коротко подсвечиваются и гаснут.
  // Цвет — яркий чистый жёлтый: блок должен читаться как вспышка, а не как
  // лёгкая подсветка.
  const FLASH_YELLOW_COLOR = '#ffe600';
  const FLASH_YELLOW_ALPHA = 0.95;
  const FLASH_LIFE_MS = 260;
  const FLASH_MARGIN_CELLS = 1;
  const COLOR_INDICATOR = '#ffd34e';
  const COLOR_BONUS_BG = 'rgba(16, 20, 25, 0.85)';
  // Абилка «молния»: метки с молнией.
  const COLOR_ABILITY_MARK = '#ffd34e';
  const COLOR_ABILITY_MARK_STROKE = '#c79a12';
  const COLOR_ABILITY_MARK_BOLT = '#ffffff';
  // Молния между метками: яркая сердцевина и мягкое свечение вокруг неё.
  const COLOR_ABILITY_LIGHTNING = '#ffffff';
  const COLOR_ABILITY_LIGHTNING_GLOW = 'rgba(150, 225, 255, 0.5)';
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

  // --- Затемнение обычных блоков по глубине в стене ---
  // Глубина блока — это расстояние от него до ближайшей пустой клетки:
  // глубина 1 — блок на периметре стены (край), глубина 2 — следующий
  // слой, и так дальше до середины стены, где блоки лежат «в куче».
  // Край самый светлый, а глубина темнеет: так стена читается как объём,
  // а не как плоская заливка.
  // Градиент короткий: от края до самого тёмного оттенка — не больше
  // BLOCK_DEPTH_RAMP_MAX шагов. Шаг — это переход между двумя соседними
  // клетками, поэтому при значении 1 тёмный оттенок наступает уже во
  // второй клетке от края: переход занимает две клетки.
  const BLOCK_DEPTH_MAX_DARKEN = 0.25;
  const BLOCK_DEPTH_RAMP_MAX = 1;
  const BLOCK_DEPTH_MAX = 16;

  // Контраст затенения: край стены чуть светлее базового цвета, а
  // глубина — чуть темнее предельного затемнения. Разница небольшая,
  // но стена читается объёмнее: светлое и тёмное отстоят друг от друга.
  const BLOCK_DEPTH_CONTRAST = 0.06;

  // Цвета градиента стены:
  //   COLOR_DEPTH_LIGHT — светлая полоса: край стены, над которым пусто;
  //   COLOR_DEPTH_COVERED — та же полоса, но под крышей: над блоком в
  //     той же колонке есть кубики;
  //   COLOR_DEPTH_CORNER — угловой блок: край стены идёт по диагонали.
  const COLOR_DEPTH_LIGHT = '#d9dadc';
  const COLOR_DEPTH_COVERED = '#b5b9bf';
  const COLOR_DEPTH_CORNER = '#9da0a6';

  // Скругление углов юнитов из старого кэша render.js (мировые px при
  // базовой клетке). Новый render.js скругляет юниты как обычные блоки
  // стены — радиусом половины стороны единичного блока.
  const BLOCK_CORNER_RADIUS = 4;

  // Затемнение произвольного цвета: factor — доля от исходного цвета.
  // Factor больше единицы осветляет цвет (контраст градиента), меньше
  // нуля не опускается. Принимает hex (#rgb или #rrggbb), возвращает rgb().
  function shadeColor(color, factor) {
    const hex = String(color).trim();
    if (hex[0] !== '#') return hex;
    const raw = hex.slice(1);
    const num = raw.length === 3
      ? parseInt(raw[0] + raw[0] + raw[1] + raw[1] + raw[2] + raw[2], 16)
      : parseInt(raw, 16);
    if (!Number.isFinite(num)) return hex;
    const k = Math.max(0, Math.min(2, Number(factor) || 0));
    const r = Math.round(((num >> 16) & 255) * k);
    const g = Math.round(((num >> 8) & 255) * k);
    const b = Math.round((num & 255) * k);
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  }

  // Затенение клеток составных юнитов мягче, чем у обычных блоков:
  // юнит и так тёмный от размера, поэтому полное затемнение уводило бы
  // его в черноту. Доля от предельного затемнения — UNIT_DEPTH_DARKEN_RATIO.
  const UNIT_DEPTH_DARKEN_RATIO = 0.5;

  // Доля от базового цвета для клетки на заданной глубине: край — чуть
  // светлее базового цвета, глубина — темнее, но не темнее предельного
  // затемнения. ratio — доля от предельного затемнения: у обычных блоков
  // она полная, у юнитов — мягче.
  const depthFactor = (depth, ramp, ratio) => {
    const d = Math.max(1, Number(depth) || 1);
    const w = Math.max(
      1,
      Math.min(BLOCK_DEPTH_RAMP_MAX, Math.trunc(Number(ramp)) || BLOCK_DEPTH_RAMP_MAX)
    );
    const k = Math.max(0, Math.min(1, Number(ratio) || 0));
    const steps = Math.min(1, (d - 1) / w);
    return 1 + BLOCK_DEPTH_CONTRAST * (1 - steps)
      - (BLOCK_DEPTH_MAX_DARKEN * k + BLOCK_DEPTH_CONTRAST) * steps;
  };

  // Средний тон угловой клетки: она наполовину краевая, наполовину
  // глубокая, поэтому тон между ними.
  const cornerFactor = (ramp, ratio) => {
    const w = Math.max(
      1,
      Math.min(BLOCK_DEPTH_RAMP_MAX, Math.trunc(Number(ramp)) || BLOCK_DEPTH_RAMP_MAX)
    );
    const k = Math.max(0, Math.min(1, Number(ratio) || 0));
    return 1 + BLOCK_DEPTH_CONTRAST * 0.5
      - (BLOCK_DEPTH_MAX_DARKEN * k + BLOCK_DEPTH_CONTRAST) * 0.5;
  };

  // Затенение обычного блока и его угловой клетки.
  const blockDepthFactor = (depth, ramp) => depthFactor(depth, ramp, 1);
  const blockCornerFactor = (ramp) => cornerFactor(ramp, 1);

  // Затенение клетки юнита и его угловой клетки: вдвое мягче.
  const unitDepthFactor = (depth, ramp) => depthFactor(depth, ramp, UNIT_DEPTH_DARKEN_RATIO);
  const unitCornerFactor = (ramp) => cornerFactor(ramp, UNIT_DEPTH_DARKEN_RATIO);

  // Оттенок блока по числу шагов от края: чем дальше от края, тем темнее.
  function blockShade(steps, ramp) {
    const s = Math.max(0, Math.min(1, steps / ramp));
    const factor = 1 + BLOCK_DEPTH_CONTRAST * (1 - s)
      - (BLOCK_DEPTH_MAX_DARKEN + BLOCK_DEPTH_CONTRAST) * s;
    return shadeColor(COLOR_BLOCK, factor);
  }

  // Цвета обычных блоков по глубине: для каждой ширины градиента свой
  // ряд оттенков. Считаются один раз при загрузке.
  //
  // Светлая полоса (глубина 1) задана своим цветом, а не затемнением
  // базового: это настоящий цвет края стены.
  const BLOCK_DEPTH_COLORS = [];
  for (let ramp = 1; ramp <= BLOCK_DEPTH_RAMP_MAX; ramp++) {
    const row = [];
    for (let depth = 1; depth <= BLOCK_DEPTH_MAX; depth++) {
      row.push(depth === 1 ? COLOR_DEPTH_LIGHT : blockShade(depth - 1, ramp));
    }
    BLOCK_DEPTH_COLORS.push(row);
  }

  // Цвет обычного блока по глубине в стене и по ширине градиента.
  const blockDepthColor = (depth, ramp) => {
    const d = Math.max(
      1,
      Math.min(BLOCK_DEPTH_MAX, Math.trunc(Number(depth)) || 1)
    );
    const w = Math.max(
      1,
      Math.min(BLOCK_DEPTH_RAMP_MAX, Math.trunc(Number(ramp)) || BLOCK_DEPTH_RAMP_MAX)
    );
    return BLOCK_DEPTH_COLORS[w - 1][d - 1];
  };

  // Цвет углового блока: свой цвет диагонального края стены.
  const blockCornerColor = () => COLOR_DEPTH_CORNER;

  // --- Цвет стены: синяя гамма по близости к краю + прозрачность ---
  // Стена синяя (база — #00baff). Оттенок клетки задаётся тем, насколько она
  // близка к краю кладки: открытый край, полоса под крышей, угловой блок,
  // а вся толща стены — базовым цветом.
  const WALL_BASE_COLOR = '#00baff';
  // Доля от базового цвета у самого тёмного блока стены: множитель цвета,
  // а не отдельный оттенок — поэтому вся «лестница» стены одного тона.
  const WALL_DARKEST_FACTOR = 0.42;

  // Доля от базового цвета для блока: above — сколько блоков над ним в
  // той же колонке, max — максимум по всей стене. Нормировка по максимуму
  // даёт лестницу на всю высоту стены: верхний блок всегда базового цвета,
  // а самый глубокий — всегда самый тёмный.
  const wallShadeFactor = (above, max) => {
    if (!(max > 0)) return 1;
    const t = Math.max(0, Math.min(1, (Number(above) || 0) / max));
    return 1 - (1 - WALL_DARKEST_FACTOR) * t;
  };

  // Оттенки стены по близости к краю — четыре ступени одного синего тона
  // (от #00baff), от светлого к тёмному:
  //   WALL_EDGE_COLOR      — открытый край: сверху пусто (самый светлый);
  //   WALL_COVERED_COLOR   — полоса под крышей: сверху есть кубики;
  //   WALL_CORNER_COLOR    — угловой блок: сходятся три блока;
  //   WALL_BASE_COLOR      — вся толща стены.
  const WALL_EDGE_COLOR = '#a3e7ff';
  const WALL_COVERED_COLOR = '#66d6ff';
  const WALL_CORNER_COLOR = '#33c9ff';
  // Тон самых верхних блоков стены (над ними в той же колонке пусто): это
  // полоска поверх стены и открытые блоки под ней — верх стены получает
  // свой цвет, а не тон открытого края.
  const WALL_TOP_COLOR = '#be5af3';
  // Прежние цвета верха стены: оставлены для старого render.js из кэша —
  // новая отрисовка верхних блоков берёт WALL_TOP_HIGHLIGHT_COLOR.
  const WALL_TOP_HALF_COLOR = '#ff8223';
  const WALL_TOP_EDGE_COLOR = '#ff958d';
  // Верхний ряд стены: светлый голубой чуть темнее бокового края
  // (WALL_EDGE_COLOR), чтобы верх стены читался мягче боковых граней.
  const WALL_TOP_ROW_COLOR = '#8ad9ff';
  // Верхняя половина самой верхней клетки каждой колонки стены: яркая
  // коралловая подсветка — тёплый кант света на верху стены.
  const WALL_TOP_HIGHLIGHT_COLOR = '#ffbfae';

  // Прозрачность стены: чем дальше клетка от ближайшей пустой, тем
  // прозрачнее она выглядит. У самого края (пустая клетка рядом) блок
  // непрозрачный, в толще кладки — почти прозрачный.
  // WALL_MIN_ALPHA — прозрачность блока в глубине, где пустой клетки
  // рядом нет (она и не меняется глубже). Толща стены не должна
  // растворяться совсем: самые глубокие блоки остаются заметными.
  const WALL_MIN_ALPHA = 0.8;
  // Сколько клеток вглубь кладки прозрачность падает от полной до
  // минимальной: на такой глубине и глубже она уже не меняется. Шаг
  // считается по клеткам: чётко сбоку или сверху — 1 клетка, наискосок —
  // 2 клетки.
  const WALL_ALPHA_FADE_CELLS = 3;
  // Насколько темнеют блоки в толще кладки: доля от своего тона. У края
  // стены (глубина 1) цвет не меняется, а чем дальше пустая клетка, тем
  // темнее блок — толща читается как тёмная глубина, а не как бледная
  // плёнка. Шаг тот же, что и у прозрачности.
  const WALL_DEEP_DARKEN = 0.2;
  // Глубокий тон толщи стены: почти чёрный тёмно-синий. Смешивается с
  // тоном клетки по глубине — у края кладки своя гамма, в толще этот цвет.
  const WALL_DEEP_COLOR = '#0a1428';

  // Прозрачность клетки по её глубине: depth — расстояние до ближайшей
  // пустой клетки (1 — пустая клетка рядом). Глубина 1 — непрозрачный
  // блок, дальше прозрачность падает линейно до минимальной.
  const wallAlpha = (depth) => {
    const d = Math.max(1, Number(depth) || 1);
    const t = (d - 1) / WALL_ALPHA_FADE_CELLS;
    if (t >= 1) return WALL_MIN_ALPHA;
    return 1 - (1 - WALL_MIN_ALPHA) * t;
  };

  // Рамка составного юнита: она отделяет юнит от обычных блоков стены —
  // те же цвета, но рамка и сетка клеток показывают, где он.
  const UNIT_WALL_EDGE = 'rgba(255, 255, 255, 0.45)';

  // Сетка клеток внутри юнита: по ней видно, из чего он собран. На
  // синей стене светлая сетка читается лучше серой.
  const UNIT_WALL_GRID = 'rgba(255, 255, 255, 0.16)';

  // --- Урон по прочным блокам ---
  // Обычный удар снимает одну прочность: блок с прочностью N ломается
  // с N-го попадания.
  const DAMAGE_CRATER = 1;
  const DAMAGE_DRILL = 1;
  const DAMAGE_INFECTION = 1;
  // Бомбы и «последний удар» ломают прочные блоки сразу.
  const DAMAGE_INSTANT = Infinity;

  // --- Юниты стены: квадратные блоки 1×1…6×6 с числом жизней ---
  // Юнит — это квадрат из клеток: 1×1, 2×2, 3×3, 4×4, 5×5 или 6×6.
  // Жизни юнита равны числу его единичных клеток: 2×2 — четыре жизни,
  // 3×3 — девять, 4×4 — шестнадцать, 5×5 — двадцать пять, 6×6 — тридцать
  // шесть. Каждый удар снимает столько жизней, сколько единичных клеток
  // он накрыл: обычный удар накрывает одну клетку, сильный — сразу
  // несколько. Когда жизни кончились, юнит распадается на части:
  // чётный размер — на четыре равные части вдвое меньше, нечётный — на один
  // крупный кусок (size−1)×(size−1) и одиночные блоки.
  //   1×1 — одна жизнь: рассыпается в ничто;
  //   2×2 — четыре жизни: распадается на четыре 1×1;
  //   3×3 — девять жизней: распадается на 2×2 и пять 1×1;
  //   4×4 — шестнадцать жизней: распадается на четыре 2×2;
  //   5×5 — двадцать пять жизней: распадается на 4×4 и девять 1×1;
  //   6×6 — тридцать шесть жизней: распадается на четыре 3×3.
  // Сумма жизней детей всегда равна жизни родителя: разбитый юнит не
  // становится проще — он просто распадается на мелкие куски.
  const UNIT_TIERS = [
    {
      size: 1,
      lives: 1,
      fill: '#c3c7cc',
      edge: '#a8adb4',
      grid: 'rgba(255, 255, 255, 0.07)',
      name: 'одиночный',
    },
    {
      size: 2,
      lives: 4,
      fill: '#7f878f',
      edge: '#727a82',
      grid: 'rgba(255, 255, 255, 0.07)',
      name: 'двойной',
    },
    {
      size: 3,
      lives: 9,
      fill: '#788087',
      edge: '#6b737a',
      grid: 'rgba(255, 255, 255, 0.07)',
      name: 'тройной',
    },
    {
      size: 4,
      lives: 16,
      fill: '#6c747a',
      edge: '#5f676d',
      grid: 'rgba(255, 255, 255, 0.07)',
      name: 'четверной',
    },
    {
      size: 5,
      lives: 25,
      fill: '#61686f',
      edge: '#545b62',
      grid: 'rgba(255, 255, 255, 0.07)',
      name: 'пятерной',
    },
    {
      size: 6,
      lives: 36,
      fill: '#5e656c',
      edge: '#51585f',
      grid: 'rgba(255, 255, 255, 0.07)',
      name: 'шестерной',
    },
  ];
  const UNIT_BY_SIZE = new Map(UNIT_TIERS.map((tier) => [tier.size, tier]));

  // --- Уровни: с какого уровня размер встречается на стене ---
  // unlockLevel — уровень, с которого размер встречается на стене;
  // countStep — через сколько уровней добавляется ещё один ареал;
  // countMax — сколько ареалов такого размера бывает в итоге.
  const UNIT_TIER_LEVELS = [
    { size: 2, unlockLevel: 2, countStep: 2, countMax: 16 },
    { size: 3, unlockLevel: 8, countStep: 3, countMax: 12 },
    { size: 4, unlockLevel: 16, countStep: 3, countMax: 5 },
    { size: 5, unlockLevel: 24, countStep: 4, countMax: 4 },
    { size: 6, unlockLevel: 30, countStep: 5, countMax: 3 },
  ];

  // --- Оболочка ареала ---
  // Вокруг ядра стоят юниты меньшего размера: слои идут наружу по
  // уменьшению, и чем крупнее ядро, тем больше слоёв. Оболочка прижимается
  // к ядру вплотную: между ядром и блоками оболочки не остаётся мелких
  // затычек.
  //
  // Каждый вариант — цепочка слоёв от ядра наружу: первый слой примыкает
  // к ядру, следующий стоит снаружи от него. Варианты выпадают случайно,
  // поэтому кластеры одного размера не выглядят одинаково, а вес задаёт,
  // как часто выпадает вариант.
  //
  //   4 4 | 9 9 9 | 2 5 | 9 9 9 | 4 4   — ядро 5×5, слои 3×3 и 2×2
  //   4 4 | 9 9 9 | 2 5 | 9 9 9 | 4 4
  //   . . | . . . | 2 5 | . . . | . .
  //
  // Пустой список слоёв — ядро стоит без оболочки: у ядра 2×2 оболочки
  // нет вовсе (мелочь живёт поодиночке), у ядра 3×3 она бывает, но не
  // всегда — иначе стена из «4-9-4» читалась бы одинаково.
  const UNIT_SHELL_LAYERS = {
    2: [{ layers: [], weight: 1 }],
    3: [{ layers: [2], weight: 1 }, { layers: [], weight: 2 }],
    4: [{ layers: [3, 2], weight: 2 }, { layers: [3], weight: 1 }],
    5: [{ layers: [3, 2], weight: 2 }, { layers: [3], weight: 1 }],
    6: [{ layers: [4, 3, 2], weight: 1 }, { layers: [3, 2], weight: 2 }, { layers: [3], weight: 1 }],
  };

  // --- Бюджет сложности ---
  // Уровень задаёт, сколько клеток стены отдано под усиленные блоки.
  // Бюджет растёт плавно: на первых уровнях усиленного почти нет, на
  // последнем под него отдаётся меньше седьмой части стены — крупных
  // блоков на стене не должно быть слишком много.
  const UNIT_BUDGET_START = 4;
  const UNIT_BUDGET_RATIO = 0.14;
  const UNIT_BUDGET_POWER = 1.5;

  // Доля бюджета, зарезервированная под мелкие ареалы (размер не больше
  // UNIT_BUDGET_SMALL_MAX). Без резерва появление нового крупного
  // размера вытесняло бы мелкие ареалы со стены целиком — а мелочь
  // на стене нужна: она отличает ареал от обычной стены.
  const UNIT_BUDGET_SMALL_SHARE = 0.5;
  const UNIT_BUDGET_SMALL_MAX = 3;

  // Сколько клеток вокруг старта шарика должно остаться без ареалов:
  // шарик не должен появляться прямо на сильном юните.
  const UNIT_AREA_START_MARGIN = 3;

  // Зазор между кластерами в клетках: соседние кластеры не должны
  // смыкаться в один ком, каждый остаётся отдельным цельным блоком.
  const UNIT_AREA_GAP = 1;

  // Сколько миллисекунд юнит мигает после удара.
  const UNIT_FLASH_MS = 140;

  // Цвет вспышки после удара.
  const UNIT_FLASH_COLOR = 'rgba(255, 255, 255, 0.35)';

  // Импульс от удара: юнит сдвигается вниз на UNIT_HIT_SHIFT_GAPS
  // промежутков (UNIT_GAP_PX), блоки прямо под ним — на BLOCK_HIT_SHIFT_GAPS,
  // затем оба возвращаются. Высота юнита не меняется, а счётчик жизней
  // обновляется только после возврата. UNIT_HIT_SHIFT_RATIO оставлен для
  // старого render.js из кэша (смешанный кэш).
  const UNIT_HIT_SHIFT_RATIO = 0.45;
  const UNIT_HIT_SHIFT_GAPS = 2;
  const BLOCK_HIT_SHIFT_GAPS = 1;
  const UNIT_HIT_ANIM_MS = 340;

  // Зазор между юнитами в мировых пикселях: как в основной игре, блок
  // занимает 15/17 клетки, зазор — 2/17. Один и тот же для всех размеров:
  // иначе мелкие блоки слипались бы в одну полосу, а крупные висели бы
  // на воздухе.
  const UNIT_GAP_PX = 2;

  // Толщина рамки юнита. Тоже одна для всех размеров: обводка мелких
  // блоков не должна быть жирнее обводки крупных.
  const UNIT_EDGE_WIDTH = 0.6;

  // Число жизней: цвет и стиль у всех размеров одинаковые — белые
  // цифры с тёмным контуром, чтобы читаться на любой заливке.
  const UNIT_TEXT_COLOR = '#ffffff';
  const UNIT_TEXT_HALO = 'rgba(0, 0, 0, 0.75)';
  // Шрифт цифры: сначала системный шрифт телефона (Roboto), потом
  // десктопный — цифры выглядят одинаково приятно везде.
  const UNIT_TEXT_FONT = 'Roboto, "Segoe UI", Arial, sans-serif';
  // Размер шрифта числа жизней: считается от стороны юнита.
  const UNIT_TEXT_RATIO = 0.78;
  const UNIT_TEXT_MIN_PX = 13;
  const UNIT_TEXT_MAX_PX = 112;
  // Доля ширины юнита, которую может занять число: двузначное («16», «25»,
  // «36») не должно вылезать за края блока.
  const UNIT_TEXT_MAX_WIDTH_RATIO = 0.9;
  // Толщина контура цифры: фиксированная, одинаковая для всех размеров.
  const UNIT_TEXT_HALO_WIDTH = 2;
  // Перелив цифры: сверху чисто белый, снизу чуть темнее — цифра выглядит
  // объёмной, а не наклейкой.
  const UNIT_TEXT_GRADIENT = [UNIT_TEXT_COLOR, '#dfe3e7'];

  // --- Охотник: очки за одинокие блоки ---
  // Одинокая группа — маленький кусочек стены, оторванный от остальной
  // стены. Группа подходит, если:
  //   — в ней не больше LONELY_MAX_BLOCKS блоков;
  //   — она занимает по ширине не больше LONELY_MAX_WIDTH клеток;
  //   — под ней пусто до самого низа поля (блок висит над пустотой);
  //   — вокруг неё пусто в радиусе LONELY_CLEARANCE_CELLS.
  const LONELY_MAX_BLOCKS = 4;
  const LONELY_MAX_WIDTH = 2;
  // Радиус пустоты вокруг группы: ни один чужой блок не должен быть ближе
  // этого числа клеток (по Чебышёву). Отрыв от стены должен быть заметным,
  // поэтому радиус большой — шесть клеток.
  const LONELY_CLEARANCE_CELLS = 6;

  // Очки за обычный сбитый блок.
  const SCORE_BLOCK = 1;
  // Базовый множитель за одинокий блок: он заметно больше обычного.
  const SCORE_LONELY_MULT = 10;
  // Пороги высоты падения (в клетках): каждый пройденный порог добавляет
  // к множителю SCORE_LONELY_STEP. Падение с большой высоты дороже, чем
  // сбить блок под ногами, — поэтому чем выше падение, тем жирнее награда.
  const SCORE_FALL_TIERS = [5, 12, 20];
  const SCORE_LONELY_STEP = 10;
  const SCORE_LONELY_MAX_MULT = 40;

  // Высота падения по скорости: шарик падает свободно, поэтому длина
  // спуска восстанавливается по вертикальной скорости.
  const fallHeightPx = (speed) => (speed * speed) / (2 * GRAVITY);

  // Золото одинокого блока: кайма вокруг блока и надпись за его убийство.
  const COLOR_LONELY_EDGE = '#ffc94d';
  const COLOR_SCORE_LABEL = '#ffd34e';
  const COLOR_SCORE_LABEL_SHADOW = 'rgba(0, 0, 0, 0.85)';
  // Толщина каймы одинокого блока.
  const LONELY_EDGE_WIDTH = 1.5;
  // Надпись живёт LABEL_LIFE_MS и поднимается на LABEL_RISE_PX.
  const LABEL_LIFE_MS = 900;
  const LABEL_RISE_PX = 40;
  const LABEL_FONT_SIZE = 16;

  // --- Противники ---
  // Каждый противник занимает квадрат ENEMY_SIZE_CELLS × ENEMY_SIZE_CELLS
  // клеток: корень и стебли растения, мина и затемнитель.
  const ENEMY_SIZE_CELLS = 2;
  // Сколько противников каждого типа появляется на карте: по одному на
  // каждые ENEMY_CELLS_PER_ENEMY колонок, в пределах MIN..MAX.
  const ENEMY_CELLS_PER_ENEMY = 70;
  const ENEMY_COUNT_MIN = 1;
  const ENEMY_COUNT_MAX = 3;
  // Растение: первый стебель появляется через ENEMY_PLANT_GROW_MS,
  // следующие — с тем же шагом. Потолок роста — максимальная высота стены
  // на последнем уровне (с верхней полоской), в рядах: растение может
  // уходить сегментами выше текущей стены, но не выше стены LEVEL_MAX.
  const ENEMY_PLANT_GROW_MS = 1200;
  const ENEMY_PLANT_MAX_ROWS = fieldRowsForLevel(LEVEL_MAX) + 1;
  // Мина летит снизу вверх ENEMY_MINE_FLIGHT_MS и после посадки
  // отбрасывает шарик в случайную сторону.
  const ENEMY_MINE_FLIGHT_MS = 900;
  const ENEMY_MINE_THROW_VX_MIN = 10;
  const ENEMY_MINE_THROW_VX_MAX = 15;
  const ENEMY_MINE_THROW_VY_MIN = 9;
  const ENEMY_MINE_THROW_VY_MAX = 13;
  // Зоны противников над стеной (ряды выше верхнего края стены):
  // мины садятся выше стены, затемнители — ещё выше мин.
  // ENEMY_MINE_ZONE_ROWS — число рядов-позиций зоны мин;
  // ENEMY_DARKENER_GAP_ROWS — пустые ряды между минами и затемнителями;
  // ENEMY_DARKENER_ZONE_ROWS — число рядов-позиций зоны затемнителей.
  const ENEMY_MINE_ZONE_ROWS = 3;
  const ENEMY_DARKENER_GAP_ROWS = 5;
  const ENEMY_DARKENER_ZONE_ROWS = 3;
  // Тень затемнителя — конус вниз от его нижней грани. Полуширина растёт
  // на ENEMY_SHADOW_SPREAD пикселя на каждый пиксель высоты (в базовом
  // масштабе). Конус зависит от положения шарика: наклоняется к нему по
  // горизонтали (ENEMY_SHADOW_LEAN, предел ENEMY_SHADOW_LEAN_MAX от
  // полуширины у земли) и расширяется с высотой шарика над затемнителем
  // (ENEMY_SHADOW_RISE_CELLS — высота полного расширения;
  // ENEMY_SHADOW_MIN_SCALE..ENEMY_SHADOW_MAX_SCALE — множитель ширины).
  // Сам конус не чёрный: он лишь слегка затемняет фон
  // (ENEMY_SHADOW_TINT_MIN_ALPHA..ENEMY_SHADOW_TINT_MAX_ALPHA), а всё,
  // что в него попало, не рисуется (становится невидимым).
  const ENEMY_SHADOW_SPREAD = 0.45;
  const ENEMY_SHADOW_COLOR = '#030207';
  const ENEMY_SHADOW_LEAN = 0.75;
  const ENEMY_SHADOW_LEAN_MAX = 0.9;
  const ENEMY_SHADOW_RISE_CELLS = 10;
  const ENEMY_SHADOW_MIN_SCALE = 0.55;
  const ENEMY_SHADOW_MAX_SCALE = 1.3;
  const ENEMY_SHADOW_TINT_MIN_ALPHA = 0.12;
  const ENEMY_SHADOW_TINT_MAX_ALPHA = 0.24;
  // Цвета противников.
  const ENEMY_COLOR_PLANT_ROOT = '#5a3b22';
  const ENEMY_COLOR_PLANT_ROOT_EDGE = '#e0a35c';
  const ENEMY_COLOR_PLANT_STEM = '#2fbf63';
  const ENEMY_COLOR_PLANT_STEM_EDGE = '#b9ffcb';
  const ENEMY_COLOR_PLANT_DARK = '#145c35';
  const ENEMY_COLOR_MINE_BODY = '#252833';
  const ENEMY_COLOR_MINE_LIGHT = '#70778d';
  const ENEMY_COLOR_MINE_EDGE = '#ff5d5d';
  const ENEMY_COLOR_MINE_CORE = '#ffd166';
  const ENEMY_COLOR_DARKENER_BODY = '#1a1027';
  const ENEMY_COLOR_DARKENER_EDGE = '#b388ff';
  const ENEMY_COLOR_DARKENER_CORE = '#f1e5ff';

  Jumper.config = { FIXED_STEP_MS, MAX_STEPS_PER_FRAME, RENDER_DPR_MAX, RENDER_DPR_MIN, RENDER_DPR_SLOW_FRAME_MS, RENDER_DPR_WINDOW_MS, RENDER_DPR_WINDOW_FRAMES, RENDER_MAX_DEVICE_PIXELS, RENDER_DPR_SMALL_SCREEN_MAX_W, RENDER_DPR_STEPS, RENDER_DPR_PROBE_IMPROVE, FIELD_ROWS, GROUND_EMPTY_ROWS, BLOCK_SIZE, BLOCK_GAP, BASE_CELL, BLOCK_CELL_RATIO, GRAVITY, MAX_FALL_SPEED, JUMP_VELOCITY, MAX_AIR_SPEED, AIR_CONTROL, AIR_DAMPING, MAX_JUMPS, BOUNCE_COUNT, BOUNCE_RESTITUTION, BOUNCE_MIN_SPEED, POWER_MIN, POWER_MAX, POWER_REF_HEIGHT, JUMP_CHAIN_HEIGHT, CRATER_RADIUS_MIN_PX, CRATER_RADIUS_MAX_PX, craterRadiusPx, craterRadiiPx, UPGRADE_LEVEL_MIN, UPGRADE_LEVEL_MAX, RADIUS_UPGRADE_STEP_PX, ABILITY_BOX_DURATION_MIN_MS, ABILITY_BOX_DURATION_MAX_MS, ABILITY_LIGHTNING_MARKS, ABILITY_MARK_RADIUS_RATIO, ABILITY_MARK_WARN_MS, ABILITY_STRIKE_INTERVAL_SLOW_MS, ABILITY_STRIKE_INTERVAL_FAST_MS, ABILITY_LIGHTNING_MS, ABILITY_LIGHTNING_LINGER_MS, ABILITY_LIGHTNING_ZIG_SPACING, ABILITY_LIGHTNING_ZIG_MIN, ABILITY_LIGHTNING_ZIG_MAX, ABILITY_LIGHTNING_ZIG_AMP_MIN, ABILITY_LIGHTNING_ZIG_AMP_MAX, ABILITY_LIGHTNING_BLOCK_RADIUS_MIN, ABILITY_LIGHTNING_BLOCK_RADIUS_MAX, ABILITY_LIGHTNING_MAX_BLOCKS, ABILITY_STRIKE_HOLD_MS, BONUS_REACH_SAFETY, SCALE_PORTRAIT_CELL_MIN, PORTRAIT_FULL_SCALE, portraitness, jumpHeightPx, THIRD_JUMP_HEIGHT_PX, scaleCellFor, viewScaleFor, blockSizeFor, blockGapFor, ballRadiusFor, CAMERA_LERP, CAMERA_TOP_MARGIN, CAMERA_SOFT_FOLLOW, CAMERA_REF_CANVAS_H, CAMERA_HEADROOM, CAMERA_X_LERP, CAMERA_X_EDGE_MARGIN, CAMERA_X_MAP_MARGIN_RATIO, CAMERA_X_MAP_MARGIN_MIN, CAMERA_X_MAP_MARGIN_MAX, STRIPE_PARALLAX, STRIPE_PARALLAX_CURVE, STRIPE_BOTTOM_TRANSPARENCY, STRIPE_TOP_TRANSPARENCY, STRIPE_BOTTOM_HEIGHT_CELLS, STRIPE_TOP_HEIGHT_CELLS, STRIPE_COUNT, STRIPE_CAM_PEAK, STRIPE_REST_OFFSET, STRIPE_SCALE_HEIGHT_PX, STRIPE_LAYOUT, stripeScaleHeightFor, stripeLayoutFor, LEVEL_MIN, LEVEL_MAX, MAP_COLS_MIN, MAP_COLS_MAX, mapColsForLevel, FIELD_ROWS_STEP, FIELD_ROWS_BASE, WALL_CAP_DECOR_SHARE, fieldRowsForLevel, ISLAND_WIDTH_MIN_CELLS, ISLAND_WIDTH_MAX_CELLS, ISLAND_EDGE_MARGIN_CELLS, ISLAND_MIN_GAP_CELLS, ISLAND_BLOCK_GAP_CELLS, ISLAND_CELLS_PER_ISLAND, ISLAND_MAX_COUNT, COLOR_ISLAND, COLOR_ISLAND_EDGE, COLOR_ISLAND_SHADOW, ISLAND_SHADOW_ALPHA, GRID_COLOR, GRID_ALPHA, GRID_ALPHA_FALLOFF, GRID_CELL_PX, GRID_PROFILE_STEPS, GRID_SPAN_RATIO, GRID_FAR_RATIO, GRID_REACH_W, GRID_LINE_WIDTH, GRID_GLOW_WIDTH, GRID_GLOW_ALPHA, BONUS_RADIUS_CELLS, bonusRadiusFor, BONUS_ZONE_BOTTOM_CELLS, BONUS_MIN_DIST_TO_BLOCKS, BONUS_MAX_ACTIVE, BONUS_SLOT_COUNT, BONUS_MIN_DIST_PX, BONUS_SPAWN_MIN_MS, BONUS_SPAWN_MAX_MS, BONUS_MULTIPLIERS, BONUS_MULTIPLIER_JUMPS, BONUS_HEIGHT_PEAK_PROB, BONUS_MULTIPLIER_WEIGHTS, BONUS_LIFETIME_MS, BONUS_EXPIRE_WARN_MS, BONUS_TYPES, BONUS_SPAWN_POOL, BONUS_LABELS, BONUS_TYPE_BY_ID, BOX_CELLS, BOX_MIN_DIST_FRACTION, BOX_MIN_DIST_MIN_CELLS, BOX_EDGE_MARGIN_CELLS, BOX_CELLS_PER_BOX, BOX_COUNT_MIN, BOX_COUNT_MAX, BOX_ZONE_SEARCH_CELLS, BOX_COLOR_FILL, BOX_COLOR_BORDER, BOX_COLOR_INNER, BOX_COLOR_ACCENT, BOX_COLOR_CHANGE_MS, BOX_COLOR_CHANGE_RANDOM_MS, BOX_COLOR_WARN_MS, BOX_COLOR_CHANGE_POOL, BOX_BLINK_FACTOR, BOX_DIM_FACTOR, BOX_BLINK_RATE_SLOW, BOX_BLINK_RATE_FAST, BOX_BLINK_FAST_AT_MS, BOX_BLINK_CURVE, blinkRate, BOX_LEVEL_MIN, BOX_LEVEL_MAX, BOX_LEVEL_POWER_STEP, boxLevelPower, boxLevelSizeScale, boxLevelProgress, PURPLE_DURATION_MS, PURPLE_RADIUS_CELLS, purpleRadiusFor, COLOR_PURPLE, COLOR_PURPLE_RING_BG, PURPLE_BOUNCE_HEIGHT_JUMPS, PURPLE_BOUNCE_HEIGHT_FACTOR_MIN, purpleBounceHeightJumps, purpleBounceVelocity, ARCADE_MAX_BALLS, ARCADE_TOTAL_BALLS, ARCADE_BALL_RADIUS_CELLS_MIN, ARCADE_BALL_RADIUS_CELLS_MAX, arcadeBallRadiusFor, ARCADE_BALL_SPEED_MIN, ARCADE_BALL_SPEED_MAX, ARCADE_BLAST_CELLS_MIN, ARCADE_BLAST_CELLS_MAX, ARCADE_ANGLE_MIN_DEG, ARCADE_ANGLE_MAX_DEG, COLOR_BROWN, COLOR_ARCADE_BALL, COLOR_ARCADE_BALL_STROKE, WHITE_MODE_CHARGES, WHITE_RADIUS_MULTIPLIER, WHITE_PENETRATION_RATIO, WHITE_PENETRATION_EASING, WHITE_PENETRATION_STOP_DISTANCE, WHITE_DOT_RADIUS, COLOR_WHITE, WHITE_DRILL_LEAD, WHITE_DRILL_HALF_WIDTH, WHITE_DRILL_MAX_STEP, WHITE_DRILL_SPARKS, WHITE_DRILL_SPARK_SPEED, WHITE_DRILL_SPARK_LIFE, WHITE_DRILL_GLOW_RADIUS, BLACK_PLATFORM_BLOCKS_MIN, BLACK_PLATFORM_BLOCKS_MAX, BLACK_BOUNCE_VELOCITY, COLOR_BLACK, COLOR_HEART, COLOR_PLATFORM, COLOR_PLATFORM_COLUMN, BOMB_FUSE_MS, BOMB_BLINK_MAX_MS, BOMB_BLINK_MIN_MS, BOMB_CIRCLE_COUNT, BOMB_CIRCLE_INTERVAL_MS, BOMB_CIRCLE_JITTER_MS, BOMB_CIRCLE_LIFE_MS, BOMB_CIRCLE_GROWTH_MS, BOMB_CIRCLE_RADIUS_RATIO, BOMB_CIRCLE_SIZE_MIN, BOMB_CIRCLE_SIZE_MAX, BOMB_CIRCLE_GROWTH_EXP, BOMB_FRAGMENT_SPREAD_X_CELLS, BOMB_FRAGMENT_SPREAD_Y_CELLS, BOMB_SPREAD_COUNT_SCALE, BOMB_BLAST_RADIUS_CELLS, BOMB_SHARD_COUNT, BOMB_SHARD_SPEED_MIN, BOMB_SHARD_SPEED_MAX, BOMB_SHARD_SPEED_BOOST_MIN, BOMB_SHARD_SPEED_BOOST_MAX, BOMB_SHARD_SPEED_RAMP_MS, BOMB_SHARD_CULL_MARGIN, BOMB_SHARD_HORIZONTAL_BIAS, BOMB_SHARD_SIDE_SPREAD_DEG, BOMB_SHARD_SPAWN_OFFSET_CELLS, BOMB_SHARD_ANGLE_JITTER, BOMB_SHARD_SCATTER_RADIUS_RATIO, BOMB_SHARD_DESTRUCTION_RADIUS, BOMB_SHARD_LIFE_MS, BOMB_SHARD_FADE_MS, BOMB_SHARD_SIZE, BOMB_FLASH_MS, BOMB_STUN_MS, BOMB_LEVEL_MAX_STRENGTH, bombLevelStrength, COLOR_BOMB, COLOR_BOMB_CIRCLE, COLOR_LIGHTNING_BOX, LAST_STRIKE_START_DELAY_MS, LAST_STRIKE_SECTOR_CELLS, LAST_STRIKE_COVERAGE, LAST_STRIKE_PAN_MS, LAST_STRIKE_CELLS_PER_STACK, LAST_STRIKE_BOMBS_PER_STACK, LAST_STRIKE_STACK_STEP_MIN_MS, LAST_STRIKE_STACK_STEP_MAX_MS, LAST_STRIKE_STACK_SPREAD_MAX_MS, LAST_STRIKE_STACK_MERGE, LAST_STRIKE_BOMB_SPEED_MIN, LAST_STRIKE_BOMB_SPEED_MAX, LAST_STRIKE_BOMB_RADIUS, LAST_STRIKE_STACK_HALF_WIDTH_MIN, LAST_STRIKE_STACK_HALF_WIDTH_MAX, LAST_STRIKE_EDGE_JITTER, LAST_STRIKE_FUSE_MIN_MS, LAST_STRIKE_FUSE_MAX_MS, LAST_STRIKE_BLAST_LIFE_MS, COLOR_LAST_BOX, COLOR_LAST_BOMB, BOX_GLOW_HITS, BOX_GLOW_RED_COLOR, BOX_GLOW_RED_MAX_ALPHA, BOX_GLOW_RED_MIN_ALPHA, INFECTION_MAX, INFECTION_STEP_MIN_MS, INFECTION_STEP_MAX_MS, COLOR_INFECTED, PARTICLE_LIFE_MS, PARTICLE_COLORS, PARTICLE_GRAVITY, PARTICLE_TIME_SCALE, MINI_BALLS_ACTIVATIONS, MINI_BALL_COUNT, MINI_BALL_RADIUS, MINI_BALL_BLAST_RADIUS_CELLS, MINI_BALL_SPEEDS, MINI_BALL_SPAWN_STEP_MS, TRAIL_LENGTH, TRAIL_DURATION, TRAIL_FADE_ON_LAND, TRAIL_SEGMENTS, TRAIL_SEGMENT_COLORS, TRAIL_CORE_COLORS, TRAIL_MID_COLORS, TRAIL_FALL_COLORS, TRAIL_FALL_CORE_COLORS, TRAIL_FALL_MID_COLORS, TRAIL_FALL_TRANSITION_MS, TRAIL_WIDTH_RATIO, TRAIL_CORE_WIDTH_RATIO, TRAIL_MID_WIDTH_RATIO, TRAIL_MID_FLANK_RATIO, TRAIL_MID_HEAD_RADIUS, TRAIL_MID_LENGTH_RATIO, TRAIL_HALO_FADE, TRAIL_HALO_MIN_STRENGTH, TRAIL_HALO_DELAY_MS, TRAIL_HALO_START_FACTOR, TRAIL_MID_PEAK_DIST, TRAIL_MID_NEAR_DIST, TRAIL_MID_ALPHA, TRAIL_MID_CONCAVE_POWER, TRAIL_TAPER_POWER, BLAST_COLORS, BACK_BURN_TINT_COLORS, BACK_BURN_FALL_TINT_COLORS, BACK_BURN_FALL_DENSITY, INDICATOR_SMOOTHING, LEVEL_SCREEN_SMOOTHING, COLOR_BG, COLOR_BLOCK, COLOR_MAP_EDGE, COLOR_MAP_EDGE_LINE, COLOR_STRIPE, COLOR_BALL_FILL, COLOR_BALL_STROKE, BALL_SVG_URL, BALL_FRAMES_SVG_URL, BALL_FRAME_COUNT, BALL_FRAME_CELL, BALL_FRAME_COLS, BACK_BURN_SVG_URL, BACK_BURN_FRAME_CELL, BACK_BURN_FRAME_COLS, BACK_BURN_FRAME_FPS, BACK_BURN_ALPHA, BACK_BURN_MIN_FALL_SPEED, BACK_BURN_FULL_FALL_SPEED, BACK_BURN_GROUND_FADE_PX, BACK_BURN_SMALL_SVG_URL, BACK_BURN_SMALL_FRAME_FPS, BACK_BURN_SMALL_ALPHA, BACK_BURN_SMALL_MIN_FALL_SPEED, BACK_BURN_SMALL_FULL_FALL_SPEED, BACK_BURN_BALL_CX, BACK_BURN_BALL_CY, BACK_BURN_BALL_R, COLOR_MINI_BALL_FILL, COLOR_MINI_BALL_STROKE, COLOR_JUMP_LAMP_BEZEL, COLOR_JUMP_LAMP_ON, COLOR_JUMP_LAMP_ON_CORE, COLOR_JUMP_LAMP_OFF, COLOR_JUMP_LAMP_OFF_CORE, COLOR_JUMP_LAMP_GLINT, COLOR_JUMP_LAMP_GLOW, JUMP_GAUGE_RADIUS_RATIO, JUMP_GAUGE_WIDTH_RATIO, JUMP_GAUGE_SECTOR_GAP_DEG, JUMP_GAUGE_BEZEL_RATIO, JUMP_GAUGE_CORE_INSET_RATIO, JUMP_GAUGE_GLINT_RATIO, JUMP_GAUGE_GLOW_WIDTHS, JUMP_GAUGE_GLOW_ALPHAS, JUMP_GAUGE_GLOW_OUTWARD, JUMP_GAUGE_GLOW_FLICKER, FLASH_YELLOW_COLOR, FLASH_YELLOW_ALPHA, FLASH_LIFE_MS, FLASH_MARGIN_CELLS, COLOR_INDICATOR, COLOR_BONUS_BG, COLOR_ABILITY_MARK, COLOR_ABILITY_MARK_STROKE, COLOR_ABILITY_MARK_BOLT, COLOR_ABILITY_LIGHTNING, COLOR_ABILITY_LIGHTNING_GLOW, COLOR_OVERLAY, COLOR_RING_BG, COLOR_TEXT, COLOR_HINT, COLOR_HUD_MAIN, COLOR_HUD_TOTAL, COLOR_PANEL_BG, COLOR_PANEL_BORDER, COLOR_BUTTON_BG, COLOR_BUTTON_BORDER, COLOR_BUTTON_TEXT, DURABLE_HP_MIN, DURABLE_HP_MAX, COLOR_DURABLE, DURABLE_SPARK_COUNT, DURABLE_SPARK_LIFE_MS, DURABLE_SPARK_SPEED_MIN, DURABLE_SPARK_SPEED_MAX, durableColor, BLOCK_DEPTH_MAX_DARKEN, BLOCK_DEPTH_CONTRAST, BLOCK_DEPTH_RAMP_MAX, BLOCK_DEPTH_MAX, BLOCK_DEPTH_COLORS, COLOR_DEPTH_LIGHT, COLOR_DEPTH_COVERED, COLOR_DEPTH_CORNER, blockDepthColor, blockCornerColor, blockDepthFactor, blockCornerFactor, unitDepthFactor, unitCornerFactor, UNIT_DEPTH_DARKEN_RATIO, WALL_BASE_COLOR, WALL_DARKEST_FACTOR, wallShadeFactor, WALL_EDGE_COLOR, WALL_COVERED_COLOR, WALL_CORNER_COLOR, WALL_TOP_COLOR, WALL_TOP_HALF_COLOR, WALL_TOP_EDGE_COLOR, WALL_TOP_ROW_COLOR, WALL_TOP_HIGHLIGHT_COLOR, WALL_MIN_ALPHA, WALL_ALPHA_FADE_CELLS, WALL_DEEP_DARKEN, WALL_DEEP_COLOR, wallAlpha, UNIT_WALL_EDGE, UNIT_WALL_GRID, shadeColor, DAMAGE_CRATER, DAMAGE_DRILL, DAMAGE_INFECTION, DAMAGE_INSTANT, UNIT_TIERS, UNIT_BY_SIZE, UNIT_TIER_LEVELS, UNIT_SHELL_LAYERS, UNIT_BUDGET_START, UNIT_BUDGET_RATIO, UNIT_BUDGET_POWER, UNIT_BUDGET_SMALL_SHARE, UNIT_BUDGET_SMALL_MAX, UNIT_AREA_START_MARGIN, UNIT_AREA_GAP, UNIT_FLASH_MS, UNIT_FLASH_COLOR, UNIT_HIT_SHIFT_RATIO, UNIT_HIT_SHIFT_GAPS, BLOCK_HIT_SHIFT_GAPS, UNIT_HIT_ANIM_MS, UNIT_GAP_PX, UNIT_EDGE_WIDTH, UNIT_TEXT_COLOR, UNIT_TEXT_HALO, UNIT_TEXT_FONT, UNIT_TEXT_RATIO, UNIT_TEXT_MIN_PX, UNIT_TEXT_MAX_PX, UNIT_TEXT_MAX_WIDTH_RATIO, UNIT_TEXT_HALO_WIDTH, UNIT_TEXT_GRADIENT, LONELY_MAX_BLOCKS, LONELY_MAX_WIDTH, LONELY_CLEARANCE_CELLS, SCORE_BLOCK, SCORE_LONELY_MULT, SCORE_FALL_TIERS, SCORE_LONELY_STEP, SCORE_LONELY_MAX_MULT, fallHeightPx, COLOR_LONELY_EDGE, COLOR_SCORE_LABEL, COLOR_SCORE_LABEL_SHADOW, LONELY_EDGE_WIDTH, LABEL_LIFE_MS, LABEL_RISE_PX, LABEL_FONT_SIZE, BLAST_LIFE_MS, BLAST_CIRCLE_COUNT, BLAST_CIRCLE_INNER_RATIO, BLAST_CIRCLE_START, BLAST_CIRCLE_LIFE, BLAST_CIRCLE_KEEP, BLAST_CIRCLE_ALPHA, BLAST_FILL_ALPHA, BLAST_RING_ALPHA, BLAST_BIG_RING_ALPHA, BLAST_BIG_FILL_ALPHA, BLAST_RING_WIDTH_PX, BLAST_RING_SHARE, BLAST_FADE_IN_SHARE, COLOR_BLAST, BLAST_RING_COLORS, BLOCK_CORNER_RADIUS };
  Object.assign(Jumper.config, {
    ENEMY_SIZE_CELLS, ENEMY_CELLS_PER_ENEMY, ENEMY_COUNT_MIN, ENEMY_COUNT_MAX,
    ENEMY_PLANT_GROW_MS, ENEMY_PLANT_MAX_ROWS, ENEMY_MINE_FLIGHT_MS,
    ENEMY_MINE_THROW_VX_MIN, ENEMY_MINE_THROW_VX_MAX,
    ENEMY_MINE_THROW_VY_MIN, ENEMY_MINE_THROW_VY_MAX,
    ENEMY_MINE_ZONE_ROWS, ENEMY_DARKENER_GAP_ROWS, ENEMY_DARKENER_ZONE_ROWS,
    ENEMY_SHADOW_SPREAD, ENEMY_SHADOW_COLOR,
    ENEMY_SHADOW_LEAN, ENEMY_SHADOW_LEAN_MAX, ENEMY_SHADOW_RISE_CELLS,
    ENEMY_SHADOW_MIN_SCALE, ENEMY_SHADOW_MAX_SCALE,
    ENEMY_SHADOW_TINT_MIN_ALPHA, ENEMY_SHADOW_TINT_MAX_ALPHA,
    ENEMY_COLOR_PLANT_ROOT, ENEMY_COLOR_PLANT_ROOT_EDGE,
    ENEMY_COLOR_PLANT_STEM, ENEMY_COLOR_PLANT_STEM_EDGE, ENEMY_COLOR_PLANT_DARK,
    ENEMY_COLOR_MINE_BODY, ENEMY_COLOR_MINE_LIGHT,
    ENEMY_COLOR_MINE_EDGE, ENEMY_COLOR_MINE_CORE,
    ENEMY_COLOR_DARKENER_BODY, ENEMY_COLOR_DARKENER_EDGE, ENEMY_COLOR_DARKENER_CORE,
  });
})();
