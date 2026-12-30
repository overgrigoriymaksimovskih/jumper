window.Jumper = window.Jumper || {};

(() => {
  const { BOX_CELLS, ISLAND_BLOCK_GAP_CELLS } = Jumper.config;
  const { world, level, ui, ball } = Jumper.state;

  Jumper.boxes = Jumper.boxes || {};

  // Последняя раскладка пула: границы тела и его колонки.
  // Нужны для отладочной проверки.
  const pools = [];

  // Перестраивает рельеф всего уровня: все блоки карты собираются в один
  // пул — прямоугольник во всю высоту области блоков, с центром в ящике.
  //
  // Как это работает:
  //  - пул растёт от ящика в обе стороны, пока в него не влезут все блоки;
  //  - если с одной стороны места не хватает (край карты), этот кусок
  //    переносится на другую сторону;
  //  - колонки островов и пустой зазор вокруг них остаются пустыми: вплотную
  //    к стене острова блоки уничтожать неудобно;
  //  - ящики остаются на своих местах: блоки их обходят и не засыпают.
  //
  // Инварианты:
  //  - число блоков на карте не меняется;
  //  - в каждой колонке пула блоки стоят подряд снизу вверх;
  //  - блоки не выходят за пределы области блоков;
  //  - ящики не двигаются.
  function teleportBlocks(box) {
    pools.length = 0;
    const cell = Jumper.utils.cellSize();
    const cols = Jumper.utils.colsCount();
    const topY = world.blockTopY ?? world.groundTopY;
    const rows = world.blockRows ?? world.fieldRows;
    // Юниты разбираются до клеток: телепорт переставляет клетки по одной,
    // а цельный юнит переставить нельзя.
    decomposeUnits();
    const blocks = level.blocks;
    const total = blocks.length;
    if (total === 0 || rows <= 0) return;

    // --- Острова и зазор вокруг них: блоки туда не встают ---
    const islandCols = new Set();
    const noBlockCols = new Set();
    for (const isl of level.islands) {
      for (let c = isl.col; c < isl.col + isl.widthCells; c++) {
        if (c >= 0 && c < cols) islandCols.add(c);
      }
      // Зазор вокруг острова: как при генерации уровня.
      const from = Math.max(0, isl.col - ISLAND_BLOCK_GAP_CELLS);
      const to = Math.min(cols - 1, isl.col + isl.widthCells - 1 + ISLAND_BLOCK_GAP_CELLS);
      for (let c = from; c <= to; c++) {
        if (c >= 0 && c < cols) noBlockCols.add(c);
      }
    }

    // --- Клетки, занятые ящиками: блоки туда не встают ---
    // Ящики остаются на своих местах, пул просто обходит их.
    const holeRows = new Array(cols);
    for (const bx of level.boxes) {
      const c0 = Math.round(bx.x / cell);
      const r0 = Math.round((bx.y - topY) / cell);
      for (let c = c0; c < c0 + BOX_CELLS; c++) {
        if (c < 0 || c >= cols) continue;
        if (!holeRows[c]) holeRows[c] = new Set();
        for (let r = r0; r < r0 + BOX_CELLS; r++) {
          if (r < 0 || r >= rows) continue;
          holeRows[c].add(r);
        }
      }
    }

    // Координаты противников отсчитываются от исходной стены.
    if (level.enemies?.length && Jumper.enemies?.field?.buildField) {
      const field = Jumper.enemies.field.buildField();
      for (const key of field.forbidden) {
        const r = Math.floor(key / cols);
        const c = key - r * cols;
        const dest = r + rows - world.fieldRows;
        if (dest < 0 || dest >= rows || noBlockCols.has(c)) continue;
        if (!holeRows[c]) holeRows[c] = new Set();
        holeRows[c].add(dest);
      }
    }

    // --- Границы пула: растём от ящика в обе стороны ---
    const boxCol = Math.max(0, Math.min(cols - BOX_CELLS, Math.round(box.x / cell)));
    let from = boxCol;
    let to = boxCol + BOX_CELLS - 1;
    let capacity = 0;
    for (let c = from; c <= to; c++) capacity += columnCapacity(noBlockCols, holeRows, c, rows);
    while (capacity < total) {
      const canLeft = from > 0;
      const canRight = to < cols - 1;
      if (!canLeft && !canRight) break;
      // Места не хватило с одной стороны — этот кусок идёт на другую.
      if (canLeft) {
        from -= 1;
        capacity += columnCapacity(noBlockCols, holeRows, from, rows);
      }
      if (canRight) {
        to += 1;
        capacity += columnCapacity(noBlockCols, holeRows, to, rows);
      }
    }

    // --- Раскладка блоков: колонки пула слева направо, в каждой снизу вверх ---
    const topRow = new Int32Array(cols).fill(-1);
    let index = 0;
    for (let c = from; c <= to && index < total; c++) {
      if (noBlockCols.has(c)) continue;
      const blocked = holeRows[c];
      for (let r = rows - 1; r >= 0 && index < total; r--) {
        if (blocked && blocked.has(r)) continue;
        const b = blocks[index++];
        b.x = c * cell;
        b.y = topY + r * cell;
        topRow[c] = r;
      }
    }

    // --- Шарик мог остаться внутри нового рельефа: выносим его наверх ---
    liftBall(from, to, cols, cell, topY, rows, topRow, islandCols);

    rebuildColumnCounts(cols, cell, rows);

    pools.push({ from, to, center: boxCol, columns: to - from + 1 });
  }

  // Разбирает составные юниты на одиночные блоки: юнит целиком
  // переставить нельзя, а телепорт двигает клетки по одной. После разбора
  // на стене остаются обычные блоки с одной жизнью.
  function decomposeUnits() {
    if (!level.units || level.units.length === 0) return;
    const size = Jumper.utils.blockSize();
    for (const b of level.blocks) {
      if (!b.unit) continue;
      b.unit = null;
      b.hp = 1;
      b.maxHp = 1;
      b.width = size;
      b.height = size;
    }
    level.units.length = 0;
  }

  // Сколько блоков помещается в колонку: зазор у острова и клетки,
  // занятые ящиками, обходятся.
  function columnCapacity(noBlockCols, holeRows, c, rows) {
    if (noBlockCols.has(c)) return 0;
    const blocked = holeRows[c];
    return blocked ? rows - blocked.size : rows;
  }

  // Верх поверхности в колонке: у острова — его вершина, у блоков — верх
  // самого верхнего блока.
  function surfaceY(c, topY, rows, cell, topRow, islandCols) {
    if (islandCols.has(c)) return world.groundTopY;
    if (topRow[c] < 0) return topY + rows * cell;
    return topY + topRow[c] * cell;
  }

  // Выносит шарик на поверхность пула: внутри нового рельефа он застрял бы.
  function liftBall(from, to, cols, cell, topY, rows, topRow, islandCols) {
    if (!ball) return;
    const bc = Math.max(0, Math.min(cols - 1, Math.floor(ball.x / cell)));
    // Опора в колонке шарика: блоки или остров.
    const hasSupport = (c) => c >= from && c <= to && (topRow[c] >= 0 || islandCols.has(c));
    let c = bc;
    if (!hasSupport(c)) {
      // Шарик остался вне пула или над пустым зазором: ищем ближайшую
      // колонку с опорой, иначе он сразу падает.
      c = -1;
      for (let d = 1; d <= cols; d++) {
        const right = bc + d;
        if (hasSupport(right)) { c = right; break; }
        const left = bc - d;
        if (hasSupport(left)) { c = left; break; }
      }
      if (c < 0) return;
    }
    const surface = surfaceY(c, topY, rows, cell, topRow, islandCols);
    if (c !== bc) {
      ball.x = c * cell + cell / 2;
      ball.y = surface - ball.radius;
      ball.vy = 0;
      return;
    }
    if (ball.y + ball.radius > surface) {
      ball.y = surface - ball.radius;
      if (ball.vy > 0) ball.vy = 0;
    }
  }

  // Пересчитывает число блоков в колонках: по нему работает подсветка
  // пустых колонок.
  function rebuildColumnCounts(cols, cell, rows) {
    // Блоки переехали в другие колонки: кэши, привязанные к раскладке
    // блоков (например, индекс колонок для меток), должны пересобраться.
    level.blocksVersion += 1;
    level.blockCountsByCol = new Array(cols).fill(0);
    for (const b of level.blocks) {
      const c = Math.round(b.x / cell);
      if (c >= 0 && c < cols) level.blockCountsByCol[c] += 1;
    }
    // Острова считаются непустыми колонками.
    for (const isl of level.islands) {
      for (let c = isl.col; c < isl.col + isl.widthCells; c++) {
        if (c >= 0 && c < cols) level.blockCountsByCol[c] = rows;
      }
    }
    ui.boxGlowDirty = true;
  }

  Jumper.boxes.teleport = { teleportBlocks, pools };
})();
