window.Jumper = window.Jumper || {};

(() => {
  const {
    blockSizeFor,
    blockGapFor,
    bonusRadiusFor,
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

  // Направление полёта: шарик летит от точки касания.
  // Касание задано в экранных координатах, поэтому и положение шарика
  // сравнивается в экранных: мировая координата минус сдвиг камеры,
  // умноженные на масштаб кадра.
  const flightDirection = () =>
    (ball.x - world.cameraX) * world.viewScale >= ui.activeTapX ? 1 : -1;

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
  function removeBlocks(predicate, fromInfection, damage, onDamage) {
    const dmg = damage === undefined ? Infinity : damage;
    const cell = cellSize();
    const cols = colsCount();
    const blocks = level.blocks;
    const removedCols = new Set();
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
    if (destroyed > 0) level.blocksVersion += 1;
    level.destroyedThisLevel += destroyed;
    level.totalDestroyed += destroyed;
    level.damagedThisLevel += damaged;
    if (removedCols.size > 0) ui.boxGlowDirty = true;
    return { destroyed, damaged };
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

  Jumper.utils = { cellSize, blockSize, blockGap, bonusRadius, colsCount, flightDirection, cameraMapMargin, cameraHeadroom, cameraXBounds, removeBlocks, pushTrailPoint, trimTrail, lastTrailPoint };
})();
