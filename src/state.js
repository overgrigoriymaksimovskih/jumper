window.Jumper = window.Jumper || {};

(() => {
  const { MAX_JUMPS, POWER_MIN, BONUS_SPAWN_MIN_MS, TRAIL_DURATION, TRAIL_LENGTH, PURPLE_DURATION_MS, PURPLE_RADIUS_CELLS, BASE_CELL, BALL_RADIUS_CELLS, WHITE_RADIUS_MULTIPLIER, ARCADE_MAX_BALLS, ARCADE_TOTAL_BALLS, ARCADE_BALL_RADIUS_CELLS_MIN, ARCADE_BALL_SPEED_MIN, ARCADE_BLAST_CELLS_MIN, BLACK_PLATFORM_BLOCKS_MIN, BOX_GLOW_HITS, UPGRADE_LEVEL_MIN, RENDER_DPR_MAX } = Jumper.config;

  // ============================================================
  // СОСТОЯНИЕ
  // ============================================================

  // Размеры мира, камера и кэш фона.
  // fieldRows задаётся один раз и больше не меняется:
  // карта не перестраивается при изменении размера окна.
  // Запас над стеной не влияет на стартовую высоту и параллакс.
  const blockRows = Jumper.config.fieldRowsForLevel(Jumper.config.LEVEL_MAX) + 1 + 5;
  const world = {
    blockRows,
    get blockTopY() { return this.groundTopY - (blockRows - this.fieldRows) * this.cell; },
    // Размер экрана в CSS-пикселях: столько пикселей на самом экране.
    screenW: 0,
    screenH: 0,
    // Плотность пикселей canvas: сколько device-пикселей приходится на
    // один CSS-пиксель. Canvas рисуется в device-пикселях, иначе браузер
    // растянет картинку (на телефоне — в 2–3 раза) и всё станет мыльным.
    dpr: 1,
    // Потолок плотности: при просадке кадров он снижается до 1, и игра
    // снова рисует в CSS-пикселях (см. RENDER_DPR_MAX).
    dprCap: RENDER_DPR_MAX || 2,
    // Видимая область мира в эталонных пикселях (клетка 17 px).
    canvasW: 0,
    canvasH: 0,
    // Во сколько раз мир на экране меньше эталонного. На десктопе 1,
    // на вертикальном экране телефона — меньше (см. config.viewScaleFor).
    viewScale: 1,
    // Клетка сетки блоков в пикселях мира. Всегда эталонная: от неё
    // зависят физика и уровень, поэтому геймплей одинаков на всех
    // устройствах, а экран лишь показывает мир в нужном масштабе.
    cell: BASE_CELL,
    // Вертикальный экран: кадр отдалён, блоки на экране мельче.
    portrait: false,
    fieldRows: 0,
    mapW: 0,
    mapCols: 0,
    groundY: 0,
    groundTopY: 0,
    cameraY: 0,
    cameraX: 0,
    // Режим пустого фона (?blank): игра рисует только заливку. Нужен для
    // сравнения: сколько кадра стоит сама игра, а сколько браузер.
    blankMode: false,
  };

  // Блоки, ящики и счётчики разрушений.
  const level = {
    blocks: [],
    boxes: [],
    // Противники уровня: растения, мины и затемнители (см. src/enemies/).
    enemies: [],
    platforms: [],
    islands: [],
    // Составные юниты стены: у каждого общий счётчик жизней.
    units: [],
    number: 1,
    mission: null,
    achievements: null,
    blockCountsByCol: [],
    totalBlocks: 0,
    destroyedThisLevel: 0,
    totalDestroyed: 0,
    damagedThisLevel: 0,
    // Очки за уровень и за всю игру. Начисляются за сбитые блоки, а за
    // одинокие — с множителем за высоту падения.
    score: 0,
    totalScore: 0,
    blocksVersion: 0,
  };

  // Активные эффекты и режимы ящиков.
  const fx = {
    particles: [],
    // Круги взрывов: по ним видно, какой радиус был у взрыва.
    blasts: [],
    // Всплывающие надписи за одинокие блоки: «ЧИСТО! +30».
    labels: [],
    miniBalls: [],
    miniBallsLeft: 0,
    miniBallQueue: 0,
    miniBallDirX: 0,
    miniBallDirY: -1,
    miniBallTimer: 0,
    // Уровень прокачки активного устройства мини-шаров.
    miniBallLevel: 1,
    infection: null,
    purpleActive: false,
    purpleTimeLeft: 0,
    purpleEnding: false,
    // Длительность фиолетового режима всегда одинаковая, а радиус
    // и высота прыжка от дна зависят от уровня ящика.
    purpleDurationMs: PURPLE_DURATION_MS,
    purpleRadiusPx: PURPLE_RADIUS_CELLS * BASE_CELL,
    purpleLevel: 1,
    arcadeActive: false,
    arcadeBalls: [],
    arcadeBallsLeft: 0,
    arcadeTotalBalls: ARCADE_TOTAL_BALLS,
    arcadeMaxBalls: ARCADE_MAX_BALLS,
    // Размер, скорость и воронка арканоидных шариков зависят от уровня ящика.
    arcadeBallRadius: ARCADE_BALL_RADIUS_CELLS_MIN * BASE_CELL,
    arcadeBallSpeed: ARCADE_BALL_SPEED_MIN,
    arcadeBlastCells: ARCADE_BLAST_CELLS_MIN,
    whiteActive: false,
    whiteCharges: 0,
    whiteImpact: null,
    // Множитель радиуса взрыва белого режима зависит от уровня ящика.
    whiteRadiusMultiplier: WHITE_RADIUS_MULTIPLIER,
    lives: 0,
    // Число блоков в платформе чёрного ящика зависит от уровня ящика.
    blackPlatformBlocks: BLACK_PLATFORM_BLOCKS_MIN,
    // Бомба: тикающий ящик, кольца взрыва и осколки.
    bomb: null,
    bombCircles: [],
    bombShards: [],
    bombFlash: 0,
    // Последний удар: дождь бомб перед экраном завершения уровня.
    lastStrike: null,
    ballStunned: false,
    ballStunTime: 0,
    // Абилка «молния»: три шарика молнии, метки и разряд.
    ability: {
      // Шарики выданы: ящик «Молния» дал шарику три шарика молнии.
      active: false,
      // Отсчёт действия пошёл: поставлены все три шарика.
      started: false,
      // Сколько миллисекунд осталось до конца действия.
      timeLeft: 0,
      // Длительность действия в этом запуске.
      durationMs: 0,
      // Сколько шариков молнии ещё не поставлено: по одному за удар.
      pending: 0,
      // Метки: маленькие шарики с молнией на месте ударов.
      marks: [],
      // Параметры от уровня ящика: пауза между ударами, глубина зигзага
      // и ширина коридора поражения.
      strikeIntervalMs: 0,
      zigAmp: 0,
      blockRadius: 0,
      // Молния между метками: путь разряда и блоки под разрушение.
      lightning: null,
      // Фаза: 'idle' — ждём шарики, 'strike' — пауза перед первым
      // ударом, 'lightning' — бьёт молния, 'cycle' — идёт цикл, молния
      // бьёт с своей частотой.
      phase: 'idle',
      // Пауза перед первым ударом: сколько миллисекунд ещё ждать.
      strikeMs: 0,
      // Обратный отсчёт до следующего удара в цикле.
      strikeTimer: 0,
    },
  };

  // Состояние интерфейса, ввода и индикаторов.
  const trail = [];
  for (let i = 0; i < TRAIL_LENGTH; i++) trail.push({ x: 0, y: 0, born: 0 });

  const ui = {
    gameState: 'playing',
    levelPercent: 0,
    levelPercentTarget: 0,
    activePointerId: null,
    activeTapX: 0,
    nowMs: 0,
    lastFrameMs: performance.now(),
    accumulator: 0,
    trailLife: TRAIL_DURATION,
    indicatorRadius: 0,
    boxGlowHits: 0,
    boxGlowMaxHits: BOX_GLOW_HITS,
    boxGlowBars: [],
    boxGlowDirty: true,
    boxGlowFillStyle: null,
    boxGlowFillStyleHits: -1,
    // Прямоугольники кнопок «+»/«−» на экране завершения уровня.
    boxLevelButtons: [],
    achievementButton: null,
    achievementClose: null,
    // Прямоугольник панели прокачки на экране завершения уровня.
    boxLevelPanel: null,
    // Кнопка открытия меню улучшений в углу экрана.
    menuButton: null,
    // Прямоугольники кнопок меню улучшений и рамка панели.
    upgradeButtons: [],
    upgradePanel: null,
    // Визуальный режим: обычный или Liquid Glass.
    visualMode: (typeof localStorage !== 'undefined' && localStorage.getItem('jumper.visualMode')) || 'default',
    // Состояние, из которого открыли меню улучшений: к нему возвращает
    // закрытие меню.
    gameStateBeforeMenu: 'playing',
    hudCanvas: null,
    hudCtx: null,
    hudKey: '',
    trail,
    trailCount: 0,
    trailHead: 0,
  };

  // Положение, скорость и сила шарика.
  const ball = {
    x: 0,
    y: 0,
    radius: BALL_RADIUS_CELLS * BASE_CELL,
    vx: 0,
    vy: 0,
    airborne: false,
    jumpsLeft: MAX_JUMPS,
    bouncesLeft: 0,
    // Случайный запас реакции неба на текущий прыжок: задаётся в input.js
    // при каждом прыжке, 1 — без усиления.
    skyJumpBoost: 1,
    touchedGround: false,
    // Касание опоры с начала текущего прыжка: сбрасывается при каждом
    // прыжке, ставится при первом касании опоры после него. Нужен
    // абилке «молния», чтобы считать удары: отскоки после посадки — это
    // то же касание, а не новый удар.
    landed: false,
    power: POWER_MIN,
    falling: false,
  };

  // Бонусы на карте и надетый бонус.
  const bonuses = {
    active: [],
    on: null,
    spawnTimer: BONUS_SPAWN_MIN_MS,
  };

  // Улучшения игрока: задаются в меню и действуют всегда.
  const upgrades = {
    earned: 0,
    // Увеличитель радиуса: +RADIUS_UPGRADE_STEP_PX к радиусу за пункт.
    radiusLevel: UPGRADE_LEVEL_MIN,
    // Сила разрушения: столько прочности снимает один удар.
    damageLevel: UPGRADE_LEVEL_MIN,
    // Счётчик изменений: по нему меню понимает, что его нужно перерисовать.
    version: 0,
  };

  Jumper.state = { world, level, fx, ui, ball, bonuses, upgrades };
})();
