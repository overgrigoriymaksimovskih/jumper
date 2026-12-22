window.Jumper = window.Jumper || {};

(() => {
  const {
    MINI_BALL_BLAST_RADIUS_CELLS,
    DAMAGE_CRATER,
    DURABLE_SPARK_COUNT,
    DURABLE_SPARK_LIFE_MS,
    DURABLE_SPARK_SPEED_MIN,
    DURABLE_SPARK_SPEED_MAX,
    durableColor,
  } = Jumper.config;
  const { world, fx, ui } = Jumper.state;

  // Настройки кругов взрыва читаются с запасом: из старого кэша
  // config.js их может не быть (смешанный кэш — см. AGENTS.md).
  const BLAST_LIFE_MS = Jumper.config.BLAST_LIFE_MS || 700;
  const COLOR_BLAST_MINI = Jumper.config.COLOR_BLAST_MINI || '#ff9f1c';
  const COLOR_BLAST_BALL = Jumper.config.COLOR_BLAST_BALL || '#ff3b3b';

  // Список кругов взрыва. В старом кэше state.js его может не быть, поэтому
  // список берётся через функцию, а не напрямую.
  function blastList() {
    if (!fx.blasts) fx.blasts = [];
    return fx.blasts;
  }

  // Ставит круг взрыва: он показывает радиус поражения и гаснет.
  // Круг всегда круглый: область поражения рисуется кругом, а не овалом.
  // rx и ry в объекте равны — на случай старого render.js из кэша,
  // который рисует эллипс по этим полуосям.
  function spawnBlast(x, y, radius, color) {
    if (!(radius > 0)) return;
    blastList().push({
      x,
      y,
      rx: radius,
      ry: radius,
      color: color || COLOR_BLAST_MINI,
      born: ui.nowMs,
      life: BLAST_LIFE_MS,
    });
  }

  // Убирает круги взрыва, которые уже погасли.
  function updateBlasts() {
    const list = fx.blasts;
    if (!list || list.length === 0) return;
    for (let i = list.length - 1; i >= 0; i--) {
      if (ui.nowMs - list[i].born >= list[i].life) list.splice(i, 1);
    }
  }

  // Искры при повреждении прочного блока: показывают, что блок выдержал удар.
  function spawnDamageSparks(b) {
    const cx = b.x + b.width / 2;
    const cy = b.y + b.height / 2;
    // Цвет искр — цвет блока после удара, то есть по оставшейся прочности.
    // У составного юнита свой цвет: он не меняется от удара.
    const color = b.unit
      ? Jumper.units.tierFor(b.unit.size).fill
      : durableColor(b.hp === undefined ? 1 : b.hp);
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
  // rxIndex и ryIndex — индексы усилителя по осям (0 — без усилителя).
  // Радиус берётся с учётом улучшения «увеличитель радиуса», урон — с
  // учётом улучшения «сила разрушения».
  // fallHeight — высота, с которой шарик падал на стену: по ней считается
  // множитель очков за одинокие блоки.
  function destroyCrater(cx, cy, power, rxIndex, ryIndex, radiusMultiplier = 1, fallHeight = 0) {
    const cell = Jumper.utils.cellSize();
    const radii = Jumper.upgrades.craterRadii(power, rxIndex, ryIndex, cell);
    const rx = radii.rx * radiusMultiplier;
    const ry = radii.ry * radiusMultiplier;
    if (rx <= 0 || ry <= 0) return;
    Jumper.utils.removeBlocks((b) => {
      const dx = (b.x + b.width / 2 - cx) / rx;
      const dy = (b.y + b.height / 2 - cy) / ry;
      return dx * dx + dy * dy <= 1;
    }, false, Jumper.upgrades.craterDamage(), spawnDamageSparks, { fallHeight });
    // Круг взрыва по области поражения. Воронка эллиптическая, а круг
    // всегда круглый: радиус берём по большей полуоси, чтобы круг накрыл
    // всю разрушенную область. Цвет — красный, как шарик: жёлтый совпадал
    // с индикатором радиуса и читался как лишний радиус.
    spawnBlast(cx, cy, Math.max(rx, ry), COLOR_BLAST_BALL);
  }

  // Убирает блоки в круге вокруг клетки (col, row) и показывает круг
  // взрыва: он совпадает с областью поражения.
  // radiusCells — радиус поражения в клетках.
  // damage — сколько прочности снимается (по умолчанию одна): если передать
  // DAMAGE_INSTANT, блок ломается сразу, как от взрыва.
  function blastAroundCell(col, row, radiusCells, damage, color) {
    const cell = Jumper.utils.cellSize();
    const topY = world.groundTopY;
    const radius = radiusCells === undefined ? MINI_BALL_BLAST_RADIUS_CELLS : radiusCells;
    const dist2 = (block) => {
      const bc = Math.round((block.x - 0) / cell);
      const br = Math.round((block.y - topY) / cell);
      const dr = br - row;
      const dc = bc - col;
      return dr * dr + dc * dc;
    };
    Jumper.utils.removeBlocks(
      (block) => dist2(block) <= radius * radius,
      false,
      damage === undefined ? DAMAGE_CRATER : damage,
      spawnDamageSparks
    );
    // Круг рисуется по центру клетки: там же, где считалось поражение.
    // Круг круглый: область поражения показывается кругом, а не овалом.
    spawnBlast(
      (col + 0.5) * cell,
      topY + (row + 0.5) * cell,
      radius * cell,
      color
    );
  }

  // Взрыв в точке мира: ближайшая клетка становится центром поражения.
  function blastAtPoint(x, y, radiusCells, damage, color) {
    const cell = Jumper.utils.cellSize();
    const col = Math.round(x / cell);
    const row = Math.round((y - world.groundTopY) / cell);
    blastAroundCell(col, row, radiusCells, damage, color);
  }

  // Удаляет блок и круглый кратер вокруг него.
  // radiusCells — радиус кратера в клетках (по умолчанию базовый).
  // damage — сколько прочности снимается (по умолчанию одна): если передать
  // DAMAGE_INSTANT, блок ломается сразу, как от взрыва.
  function destroyWithNeighbors(b, radiusCells, damage, color) {
    const cell = Jumper.utils.cellSize();
    const topY = world.groundTopY;
    const col = Math.round((b.x - 0) / cell);
    const row = Math.round((b.y - topY) / cell);
    blastAroundCell(col, row, radiusCells, damage, color);
  }

  Jumper.combat = {
    destroyCrater,
    destroyWithNeighbors,
    blastAroundCell,
    blastAtPoint,
    spawnBlast,
    updateBlasts,
    spawnDamageSparks,
  };
})();
