window.Jumper = window.Jumper || {};

(() => {
  const cfg = Jumper.config;
  const { world, level, fx, ui } = Jumper.state;

  const SIZE = cfg.ENEMY_SIZE_CELLS || 3;
  const reach = cfg.DARKENER_SIDE_CELLS || 14;
  const CELLS_PER_ENEMY = cfg.ENEMY_CELLS_PER_ENEMY || 70;
  const COUNT_MIN = cfg.ENEMY_COUNT_MIN || 1;
  const COUNT_MAX = cfg.ENEMY_COUNT_MAX || 3;
  const MINE_ZONE_ROWS = cfg.ENEMY_MINE_ZONE_ROWS || 3;
  const DARKENER_GAP_ROWS = cfg.ENEMY_DARKENER_GAP_ROWS || 9;
  const DARKENER_ZONE_ROWS = cfg.ENEMY_DARKENER_ZONE_ROWS || 10;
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

    // --- Растения: корень 3×3 в самом низу поля ---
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
      // Под низким потолком сдвигаем всю полосу вниз, сохраняя перепад высот.
      // Нижний край кнопки меню — 72 экранных пикселя. При тесном небе приоритет у зазора над минами.
      const hud = 76 / (world.viewScale || 1);
      const available = Math.floor((topY - hud) / cell) - 1;
      const skyRows = Math.max(2, Math.min(Math.floor(topY / cell) - 1, Math.max(2 - mineMinRow, available)));
      const target = mineMinRow - DARKENER_GAP_ROWS - 2;
      const highest = Math.max(-skyRows, target - DARKENER_ZONE_ROWS + 1);
      const lowest = Math.max(highest, Math.min(mineMinRow - 2, Math.max(target, highest + 3)));
      const spots = [];
      for (let i = 0; i < count; i++) {
        const heights = [];
        for (let r = highest; r <= lowest; r++) {
          let separation = 3;
          for (const used of spots) separation = Math.min(separation, Math.abs(r - used.row));
          heights.push({ row: r, score: separation + random() });
        }
        heights.sort((a, b) => b.score - a.score);
        let spot = null;
        for (const { row } of heights) {
          const candidates = [];
          for (let c = reach; c < cols - reach; c++) {
            if (spots.some(p => Math.abs(c - p.col) <= reach)) continue;
            if (free(c - reach, row - 1, 1 + 2 * reach, 3)) candidates.push(c);
          }
          if (!candidates.length) continue;
          spot = { col: candidates[Math.floor(random() * candidates.length)], row };
          break;
        }
        if (!spot) break;
        spots.push(spot);
        const enemy = enemies.darkener.create(spot.col, spot.row, random);
        prepareEnemy(enemy);
        level.enemies.push(enemy);
        markLocal(occupied, cols, rows, spot.col - reach, spot.row - 1, 1 + 2 * reach, 3);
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
  // шарика. У затемнителя опорой служит только живое красное ядро.
  const solidScratch = [];
  function solidList() {
    solidScratch.length = 0;
    for (const enemy of level.enemies || []) {
      if (enemy.type === 'plant') {
        for (const seg of enemy.segments) solidScratch.push(seg);
      } else if (enemy.type === 'mine') {
        if (enemy.state === 'armed') solidScratch.push(enemy);
      } else if (enemy.type === 'darkener' && enemy.hp > 0) {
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
      if (enemies.darkener.hit && !enemies.darkener.hit(enemy, piece)) return false;
      const cx = enemy.x + enemy.width / 2;
      const cy = enemy.y + enemy.height / 2;
      for (let i = 0; i < 5; i++) {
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
          color: '#ff243d',
        });
      }
      if (!enemy.count) removeEnemy(enemy);
      return false;
    }
    return false;
  }

  function passThroughCells(x, y) {
    for (let i = level.enemies.length - 1; i >= 0; i--) {
      const enemy = level.enemies[i];
      if (enemy.type !== 'darkener') continue;
      enemies.darkener.passThrough(enemy, x, y);
      if (!enemy.hp && !enemy.count) removeEnemy(enemy);
    }
  }

  // Проверка по ближайшей точке корня, включая касание угла.
  function hitPlants(cx, cy, rx, ry = rx, source) {
    if (!(rx > 0 && ry > 0)) return;
    for (let i = level.enemies.length - 1; i >= 0; i--) {
      const e = level.enemies[i];
      if (e.type !== 'plant' || source?.has(e)) continue;
      const dx = Math.max(0, e.x-cx, cx-e.x-e.width) / rx;
      const dy = Math.max(0, e.y-cy, cy-e.y-e.height) / ry;
      if (dx*dx + dy*dy > 1) continue;
      source?.add(e);
      onBallLand(e);
    }
  }

  // Обновляем вылет мин и восстановление секций до роста растений.
  function updateEnemies(dt) {
    const list = level.enemies;
    if (!list || list.length === 0) return;
    for (let i = list.length - 1; i >= 0; i--) {
      const enemy = list[i];
      if (enemy.type === 'mine' && enemies.mine) enemies.mine.update(enemy, dt);
      if (enemy.type === 'darkener') enemies.darkener.update?.(enemy, dt);
    }
    // После вылета мин все корни используют одну карту за шаг.
    let field;
    for (const enemy of list) {
      if (enemy.type !== 'plant' || !enemies.plant) continue;
      if (!field && enemy.growTimer <= dt) field = enemies.field.buildField();
      enemies.plant.update(enemy, dt, field);
    }
    if (field?.changed) enemies.field.rebuildColumnCounts();
  }

  // Сдвигает всех противников вместе с миром при изменении размера окна.
  function shiftY(deltaY) {
    if (!deltaY || !level.enemies) return;
    for (const enemy of level.enemies) {
      if (enemy.type === 'plant') {
        enemy.y += deltaY;
        for (const seg of enemy.segments) seg.y += deltaY;
        if (enemy.vines) for (const v of enemy.vines) v.y += deltaY;
      } else if (enemy.type === 'mine') {
        enemy.y += deltaY;
        enemy.targetY += deltaY;
        enemy.startY += deltaY;
      } else {
        enemy.y += deltaY;
      }
    }
  }

  function drawEnemies(cam, visibilityAt) {
    const ctx = Jumper.ctx;
    for (const enemy of level.enemies || []) {
      const alpha = visibilityAt ? visibilityAt(enemy.x + enemy.width / 2, enemy.y + enemy.height / 2) : 1;
      if (!alpha) continue;
      ctx.globalAlpha = alpha;
      if (enemy.type === 'plant' && enemies.plant) enemies.plant.draw(enemy, cam);
      else if (enemy.type === 'mine' && enemies.mine) enemies.mine.draw(enemy, cam);
      else if (enemy.type === 'darkener' && enemies.darkener) enemies.darkener.draw(enemy, cam);
    }
    ctx.globalAlpha = 1;
  }

  function hasActiveShadows() {
    if (!enemies.darkener || !enemies.darkener.isShadowActive || !enemies.darkener.shadowShape) return false;
    for (const enemy of level.enemies || []) {
      if (enemy.type === 'darkener' && enemies.darkener.isShadowActive(enemy)) return true;
    }
    return false;
  }

  // Клип только для полной тени. При переходе объекты плавно смешиваются с фоном.
  function clipOutsideShadows(cam) {
    const darkener = enemies.darkener;
    if (!darkener?.addShadowPath) return;
    const g = Jumper.ctx;
    for (const enemy of level.enemies || []) {
      if (enemy.type !== 'darkener' || !darkener.isShadowActive(enemy) || enemy.shape.strength < 1) continue;
      g.beginPath();
      g.rect(world.cameraX - 2, -2, world.canvasW + 4, world.canvasH + 4);
      darkener.addShadowPath(enemy, cam);
      g.clip('evenodd');
    }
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
      hp: enemy.hp,
      cells: enemy.count,
      segments: enemy.vines ? enemy.vines.length + 1 : undefined,
    }));
  }

  enemies.resetLevel = resetLevel;
  enemies.spawnLevel = spawnLevel;
  enemies.solidList = solidList;
  enemies.onBallLand = onBallLand;
  enemies.passThroughCells = passThroughCells;
  enemies.hitPlants = hitPlants;
  enemies.updateEnemies = updateEnemies;
  enemies.shiftY = shiftY;
  enemies.drawEnemies = drawEnemies;
  enemies.hasActiveShadows = hasActiveShadows;
  enemies.clipOutsideShadows = clipOutsideShadows;
  enemies.drawShadows = drawShadows;
  enemies.getDebugState = getDebugState;
  enemies.getEnabledTypes = enabledTypes;
})();
