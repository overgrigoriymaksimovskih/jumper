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
  } = Jumper.config;
  const { world, level, fx, ui, ball } = Jumper.state;

  // Длительность импульса от удара: читается с запасом из старого кэша
  // config.js (смешанный кэш — см. AGENTS.md).
  const UNIT_HIT_ANIM_MS = typeof Jumper.config.UNIT_HIT_ANIM_MS === 'number'
    ? Jumper.config.UNIT_HIT_ANIM_MS
    : 340;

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
    const rows = world.blockRows ?? world.fieldRows;
    const topY = world.blockTopY ?? world.groundTopY;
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
    let lonelyX = 0;
    let lonelyY = 0;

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
        lonelyX += b.x + b.width / 2;
        lonelyY += b.y + b.height / 2;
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
    // Надпись за одинокие блоки: одна на удар, с суммой очков.
    if (lonelyKills > 0) {
      fx.labels.push({
        x: lonelyX / lonelyKills,
        y: lonelyY / lonelyKills - 12,
        text: 'ЧИСТО! +' + lonelyPoints,
        born: ui.nowMs,
        life: LABEL_LIFE_MS,
      });
    }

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

  // «Призрак» юнита для добивающего удара: распад и удаление клеток
  // срабатывают сразу (механика не меняется), но на экране старый юнит
  // ещё проигрывает импульс со старым счётчиком, а дети появляются после
  // его возврата (см. appearAt ниже и render.js).
  function spawnUnitGhost(unit, now) {
    if (!fx.unitGhosts) fx.unitGhosts = [];
    fx.unitGhosts.push({
      id: unit.id,
      col: unit.col,
      row: unit.row,
      size: unit.size,
      x: unit.x,
      y: unit.y,
      width: unit.width,
      height: unit.height,
      lives: unit.lives,
      maxLives: unit.maxLives,
      shownLives: unit.lives,
      hitAnimAt: now,
      flashUntil: now + UNIT_FLASH_MS,
      flashYellowUntil: unit.flashYellowUntil || 0,
      shadeVersion: -1,
      shade: null,
    });
    // Старый render.js из кэша призраков не рисует и не чистит — не копим их.
    if (fx.unitGhosts.length > 64) {
      fx.unitGhosts.splice(0, fx.unitGhosts.length - 64);
    }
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
    // Дети распавшихся юнитов показываются после импульса родителя.
    const appearAt = ui.nowMs + UNIT_HIT_ANIM_MS;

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
        // Добивающий удар тоже проигрывает импульс: старый юнит остаётся
        // на экране «призраком», а дети появляются после его возврата.
        spawnUnitGhost(unit, ui.nowMs);
        split.push(unit);
        continue;
      }
      unit.lives -= amount;
      unit.damageFrame = ui.nowMs;
      unit.flashUntil = ui.nowMs + UNIT_FLASH_MS;
      // Импульс от удара: юнит просядет и вернётся, а счётчик жизней
      // обновится в render.js только после возврата.
      unit.hitAnimAt = ui.nowMs;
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
        child.appearAt = appearAt;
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
          flashYellowUntil: 0,
          appearAt,
        });
      }
    }

    return { destroyed, damaged, changed };
  }

  // ============================================================
  // ГЛУБИНА БЛОКА В СТЕНЕ
  // ============================================================
  //
  // Глубина — это расстояние от клетки до ближайшей пустой клетки,
  // до которой можно дойти, не спускаясь вниз: пустота считается
  // только СВЕРХУ и СБОКУ. Земля под стеной пустотой не считается,
  // поэтому низ стены — толща, а не край: блоки у земли остаются
  // глубокими (прозрачными), как и середина кладки.
  //
  // Шаг по клетке — манхэттенский: чётко сбоку или сверху — 1 клетка,
  // наискосок — 2 клетки.
  //
  // Закрытая пустота, окружённая не меньше чем двумя рядами блоков
  // (например, техно-ящик), краем не считается: для глубины она как
  // занятая клетка, поэтому стена вокруг неё не зажигает непрозрачность.
  //
  // Сверху над стеной пусто, поэтому верхний ряд сразу глубины 1.
  // Бока карты пустотой не считаются: стена, дошедшая до края карты,
  // мысленно продолжается за него, поэтому край у неё не настоящий
  // и обводки не получает.
  //
  // Глубина считается по текущей форме стены, поэтому при разрушении
  // новый край сразу становится светлым.
  //
  // Карта пересчитывается только когда стена изменилась (счётчик
  // level.blocksVersion), то есть один раз на разрушение, а не каждый кадр.

  const depthMap = { data: null, corner: null, cols: 0, rows: 0, version: -1, max: 0 };

  // Закрытые пустоты: карман считается запертым, если до открытой
  // пустоты или неба от каждой его клетки не меньше двух рядов блоков.
  // Открытая пустота — 0, первый ряд блоков — 1, второй ряд — 2, клетка
  // за ними — 3. Тонкая перемычка в один ряд карман не запирает.
  const SEALED_POCKET_MIN_DEPTH = 3;

  // Рабочие буферы поиска карманов: переиспользуются между пересчётами,
  // чтобы разрушения не аллоцировали массивы на каждом кадре (GC).
  //   open — открытая пустота (1), посещённые компоненты (2);
  //   near — клетки не дальше двух шагов от открытой пустоты или неба;
  //   queue — очередь BFS; comp — клетки текущего кармана.
  const pocketScratch = {
    size: 0,
    open: null,
    near: null,
    queue: null,
    comp: null,
  };

  function pocketBuffers(size) {
    if (pocketScratch.size !== size) {
      pocketScratch.size = size;
      pocketScratch.open = new Uint8Array(size);
      pocketScratch.near = new Uint8Array(size);
      pocketScratch.queue = new Int32Array(size);
      pocketScratch.comp = new Int32Array(size);
    } else {
      pocketScratch.open.fill(0);
      pocketScratch.near.fill(0);
    }
    return pocketScratch;
  }

  // Помечает клетки закрытых карманов занятыми (255): так они не дают
  // соседним блокам глубину 1 и не рисуют вокруг себя край стены.
  // Пустая клетка — 0, занятая — 255 (на входе), результат — по месту.
  function sealClosedPockets(dist, cols, rows) {
    const size = cols * rows;
    const buf = pocketBuffers(size);
    const open = buf.open;
    const near = buf.near;
    const queue = buf.queue;
    const comp = buf.comp;
    let head = 0;
    let tail = 0;

    // Открытая пустота: пустые клетки, связанные с небом (пустые клетки
    // верхнего ряда) по сторонам.
    for (let c = 0; c < cols; c++) {
      if (dist[c] !== 0) continue;
      open[c] = 1;
      queue[tail++] = c;
    }
    while (head < tail) {
      const i = queue[head++];
      const r = (i / cols) | 0;
      const c = i - r * cols;
      if (c > 0 && dist[i - 1] === 0 && !open[i - 1]) {
        open[i - 1] = 1;
        queue[tail++] = i - 1;
      }
      if (c + 1 < cols && dist[i + 1] === 0 && !open[i + 1]) {
        open[i + 1] = 1;
        queue[tail++] = i + 1;
      }
      if (r > 0 && dist[i - cols] === 0 && !open[i - cols]) {
        open[i - cols] = 1;
        queue[tail++] = i - cols;
      }
      if (r + 1 < rows && dist[i + cols] === 0 && !open[i + cols]) {
        open[i + cols] = 1;
        queue[tail++] = i + cols;
      }
    }

    // Ближние клетки: толщина меньше трёх шагов до открытой пустоты (0)
    // или до неба над верхним рядом (блоки верхнего ряда — 1). В near
    // лежит толщина + 1: 1 — открытая пустота, 2 — первый ряд, 3 — второй.
    // Дальше второго ряда не идём: всё, что не попало в near, заперто
    // минимум двумя рядами блоков.
    head = 0;
    tail = 0;
    for (let i = 0; i < size; i++) {
      if (!open[i]) continue;
      near[i] = 1;
      queue[tail++] = i;
    }
    for (let c = 0; c < cols; c++) {
      if (dist[c] === 0) continue;
      near[c] = 2;
      queue[tail++] = c;
    }
    while (head < tail) {
      const i = queue[head++];
      const level = near[i];
      if (level >= SEALED_POCKET_MIN_DEPTH) continue;
      const next = level + 1;
      const r = (i / cols) | 0;
      const c = i - r * cols;
      if (c > 0 && !near[i - 1]) {
        near[i - 1] = next;
        queue[tail++] = i - 1;
      }
      if (c + 1 < cols && !near[i + 1]) {
        near[i + 1] = next;
        queue[tail++] = i + 1;
      }
      if (r > 0 && !near[i - cols]) {
        near[i - cols] = next;
        queue[tail++] = i - cols;
      }
      if (r + 1 < rows && !near[i + cols]) {
        near[i + cols] = next;
        queue[tail++] = i + cols;
      }
    }

    // Карманы: компоненты пустых клеток, не связанные с небом. Если в
    // компоненте нет ни одной ближней клетки (толщина у всех ≥ 3), он
    // заперт минимум двумя рядами блоков — считаем его занятым.
    for (let start = 0; start < size; start++) {
      if (dist[start] !== 0 || open[start]) continue;
      head = 0;
      tail = 0;
      queue[tail++] = start;
      open[start] = 2;
      let count = 0;
      let sealed = true;
      while (head < tail) {
        const i = queue[head++];
        comp[count++] = i;
        if (near[i]) sealed = false;
        const r = (i / cols) | 0;
        const c = i - r * cols;
        if (c > 0 && dist[i - 1] === 0 && !open[i - 1]) {
          open[i - 1] = 2;
          queue[tail++] = i - 1;
        }
        if (c + 1 < cols && dist[i + 1] === 0 && !open[i + 1]) {
          open[i + 1] = 2;
          queue[tail++] = i + 1;
        }
        if (r > 0 && dist[i - cols] === 0 && !open[i - cols]) {
          open[i - cols] = 2;
          queue[tail++] = i - cols;
        }
        if (r + 1 < rows && dist[i + cols] === 0 && !open[i + cols]) {
          open[i + cols] = 2;
          queue[tail++] = i + cols;
        }
      }
      if (!sealed) continue;
      for (let k = 0; k < count; k++) dist[comp[k]] = 255;
    }
  }

  // Расстояние до ближайшей пустой клетки для каждой клетки стены.
  // Пустая клетка — 0, занятая — число слоёв до края.
  function computeWallDepth(cols, rows) {
    const size = cols * rows;
    // Буфер глубины переиспользуется между пересчётами (без мусора).
    if (!depthMap.data || depthMap.data.length !== size) {
      depthMap.data = new Uint8Array(size);
    }
    const dist = depthMap.data;
    // Карта занятости общая для глубины, одиноких блоков и отрисовки.
    const occupied = occupiedMap();
    for (let i = 0; i < size; i++) dist[i] = occupied[i] ? 255 : 0;

    // Закрытые пустоты (ящики, каверны в два ряда блоков) — не край.
    sealClosedPockets(dist, cols, rows);

    // Прямой проход: сверху вниз, слева направо. Учитываются только
    // направления вверх и влево: шаг вниз запрещён, поэтому пустые
    // клетки под стеной (земля) глубину не увеличивают. Над стеной
    // пусто, поэтому верхний ряд сразу глубины 1. Диагоналей нет:
    // наискосок — это два шага (вверх и вбок), а не один.
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        if (dist[i] === 0) continue;
        let d = dist[i];
        if (c > 0) d = Math.min(d, dist[i - 1] + 1);
        if (r > 0) d = Math.min(d, dist[i - cols] + 1);
        if (r === 0) d = 1;
        dist[i] = d;
      }
    }

    // Обратный проход: снизу вверх, справа налево. Учитывается только
    // правый сосед по горизонтали: шаг вниз и здесь запрещён, поэтому
    // низ стены глубиной не разжимается и остаётся толщей, а не краем.
    let max = 0;
    for (let r = rows - 1; r >= 0; r--) {
      for (let c = cols - 1; c >= 0; c--) {
        const i = r * cols + c;
        if (dist[i] === 0) continue;
        let d = dist[i];
        if (c + 1 < cols) d = Math.min(d, dist[i + 1] + 1);
        dist[i] = d;
        if (d > max) max = d;
      }
    }

    return { data: dist, max };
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
    const rows = world.blockRows ?? world.fieldRows;
    if (!depthMap.data
      || depthMap.cols !== cols
      || depthMap.rows !== rows
      || depthMap.version !== level.blocksVersion) {
      const computed = computeWallDepth(cols, rows);
      depthMap.data = computed.data;
      depthMap.corner = null;
      depthMap.max = computed.max;
      depthMap.cols = cols;
      depthMap.rows = rows;
      depthMap.version = level.blocksVersion;
    }
    return depthMap.data;
  }

  // Маска угловых блоков: считается по требованию (новая отрисовка её не
  // использует), затем кэшируется до следующего изменения стены.
  function wallDepthCorner() {
    wallDepth();
    if (!depthMap.corner || depthMap.corner.length !== depthMap.data.length) {
      depthMap.corner = computeCornerMask(depthMap.data, depthMap.cols, depthMap.rows);
    }
    return depthMap.corner;
  }

  // Ширина градиента: сколько шагов от края до самого тёмного оттенка.
  // Переход короткий — шаг между двумя соседними клетками, поэтому при
  // BLOCK_DEPTH_RAMP_MAX = 1 тёмный оттенок наступает во второй клетке.
  function wallDepthRamp() {
    return Math.max(1, Math.min(BLOCK_DEPTH_RAMP_MAX, depthMap.max - 1));
  }

  // ============================================================
  // ЧИСЛО БЛОКОВ НАД БЛОКОМ
  // ============================================================
  //
  // Для каждой занятой клетки поля считается, сколько занятых клеток
  // выше неё в той же колонке. По этому числу блок темнеет: чем больше
  // блоков над блоком, тем темнее он выглядит.
  //
  // Считается по карте занятости, поэтому клетки составных юнитов тоже
  // в счёт: юнит лежит на стене и давит на всё, что под ним.
  //
  // Карта пересчитывается при изменении стены (счётчик
  // level.blocksVersion), то есть один раз на разрушение, а не каждый
  // кадр.

  const aboveState = { data: null, cols: 0, rows: 0, version: -1, max: 0 };

  // Сколько занятых клеток выше каждой занятой клетки.
  function computeAbove(occupied, cols, rows) {
    const size = cols * rows;
    // Буфер переиспользуется между пересчётами.
    if (!aboveState.data || aboveState.data.length !== size) {
      aboveState.data = new Uint16Array(size);
    }
    const counts = aboveState.data;
    counts.fill(0);
    // Счётчик занятых клеток в каждой колонке: идёт сверху вниз.
    const filled = new Uint16Array(cols);
    let max = 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        if (!occupied[i]) continue;
        const above = filled[c];
        counts[i] = above;
        if (above > max) max = above;
        filled[c] = above + 1;
      }
    }
    return { counts, max };
  }

  // Карта «сколько блоков над блоком»: пересчитывается при изменении стены.
  function wallAboveCount() {
    const cols = colsCount();
    const rows = world.blockRows ?? world.fieldRows;
    if (!aboveState.data
      || aboveState.cols !== cols
      || aboveState.rows !== rows
      || aboveState.version !== level.blocksVersion) {
      const computed = computeAbove(occupiedMap(), cols, rows);
      aboveState.data = computed.counts;
      aboveState.max = computed.max;
      aboveState.cols = cols;
      aboveState.rows = rows;
      aboveState.version = level.blocksVersion;
    }
    return aboveState.data;
  }

  // Максимум по карте: по нему считается нормировка оттенков, поэтому
  // самый глубокий блок стены всегда самый тёмный.
  function wallAboveMax() {
    wallAboveCount();
    return aboveState.max;
  }

  // ============================================================
  // КАРТА НАКРЫТЫХ КЛЕТОК
  // ============================================================
  //
  // Клетка накрыта, если в той же колонке выше неё есть хоть один кубик.
  // Такие клетки светлой полосы края стены рисуются средним тоном:
  // солнце сверху на них не падает. Блоки под дыркой в стене тоже
  // накрыты — кубик над ними есть.
  //
  // Карта пересчитывается при изменении стены (счётчик
  // level.blocksVersion) — так же, как карта глубин.

  const coveredState = { data: null, cols: 0, rows: 0, version: -1 };

  // Помечает клетки, под которыми (в той же колонке) есть кубики.
  function computeCovered(occupied, cols, rows) {
    const mask = new Uint8Array(cols * rows);
    // Идём по колонкам сверху вниз: всё, что ниже первого кубика
    // колонки, накрыто сверху.
    const filled = new Uint8Array(cols);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        if (!occupied[i]) continue;
        if (filled[c]) mask[i] = 1;
        filled[c] = 1;
      }
    }
    return mask;
  }

  // Маска накрытых клеток стены: пересчитывается при изменении стены.
  function wallCovered() {
    const cols = colsCount();
    const rows = world.blockRows ?? world.fieldRows;
    if (!coveredState.data
      || coveredState.cols !== cols
      || coveredState.rows !== rows
      || coveredState.version !== level.blocksVersion) {
      coveredState.data = computeCovered(occupiedMap(), cols, rows);
      coveredState.cols = cols;
      coveredState.rows = rows;
      coveredState.version = level.blocksVersion;
    }
    return coveredState.data;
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

  const lonelyState = {
    occupied: null, plain: null, lonely: null, single: null,
    cols: 0, rows: 0, version: -1,
  };

  // Занятые клетки стены: одна клетка — один бит. Считаются и клетки
  // составных юнитов: они тоже заняты.
  // Обычные блоки 1×1 помечаются отдельно: из них собираются группы.
  // Одиночные клетки помечаются третьей картой: это обычные блоки
  // ровно в одну клетку, стоящие по сетке. По ним собираются
  // горизонтальные серии стены (см. plainSingleMap).
  // Все карты считаются за один проход по блокам.
  // Буферы карт переиспользуются между пересчётами, чтобы разрушения не
  // аллоцировали новые массивы на каждом кадре.
  const mapsBuf = { size: 0, blocks: null, occupied: null, plain: null, single: null };

  function computeMaps(cols, rows) {
    const cell = cellSize();
    const topY = world.blockTopY ?? world.groundTopY;
    const size = blockSize();
    const total = cols * rows;
    if (mapsBuf.size !== total) {
      mapsBuf.size = total;
      mapsBuf.occupied = new Uint8Array(total);
      mapsBuf.plain = new Uint8Array(total);
      mapsBuf.single = new Uint8Array(total);
      mapsBuf.blocks = new Array(total).fill(null);
    } else {
      mapsBuf.occupied.fill(0);
      mapsBuf.plain.fill(0);
      mapsBuf.single.fill(0);
      mapsBuf.blocks.fill(null);
    }
    const occupied = mapsBuf.occupied;
    const plain = mapsBuf.plain;
    const single = mapsBuf.single;
    for (const b of level.blocks) {
      const c = Math.round(b.x / cell);
      const r = Math.round((b.y - topY) / cell);
      if (c < 0 || c >= cols || r < 0 || r >= rows) continue;
      mapsBuf.blocks[r * cols + c] = b;
      occupied[r * cols + c] = 1;
      if (!b.unit) plain[r * cols + c] = 1;
      // Одиночная клетка: обычный блок в одну клетку и точно по сетке.
      if (!b.unit
        && b.width <= size + 0.5 && b.height <= size + 0.5
        && Math.abs(b.x - c * cell) < 0.5
        && Math.abs(b.y - (topY + r * cell)) < 0.5) {
        single[r * cols + c] = 1;
      }
    }
    return { occupied, plain, single };
  }

  // Рабочие буферы одиноких групп: переиспользуются между пересчётами.
  const lonelyScratch = { size: 0, visited: null, queue: [], own: [], colBottom: [] };

  // Одинокие группы: маленькие кусочки, оторванные от стены.
  function computeLonely(occupied, plain, cols, rows) {
    const size = cols * rows;
    if (lonelyScratch.size !== size) {
      lonelyScratch.size = size;
      lonelyScratch.visited = new Uint8Array(size);
    } else {
      lonelyScratch.visited.fill(0);
    }
    const visited = lonelyScratch.visited;
    const queue = lonelyScratch.queue;
    const own = lonelyScratch.own;
    const colBottom = lonelyScratch.colBottom;
    let lonely = lonelyState.lonely;
    if (!lonely || lonely.length !== size) lonely = new Uint8Array(size);
    else lonely.fill(0);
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
        own.length = 0;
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
        const width = maxC - minC + 1;
        for (let i = 0; i < width; i++) colBottom[i] = -1;
        for (let k = 0; k < own.length; k++) {
          const idx = own[k];
          const cr = (idx / cols) | 0;
          const cc = idx - cr * cols - minC;
          if (colBottom[cc] < cr) colBottom[cc] = cr;
        }
        let below = false;
        for (let i = 0; i < width && !below; i++) {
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
        // группы. Клеток в группе мало, поэтому проверяем их перебором
        // без создания Set на каждого кандидата.
        let clear = true;
        for (let cr = Math.max(0, minR - R); cr <= Math.min(rows - 1, maxR + R) && clear; cr++) {
          for (let cc = Math.max(0, minC - R); cc <= Math.min(cols - 1, maxC + R); cc++) {
            const idx = cr * cols + cc;
            if (!occupied[idx]) continue;
            let isOwn = false;
            for (let k = 0; k < own.length; k++) {
              if (own[k] === idx) { isOwn = true; break; }
            }
            if (isOwn) continue;
            let near = false;
            for (let k = 0; k < own.length; k++) {
              const o = own[k];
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

        for (let k = 0; k < own.length; k++) lonely[own[k]] = 1;
      }
    }
    return lonely;
  }

  // Карта занятости стены: пересчитывается при изменении стены.
  function occupiedMap() {
    const cols = colsCount();
    const rows = world.blockRows ?? world.fieldRows;
    if (!lonelyState.occupied
      || lonelyState.cols !== cols
      || lonelyState.rows !== rows
      || lonelyState.version !== level.blocksVersion) {
      const maps = computeMaps(cols, rows);
      lonelyState.occupied = maps.occupied;
      lonelyState.plain = maps.plain;
      lonelyState.single = maps.single;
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

  // Карта одиночных клеток стены: обычные блоки 1×1, стоящие по сетке.
  // По ней в рендере собираются горизонтальные серии: соседние по
  // ряду одиночные клетки рисуются одним длинным блоком. Карта
  // пересчитывается вместе с картой занятости, то есть при изменении
  // стены (счётчик level.blocksVersion).
  function plainSingleMap() {
    occupiedMap();
    return lonelyState.single;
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

  // Ссылки действуют до следующего изменения стены.
  function wallBlocks() {
    occupiedMap();
    return mapsBuf.blocks;
  }

  Jumper.utils = { wallBlocks, cellSize, blockSize, blockGap, bonusRadius, colsCount, flightDirection, cameraMapMargin, cameraHeadroom, cameraXBounds, removeBlocks, wallDepth, wallDepthCorner, wallDepthRamp, wallCovered, wallAboveCount, wallAboveMax, occupiedMap, lonelyMap, plainSingleMap, lonelyMultiplier, pushTrailPoint, trimTrail, lastTrailPoint };
})();
