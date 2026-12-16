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
    LONELY_MAX_BLOCKS,
    LONELY_MAX_WIDTH,
    LONELY_CLEARANCE_CELLS,
    SCORE_BLOCK,
    SCORE_LONELY_MULT,
    SCORE_FALL_TIERS,
    SCORE_LONELY_STEP,
    SCORE_LONELY_MAX_MULT,
    LABEL_LIFE_MS,
    LABEL_TARGET_SCREEN_RATIO,
    LABEL_GAP_PX,
    LABEL_MERGE_CELLS,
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
  // options — необязательный объект: fallHeight (в пикселях) — высота, с
  // которой шарик падал на стену. По ней считается множитель за одинокие
  // блоки: падение с большой высоты дороже, чем удар под ногами.
  // Возвращает { destroyed, damaged }.
  //
  // Составные юниты живут по своим правилам: урон получает не клетка, а
  // юнит целиком. Сколько клеток юнита накрыл удар — столько жизней он
  // снимет. Когда жизни кончились, юнит распадается на детей: его клетки
  // заменяются клетками частей, поэтому в разрушенные они не идут.
  // Мгновенный урон (бомбы, молния) убирает юнит целиком.
  function removeBlocks(predicate, fromInfection, damage, onDamage, options) {
    const dmg = damage === undefined ? Infinity : damage;
    const cell = cellSize();
    const cols = colsCount();
    const rows = world.fieldRows;
    const topY = world.groundTopY;
    const blocks = level.blocks;
    const removedCols = new Set();
    // Попадания по составным юнитам: юнит и число накрытых клеток.
    const unitHits = new Map();
    let write = 0;
    let destroyed = 0;
    let damaged = 0;
    // Карта стены снимается до разрушения: одиноким блок считается тот,
    // у которого и до удара вокруг было пусто.
    const lonely = lonelyMap();
    const lonelyMult = lonelyMultiplier(
      options && options.fallHeight ? options.fallHeight : 0
    );
    let lonelyKills = 0;
    let lonelyPoints = 0;
    // Убитые одинокие блоки: по ним собираются кластеры — на каждый
    // кластер выходит одна надпись.
    const lonelyCells = [];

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
      const r = Math.round((b.y - topY) / cell);
      // Очки: обычный блок стоит одно очко, одинокий — множитель за
      // высоту падения. Одиноким считается блок, у которого и до удара
      // вокруг было пусто.
      if (!b.unit && c >= 0 && c < cols && r >= 0 && r < rows
        && lonely[r * cols + c] === 1) {
        lonelyKills += 1;
        lonelyPoints += SCORE_BLOCK * lonelyMult;
        lonelyCells.push({ c, r, cx: b.x + b.width / 2, top: b.y });
      }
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

    // Очки за разрушенное: обычная клетка стоит одно очко, одинокая —
    // множитель за высоту падения.
    const gained = (destroyed - lonelyKills) * SCORE_BLOCK + lonelyPoints;
    if (gained > 0) {
      level.score += gained;
      level.totalScore += gained;
    }
    // Надписи за одинокие блоки: одна на кластер. Близкие надписи
    // объединяются, поэтому один кусочек даёт ровно одну плашку.
    if (lonelyKills > 0) {
      for (const cluster of clusterLonelyCells(lonelyCells)) {
        pushScoreLabel(
          cluster.x,
          cluster.top - LABEL_GAP_PX,
          cluster.count * SCORE_BLOCK * lonelyMult
        );
      }
    }

    if (removedCols.size > 0) ui.boxGlowDirty = true;
    return { destroyed, damaged };
  }

  // Группирует убитые одинокие блоки по кластерам: блоки, соприкасающиеся
  // по стороне, — один кусочек, на него одна надпись. Разные кусочки
  // разнесены пустотой, поэтому в один кластер они не слипнутся.
  // Возвращает список: { count, x, top } — где top — верх самого
  // верхнего блока кластера (надпись встаёт над ним).
  function clusterLonelyCells(cells) {
    const clusters = [];
    const used = new Uint8Array(cells.length);
    for (let i = 0; i < cells.length; i++) {
      if (used[i]) continue;
      used[i] = 1;
      const group = [cells[i]];
      for (let q = 0; q < group.length; q++) {
        const cur = group[q];
        for (let j = 0; j < cells.length; j++) {
          if (used[j]) continue;
          const other = cells[j];
          // Соседи по стороне: разница по горизонтали и вертикали — 1.
          if (Math.abs(other.c - cur.c) + Math.abs(other.r - cur.r) === 1) {
            used[j] = 1;
            group.push(other);
          }
        }
      }
      let sumX = 0;
      let top = Infinity;
      for (const b of group) {
        sumX += b.cx;
        if (b.top < top) top = b.top;
      }
      clusters.push({ count: group.length, x: sumX / group.length, top });
    }
    return clusters;
  }

  // Плашка с очками. Если рядом уже висит живая надпись, очки копятся в
  // неё: один кусочек, разбитый несколькими ударами, даёт одну плашку,
  // а не несколько одинаковых. Слияние ищет ближайшую надпись в
  // пределах LABEL_MERGE_CELLS клеток.
  //
  // Надпись улетает к верхней трети экрана: старт — на месте блока,
  // конец — на LABEL_TARGET_SCREEN_RATIO высоты экрана. Если блок уже
  // выше этой линии, надпись остаётся на месте.
  function pushScoreLabel(x, y, points) {
    const mergePx = LABEL_MERGE_CELLS * cellSize();
    let target = null;
    let best = Infinity;
    for (const label of fx.labels) {
      const dist = Math.max(Math.abs(label.x - x), Math.abs(label.y - y));
      if (dist > mergePx) continue;
      if (dist < best) {
        best = dist;
        target = label;
      }
    }
    if (target) {
      target.points += points;
      target.text = 'ЧИСТО! +' + target.points;
      // Плашка остаётся над самым верхним блоком группы.
      if (y < target.y) target.y = y;
      // Слияние продлевает жизнь плашки и даёт короткий толчок.
      // Положение не меняется: надпись не прыгает обратно к блоку.
      target.until = ui.nowMs + LABEL_LIFE_MS;
      target.pulse = ui.nowMs;
      return target;
    }
    // Стартовая и конечная точки в координатах экрана (в мировых пикселях).
    const fromY = y + world.cameraY;
    const toY = world.canvasH > 0
      ? Math.min(fromY, world.canvasH * LABEL_TARGET_SCREEN_RATIO)
      : fromY;
    const label = {
      x,
      y,
      fromY,
      toY,
      points,
      text: 'ЧИСТО! +' + points,
      born: ui.nowMs,
      until: ui.nowMs + LABEL_LIFE_MS,
      pulse: ui.nowMs,
    };
    fx.labels.push(label);
    return label;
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

  // --- Перекрытые блоки: тень от того, что лежит сверху ---
  //
  // Клетка перекрыта, если в её колонке выше есть занятая клетка: над
  // блоком что-то лежит, значит он в тени. Верх стены остаётся светлым,
  // всё, что под ним, уходит в тень на BLOCK_COVERED_DARKEN.
  //
  // Тень ложится только на блоки, которых касается краевой градиент:
  // на сам край стены (глубина 1) и на первую тёмную ступень под ним
  // (глубина ramp + 1). Внутренний массив стены градиент не задевает,
  // поэтому его цвет не меняется.
  //
  // Карта пересчитывается при изменении стены — так же, как карта глубин.
  const coveredState = { data: null, cols: 0, rows: 0, version: -1 };

  function coveredMap() {
    const cols = colsCount();
    const rows = world.fieldRows;
    if (!coveredState.data
      || coveredState.cols !== cols
      || coveredState.rows !== rows
      || coveredState.version !== level.blocksVersion) {
      const depth = wallDepth();
      coveredState.data = computeCovered(depth, cols, rows, wallDepthRamp());
      coveredState.cols = cols;
      coveredState.rows = rows;
      coveredState.version = level.blocksVersion;
    }
    return coveredState.data;
  }

  // Считает перекрытые клетки по карте глубин: в карте глубин нулевая
  // клетка — пустая, ненулевая — занятая.
  function computeCovered(depth, cols, rows, ramp) {
    const covered = new Uint8Array(cols * rows);
    // Глубина, до которой ещё действует краевой градиент.
    const limit = Math.max(1, ramp) + 1;
    // seen[c] — встречался ли уже блок в колонке c выше текущей строки.
    const seen = new Uint8Array(cols);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        if (depth[i] === 0) continue;
        if (seen[c] && depth[i] <= limit) covered[i] = 1;
        seen[c] = 1;
      }
    }
    return covered;
  }

  // ============================================================
  // ОХОТНИК: КАРТА ЗАНЯТОСТИ И ОДИНОКИЕ ГРУППЫ
  // ============================================================
  //
  // Одинокая группа — маленький кусочек стены, оторванный от остальной
  // стены. Группа подходит, если:
  //   — в ней не больше LONELY_MAX_BLOCKS блоков;
  //   — она занимает по ширине не больше LONELY_MAX_WIDTH клеток;
  //   — под ней пусто до самого низа поля (блок висит над пустотой);
  //   — вокруг неё пусто в радиусе LONELY_CLEARANCE_CELLS.
  //
  // Группы собираются из обычных блоков 1×1: они соприкасаются по стороне.
  // Клетки составных юнитов в группы не входят: юнит — это цельный сильный
  // блок, а не кусочек стены. Но в проверке пустоты вокруг они учитываются:
  // одинокий блок рядом с юнитом не одинок.
  //
  // Карта занятости и карта одиноких считаются по текущей форме стены и
  // пересобираются при её изменении (счётчик level.blocksVersion) — так же,
  // как карта глубин. Поэтому одинокие блоки видно заранее, а кайма
  // появляется сразу после разрушения.

  const lonelyState = { occupied: null, plain: null, lonely: null, cols: 0, rows: 0, version: -1 };

  // Занятые клетки стены: одна клетка — один бит. Считаются и клетки
  // составных юнитов: они тоже заняты.
  // Обычные блоки 1×1 помечаются отдельно: из них собираются группы.
  // Обе карты считаются за один проход по блокам.
  function computeMaps(cols, rows) {
    const cell = cellSize();
    const topY = world.groundTopY;
    const occupied = new Uint8Array(cols * rows);
    const plain = new Uint8Array(cols * rows);
    for (const b of level.blocks) {
      const c = Math.round(b.x / cell);
      const r = Math.round((b.y - topY) / cell);
      if (c < 0 || c >= cols || r < 0 || r >= rows) continue;
      occupied[r * cols + c] = 1;
      if (!b.unit) plain[r * cols + c] = 1;
    }
    return { occupied, plain };
  }

  // Одинокие группы: маленькие кусочки, оторванные от стены.
  function computeLonely(occupied, plain, cols, rows) {
    const lonely = new Uint8Array(cols * rows);
    const visited = new Uint8Array(cols * rows);
    const queue = [];
    const R = LONELY_CLEARANCE_CELLS;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const start = r * cols + c;
        if (!plain[start] || visited[start]) continue;

        // Группа: обычные блоки, соприкасающиеся по стороне.
        queue.length = 0;
        queue.push(start);
        visited[start] = 1;
        // Клетки группы нужны только кандидатам (их не больше
        // LONELY_MAX_BLOCKS), поэтому лишние не копим.
        const own = [];
        let count = 0;
        let minC = c, maxC = c, minR = r, maxR = r;
        for (let q = 0; q < queue.length; q++) {
          const idx = queue[q];
          count += 1;
          if (own.length < LONELY_MAX_BLOCKS) own.push(idx);
          const cr = (idx / cols) | 0;
          const cc = idx - cr * cols;
          if (count <= LONELY_MAX_BLOCKS) {
            if (cc < minC) minC = cc;
            if (cc > maxC) maxC = cc;
            if (cr < minR) minR = cr;
            if (cr > maxR) maxR = cr;
          }
          if (cc > 0 && plain[idx - 1] && !visited[idx - 1]) {
            visited[idx - 1] = 1;
            queue.push(idx - 1);
          }
          if (cc + 1 < cols && plain[idx + 1] && !visited[idx + 1]) {
            visited[idx + 1] = 1;
            queue.push(idx + 1);
          }
          if (cr > 0 && plain[idx - cols] && !visited[idx - cols]) {
            visited[idx - cols] = 1;
            queue.push(idx - cols);
          }
          if (cr + 1 < rows && plain[idx + cols] && !visited[idx + cols]) {
            visited[idx + cols] = 1;
            queue.push(idx + cols);
          }
        }

        // Слишком много блоков или слишком широкая группа — не одинокая.
        if (count > LONELY_MAX_BLOCKS) continue;
        if (maxC - minC + 1 > LONELY_MAX_WIDTH) continue;

        // Под группой должно быть пусто: в каждой её колонке снизу до
        // самого низа поля не должно быть ни одного блока.
        const colBottom = new Array(maxC - minC + 1).fill(-1);
        for (const idx of own) {
          const cr = (idx / cols) | 0;
          const cc = idx - cr * cols - minC;
          if (colBottom[cc] < cr) colBottom[cc] = cr;
        }
        let below = false;
        for (let i = 0; i < colBottom.length && !below; i++) {
          for (let cr = colBottom[i] + 1; cr < rows; cr++) {
            if (occupied[cr * cols + minC + i]) {
              below = true;
              break;
            }
          }
        }
        if (below) continue;

        // Вокруг группы должно быть пусто: ни одна чужая занятая клетка
        // не должна быть ближе R клеток (по Чебышёву) ни к одной клетки
        // группы. Множество клеток группы нужно только здесь — для
        // кандидатов, прошедших проверки выше.
        const ownSet = new Set(own);
        let clear = true;
        for (let cr = Math.max(0, minR - R); cr <= Math.min(rows - 1, maxR + R) && clear; cr++) {
          for (let cc = Math.max(0, minC - R); cc <= Math.min(cols - 1, maxC + R); cc++) {
            const idx = cr * cols + cc;
            if (!occupied[idx] || ownSet.has(idx)) continue;
            let near = false;
            for (const o of own) {
              const or = (o / cols) | 0;
              const oc = o - or * cols;
              if (Math.max(Math.abs(oc - cc), Math.abs(or - cr)) <= R) {
                near = true;
                break;
              }
            }
            if (!near) continue;
            clear = false;
            break;
          }
        }
        if (!clear) continue;

        for (const idx of own) lonely[idx] = 1;
      }
    }
    return lonely;
  }

  // Карта занятости стены: пересчитывается при изменении стены.
  function occupiedMap() {
    const cols = colsCount();
    const rows = world.fieldRows;
    if (!lonelyState.occupied
      || lonelyState.cols !== cols
      || lonelyState.rows !== rows
      || lonelyState.version !== level.blocksVersion) {
      const maps = computeMaps(cols, rows);
      lonelyState.occupied = maps.occupied;
      lonelyState.plain = maps.plain;
      lonelyState.lonely = computeLonely(
        maps.occupied, maps.plain, cols, rows
      );
      lonelyState.cols = cols;
      lonelyState.rows = rows;
      lonelyState.version = level.blocksVersion;
    }
    return lonelyState.occupied;
  }

  // Карта одиноких клеток: пересчитывается вместе с картой занятости.
  function lonelyMap() {
    occupiedMap();
    return lonelyState.lonely;
  }

  // Множитель за одинокий блок: чем выше шарик падал, тем больше очков.
  // Пороги — в клетках падения, каждый пройденный добавляет шаг.
  function lonelyMultiplier(fallHeight) {
    const cells = fallHeight / cellSize();
    let mult = SCORE_LONELY_MULT;
    for (const tier of SCORE_FALL_TIERS) {
      if (cells < tier) break;
      mult += SCORE_LONELY_STEP;
    }
    return Math.min(mult, SCORE_LONELY_MAX_MULT);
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

  Jumper.utils = { cellSize, blockSize, blockGap, bonusRadius, colsCount, flightDirection, cameraMapMargin, cameraHeadroom, cameraXBounds, removeBlocks, clusterLonelyCells, pushScoreLabel, wallDepth, wallDepthCorner, wallDepthRamp, coveredMap, occupiedMap, lonelyMap, lonelyMultiplier, pushTrailPoint, trimTrail, lastTrailPoint };
})();
