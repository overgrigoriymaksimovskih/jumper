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
  const { world, level, fx, ui } = Jumper.state;

  // Настройки кругов взрыва читаются с запасом: из старого кэша
  // config.js их может не быть (смешанный кэш — см. AGENTS.md).
  const BLAST_LIFE_MS = Jumper.config.BLAST_LIFE_MS || 700;
  const COLOR_BLAST = Jumper.config.COLOR_BLAST || '#ffffff';
  // Базовый цвет стены: искры от удара по юниту летят его цветом. Из
  // старого кэша config.js его может не быть — тогда берём цвет юнита.
  const WALL_BASE_COLOR = typeof Jumper.config.WALL_BASE_COLOR === 'string'
    ? Jumper.config.WALL_BASE_COLOR
    : null;
  // Вспышка жёлтым: сколько живёт подсветка и насколько широк её край.
  const FLASH_LIFE_MS = Jumper.config.FLASH_LIFE_MS || 260;
  const FLASH_MARGIN_CELLS = Jumper.config.FLASH_MARGIN_CELLS || 1;

  // Список кругов взрыва. В старом кэше state.js его может не быть, поэтому
  // список берётся через функцию, а не напрямую.
  function blastList() {
    if (!fx.blasts) fx.blasts = [];
    return fx.blasts;
  }

  // Ставит область взрыва: она показывает радиус поражения и гаснет.
  // Область всегда круглая и всегда белая: цвет в объекте оставлен
  // на случай старого render.js из кэша, который берёт цвет из взрыва.
  function spawnBlast(x, y, radius) {
    if (!(radius > 0)) return;
    blastList().push({
      x,
      y,
      rx: radius,
      ry: radius,
      color: COLOR_BLAST,
      born: ui.nowMs,
      life: BLAST_LIFE_MS,
    });
  }

  // Подсвечивает цель жёлтым: вспышка означает, что блок или юнит пережил
  // удар (или стоял рядом с тем, что разрушили). Подсветка гаснет сама.
  function flashTarget(target) {
    if (!target) return;
    target.flashYellowUntil = ui.nowMs + FLASH_LIFE_MS;
    fx.wallFlashUntil = target.flashYellowUntil;
  }

  // Подсвечивает всё, что попало в эллипс: блоки, что остались вокруг
  // воронки, и юниты с прочностью, что выдержали удар. Зона — тот же
  // эллипс поражения, расширенный на FLASH_MARGIN_CELLS клеток, поэтому
  // край вспышки идёт сразу за разрушенным.
  function flashArea(cx, cy, rx, ry) {
    const cell = Jumper.utils.cellSize();
    const margin = FLASH_MARGIN_CELLS * cell;
    const ax = rx + margin;
    const ay = ry + margin;
    if (!(ax > 0) || !(ay > 0)) return;
    const inside = (x, y) => {
      const dx = (x - cx) / ax;
      const dy = (y - cy) / ay;
      return dx * dx + dy * dy <= 1;
    };

    const now = ui.nowMs;
    for (const b of level.blocks) {
      // Клетка составного юнита подсвечивается вместе с юнитом.
      if (b.unit) {
        // Юнит с запасом жизней вспыхивает, только если удар снял ему
        // жизни: край зоны без урона его не подсвечивает.
        if (b.unit.damageFrame === now
          && inside(b.x + b.width / 2, b.y + b.height / 2)) flashTarget(b.unit);
        continue;
      }
      // Прочный блок с энергией — тоже только если ему нанесён урон.
      const hp = b.hp === undefined ? 1 : b.hp;
      if (hp > 1 && b.damageFrame !== now) continue;
      if (inside(b.x + b.width / 2, b.y + b.height / 2)) flashTarget(b);
    }
    for (const unit of level.units) {
      if (unit.damageFrame !== now) continue;
      if (inside(unit.x + unit.width / 2, unit.y + unit.height / 2)) flashTarget(unit);
    }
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
    // У составного юнита цвет стены: он не меняется от удара.
    const color = b.unit
      ? (WALL_BASE_COLOR || Jumper.units.tierFor(b.unit.size).fill)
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
    Jumper.enemies?.hitPlants?.(cx, cy, rx, ry);
    Jumper.utils.removeBlocks((b) => {
      const dx = (b.x + b.width / 2 - cx) / rx;
      const dy = (b.y + b.height / 2 - cy) / ry;
      return dx * dx + dy * dy <= 1;
    }, false, Jumper.upgrades.craterDamage(), spawnDamageSparks, { fallHeight });
    // Подсветка: всё, что осталось вокруг воронки и всё, что выдержало удар,
    // коротко вспыхивает жёлтым.
    flashArea(cx, cy, rx, ry);
    // Белая область поражения. Воронка эллиптическая, а область всегда
    // круглая: радиус берём по большей полуоси, чтобы круг накрыл всю
    // разрушенную область.
    spawnBlast(cx, cy, Math.max(rx, ry));
    // Удар основного шарика по блокам — сигнал для мини-шаров: в этот же
    // момент взрываются все они разом (летящие и уже севшие).
    if (Jumper.boxes && Jumper.boxes.miniballs && Jumper.boxes.miniballs.explodeMiniBalls) {
      Jumper.boxes.miniballs.explodeMiniBalls();
    }
  }

  // Убирает блоки в круге вокруг клетки (col, row) и показывает область
  // взрыва: она совпадает с областью поражения.
  // radiusCells — радиус поражения в клетках.
  // damage — сколько прочности снимается (по умолчанию одна): если передать
  // DAMAGE_INSTANT, блок ломается сразу, как от взрыва.
  function blastAroundCell(col, row, radiusCells, damage) {
    const cell = Jumper.utils.cellSize();
    const topY = world.groundTopY;
    const radius = radiusCells === undefined ? MINI_BALL_BLAST_RADIUS_CELLS : radiusCells;
    Jumper.enemies?.hitPlants?.((col+.5)*cell, topY+(row+.5)*cell, radius*cell);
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
    // Область рисуется по центру клетки: там же, где считалось поражение.
    spawnBlast(
      (col + 0.5) * cell,
      topY + (row + 0.5) * cell,
      radius * cell
    );
    // Подсветка: выжившие блоки и юниты вокруг области поражения.
    flashArea((col + 0.5) * cell, topY + (row + 0.5) * cell, radius * cell, radius * cell);
  }

  // Взрыв в точке мира: ближайшая клетка становится центром поражения.
  function blastAtPoint(x, y, radiusCells, damage) {
    const cell = Jumper.utils.cellSize();
    const col = Math.round(x / cell);
    const row = Math.round((y - world.groundTopY) / cell);
    blastAroundCell(col, row, radiusCells, damage);
  }

  // Удаляет блок и круглый кратер вокруг него.
  // radiusCells — радиус кратера в клетках (по умолчанию базовый).
  // damage — сколько прочности снимается (по умолчанию одна): если передать
  // DAMAGE_INSTANT, блок ломается сразу, как от взрыва.
  function destroyWithNeighbors(b, radiusCells, damage) {
    const cell = Jumper.utils.cellSize();
    const topY = world.groundTopY;
    const col = Math.round((b.x - 0) / cell);
    const row = Math.round((b.y - topY) / cell);
    blastAroundCell(col, row, radiusCells, damage);
  }

  Jumper.combat = {
    destroyCrater,
    destroyWithNeighbors,
    blastAroundCell,
    blastAtPoint,
    spawnBlast,
    updateBlasts,
    spawnDamageSparks,
    flashTarget,
    flashArea,
  };
})();
