window.Jumper = window.Jumper || {};

(() => {
  const { MAX_JUMPS, POWER_MIN, BONUS_SPAWN_MIN_MS, TRAIL_DURATION, TRAIL_LENGTH, PURPLE_DURATION_MS, PURPLE_RADIUS_CELLS, BASE_CELL, BALL_RADIUS_CELLS, WHITE_RADIUS_MULTIPLIER, ARCADE_MAX_BALLS, ARCADE_TOTAL_BALLS, ARCADE_BALL_RADIUS_CELLS_MIN, ARCADE_BALL_SPEED_MIN, ARCADE_BLAST_CELLS_MIN, BLACK_PLATFORM_BLOCKS_MIN, BOX_GLOW_HITS, UPGRADE_LEVEL_MIN } = Jumper.config;

  // ============================================================
  // СОСТОЯНИЕ
  // ============================================================

  // Размеры мира, камера и кэш фона.
  // fieldRows задаётся один раз и больше не меняется:
  // карта не перестраивается при изменении размера окна.
  const world = {
    // Размер экрана в CSS-пикселях: столько пикселей на самом экране.
    screenW: 0,
    screenH: 0,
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
    // Камера режима снайпера: точка мира, вокруг которой строится кадр,
    // её место на экране и масштаб (1 — как обычно, меньше — отъезд).
    aimFocusX: 0,
    aimFocusY: 0,
    aimFocusScreenX: 0,
    aimFocusScreenY: 0,
    aimZoom: 1,
    // Режим пустого фона (?blank): игра рисует только заливку. Нужен для
    // сравнения: сколько кадра стоит сама игра, а сколько браузер.
    blankMode: false,
  };

  // Блоки, ящики и счётчики разрушений.
  const level = {
    blocks: [],
    boxes: [],
    platforms: [],
    islands: [],
    // Паттерны, поставленные на текущем уровне (для отладки).
    patterns: [],
    number: 1,
    blockCountsByCol: [],
    totalBlocks: 0,
    destroyedThisLevel: 0,
    totalDestroyed: 0,
    damagedThisLevel: 0,
    blocksVersion: 0,
  };

  // Активные эффекты и режимы ящиков.
  const fx = {
    particles: [],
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
    // Абилка «снайпер»: круг-портал, прицеливание и снаряд.
    ability: {
      // Идёт ли режим снайпера: шарик — квадрат, можно стрелять.
      active: false,
      // Круг-портал: { x, y, radius } или null, если круга сейчас нет.
      circle: null,
      // Через сколько миллисекунд круг появится снова.
      circleTimer: 0,
      // Сколько выстрелов осталось.
      shotsLeft: 0,
      // Идёт ли замах: палец тянет от квадрата.
      aiming: false,
      // Направление и сила замаха. startX/startY — экранная точка, где
      // палец коснулся холста: замах считается от неё, поэтому едущая
      // камера не сбивает прицел. drag — длина замаха в мировых
      // пикселях: по ней рисуется резинка прицела.
      aim: { dx: 0, dy: 0, power: 0, drag: 0, startX: 0, startY: 0 },
      // Дуга полёта шара: точки траектории при текущем замахе.
      trajectory: [],
      // Раскиданные шары: каждый летит по своей дуге и останавливается.
      balls: [],
      // Молния между шарами: путь разряда и блоки под разрушение.
      lightning: null,
      // Фаза режима: 'aim' — обычный снайпер, 'zoom' — камера отъехала
      // под все шары и ждёт перед разрядом, 'lightning' — бьёт молния,
      // 'return' — камера возвращается к квадрату после молнии.
      phase: 'aim',
      // Камера ждёт на месте, пока шар не остановился: сколько
      // миллисекунд осталось ждать и где лежит остановившийся шар.
      holdMs: 0,
      holdX: 0,
      holdY: 0,
      // Обратный отсчёт возврата камеры к квадрату после разряда.
      returnMs: 0,
      // Пауза перед разрядом: сколько миллисекунд камера ещё стоит
      // отъехавшей под все шары.
      zoomMs: 0,
      // Кадр, в котором видны все шары: масштаб и центр мира.
      fit: null,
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
    // Прямоугольник панели прокачки на экране завершения уровня.
    boxLevelPanel: null,
    // Кнопка открытия меню улучшений в углу экрана.
    menuButton: null,
    // Прямоугольники кнопок меню улучшений и рамка панели.
    upgradeButtons: [],
    upgradePanel: null,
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
    touchedGround: false,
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
    // Увеличитель радиуса: +RADIUS_UPGRADE_STEP_PX к радиусу за пункт.
    radiusLevel: UPGRADE_LEVEL_MIN,
    // Сила разрушения: столько прочности снимает один удар.
    damageLevel: UPGRADE_LEVEL_MIN,
    // Абилка «снайпер»: 0 — выключена, 1 — включена.
    ability: 0,
    // Счётчик изменений: по нему меню понимает, что его нужно перерисовать.
    version: 0,
  };

  Jumper.state = { world, level, fx, ui, ball, bonuses, upgrades };
})();
