window.Jumper = window.Jumper || {};

(() => {
  const { GROUND_EMPTY_ROWS, MAX_JUMPS, BOUNCE_COUNT, POWER_MIN, CAMERA_TOP_MARGIN, BOX_CELLS, BOX_MIN_DIST_FRACTION, BOX_MIN_DIST_MIN_CELLS, BOX_CELLS_PER_BOX, BOX_EDGE_MARGIN_CELLS, BOX_COUNT_MIN, BOX_COUNT_MAX, BOX_ZONE_SEARCH_CELLS, BOX_COLOR_CHANGE_MS, BOX_COLOR_CHANGE_RANDOM_MS, TRAIL_DURATION, LEVEL_MIN, LEVEL_MAX, MAP_COLS_MIN, MAP_COLS_MAX, mapColsForLevel, ISLAND_WIDTH_MIN_CELLS, ISLAND_WIDTH_MAX_CELLS, ISLAND_EDGE_MARGIN_CELLS, ISLAND_MIN_GAP_CELLS, ISLAND_BLOCK_GAP_CELLS, ISLAND_CELLS_PER_ISLAND, ISLAND_MAX_COUNT, PURPLE_DURATION_MS, WHITE_RADIUS_MULTIPLIER, ARCADE_MAX_BALLS, ARCADE_TOTAL_BALLS, ARCADE_BALL_SPEED_MIN, ARCADE_BLAST_CELLS_MIN, BLACK_PLATFORM_BLOCKS_MIN, BOX_GLOW_HITS, UNIT_GAP_PX, viewScaleFor, ballRadiusFor, purpleRadiusFor, arcadeBallRadiusFor } = Jumper.config;
  const { world, level, fx, ui, ball, bonuses } = Jumper.state;
  const { canvas } = Jumper;

  // Настройки, которых может не быть в старом config.js из кэша браузера
  // (GitHub Pages отдаёт файлы по кэшу и может смешать старые и новые).
  // Поэтому новые значения всегда с запасным вариантом: игра не должна
  // падать из-за одного устаревшего файла.
  const fieldRowsForLevel = Jumper.config.fieldRowsForLevel
    || (() => Jumper.config.FIELD_ROWS);
  const WALL_CAP_DECOR_SHARE = Jumper.config.WALL_CAP_DECOR_SHARE || 0.3;
  // Плотность пикселей canvas: без неё из старого кэша canvas рисуется
  // в CSS-пикселях и картинка мылится (см. pixelRatio).
  const RENDER_DPR_MAX = Jumper.config.RENDER_DPR_MAX || 2;
  const RENDER_DPR_MIN = Jumper.config.RENDER_DPR_MIN || 1;

  const LEVEL_PARAMS = new URLSearchParams(window.location.search);
  const SEED_PARAM = LEVEL_PARAMS.get('seed');
  const parsedSeed = SEED_PARAM === null ? NaN : Number(SEED_PARAM);
  const FIXED_SEED = Number.isFinite(parsedSeed) ? Math.trunc(parsedSeed) >>> 0 : null;
  const BOX_COUNT_PARAM = LEVEL_PARAMS.get('boxCount');
  const parsedBoxCount = BOX_COUNT_PARAM === null ? NaN : Number(BOX_COUNT_PARAM);
  const FIXED_BOX_COUNT = Number.isInteger(parsedBoxCount) && parsedBoxCount >= 0
    ? parsedBoxCount
    : null;
  const LEVEL_PARAM = LEVEL_PARAMS.get('level');
  const parsedLevel = LEVEL_PARAM === null ? NaN : Number(LEVEL_PARAM);
  // Текущий уровень задаётся адресной строкой: ?level=12
  let currentLevel = Number.isFinite(parsedLevel)
    ? Math.min(LEVEL_MAX, Math.max(LEVEL_MIN, Math.trunc(parsedLevel)))
    : LEVEL_MIN;
  level.number = currentLevel;

  // Создаёт повторяемый генератор только для геометрии уровня.
  function createLevelRandom(seed) {
    let state = seed >>> 0;
    return () => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state / 4294967296;
    };
  }

  // Ширина карты в клетках: 50 на первом уровне, 300 на последнем.
  // Размер окна на неё не влияет.
  function getMapCols() {
    return mapColsForLevel(currentLevel);
  }

  // Пересчитывает ширину карты под текущий уровень.
  // Размер окна на ширину карты не влияет: карта не меняется вслед за
  // изменением размера окна, меняется только видимая область.
  function updateMapSize() {
    const cell = Jumper.utils.cellSize();
    world.mapCols = getMapCols();
    world.mapW = world.mapCols * cell;
  }

  // Держит камеру в границах карты (с запасом за краями поля).
  function clampCameraX(x) {
    const bounds = Jumper.utils.cameraXBounds();
    return Math.max(bounds.min, Math.min(bounds.max, x));
  }

  // Сколько рядов блоков в стене. Задано числом, а не долей экрана:
  // иначе на вертикальном экране стена была бы выше и уровень отличался бы
  // от десктопного. Теперь уровень одинаков на всех устройствах.
  // Каждые FIELD_ROWS_STEP уровней стена становится на ряд выше — это и
  // есть рост сложности. Плюс один ряд сверху: полоска поверх стены.
  function calcFieldRows() {
    return fieldRowsForLevel(currentLevel) + 1;
  }

  // Пересобирает раскладку шкалы высоты под текущую высоту стены: шкала
  // растёт вместе со стеной, иначе её верх уехал бы от вершины пятого
  // прыжка.
  function updateStripeLayout() {
    // Старый конфиг не умеет пересобирать шкалу под высоту стены: тогда
    // остаётся прежняя раскладка, игра работает как раньше.
    if (!Jumper.config.stripeLayoutFor || !Jumper.config.stripeScaleHeightFor) return;
    Jumper.config.STRIPE_LAYOUT = Jumper.config.stripeLayoutFor(
      Jumper.config.stripeScaleHeightFor(world.fieldRows)
    );
  }

  // Применяет высоту стены к текущему уровню. Земля стоит на месте — растёт
  // только верх стены, поэтому и полоска поверх стены, и камера считаются
  // от новой вершины. Вместе со стеной растёт и шкала высоты: её верх
  // должен остаться на вершине пятого прыжка.
  function applyFieldRows() {
    const cell = Jumper.utils.cellSize();
    const rows = calcFieldRows();
    if (rows === world.fieldRows) return;
    world.fieldRows = rows;
    world.groundTopY = world.groundY - rows * cell;
    updateStripeLayout();
  }

  // Плотность пикселей canvas: сколько device-пикселей приходится на
  // один CSS-пиксель. Canvas рисуется в device-пикселях — иначе браузер
  // растянет готовую картинку в DPR раз (на телефоне — в 2–3 раза) и весь
  // кадр станет мыльным. Потолок — RENDER_DPR_MAX, при просадке кадров он
  // снижается (см. world.dprCap).
  //
  // Сверху плотность ограничена ещё и площадью буфера: на большом окне
  // с масштабированием Windows (DPR 1.25–1.5) device-пикселей слишком
  // много, и заливки неба, земли, сетка и шкала высоты стоят в dpr² раз
  // дороже — на десктопе кадр от этого проседает. На телефоне (узкий
  // экран) резкость важнее: там плотность ниже 2 не режется.
  function pixelRatio(width, height) {
    const raw = window.devicePixelRatio || 1;
    const cap = world.dprCap || RENDER_DPR_MAX;
    let dpr = Math.max(RENDER_DPR_MIN, Math.min(cap, raw));

    const maxPixels = Jumper.config.RENDER_MAX_DEVICE_PIXELS || 0;
    const w = width || world.screenW;
    const h = height || world.screenH;
    if (maxPixels > 0 && w > 0 && h > 0) {
      const areaDpr = Math.sqrt(maxPixels / (w * h));
      const smallW = Jumper.config.RENDER_DPR_SMALL_SCREEN_MAX_W || 0;
      const floor = smallW > 0 && w <= smallW ? 2 : RENDER_DPR_MIN;
      dpr = Math.max(Math.min(dpr, areaDpr), Math.min(dpr, floor));
      dpr = Math.max(RENDER_DPR_MIN, dpr);
    }
    return dpr;
  }

  // Размер буфера canvas в device-пикселях. Меняется при смене размера
  // окна или плотности экрана (перенос окна на другой монитор).
  function applyCanvasSize(width, height, dpr) {
    const w = Math.max(1, Math.round(width * dpr));
    const h = Math.max(1, Math.round(height * dpr));
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    world.dpr = dpr;
  }

  // Подгоняет canvas под окно. Мир при этом не меняется: меняется только
  // кадр — насколько мелко он показывает тот же мир. Земля — это низ экрана,
  // поэтому стена блоков стоит на ней и сдвигается вместе с ней, но её
  // высота и содержимое прежние.
  function resize() {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const dpr = pixelRatio(width, height);
    // Реагировать имеет смысл только при реальном изменении размера.
    if (width === world.screenW && height === world.screenH) {
      // Размер окна тот же, но плотность могла смениться (другой монитор).
      applyCanvasSize(width, height, dpr);
      return;
    }

    const oldTopY = world.groundTopY;

    world.screenW = width;
    world.screenH = height;
    // Масштаб кадра: на вертикальном экране телефон кадр отдалён, на
    // альбомном — 1:1. Мир от этого не меняется.
    world.viewScale = viewScaleFor(width, height);
    world.portrait = height > width;
    // Видимая область мира в эталонных пикселях.
    world.canvasW = width / world.viewScale;
    world.canvasH = height / world.viewScale;
    // Буфер canvas — в device-пикселях, а координаты игры остаются
    // CSS-пикселями: множитель плотности ставит сама отрисовка.
    applyCanvasSize(width, height, dpr);

    // Размеры мира запоминаются один раз и больше не меняются.
    const firstRun = world.fieldRows === 0;
    if (firstRun) {
      world.cell = Jumper.utils.cellSize();
      ball.radius = ballRadiusFor(world.cell);
      world.fieldRows = calcFieldRows();
      // Шкала высоты подстраивается под стену этого уровня.
      updateStripeLayout();
    }
    const cell = Jumper.utils.cellSize();
    updateMapSize();

    // Земля — низ экрана: стена блоков всегда стоит на ней.
    world.groundY = world.canvasH - GROUND_EMPTY_ROWS * cell;
    world.groundTopY = world.groundY - world.fieldRows * cell;

    if (firstRun) {
      // Первое построение мира: шарик встаёт на землю, камера — по центру.
      ball.x = world.mapW / 2;
      ball.y = world.groundTopY - ball.radius;
      world.cameraX = clampCameraX(ball.x - world.canvasW / 2);
      buildLevel();
      return;
    }

    // Земля сдвинулась — мир сдвигается вместе с ней.
    shiftWorld(world.groundTopY - oldTopY);
    // Высота кадра изменилась — шкала неба/земли пересчитывается под неё.
    updateStripeLayout();
    ball.x = Math.max(ball.radius, Math.min(ball.x, world.mapW - ball.radius));
    world.cameraX = clampCameraX(world.cameraX);
  }

  // Сдвигает мир целиком: блоки, острова, ящики и шарик стоят на земле.
  function shiftWorld(deltaY) {
    if (deltaY === 0) return;
    for (const b of level.blocks) b.y += deltaY;
    for (const u of level.units) u.y += deltaY;
    for (const isl of level.islands) isl.y += deltaY;
    for (const box of level.boxes) box.y += deltaY;
    // Противники и их сегменты/шахты едут вместе с миром.
    if (Jumper.enemies && Jumper.enemies.shiftY) Jumper.enemies.shiftY(deltaY);
    for (const p of level.platforms) p.y += deltaY;
    for (const mb of fx.miniBalls) mb.y += deltaY;
    for (const ab of fx.arcadeBalls) ab.y += deltaY;
    for (const p of ui.trail) p.y += deltaY;
    ball.y += deltaY;
    world.cameraY = Math.max(0, world.cameraY + deltaY);
  }

  // Генерирует острова: неразрушаемые колонны во всю высоту области блоков.
  // Остров стоит на всю высоту поля, поэтому под ним нет блоков и шарику
  // всегда есть куда приземлиться, даже если вокруг всё разрушено.
  function buildIslands(random, rows) {
    level.islands = [];
    const cell = Jumper.utils.cellSize();
    const cols = Jumper.utils.colsCount();
    // Остров на каждые ISLAND_CELLS_PER_ISLAND клеток карты: на широкой
    // карте островов больше, и карта не выглядит пустой.
    const count = Math.min(
      ISLAND_MAX_COUNT,
      Math.max(0, Math.round((cols - MAP_COLS_MIN) / ISLAND_CELLS_PER_ISLAND))
    );
    if (count === 0) return;

    const topY = world.groundTopY;
    const height = rows * cell;

    // Ширина каждого острова случайная: острова не выглядят одинаковыми.
    const widths = [];
    let totalWidth = 0;
    for (let i = 0; i < count; i++) {
      const span = ISLAND_WIDTH_MAX_CELLS - ISLAND_WIDTH_MIN_CELLS + 1;
      const w = ISLAND_WIDTH_MIN_CELLS + Math.floor(random() * span);
      widths.push(w);
      totalWidth += w;
    }

    // Свободное место делится на промежутки: между островами и по краям.
    const edge = ISLAND_EDGE_MARGIN_CELLS;
    const usable = cols - edge * 2;
    const freeSpace = Math.max(0, usable - totalWidth);
    const gapsCount = count + 1;
    const perGap = freeSpace / gapsCount;
    const minGapCells = Math.max(2, Math.min(ISLAND_MIN_GAP_CELLS, Math.floor(perGap)));
    const slack = Math.max(0, freeSpace - minGapCells * gapsCount);

    // Остаток места делится между промежутками случайно: острова стоят
    // примерно на равных расстояниях, но не по копии одного шаблона.
    const shares = [];
    let totalShare = 0;
    for (let i = 0; i < gapsCount; i++) {
      const share = 0.5 + random();
      shares.push(share);
      totalShare += share;
    }

    let cursor = edge;
    for (let i = 0; i < count; i++) {
      const gap = minGapCells + Math.floor(slack * shares[i] / totalShare);
      cursor += gap;
      const col = cursor;
      const widthCells = widths[i];
      level.islands.push({
        col,
        widthCells,
        x: col * cell,
        y: topY,
        width: widthCells * cell,
        height,
      });
      cursor += widthCells;
    }
  }

  // Проверяет, не наезжает ли ящик на остров или на пустой зазор вокруг него.
  function overlapsIsland(col, count) {
    for (const isl of level.islands) {
      const left = isl.col - ISLAND_BLOCK_GAP_CELLS;
      const right = isl.col + isl.widthCells + ISLAND_BLOCK_GAP_CELLS;
      if (col < right && col + count > left) return true;
    }
    return false;
  }

  // Строит полоску блоков поверх стены — верхний ряд поля.
  // Колонки с прочными юнитами накрываются всегда: верх юнита не должен
  // торчать над стеной. Остальные колонки получают декоративный блок с
  // долей WALL_CAP_DECOR_SHARE. Поэтому верх стены неровный: перепад в
  // один блок. Колонки островов и пустого зазора вокруг них полоска не
  // занимает: там проход для шарика.
  function buildWallCap(cols, topY, cell, block, random, unitCols, skipCols) {
    const blocks = [];
    for (let c = 0; c < cols; c++) {
      if (skipCols.has(c)) continue;
      const strong = unitCols.has(c);
      if (!strong && random() >= WALL_CAP_DECOR_SHARE) continue;
      blocks.push({
        x: c * cell,
        y: topY,
        width: block,
        height: block,
        hp: 1,
        maxHp: 1,
        flashYellowUntil: 0,
      });
    }
    return blocks;
  }

  // Генерирует блоки, ящики и оффскрин-фон.
  function buildLevel() {
    level.wave = null;
    level.waveRetry = 0;
    level.blocks = [];
    level.units = [];
    level.boxes = [];
    level.enemies = [];
    if (Jumper.enemies && Jumper.enemies.resetLevel) Jumper.enemies.resetLevel();
    Jumper.boxes.resetOpenedStats();
    level.blocksVersion += 1;
    fx.particles = [];
    // «Призраки» добитых юнитов не должны пережить перестройку карты.
    if (fx.unitGhosts) fx.unitGhosts.length = 0;
    // Перестроенная карта сбрасывает и фитиль бомбы.
    fx.bomb = null;
    fx.lastStrike = null;
    // Буфер сетки блоков бомбы ссылается на блоки прошлой карты — чистим.
    if (Jumper.boxes.bomb) Jumper.boxes.bomb.resetBlockGrid();
    const cell = Jumper.utils.cellSize();
    const block = Jumper.utils.blockSize();
    const gap = Jumper.utils.blockGap();
    const cols = Jumper.utils.colsCount();
    const topY = world.groundTopY;
    // Высота поля задана один раз: карта не меняется при ресайзе окна.
    // Верхний ряд поля — полоска поверх стены, тело стены — под ним.
    const rows = world.fieldRows;
    const bodyRows = rows - 1;

    const stage = Jumper.missions.stages[currentLevel];
    const spawnPool = Jumper.boxes.spawnPool;
    const levelRandom = FIXED_SEED === null ? Math.random : createLevelRandom(FIXED_SEED);

    // --- Острова: неразрушаемые колонны во всю высоту области блоков ---
    buildIslands(levelRandom, rows);

    // --- Техно-ящики: по одному на зону карты, стоят вместо своих 3x3 клеток.
    const occupiedCells = new Set();
    // На широкой карте ящиков больше: по одному на зону.
    const scaledBoxCount = Math.min(
      BOX_COUNT_MAX,
      Math.max(
        BOX_COUNT_MIN,
        Math.round(cols / BOX_CELLS_PER_BOX)
      )
    );
    const boxCount = spawnPool.length === 0
      ? 0
      : FIXED_BOX_COUNT !== null
        ? FIXED_BOX_COUNT
        : stage?.boxes ?? scaledBoxCount;
    const minDistPx = Math.max(
      BOX_MIN_DIST_MIN_CELLS,
      Math.round(cols * BOX_MIN_DIST_FRACTION)
    ) * cell;
    const placedCenters = [];
    const zoneWidth = boxCount > 0 ? cols / boxCount : cols;

    // Ставит ящик в клетку, если там не стоит другой ящик.
    // Возвращает true, если ящик поставлен.
    function placeBox(col, row) {
      const cx = (col + BOX_CELLS / 2) * cell;
      const cy = topY + (row + BOX_CELLS / 2) * cell;
      for (const p of placedCenters) {
        const dx = cx - p.x;
        const dy = cy - p.y;
        if (dx * dx + dy * dy < minDistPx * minDistPx) return false;
      }

      const boxType = spawnPool[Math.floor(levelRandom() * spawnPool.length)];
      level.boxes.push({
        x: col * cell,
        y: topY + row * cell,
        width: BOX_CELLS * block + (BOX_CELLS - 1) * gap,
        height: BOX_CELLS * block + (BOX_CELLS - 1) * gap,
        type: boxType,
        // Уровень прокачки этого типа ящика: он задаёт силу эффекта.
        level: Jumper.boxes.getBoxLevel(boxType),
        // Отсчёт до смены цвета: ящик стареет, пока его не взяли.
        born: ui.nowMs,
        // У каждого ящика своё время до смены и своя фаза мигания:
        // ящики стареют не одновременно и не мигают в унисон.
        lifetime: BOX_COLOR_CHANGE_MS + Math.random() * BOX_COLOR_CHANGE_RANDOM_MS,
        blinkPhase: 0,
        blinkOffset: Math.random(),
      });
      placedCenters.push({ x: cx, y: cy });
      for (let r = row; r < row + BOX_CELLS; r++) {
        for (let c = col; c < col + BOX_CELLS; c++) {
          occupiedCells.add(r * cols + c);
        }
      }
      return true;
    }

    // Ставит ящик в одну из колонок: сначала в своей зоне, а если там места
    // нет (остров или слишком близкий соседний ящик), то рядом с зоной.
    function placeBoxNear(colsList, rowMin, rowMax) {
      const rowCount = rowMax - rowMin + 1;
      const rowStart = Math.floor(levelRandom() * rowCount);
      for (const col of colsList) {
        // Ящик должен целиком помещаться на карте.
        if (col < 0 || col + BOX_CELLS > cols) continue;
        // Ящик не должен наезжать на остров.
        if (overlapsIsland(col, BOX_CELLS)) continue;
        // Строки перебираются по кругу со случайным сдвигом: если место
        // есть, ящик встанет, а не зависит от случайной попытки.
        for (let attempt = 0; attempt < rowCount; attempt++) {
          const row = rowMin + (rowStart + attempt) % rowCount;
          if (placeBox(col, row)) return true;
        }
      }
      return false;
    }

    for (let zone = 0; zone < boxCount; zone++) {
      const colMin = Math.max(
        BOX_EDGE_MARGIN_CELLS,
        Math.floor(zone * zoneWidth)
      );
      const colMax = Math.min(
        cols - BOX_CELLS - BOX_EDGE_MARGIN_CELLS,
        Math.floor((zone + 1) * zoneWidth) - 1
      );
      const rowMin = BOX_EDGE_MARGIN_CELLS;
      // Ящики стоят в теле стены: верхний ряд поля занят полоской.
      const rowMax = bodyRows - BOX_CELLS - BOX_EDGE_MARGIN_CELLS;
      if (colMax < colMin || rowMax < rowMin) continue;

      // Колонки-кандидаты: сначала середина зоны, потом от неё к краям.
      // Так ящик не липнет к краю зоны, но всё равно попадает в зону, даже
      // если середину перекрыл остров.
      const midCol = Math.round((colMin + colMax) / 2);
      const candidates = [];
      const maxShift = Math.max(midCol - colMin, colMax - midCol);
      for (let d = 0; d <= maxShift; d++) {
        const left = midCol - d;
        const right = midCol + d;
        if (left >= colMin) candidates.push(left);
        if (d > 0 && right <= colMax) candidates.push(right);
      }
      if (placeBoxNear(candidates, rowMin, rowMax)) continue;

      // В своей зоне места нет: ищем рядом с ней, чтобы ящик не пропал.
      const near = [];
      for (let d = 1; d <= BOX_ZONE_SEARCH_CELLS; d++) {
        near.push(colMin - d, colMax + d);
      }
      placeBoxNear(near, rowMin, rowMax);
    }

    // --- Стена: юниты вместо отдельных клеток ---
    // Вокруг острова остаётся пустой зазор в ISLAND_BLOCK_GAP_CELLS колонок:
    // блоки вплотную к стене острова шарику неудобно уничтожать.
    const islandCols = new Set();
    for (const isl of level.islands) {
      const from = Math.max(0, isl.col - ISLAND_BLOCK_GAP_CELLS);
      const to = Math.min(cols - 1, isl.col + isl.widthCells - 1 + ISLAND_BLOCK_GAP_CELLS);
      for (let c = from; c <= to; c++) {
        islandCols.add(c);
      }
    }

    // Маска занятых клеток: ящики и зазор вокруг островов. В этих клетках
    // стены не будет, поэтому ареалы юнитов сюда не встают.
    // Маска считается в координатах тела стены: её верх — ряд 0, а в
    // координатах поля это ряд 1 (ряд 0 поля занят полоской).
    const occupied = new Uint8Array(cols * bodyRows);
    for (const key of occupiedCells) {
      const r = Math.floor(key / cols);
      const c = key % cols;
      if (r < 1 || r >= rows) continue;
      occupied[(r - 1) * cols + c] = 1;
    }
    for (let r = 0; r < bodyRows; r++) {
      for (const c of islandCols) occupied[r * cols + c] = 1;
    }

    // Стена собирается из юнитов: в центре ареалов стоят крупные блоки,
    // вокруг них — мелкие, всё остальное — обычные одиночные блоки.
    // Тело стены начинается на ряд ниже верха поля: над ним лежит полоска.
    // Юниты строятся в координатах тела стены, поэтому верх тела — это
    // верх поля плюс одна клетка. Сдвиг рядов на поле делает уже сам
    // level.js: так стена не зависит от того, какой units.js лежит в кэше.
    const wall = Jumper.units.buildWall({
      cols,
      rows: bodyRows,
      topY: topY + cell,
      cell,
      gap: UNIT_GAP_PX,
      blockSize: block,
      random: levelRandom,
      levelNumber: stage?.wallLevel ?? currentLevel,
      minUnits: stage?.units ?? 0,
      occupied,
      // Колонка старта шарика: рядом с ней ареалов нет.
      startCol: Math.floor((world.mapW / 2) / cell),
    });
    // Перевод юнитов в координаты поля: полоска занимает ряд 0, тело
    // стены начинается с ряда 1. Координата Y у юнитов уже верная.
    for (const unit of wall.units) unit.row += 1;
    level.units = wall.units;
    level.blocks = wall.blocks;

    // --- Полоска поверх стены ---
    // Она накрывает все прочные юниты (их верх не должен торчать) и
    // добавляет сверху случайные декоративные блоки. Из-за этого верх
    // стены неровный: перепад в один блок.
    const unitCols = new Set();
    for (const unit of level.units) {
      for (let c = unit.col; c < unit.col + unit.size; c++) {
        if (c >= 0 && c < cols) unitCols.add(c);
      }
    }
    for (const b of buildWallCap(cols, topY, cell, block, levelRandom, unitCols, islandCols)) {
      level.blocks.push(b);
    }

    // Противники ставятся после стены: их клетки выталкивают блоки, а не
    // вырезаются из генерации заранее.
    if ((!stage || stage.enemies) && Jumper.enemies && Jumper.enemies.spawnLevel) {
      Jumper.enemies.spawnLevel({
        cols,
        rows,
        topY,
        cell,
        blockSize: block,
        random: levelRandom,
      });
    }

    level.blockCountsByCol = new Array(cols).fill(0);
    for (const b of level.blocks) {
      const c = Math.round((b.x - 0) / cell);
      if (c >= 0 && c < cols) level.blockCountsByCol[c] += 1;
    }
    // Острова считаются непустыми колонками: подсветка пустых колонок их не берёт.
    for (const isl of level.islands) {
      for (let c = isl.col; c < isl.col + isl.widthCells; c++) {
        if (c >= 0 && c < cols) level.blockCountsByCol[c] = rows;
      }
    }
    ui.boxGlowBars = [];
    ui.boxGlowDirty = true;
    ui.boxGlowFillStyle = null;
    ui.boxGlowFillStyleHits = -1;
    level.totalBlocks = level.blocks.length;
    level.destroyedThisLevel = 0;
    level.damagedThisLevel = 0;
    level.score = 0;
    Jumper.missions.begin();
  }

  // Записывает текущий уровень в адресную строку.
  function updateUrlLevel() {
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('level', String(currentLevel));
      window.history.replaceState(null, '', url.toString());
    } catch (err) {
      // На file:// браузер может запретить replaceState: это не критично.
    }
  }

  // Начинает новый уровень и сбрасывает временные эффекты.
  function startNewLevel(options) {
    const advance = !options || options.advance !== false;
    if (advance) {
      currentLevel = Math.min(LEVEL_MAX, currentLevel + 1);
      level.number = currentLevel;
      updateUrlLevel();
    }
    // Высота стены зависит от уровня: земля стоит на месте, растёт только
    // верх стены — вместе с полоской поверх неё.
    applyFieldRows();
    updateMapSize();
    buildLevel();

    // Жизни и платформы чёрного ящика живут только на текущем уровне.
    fx.lives = 0;
    level.platforms = [];

    world.cameraY = CAMERA_TOP_MARGIN + ball.radius * 2;
    ui.trailCount = 0;
    ui.trailHead = 0;
    ui.trailLife = TRAIL_DURATION;
    ui.indicatorRadius = 0;

    bonuses.active = [];
    bonuses.on = null;
    Jumper.bonuses.resetBonusTimer();

    fx.miniBalls = [];
    fx.miniBallsLeft = 0;
    fx.miniBallQueue = 0;
    fx.miniBallLevel = 1;
    fx.labels = [];
    // Круги взрывов живут только на текущем уровне.
    fx.blasts = [];
    fx.infection = null;
    fx.purpleActive = false;
    fx.purpleTimeLeft = 0;
    fx.purpleEnding = false;
    fx.purpleDurationMs = PURPLE_DURATION_MS;
    fx.purpleRadiusPx = purpleRadiusFor(world.cell);
    fx.purpleLevel = 1;
    fx.arcadeActive = false;
    fx.arcadeBalls = [];
    fx.arcadeBallsLeft = 0;
    fx.arcadeTotalBalls = ARCADE_TOTAL_BALLS;
    fx.arcadeMaxBalls = ARCADE_MAX_BALLS;
    fx.arcadeBallRadius = arcadeBallRadiusFor(world.cell, 0);
    fx.arcadeBallSpeed = ARCADE_BALL_SPEED_MIN;
    fx.arcadeBlastCells = ARCADE_BLAST_CELLS_MIN;
    fx.whiteActive = false;
    fx.whiteCharges = 0;
    fx.whiteImpact = null;
    fx.whiteRadiusMultiplier = WHITE_RADIUS_MULTIPLIER;
    fx.blackPlatformBlocks = BLACK_PLATFORM_BLOCKS_MIN;
    ui.boxGlowHits = 0;
    ui.boxGlowMaxHits = BOX_GLOW_HITS;
    ui.boxLevelButtons = [];

    // Бомба и оглушение шарика живут только на текущем уровне.
    fx.bomb = null;
    fx.bombCircles = [];
    fx.bombShards = [];
    fx.bombFlash = 0;
    fx.lastStrike = null;
    fx.ballStunned = false;
    fx.ballStunTime = 0;

    // Молния начинается заново: шариков молнии нет, эффект выключен.
    Jumper.ability.reset();

    ui.activePointerId = null;
    ui.activeTapX = 0;

    ball.x = world.mapW / 2;
    ball.y = -ball.radius;
    ball.vx = 0;
    ball.vy = 0;
    ball.airborne = true;
    ball.jumpsLeft = MAX_JUMPS;
    ball.bouncesLeft = BOUNCE_COUNT;
    ball.touchedGround = false;
    ball.landed = false;
    ball.power = POWER_MIN;
    ball.falling = false;
    ball.skyJumpBoost = 1;

    // Камера показывает середину карты, где стартует шарик.
    world.cameraX = clampCameraX(world.mapW / 2 - world.canvasW / 2);

    ui.gameState = 'playing';
  }

  // Пересобирает текущий уровень, не меняя его номер.
  function rebuildLevel() {
    startNewLevel({ advance: false });
  }

  // Меняет номер уровня и пересобирает карту.
  function setLevel(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return currentLevel;
    currentLevel = Math.min(LEVEL_MAX, Math.max(LEVEL_MIN, Math.trunc(n)));
    level.number = currentLevel;
    updateUrlLevel();
    rebuildLevel();
    return currentLevel;
  }

  // Показывает итоговый процент разрушения уровня.
  function showLevelComplete() {
    const percent = level.totalBlocks > 0
      ? Math.round((level.destroyedThisLevel / level.totalBlocks) * 100)
      : 0;
    ui.levelPercent = 0;
    Jumper.missions.update();
    ui.boxLevelButtons = [];
    ui.levelPercentTarget = percent;
    ui.gameState = 'levelComplete';
  }

  Jumper.level = {
    resize,
    buildLevel,
    startNewLevel,
    rebuildLevel,
    setLevel,
    getLevel: () => currentLevel,
    getMapCols,
    showLevelComplete,
    refreshStripeLayout: updateStripeLayout,
  };
})();
