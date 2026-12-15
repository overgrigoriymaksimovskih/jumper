window.Jumper = window.Jumper || {};

(() => {
  const {
    blockSizeFor,
    blockGapFor,
    bonusRadiusFor,
    UNIT_FLASH_MS,
    BLOCK_DEPTH_RAMP_MAX,
    CAMERA_HEADROOM,
    CAMERA_TOP_MARGIN,
    CAMERA_X_MAP_MARGIN_RATIO,
    CAMERA_X_MAP_MARGIN_MIN,
    CAMERA_X_MAP_MARGIN_MAX,
  } = Jumper.config;
  const { world, level, fx, ui, ball } = Jumper.state;

  // Размер клетки сетки блоков: он считается от физики прыжков при
  // построении мира и дальше не меняется.
  const cellSize = () => world.cell;
  // Размер блока и зазора внутри клетки.
  const blockSize = () => blockSizeFor(world.cell);
  const blockGap = () => blockGapFor(world.cell);
  // Радиус бонуса-усилителя в пикселях.
  const bonusRadius = () => bonusRadiusFor(world.cell);

  // Число колонок всей карты: карта шире экрана, в шарике блоков больше.
  const colsCount = () =>
    world.mapCols > 0 ? world.mapCols : Math.ceil(world.canvasW / cellSize());

  // Направление полёта: левая половина экрана — влево, правая — вправо.
  // Касание задано в экранных координатах, поэтому и половина экрана
  // считается в них.
  const flightDirection = () =>
    ui.activeTapX < world.screenW / 2 ? -1 : 1;

  // Запас камеры за краем карты: у края поля шарик не упирается в край
  // экрана, поэтому рядом с ним можно поставить палец и оттолкнуть шарик.
  // На карте шириной в один экран запаса нет: поле занимает весь экран.
  const cameraMapMargin = () => {
    if (world.mapW <= world.canvasW) return 0;
    return Math.max(
      CAMERA_X_MAP_MARGIN_MIN,
      Math.min(CAMERA_X_MAP_MARGIN_MAX, world.canvasW * CAMERA_X_MAP_MARGIN_RATIO)
    );
  };

  // Запас до жёсткого ведения камерой: сколько шарик может подняться над
  // землёй, прежде чем камера начнёт вести его к верхнему краю кадра.
  // Запас одинаков на всех устройствах — поведение камеры задаётся от
  // земли, а не от нуля мира, который стоит на разной высоте над полем.
  // На низких экранах шарик не должен уходить за верхний край кадра,
  // поэтому там запас меньше.
  const cameraHeadroom = () =>
    Math.min(
      CAMERA_HEADROOM,
      world.groundTopY - ball.radius * 2 - CAMERA_TOP_MARGIN
    );

  // Границы горизонтальной камеры: карта плюс запас за краями.
  const cameraXBounds = () => {
    const margin = cameraMapMargin();
    // Карта уже помещается в экран: держим её по центру.
    if (world.mapW <= world.canvasW) {
      const center = (world.mapW - world.canvasW) / 2;
      return { min: center, max: center };
    }
    return {
      min: -margin,
      max: Math.max(0, world.mapW - world.canvasW) + margin,
    };
  };

  // Наносит урон блокам, подходящим под предикат, и убирает разрушенные.
  // damage — сколько прочности снимается за одно попадание:
  //   1 — прочный блок теряет единицу прочности и остаётся на месте;
  //   Infinity — блок уничтожается сразу.
  // fromInfection — блоки снимаются заражением: счётчики заражения
  //   в этом случае ведёт сам вызывающий код.
  // onDamage(block) — вызывается для каждого повреждённого блока.
  // Возвращает { destroyed, damaged }.
  //
  // Составные юниты живут по своим правилам: урон получает не клетка, а
  // юнит целиком. Сколько клеток юнита накрыл удар — столько жизней он
  // снимет. Когда жизни кончились, юнит распадается на детей: его клетки
  // заменяются клетками частей, поэтому в разрушенные они не идут.
  // Мгновенный урон (бомбы, молния) убирает юнит целиком.
  function removeBlocks(predicate, fromInfection, damage, onDamage) {
    const dmg = damage === undefined ? Infinity : damage;
    const cell = cellSize();
    const cols = colsCount();
    const blocks = level.blocks;
    const removedCols = new Set();
    // Попадания по составным юнитам: юнит и число накрытых клеток.
    const unitHits = new Map();
    let write = 0;
    let destroyed = 0;
    let damaged = 0;

    // Сжатие массива на месте: без новых массивов и лишней сборки мусора.
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i];
      if (!predicate(b)) {
        blocks[write] = b;
        write += 1;
        continue;
      }

      // Урона нет: блок остаётся как есть.
      if (dmg <= 0) {
        blocks[write] = b;
        write += 1;
        continue;
      }

      // Клетка составного юнита: урон получает юнит, а не клетка.
      // Клетка пока остаётся на месте — что с ней будет, решает юнит.
      if (b.unit) {
        const hit = unitHits.get(b.unit);
        if (hit) hit.cells += 1;
        else unitHits.set(b.unit, { cells: 1 });
        blocks[write] = b;
        write += 1;
        continue;
      }

      // Прочный блок выдержал удар: снимаем прочность, но оставляем на месте.
      const hp = b.hp === undefined ? 1 : b.hp;
      if (dmg < hp) {
        // Прочность снимается не чаще раза в кадр. Иначе два источника
        // урона за один кадр (удар шарика и заражение, например) снимают
        // две прочности сразу, и блок умирает, минуя серое состояние.
        // ui.nowMs меняется один раз за кадр, поэтому это метка кадра.
        if (b.damageFrame !== ui.nowMs) {
          b.hp = hp - dmg;
          b.damageFrame = ui.nowMs;
          damaged += 1;
          if (onDamage) onDamage(b);
        }
        blocks[write] = b;
        write += 1;
        continue;
      }

      // Блок сбит до конца. Если он уже получал урон в этом кадре, удар
      // пропускается: блок должен побыть в сером состоянии хотя бы кадр.
      // Мгновенный урон (бомбы) блок всё же ломает сразу.
      if (dmg < Infinity && b.damageFrame === ui.nowMs) {
        blocks[write] = b;
        write += 1;
        continue;
      }

      destroyed += 1;
      const c = Math.round((b.x - 0) / cell);
      if (c >= 0 && c < cols) {
        level.blockCountsByCol[c] = Math.max(0, level.blockCountsByCol[c] - 1);
        removedCols.add(c);
      }
      if (!fromInfection && fx.infection) {
        const idx = fx.infection.infected.findIndex((e) => e.block === b);
        if (idx !== -1) {
          fx.infection.infected.splice(idx, 1);
          fx.infection.maxInfected = Math.max(0, fx.infection.maxInfected - 1);
        }
      }
    }

    blocks.length = write;

    // Урон юнитам: одни получают потери жизней, другие распадаются на
    // детей, третьи исчезают целиком.
    if (unitHits.size > 0) {
      const result = applyUnitHits(unitHits, dmg, onDamage, removedCols);
      destroyed += result.destroyed;
      damaged += result.damaged;
      if (result.changed) level.blocksVersion += 1;
    }

    if (destroyed > 0) level.blocksVersion += 1;
    level.destroyedThisLevel += destroyed;
    level.totalDestroyed += destroyed;
    level.damagedThisLevel += damaged;
    if (removedCols.size > 0) ui.boxGlowDirty = true;
    return { destroyed, damaged };
  }

  // Заглушка блока для обратного вызова об уроне: по ней искры летят
  // из центра юнита, а не из отдельной клетки.
  function unitMarker(unit) {
    return {
      x: unit.x,
      y: unit.y,
      width: unit.width,
      height: unit.height,
      hp: unit.lives,
      maxHp: unit.maxLives,
      unit,
    };
  }

  // Применяет урон попавшим юнитам. Урон идёт по юниту: сколько клеток
  // накрыл удар, столько жизней снимается. Юнит, у которого жизни
  // кончились, распадается на детей — его клетки заменяются клетками
  // детей, поэтому разрушенными они не считаются. Мгновенный урон
  // (бомбы, молния) убирает юнит целиком: его клетки исчезают.
  function applyUnitHits(unitHits, dmg, onDamage, removedCols) {
    const topY = world.groundTopY;
    const cell = cellSize();
    const gap = blockGap();
    const size = blockSize();
    let destroyed = 0;
    let damaged = 0;
    let changed = false;

    // Юниты, которые распадаются на детей.
    const split = [];
    // Юниты, уничтоженные мгновенно: их клетки исчезают целиком.
    const vapor = new Set();

    for (const [unit, hit] of unitHits) {
      // Юнит уже рассыпался: трогать его нельзя.
      if (unit.lives <= 0) continue;

      // Мгновенный урон: юнит исчезает целиком.
      if (dmg === Infinity) {
        vapor.add(unit);
        continue;
      }

      // За кадр юнит получает урон один раз: два источника урона за кадр
      // (удар шарика и заражение, например) не снимают две порции сразу.
      if (unit.damageFrame === ui.nowMs) continue;

      const amount = hit.cells * dmg;
      if (amount >= unit.lives) {
        split.push(unit);
        continue;
      }
      unit.lives -= amount;
      unit.damageFrame = ui.nowMs;
      unit.flashUntil = ui.nowMs + UNIT_FLASH_MS;
      damaged += 1;
      if (onDamage) onDamage(unitMarker(unit));
    }

    if (split.length === 0 && vapor.size === 0) {
      return { destroyed, damaged, changed };
    }

    // Клетки мёртвых юнитов убираются, на их место встают дети.
    const dead = new Set(split);
    const blocks = level.blocks;
    let write = 0;
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i];
      const u = b.unit;
      if (u && (dead.has(u) || vapor.has(u))) continue;
      blocks[write] = b;
      write += 1;
    }
    blocks.length = write;
    changed = true;

    // Мгновенно уничтоженные юниты: их клетки исчезли — они разрушены.
    for (const unit of vapor) {
      destroyed += unit.size * unit.size;
      const idx = level.units.indexOf(unit);
      if (idx !== -1) level.units.splice(idx, 1);
      // Юнит занимает size колонок, в каждой по size клеток.
      for (let c = unit.col; c < unit.col + unit.size; c++) {
        if (c < 0 || c >= level.blockCountsByCol.length) continue;
        level.blockCountsByCol[c] = Math.max(0, level.blockCountsByCol[c] - unit.size);
        removedCols.add(c);
      }
    }

    // Распавшиеся юниты: на их место встают дети.
    for (const unit of split) {
      const children = Jumper.units.splitUnit(level.units, unit, topY, cell, gap);
      const idx = level.units.indexOf(unit);
      // Одиночные дети становятся обычными блоками, составные — юнитами.
      const composite = [];
      const singles = [];
      for (const child of children) {
        if (child.size > 1) composite.push(child);
        else singles.push(child);
      }
      if (idx !== -1) level.units.splice(idx, 1, ...composite);
      else level.units.push(...composite);
      for (const child of composite) {
        for (const cb of Jumper.units.blocksForUnit(child, topY, cell, size)) {
          blocks.push(cb);
        }
      }
      for (const child of singles) {
        blocks.push({
          x: child.col * cell,
          y: topY + child.row * cell,
          width: size,
          height: size,
          hp: 1,
          maxHp: 1,
        });
      }
    }

    return { destroyed, damaged, changed };
  }

  // ============================================================
  // ГЛУБИНА БЛОКА В СТЕНЕ
  // ============================================================
  //
  // Глубина — это расстояние от клетки до ближайшей пустой клетки. За
  // краями стены тоже пусто, поэтому блок на периметре (верх, низ, края
  // карты) имеет глубину 1, следующий слой — 2, и так далее до середины
  // стены, где блоки лежат «в куче».
  //
  // По глубине блок темнеет: край остаётся базового цвета, середина
  // стены чуть темнее. Глубина считается по текущей форме стены, поэтому
  // при разрушении новый край сразу становится светлым.
  //
  // Карта пересчитывается только когда стена изменилась (счётчик
  // level.blocksVersion), то есть один раз на разрушение, а не каждый кадр.

  const depthMap = { data: null, corner: null, cols: 0, rows: 0, version: -1, max: 0 };

  // Расстояние до ближайшей пустой клетки для каждой клетки стены.
  // Пустая клетка — 0, занятая — число слоёв до края.
  function computeWallDepth(cols, rows) {
    const cell = cellSize();
    const topY = world.groundTopY;
    const dist = new Uint8Array(cols * rows);

    // Пустые клетки — расстояние 0, занятые — пока бесконечность:
    // расстояние до края стены ещё не посчитано.
    for (const b of level.blocks) {
      const c = Math.round(b.x / cell);
      const r = Math.round((b.y - topY) / cell);
      if (c < 0 || c >= cols || r < 0 || r >= rows) continue;
      dist[r * cols + c] = 255;
    }

    // Прямой проход: сверху вниз, слева направо. Над стеной пусто,
    // поэтому верхний ряд сразу глубины 1. Бока карты пустотой не
    // считаются: стена, дошедшая до края карты, мысленно продолжается
    // за него, поэтому край у неё не настоящий и обводки не получает.
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        if (dist[i] === 0) continue;
        let d = dist[i];
        if (c > 0) d = Math.min(d, dist[i - 1] + 1);
        if (r > 0) {
          d = Math.min(d, dist[i - cols] + 1);
          if (c > 0) d = Math.min(d, dist[i - cols - 1] + 1);
          if (c + 1 < cols) d = Math.min(d, dist[i - cols + 1] + 1);
        }
        if (r === 0) d = 1;
        dist[i] = d;
      }
    }

    // Обратный проход: снизу вверх, справа налево. Под стеной пусто,
    // поэтому нижний ряд тоже глубины 1.
    let max = 0;
    for (let r = rows - 1; r >= 0; r--) {
      for (let c = cols - 1; c >= 0; c--) {
        const i = r * cols + c;
        if (dist[i] === 0) continue;
        let d = dist[i];
        if (c + 1 < cols) d = Math.min(d, dist[i + 1] + 1);
        if (r + 1 < rows) {
          d = Math.min(d, dist[i + cols] + 1);
          if (c + 1 < cols) d = Math.min(d, dist[i + cols + 1] + 1);
          if (c > 0) d = Math.min(d, dist[i + cols - 1] + 1);
        }
        if (r === rows - 1) d = 1;
        dist[i] = d;
        if (d > max) max = d;
      }
    }

    return { data: dist, corner: computeCornerMask(dist, cols, rows), max };
  }

  // Угловые блоки: блок, который упирается в диагональный край стены.
  // В такой точке сходятся три блока, и тот, что граничит с обоими
  // остальными, отмечен: он наполовину краевой, наполовину глубокий,
  // поэтому рисуется усреднённым цветом.
  //
  // Угол — это квадрат 2×2, где заняты три клетки, а четвёртая пуста.
  // Блок напротив пустой клетки по диагонали и есть угловой.
  function computeCornerMask(dist, cols, rows) {
    const mask = new Uint8Array(cols * rows);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        if (dist[i] === 0) continue;
        // Пустая клетка по диагонали и два соседа по стороне.
        if (r > 0 && c > 0
          && dist[i - cols - 1] === 0
          && dist[i - 1] > 0
          && dist[i - cols] > 0) {
          mask[i] = 1;
          continue;
        }
        if (r > 0 && c + 1 < cols
          && dist[i - cols + 1] === 0
          && dist[i + 1] > 0
          && dist[i - cols] > 0) {
          mask[i] = 1;
          continue;
        }
        if (r + 1 < rows && c > 0
          && dist[i + cols - 1] === 0
          && dist[i - 1] > 0
          && dist[i + cols] > 0) {
          mask[i] = 1;
          continue;
        }
        if (r + 1 < rows && c + 1 < cols
          && dist[i + cols + 1] === 0
          && dist[i + 1] > 0
          && dist[i + cols] > 0) {
          mask[i] = 1;
        }
      }
    }
    return mask;
  }

  // Карта глубин стены: пересчитывается при изменении стены.
  function wallDepth() {
    const cols = colsCount();
    const rows = world.fieldRows;
    if (!depthMap.data
      || depthMap.cols !== cols
      || depthMap.rows !== rows
      || depthMap.version !== level.blocksVersion) {
      const computed = computeWallDepth(cols, rows);
      depthMap.data = computed.data;
      depthMap.corner = computed.corner;
      depthMap.max = computed.max;
      depthMap.cols = cols;
      depthMap.rows = rows;
      depthMap.version = level.blocksVersion;
    }
    return depthMap.data;
  }

  // Маска угловых блоков: пересчитывается вместе с картой глубин.
  function wallDepthCorner() {
    wallDepth();
    return depthMap.corner;
  }

  // Ширина градиента: сколько шагов от края до самого тёмного оттенка.
  // Переход короткий — шаг между двумя соседними клетками, поэтому при
  // BLOCK_DEPTH_RAMP_MAX = 1 тёмный оттенок наступает во второй клетке.
  function wallDepthRamp() {
    return Math.max(1, Math.min(BLOCK_DEPTH_RAMP_MAX, depthMap.max - 1));
  }

  // Добавляет точку в хвост шарика, перезаписывая самую старую.
  function pushTrailPoint(x, y, born) {
    const len = ui.trail.length;
    const idx = (ui.trailHead + ui.trailCount) % len;
    const p = ui.trail[idx];
    p.x = x;
    p.y = y;
    p.born = born;
    if (ui.trailCount < len) {
      ui.trailCount += 1;
    } else {
      ui.trailHead = (ui.trailHead + 1) % len;
    }
  }

  // Убирает из хвоста точки, которые отцвели.
  function trimTrail(nowMs, life) {
    const len = ui.trail.length;
    while (ui.trailCount > 0 && nowMs - ui.trail[ui.trailHead].born > life) {
      ui.trailHead = (ui.trailHead + 1) % len;
      ui.trailCount -= 1;
    }
  }

  // Возвращает последнюю точку хвоста или null.
  function lastTrailPoint() {
    if (ui.trailCount === 0) return null;
    return ui.trail[(ui.trailHead + ui.trailCount - 1) % ui.trail.length];
  }

  Jumper.utils = { cellSize, blockSize, blockGap, bonusRadius, colsCount, flightDirection, cameraMapMargin, cameraHeadroom, cameraXBounds, removeBlocks, wallDepth, wallDepthCorner, wallDepthRamp, pushTrailPoint, trimTrail, lastTrailPoint };
})();
