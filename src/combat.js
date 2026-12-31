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
    // Искры составного блока берут цвет его рамки.
    const color = b.unit
      ? Jumper.units.tierFor(b.unit.size).edge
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

// === Волна от горизонта. Границы совпадают с разделителями стены.
(() => {
  const { world, level, ball, ui } = Jumper.state;
  const travel = 12000, windowMs = 1900, pause = 1500;
  const width = () => Jumper.config.GRID_CELL_PX || 306;

  function chooseLane(previous) {
    const cell = Jumper.utils.cellSize(), cols = Jumper.utils.colsCount();
    const step = width();
    const first = Math.max(0, Math.floor(world.cameraX / step));
    const last = Math.min(Math.ceil(cols*cell/step), Math.ceil((world.cameraX+world.canvasW)/step));
    const grid = Jumper.utils.wallBlocks();
    let best = -Infinity, lane = null;
    for (let k = first; k < last; k++) {
      const left = Math.round(k*step/cell), right = Math.min(cols, Math.round((k+1)*step/cell));
      let occupied = false;
      for (let r = 0; r < world.blockRows && !occupied; r++) {
        for (let c = left; c < right; c++) {
          if (grid[r*cols+c]) { occupied = true; break; }
        }
      }
      if (!occupied) continue;
      const visible = Math.min(right*cell,world.cameraX+world.canvasW) - Math.max(left*cell,world.cameraX);
      if (visible <= 0) continue;
      const score = Math.random() + Math.min(1,visible/step)*2 - (previous === k ? 1 : 0);
      if (score > best) {
        best = score;
        lane = { k, left, right, elapsed: 0, runs: [], version: -1 };
      }
    }
    return lane;
  }

  // Вертикальные серии нужны только во время подсветки и вспышки.
  function indexRuns(w) {
    if (w.version === level.blocksVersion && !(ui.nowMs >= w.appear)) return;
    const grid = Jumper.utils.wallBlocks(), cols = Jumper.utils.colsCount();
    w.runs.length = 0;
    w.appear = Infinity;
    for (let c = w.left; c < w.right; c++) {
      let start = -1;
      for (let r = 0; r <= world.blockRows; r++) {
        const b = r < world.blockRows && grid[r*cols+c];
        if (b && b.appearAt > ui.nowMs) w.appear = Math.min(w.appear,b.appearAt);
        if (b && !(b.appearAt > ui.nowMs)) {
          if (start < 0) start = r;
        } else if (start >= 0) {
          w.runs.push({ c, start, end: r });
          start = -1;
        }
      }
    }
    w.version = level.blocksVersion;
  }

  function update(dt) {
    if (!Jumper.utils.wallBlocks || world.blankMode) return;
    let w = level.wave;
    if (!w) {
      if (level.waveRetry > ui.nowMs) return;
      w = level.wave = chooseLane();
      if (!w) { level.waveRetry = ui.nowMs+400; return; }
    }
    w.elapsed += dt;
    if (w.elapsed >= travel+windowMs+pause) {
      level.wave = chooseLane(w.k);
    } else if (w.elapsed >= travel && !w.spent) {
      w.active = w.elapsed < travel+windowMs;
      if (w.active) indexRuns(w);
    }
  }

  function discharge(w) {
    indexRuns(w);
    w.spent = true;
    w.active = false;
    w.elapsed = travel+windowMs;
    w.hitX = ball.x;
    const cell = Jumper.utils.cellSize();
    const x0 = w.left*cell, x1 = w.right*cell;
    // Рассекаем пограничные юниты, чтобы взрыв не вышел в соседнюю секцию.
    const split = new Set();
    for (const u of level.units) {
      const end = u.col+u.size;
      if (end > w.left && u.col < w.right && (u.col < w.left || end > w.right)) split.add(u);
    }
    if (split.size) {
      for (const b of level.blocks) {
        if (!split.has(b.unit)) continue;
        b.unit = null;
        b.hp = b.maxHp = 1;
      }
      level.units = level.units.filter(u => !split.has(u));
      level.blocksVersion++;
    }
    Jumper.utils.removeBlocks(b => b.x >= x0 && b.x < x1, false, Infinity);
    return true;
  }

  function touch(support) {
    const w = level.wave;
    if (!w?.active) return false;
    const cell = Jumper.utils.cellSize();
    const left = w.left*cell, right = w.right*cell;
    if (support && support.x >= left && support.x < right && !(support.appearAt > ui.nowMs)) return discharge(w);
    if (ball.x+ball.radius < left || ball.x-ball.radius > right) return false;
    indexRuns(w);
    for (const run of w.runs) {
      const dx = Math.max(0, Math.abs(ball.x-(run.c+.5)*cell)-cell/2);
      const y = ball.y-world.blockTopY;
      const dy = Math.max(0, run.start*cell-y, y-run.end*cell);
      if (dx*dx+dy*dy <= ball.radius*ball.radius) return discharge(w);
    }
    return false;
  }

  Jumper.wave = { update, touch, travel, windowMs, indexRuns };
})();
