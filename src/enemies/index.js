window.Jumper = window.Jumper || {};

(() => {
  const cfg = Jumper.config;
  const { world, level, fx, ui } = Jumper.state;

  const SIZE = cfg.ENEMY_SIZE_CELLS || 2;
  const CELLS_PER_ENEMY = cfg.ENEMY_CELLS_PER_ENEMY || 70;
  const COUNT_MIN = cfg.ENEMY_COUNT_MIN || 1;
  const COUNT_MAX = cfg.ENEMY_COUNT_MAX || 3;
  const MINE_ZONE_ROWS = cfg.ENEMY_MINE_ZONE_ROWS || 3;
  const DARKENER_GAP_ROWS = cfg.ENEMY_DARKENER_GAP_ROWS || 2;
  const DARKENER_ZONE_ROWS = cfg.ENEMY_DARKENER_ZONE_ROWS || 3;
  const ALL_TYPES = ['plant', 'mine', 'darkener'];

  Jumper.enemies = Jumper.enemies || {};
  const enemies = Jumper.enemies;

  // ?enemies=plant,mine,darkener — включить только эти типы;
  // ?enemies=none — выключить противников совсем.
  function enabledTypes() {
    let raw = null;
    try {
      raw = new URLSearchParams(window.location.search).get('enemies');
    } catch (err) {
      raw = null;
    }
    if (raw === null) return ALL_TYPES.slice();
    const normalized = String(raw).trim().toLowerCase();
    if (normalized === 'all') return ALL_TYPES.slice();
    if (normalized === 'none') return [];
    const list = [];
    for (const part of String(raw).split(',')) {
      const type = part.trim().toLowerCase();
      if (ALL_TYPES.includes(type) && !list.includes(type)) list.push(type);
    }
    return list;
  }

  function enemyCountForCols(cols) {
    const raw = Math.round(cols / CELLS_PER_ENEMY);
    return Math.max(COUNT_MIN, Math.min(COUNT_MAX, raw));
  }

  // Занятые клетки: ряды могут быть и выше стены (отрицательные), чтобы
  // мины и затемнители не перекрывали друг друга над полем.
  function markLocal(occupied, cols, rows, col, row, w, h) {
    for (let r = row; r < row + h; r++) {
      if (r >= rows) continue;
      for (let c = col; c < col + w; c++) {
        if (c >= 0 && c < cols) occupied.add(r * cols + c);
      }
    }
  }

  // Сбрасывает противников уровня (при пересборке карты или новом уровне).
  function resetLevel() {
    if (!level.enemies) level.enemies = [];
    level.enemies.length = 0;
    solidScratch.length = 0;
  }

  // Создаёт противников на уже собранной стене. Места общие для всех
  // типов: без островов, ящиков, стартовой колонки и наложения друг на
  // друга. Затемнители от мин не зависят и ставятся своей полосой выше.
  function spawnLevel(options) {
    resetLevel();
    const types = enabledTypes();
    if (types.length === 0) return;
    if (!enemies.plant || !enemies.mine || !enemies.darkener || !enemies.field) return;

    const opts = options || {};
    const cell = Jumper.utils.cellSize();
    const cols = Jumper.utils.colsCount();
    const rows = world.fieldRows;
    const topY = world.groundTopY;
    const random = typeof opts.random === 'function' ? opts.random : Math.random;
    const count = enemyCountForCols(cols);

    // Занятые клетки: острова с зазором, ящики, стартовая зона и уже
    // поставленные противники вместе с шахтами мин.
    const occupied = new Set();
    const gap = cfg.ISLAND_BLOCK_GAP_CELLS || 1;
    for (const isl of level.islands || []) {
      markLocal(
        occupied, cols, rows,
        isl.col - gap, 0,
        isl.widthCells + gap * 2, rows
      );
    }
    const boxCells = cfg.BOX_CELLS || 3;
    for (const box of level.boxes || []) {
      const c = Math.round(box.x / cell);
      const r = Math.round((box.y - topY) / cell);
      markLocal(occupied, cols, rows, c, r, boxCells, boxCells);
    }
    // Стартовая зона: шарик падает в середине карты, там противников нет.
    const centerCol = Math.floor(cols / 2);
    markLocal(occupied, cols, rows, centerCol - 4, 0, 9, rows);

    const field = enemies.field;
    const free = (col, row, w, h) => field.rectFreeWith(col, row, w, h, occupied);

    // --- Растения: корень 2×2 в самом низу поля ---
    if (types.includes('plant')) {
      const row = rows - SIZE;
      for (let i = 0; i < count; i++) {
        const candidates = [];
        for (let c = 0; c <= cols - SIZE; c++) {
          if (free(c, row, SIZE, SIZE)) candidates.push(c);
        }
        if (candidates.length === 0) break;
        const col = candidates[Math.floor(random() * candidates.length)];
        const enemy = enemies.plant.create(col, row);
        prepareEnemy(enemy);
        level.enemies.push(enemy);
        markLocal(occupied, cols, rows, col, row, SIZE, SIZE);
      }
    }

    // --- Мины: садятся выше стены блоков, вылетая снизу ---
    // Ряды выше стены отрицательные: верхний край стены — ряд 0.
    // Самая низкая мина стоит вплотную над стеной: targetRow = -SIZE.
    const mineMaxRow = -SIZE;
    const mineMinRow = mineMaxRow - (MINE_ZONE_ROWS - 1);
    if (types.includes('mine')) {
      for (let i = 0; i < count; i++) {
        const candidates = [];
        for (let r = mineMinRow; r <= mineMaxRow; r++) {
          for (let c = 0; c <= cols - SIZE; c++) {
            // Свободна и сама мина, и вся шахта под ней до низа поля.
            if (free(c, r, SIZE, rows - r)) candidates.push({ col: c, row: r });
          }
        }
        if (candidates.length === 0) break;
        const spot = candidates[Math.floor(random() * candidates.length)];
        const enemy = enemies.mine.create(spot.col, spot.row);
        prepareEnemy(enemy);
        level.enemies.push(enemy);
        // Шахта под миной остаётся пустой и защищена от сдвигов.
        markLocal(occupied, cols, rows, spot.col, spot.row, SIZE, rows - spot.row);
      }
    }

    // --- Затемнители: самостоятельная зона выше мин, через пустой зазор ---
    if (types.includes('darkener')) {
      // Желаемая зона: на SIZE рядов выше зазора над зоной мин.
      const wantedMaxRow = mineMinRow - DARKENER_GAP_ROWS - SIZE;
      const wantedMinRow = wantedMaxRow - (DARKENER_ZONE_ROWS - 1);
      // Потолок неба: сколько рядов над верхним краем стены помещается в
      // кадр при камере в покое. Выше него затемнитель ушёл бы за верхний
      // край экрана, поэтому зона прижимается к потолку неба, а не выходит
      // за него; при нехватке места зона сжимается, но остаётся выше мин.
      const skyRows = Math.max(SIZE, Math.floor((topY - cell) / cell));
      const darkMinRow = Math.min(-SIZE, Math.max(wantedMinRow, -skyRows));
      const darkMaxRow = Math.min(-SIZE, Math.max(darkMinRow, wantedMaxRow));
      for (let i = 0; i < count; i++) {
        const candidates = [];
        for (let r = darkMinRow; r <= darkMaxRow; r++) {
          for (let c = 0; c <= cols - SIZE; c++) {
            if (free(c, r, SIZE, SIZE)) candidates.push({ col: c, row: r });
          }
        }
        if (candidates.length === 0) break;
        const spot = candidates[Math.floor(random() * candidates.length)];
        const enemy = enemies.darkener.create(spot.col, spot.row);
        prepareEnemy(enemy);
        level.enemies.push(enemy);
        markLocal(occupied, cols, rows, spot.col, spot.row, SIZE, SIZE);
      }
    }

    if (level.enemies.length > 0) field.rebuildColumnCounts();
  }

  function prepareEnemy(enemy) {
    enemy.kind = 'enemy';
    enemy.enemy = enemy;
    if (enemy.type === 'mine') enemy.part = 'mine';
    if (enemy.type === 'darkener') enemy.part = 'darkener';
  }

  function removeEnemy(enemy) {
    const idx = level.enemies.indexOf(enemy);
    if (idx !== -1) level.enemies.splice(idx, 1);
  }

  // Переиспользуемый список твёрдых частей противников для поиска опоры
  // шарика. У растения твёрдые — каждый сегмент 2×2, у мины и
  // затемнителя — сам блок 2×2. Летящая мина не твёрдая.
  const solidScratch = [];
  function solidList() {
    solidScratch.length = 0;
    for (const enemy of level.enemies || []) {
      if (enemy.type === 'plant') {
        for (const seg of enemy.segments) solidScratch.push(seg);
      } else if (enemy.type === 'mine') {
        if (enemy.state === 'armed') solidScratch.push(enemy);
      } else {
        solidScratch.push(enemy);
      }
    }
    return solidScratch;
  }

  // Реакция на приземление шарика на противника. true — шарик уже
  // отброшен (мина), обычный отскок не нужен.
  function onBallLand(piece) {
    const enemy = piece && piece.enemy ? piece.enemy : piece;
    if (!enemy || !level.enemies || !level.enemies.includes(enemy)) return false;

    if (enemy.type === 'mine') {
      removeEnemy(enemy);
      if (enemies.mine && enemies.mine.launchBall) enemies.mine.launchBall(enemy);
      return true;
    }

    if (enemy.type === 'plant') {
      if (enemies.plant.cut(enemy, piece) && enemy.segments.length === 0) {
        removeEnemy(enemy);
      }
      return false;
    }

    if (enemy.type === 'darkener') {
      const cx = enemy.x + enemy.width / 2;
      const cy = enemy.y + enemy.height / 2;
      for (let i = 0; i < 16; i++) {
        const angle = Math.random() * Math.PI * 2;
        const speed = 40 + Math.random() * 120;
        fx.particles.push({
          x: cx + (Math.random() - 0.5) * enemy.width * 0.6,
          y: cy + (Math.random() - 0.5) * enemy.height * 0.6,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 25,
          life: 460,
          born: ui.nowMs,
          size: 1.5 + Math.random() * 2.5,
          color: cfg.ENEMY_COLOR_DARKENER_EDGE || '#b388ff',
        });
      }
      removeEnemy(enemy);
      return false;
    }
    return false;
  }

  // Обновляет растения и летящие мины. Затемнитель статичен.
  function updateEnemies(dt) {
    const list = level.enemies;
    if (!list || list.length === 0) return;
    for (let i = list.length - 1; i >= 0; i--) {
      const enemy = list[i];
      if (enemy.type === 'plant' && enemies.plant) enemies.plant.update(enemy, dt);
      else if (enemy.type === 'mine' && enemies.mine) enemies.mine.update(enemy, dt);
    }
  }

  // Сдвигает всех противников вместе с миром при изменении размера окна.
  function shiftY(deltaY) {
    if (!deltaY || !level.enemies) return;
    for (const enemy of level.enemies) {
      if (enemy.type === 'plant') {
        enemy.y += deltaY;
        for (const seg of enemy.segments) seg.y += deltaY;
      } else if (enemy.type === 'mine') {
        enemy.y += deltaY;
        enemy.targetY += deltaY;
        enemy.startY += deltaY;
      } else {
        enemy.y += deltaY;
      }
    }
  }

  function drawEnemies(cam) {
    for (const enemy of level.enemies || []) {
      if (enemy.type === 'plant' && enemies.plant) enemies.plant.draw(enemy, cam);
      else if (enemy.type === 'mine' && enemies.mine) enemies.mine.draw(enemy, cam);
      else if (enemy.type === 'darkener' && enemies.darkener) enemies.darkener.draw(enemy, cam);
    }
  }

  function hasActiveShadows() {
    if (!enemies.darkener || !enemies.darkener.isShadowActive || !enemies.darkener.shadowShape) return false;
    for (const enemy of level.enemies || []) {
      if (enemy.type === 'darkener' && enemies.darkener.isShadowActive(enemy)) return true;
    }
    return false;
  }

  // Исключает конусы активных теней из области отрисовки мира: всё, что
  // попало в конус, становится невидимым. Прямоугольник и конусы лежат в
  // мировых координатах кадра (как и отрисовка мира), конусы обходятся в
  // обратную сторону — правило nonzero вырезает их из прямоугольника.
  function clipOutsideShadows(ctx, cam) {
    if (!hasActiveShadows()) return;
    ctx.beginPath();
    ctx.rect(-100000, -100000, 200000, 200000);
    for (const enemy of level.enemies || []) {
      if (enemy.type !== 'darkener') continue;
      if (!enemies.darkener.isShadowActive(enemy)) continue;
      const s = enemies.darkener.shadowShape(enemy);
      const topY = s.topY + cam;
      const bottomY = s.bottomY + cam;
      ctx.moveTo(s.cx - s.halfTop, topY);
      ctx.lineTo(s.cx + s.lean - s.halfBottom, bottomY);
      ctx.lineTo(s.cx + s.lean + s.halfBottom, bottomY);
      ctx.lineTo(s.cx + s.halfTop, topY);
      ctx.closePath();
    }
    ctx.clip();
  }

  function drawShadows(cam) {
    if (!enemies.darkener) return;
    for (const enemy of level.enemies || []) {
      if (enemy.type === 'darkener') enemies.darkener.drawShadow(enemy, cam);
    }
  }

  function getDebugState() {
    return (level.enemies || []).map((enemy) => ({
      type: enemy.type,
      col: enemy.col,
      row: enemy.row,
      state: enemy.state || 'idle',
      segments: enemy.type === 'plant' ? enemy.segments.length : undefined,
    }));
  }

  enemies.resetLevel = resetLevel;
  enemies.spawnLevel = spawnLevel;
  enemies.solidList = solidList;
  enemies.onBallLand = onBallLand;
  enemies.updateEnemies = updateEnemies;
  enemies.shiftY = shiftY;
  enemies.drawEnemies = drawEnemies;
  enemies.hasActiveShadows = hasActiveShadows;
  enemies.clipOutsideShadows = clipOutsideShadows;
  enemies.drawShadows = drawShadows;
  enemies.getDebugState = getDebugState;
  enemies.getEnabledTypes = enabledTypes;
})();
