window.Jumper = window.Jumper || {};

(() => {
  const {
    CRATER_RADIUS_BLOCKS,
    CRATER_DEPTH_BLOCKS,
    MINI_BALL_BLAST_RADIUS_CELLS,
    DAMAGE_CRATER,
    DURABLE_SPARK_COUNT,
    DURABLE_SPARK_LIFE_MS,
    DURABLE_SPARK_SPEED_MIN,
    DURABLE_SPARK_SPEED_MAX,
    durableColor,
  } = Jumper.config;
  const { world, fx, ui } = Jumper.state;

  // Искры при повреждении прочного блока: показывают, что блок выдержал удар.
  function spawnDamageSparks(b) {
    const cx = b.x + b.width / 2;
    const cy = b.y + b.height / 2;
    // Цвет искр — цвет блока после удара, то есть по оставшейся прочности.
    const color = durableColor(b.hp === undefined ? 1 : b.hp);
    for (let i = 0; i < DURABLE_SPARK_COUNT; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = DURABLE_SPARK_SPEED_MIN
        + Math.random() * (DURABLE_SPARK_SPEED_MAX - DURABLE_SPARK_SPEED_MIN);
      fx.particles.push({
        x: cx,
        y: cy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 20,
        life: DURABLE_SPARK_LIFE_MS,
        born: ui.nowMs,
        size: 1.5 + Math.random() * 1.5,
        color,
      });
    }
  }

  // Создаёт эллиптический кратер вокруг точки удара.
  function destroyCrater(cx, cy, power, effW, effH, radiusMultiplier = 1) {
    let rx, ry;
    if (effW !== undefined && effH !== undefined) {
      rx = CRATER_RADIUS_BLOCKS(effW) * Jumper.utils.cellSize() + Jumper.utils.cellSize() / 2;
      ry = CRATER_DEPTH_BLOCKS(effH) * Jumper.utils.cellSize();
    } else {
      rx = CRATER_RADIUS_BLOCKS(power) * Jumper.utils.cellSize() + Jumper.utils.cellSize() / 2;
      ry = CRATER_DEPTH_BLOCKS(power) * Jumper.utils.cellSize();
    }
    rx *= radiusMultiplier;
    ry *= radiusMultiplier;
    Jumper.utils.removeBlocks((b) => {
      const dx = (b.x + b.width / 2 - cx) / rx;
      const dy = (b.y + b.height / 2 - cy) / ry;
      return dx * dx + dy * dy <= 1;
    }, false, DAMAGE_CRATER, spawnDamageSparks);
  }

  // Удаляет блок и круглый кратер вокруг него.
  // radiusCells — радиус кратера в клетках (по умолчанию базовый).
  // damage — сколько прочности снимается (по умолчанию одна): если передать
  // DAMAGE_INSTANT, блок ломается сразу, как от взрыва.
  function destroyWithNeighbors(b, radiusCells, damage) {
    const cell = Jumper.utils.cellSize();
    const topY = world.groundTopY;
    const c = Math.round((b.x - 0) / cell);
    const r = Math.round((b.y - topY) / cell);
    const radius = radiusCells === undefined ? MINI_BALL_BLAST_RADIUS_CELLS : radiusCells;
    const dist2 = (block) => {
      const bc = Math.round((block.x - 0) / cell);
      const br = Math.round((block.y - topY) / cell);
      const dr = br - r;
      const dc = bc - c;
      return dr * dr + dc * dc;
    };
    Jumper.utils.removeBlocks(
      (block) => dist2(block) <= radius * radius,
      false,
      damage === undefined ? DAMAGE_CRATER : damage,
      spawnDamageSparks
    );
  }

  Jumper.combat = { destroyCrater, destroyWithNeighbors, spawnDamageSparks };
})();
