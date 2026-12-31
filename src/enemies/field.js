window.Jumper = window.Jumper || {};

(() => {
  const { world, level, ui } = Jumper.state;
  const { ENEMY_SIZE_CELLS, ENEMY_SHADOW_SPREAD } = Jumper.config;
  const SIZE = ENEMY_SIZE_CELLS || 3;

  Jumper.enemies = Jumper.enemies || {};

  // ============================================================
  // ПОЛЕ ПРОТИВНИКОВ: СДВИГ БЛОКОВ СТЕНЫ
  // ============================================================
  //
  // Растение, мина и затемнитель занимают квадрат SIZE×SIZE клеток.
  // Чтобы освободить под них место, блоки стены выталкиваются в
  // ближайшие свободные клетки: сначала вверх, потом в бок. Если
  // свободного места нет, блок убирается с поля (без очков).
  // Составные юниты, попавшие под сдвиг, разбираются на одиночные
  // клетки — как при телепорте.

  function cellSize() {
    return Jumper.utils.cellSize();
  }

  function blockSize() {
    return Jumper.utils.blockSize();
  }

  function colsCount() {
    return Jumper.utils.colsCount();
  }

  function rowsCount() {
    return world.fieldRows;
  }

  // Строит карту занятости блоков и клеток, куда блоки ставить нельзя:
  // острова с зазором, ящики, все противники и шахты мин под ними.
  function buildField() {
    const cell = cellSize();
    const cols = colsCount();
    const rows = rowsCount();
    const topY = world.groundTopY;
    const minRow = rows - (world.blockRows ?? rows);
    const occ = new Map();

    for (const b of level.blocks) {
      const c = Math.round(b.x / cell);
      const r = Math.round((b.y - topY) / cell);
      if (c < 0 || c >= cols || r < minRow || r >= rows) continue;
      occ.set(r * cols + c, b);
    }

    const forbidden = new Set();
    // Ряды выше стены отрицательные: они тоже заняты противниками (мины
    // и затемнители над стеной) и в рост растения не пускают.
    const mark = (c, r) => {
      if (c < 0 || c >= cols || r >= rows) return;
      forbidden.add(r * cols + c);
    };

    // Острова и пустой зазор вокруг них.
    const gap = Jumper.config.ISLAND_BLOCK_GAP_CELLS || 1;
    for (const isl of level.islands || []) {
      const from = Math.max(0, isl.col - gap);
      const to = Math.min(cols - 1, isl.col + isl.widthCells - 1 + gap);
      for (let c = from; c <= to; c++) {
        for (let r = minRow; r < rows; r++) mark(c, r);
      }
    }

    // Ящики.
    const boxCells = Jumper.config.BOX_CELLS || 3;
    for (const box of level.boxes || []) {
      const c0 = Math.round(box.x / cell);
      const r0 = Math.round((box.y - topY) / cell);
      for (let r = r0; r < r0 + boxCells; r++) {
        for (let c = c0; c < c0 + boxCells; c++) mark(c, r);
      }
    }

    // Противники: их клетки (в том числе над стеной) и шахты мин
    // (от мины до низа поля) заняты.
    for (const enemy of level.enemies || []) {
      if (enemy.type === 'plant') {
        for (const seg of enemy.segments) markRect(seg.col, seg.row, Math.round(seg.width/cell), Math.round(seg.height/cell), mark);
      } else if (enemy.type === 'mine') {
        markRect(enemy.col, enemy.targetRow, SIZE, rows - enemy.targetRow, mark);
      } else if (enemy.type === 'darkener') {
        for (const slot of enemy.cells) {
          if (!slot.active) continue;
          const left = Math.floor(slot.x / cell - .5);
          const right = Math.ceil(slot.x / cell - .5);
          for (let c = left; c <= right; c++) {
            mark(c, enemy.row);
            if (slot.dy) mark(c, enemy.row + Math.sign(slot.dy));
          }
        }
      }
    }

    return { cell, cols, rows, minRow, topY, occ, forbidden };
  }

  function markRect(col, row, w, h, mark) {
    for (let r = row; r < row + h; r++) {
      for (let c = col; c < col + w; c++) mark(c, r);
    }
  }

  // Разбирает составные юниты, у которых хотя бы одна клетка сдвигается:
  // движется клетка, а не юнит целиком. Остальные клетки юнита становятся
  // обычными одиночными блоками, чтобы не осталось висящей ссылки на юнит.
  function decomposeUnitsFor(blocks) {
    const touched = new Set();
    for (const b of blocks) {
      if (b.unit) touched.add(b.unit);
    }
    if (touched.size === 0) return;

    const size = blockSize();
    for (const b of level.blocks) {
      if (!b.unit || !touched.has(b.unit)) continue;
      b.unit = null;
      b.hp = 1;
      b.maxHp = 1;
      b.width = size;
      b.height = size;
    }
    for (let i = level.units.length - 1; i >= 0; i--) {
      if (touched.has(level.units[i])) level.units.splice(i, 1);
    }
  }

  // Пересчитывает число блоков по колонкам: по нему работают подсветка
  // пустых колонок и кэши отрисовки стены.
  function rebuildColumnCounts() {
    const cols = colsCount();
    const rows = rowsCount();
    const cell = cellSize();
    level.blocksVersion += 1;
    level.blockCountsByCol = new Array(cols).fill(0);
    for (const b of level.blocks) {
      const c = Math.round(b.x / cell);
      if (c >= 0 && c < cols) level.blockCountsByCol[c] += 1;
    }
    for (const isl of level.islands || []) {
      for (let c = isl.col; c < isl.col + isl.widthCells; c++) {
        if (c >= 0 && c < cols) level.blockCountsByCol[c] = rows;
      }
    }
    ui.boxGlowDirty = true;
  }

  // Освобождает прямоугольник клеток (col, row, w, h): блоки из него
  // переезжают в ближайшие свободные клетки. Возвращает число блоков,
  // которым не нашлось места (они убраны с поля).
  function clearRect(col, row, w, h) {
    const field = buildField();
    const { cell, cols, rows, topY, occ, forbidden } = field;
    const c0 = Math.max(0, col);
    const c1 = Math.min(cols, col + w);
    const r0 = Math.max(0, row);
    const r1 = Math.min(rows, row + h);
    if (c0 >= c1 || r0 >= r1) return 0;

    const clearKeys = new Set();
    const sources = [];
    for (let r = r0; r < r1; r++) {
      for (let c = c0; c < c1; c++) {
        const key = r * cols + c;
        clearKeys.add(key);
        const b = occ.get(key);
        if (b) {
          occ.delete(key);
          sources.push({ block: b, col: c, row: r });
        }
      }
    }
    if (sources.length === 0) return 0;

    decomposeUnitsFor(sources.map((s) => s.block));
    // Верхние блоки сдвигаются первыми и освобождают клетки нижним.
    sources.sort((a, b) => (a.row - b.row) || (a.col - b.col));

    const size = blockSize();
    const discarded = new Set();
    for (const src of sources) {
      const b = src.block;
      let bestKey = -1;
      let bestScore = Infinity;
      for (let r = 0; r < rows; r++) {
        const dy = src.row - r;
        const rowBase = r * cols;
        for (let c = 0; c < cols; c++) {
          const key = rowBase + c;
          if (occ.has(key) || forbidden.has(key) || clearKeys.has(key)) continue;
          const dx = c - src.col;
          // Приоритет направлений: вверх → вверх-вбок → вбок → вниз.
          // Внутри направления выбирается ближайшая клетка.
          const adx = Math.abs(dx);
          let score;
          if (dy > 0) {
            score = Math.sqrt(adx * adx + dy * dy) + (adx > 0 ? 0.3 : 0);
          } else if (dy === 0) {
            score = adx + 1.2;
          } else {
            score = Math.sqrt(adx * adx + dy * dy) + 2.5;
          }
          if (score < bestScore) {
            bestScore = score;
            bestKey = key;
          }
        }
      }
      if (bestKey < 0) {
        discarded.add(b);
        continue;
      }
      const bc = bestKey % cols;
      const br = Math.floor(bestKey / cols);
      b.x = bc * cell;
      b.y = topY + br * cell;
      b.width = size;
      b.height = size;
      occ.set(bestKey, b);
    }

    if (discarded.size > 0) {
      let write = 0;
      for (let i = 0; i < level.blocks.length; i++) {
        const b = level.blocks[i];
        if (!discarded.has(b)) level.blocks[write++] = b;
      }
      level.blocks.length = write;
      level.totalBlocks = Math.max(0, (level.totalBlocks || 0) - discarded.size);
    }

    rebuildColumnCounts();
    return discarded.size;
  }

  // Можно ли поставить квадрат противника в эти клетки: в пределах поля
  // по ширине и по высоте (ряд может быть отрицательным — над стеной) и
  // без пересечения с островами, ящиками, другими противниками и их
  // шахтами. Блоки стены не мешают — они выталкиваются.
  function canPlaceRect(col, row, w, h) {
    const field = buildField();
    if (col < 0 || col + w > field.cols || row + h > field.rows) return false;
    for (let r = row; r < row + h; r++) {
      for (let c = col; c < col + w; c++) {
        if (field.forbidden.has(r * field.cols + c)) return false;
      }
    }
    return true;
  }

  // Клетки для проверки размещения без учёта самих противников: нужно
  // генератору, когда противники ещё только расставляются. Ряды выше
  // стены отрицательные и тоже проверяются.
  function rectFreeWith(col, row, w, h, occupied) {
    const cols = colsCount();
    const rows = rowsCount();
    if (col < 0 || col + w > cols || row + h > rows) return false;
    for (let r = row; r < row + h; r++) {
      for (let c = col; c < col + w; c++) {
        if (occupied.has(r * cols + c)) return false;
      }
    }
    return true;
  }

  function occupyRect(col, row, w, h, occupied) {
    const cols = colsCount();
    for (let r = row; r < row + h; r++) {
      for (let c = col; c < col + w; c++) occupied.add(r * cols + c);
    }
  }

  // На время вылета все мины используют одну карту занятости.
  let shaftField;
  // Высота насыпи убывает примерно на два ряда за колонку.
  function ejectRows(col, row, width, height) {
    if (!shaftField || shaftField.version !== level.blocksVersion ||
        shaftField.topY !== world.groundTopY || shaftField.blocks !== level.blocks) {
      shaftField = buildField();
      shaftField.blocks = level.blocks;
      shaftField.version = level.blocksVersion;
    }
    const { cell, cols, rows, minRow, topY, occ, forbidden } = shaftField;
    const moved = [];
    for (let r = row + height - 1; r >= row; r--) {
      for (let i = 0; i < width; i++) {
        const b = occ.get(r * cols + col + i);
        if (!b) continue;
        const side = i * 2 < width ? -1 : 1;
        let best = Infinity, destCol, destRow;
        for (let d = 1; d < cols && d * 2 < best; d++) {
          for (let sign = 1; sign >= -1; sign -= 2) {
            const c = side * sign < 0 ? col - d : col + width - 1 + d;
            if (c < 0 || c >= cols) continue;
            for (let y = rows - 1; y >= minRow; y--) {
              const key = y * cols + c;
              if (occ.has(key) || forbidden.has(key)) continue;
              const score = d * 2 + Math.max(0, -y) + (sign < 0 ? 2 : 0);
              if (score < best) {
                best = score;
                destCol = c;
                destRow = y;
              }
              break;
            }
          }
        }
        if (best === Infinity) continue;
        occ.delete(r * cols + col + i);
        moved.push(b);
        b.x = destCol * cell;
        b.y = topY + destRow * cell;
        occ.set(destRow * cols + destCol, b);
      }
    }
    if (!moved.length) return;
    decomposeUnitsFor(moved);
    rebuildColumnCounts();
    shaftField.version = level.blocksVersion;
  }

  Jumper.enemies.field = {
    buildField,
    releaseShaftField() { shaftField = null; },
    ejectRows,
    destroyRows: ejectRows,
    size: SIZE,
    clearRect,
    canPlaceRect,
    rectFreeWith,
    occupyRect,
    rebuildColumnCounts,
    shadowSpread: ENEMY_SHADOW_SPREAD || 0.45,
  };
})();
