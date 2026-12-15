window.Jumper = window.Jumper || {};

(() => {
  const { INFECTION_MAX, INFECTION_STEP_MIN_MS, INFECTION_STEP_MAX_MS, DAMAGE_INFECTION, boxLevelPower } = Jumper.config;
  const { world, level, fx } = Jumper.state;

  Jumper.boxes = Jumper.boxes || {};

  // Множества и списки переиспользуются между шагами, чтобы не создавать
  // новые объекты на каждом шаге распространения заражения.
  const infectedSet = new Set();
  const infectedCells = new Set();
  const toDestroy = [];
  const destroySet = new Set();

  function randomInfectionTimer() {
    return INFECTION_STEP_MIN_MS
      + Math.random() * (INFECTION_STEP_MAX_MS - INFECTION_STEP_MIN_MS);
  }

  function findInitialInfectionTargets(cx, cy, maxTargets) {
    const candidates = level.blocks
      .slice()
      .sort((a, b) => {
        const da = (a.x + a.width / 2 - cx) ** 2 + (a.y + a.height / 2 - cy) ** 2;
        const db = (b.x + b.width / 2 - cx) ** 2 + (b.y + b.height / 2 - cy) ** 2;
        return da - db;
      });
    // Заражение не идёт по составным юнитам: у них общий счётчик жизней,
    // а заражённая клетка рисуется отдельно от юнита — выглядело бы криво.
    return candidates.filter((b) => !b.unit).slice(0, maxTargets);
  }

  function findNextInfectionTarget(inf) {
    const cols = Jumper.utils.colsCount();
    const cell = Jumper.utils.cellSize();
    const topY = world.groundTopY;

    infectedSet.clear();
    infectedCells.clear();
    for (const e of inf.infected) {
      infectedSet.add(e.block);
      const c = Math.round(e.block.x / cell);
      const r = Math.round((e.block.y - topY) / cell);
      infectedCells.add(r * cols + c);
    }

    let best = null;
    let bestDist = Infinity;
    for (const b of level.blocks) {
      if (infectedSet.has(b)) continue;
      // Заражение не идёт по составным юнитам (см. findInitialInfectionTargets).
      if (b.unit) continue;
      const c = Math.round(b.x / cell);
      const r = Math.round((b.y - topY) / cell);
      const key = r * cols + c;
      const touches = infectedCells.has(key - cols) || infectedCells.has(key + cols)
        || (c > 0 && infectedCells.has(key - 1))
        || (c < cols - 1 && infectedCells.has(key + 1));
      if (!touches) continue;
      const dx = b.x + b.width / 2 - inf.originX;
      const dy = b.y + b.height / 2 - inf.originY;
      const d = dx * dx + dy * dy;
      if (d < bestDist) {
        bestDist = d;
        best = b;
      }
    }
    return best;
  }

  // Заражает ближайшие блоки к ящику.
  // level — уровень прокачки ящика: чем он выше, тем больше блоков заражается.
  function startInfection(box, level) {
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    const maxInfected = Math.max(1, Math.round(INFECTION_MAX * boxLevelPower(level)));
    const targets = findInitialInfectionTargets(cx, cy, maxInfected);
    if (targets.length === 0) return;
    fx.infection = {
      infected: targets.map((b) => ({ block: b, timer: randomInfectionTimer() })),
      originX: cx,
      originY: cy,
      maxInfected,
    };
  }

  // Останавливает распространение заражения.
  function stopInfection() {
    fx.infection = null;
  }

  // Возвращает кэш множества живых блоков (пересобирается только после разрушений).
  function aliveBlocks() {
    const inf = fx.infection;
    if (!inf.aliveSet || inf.aliveVersion !== level.blocksVersion) {
      inf.aliveSet = new Set(level.blocks);
      inf.aliveVersion = level.blocksVersion;
    }
    return inf.aliveSet;
  }

  // Убирает из списка заражённых блоки, которых больше нет, на месте:
  // новый массив на каждом шаге не нужен.
  function dropDeadInfected(inf, alive) {
    let write = 0;
    for (let read = 0; read < inf.infected.length; read++) {
      const e = inf.infected[read];
      if (alive.has(e.block)) inf.infected[write++] = e;
    }
    inf.infected.length = write;
  }

  // Обновляет таймеры и цепочку заражения.
  function updateInfection(dt) {
    if (!fx.infection) return;
    const inf = fx.infection;

    const alive = aliveBlocks();

    dropDeadInfected(inf, alive);
    if (inf.infected.length === 0) {
      stopInfection();
      return;
    }

    toDestroy.length = 0;
    for (const e of inf.infected) {
      e.timer -= dt;
      if (e.timer <= 0) toDestroy.push(e);
    }
    if (toDestroy.length > 0) {
      destroySet.clear();
      for (const e of toDestroy) destroySet.add(e.block);
      Jumper.utils.removeBlocks((b) => destroySet.has(b), true, DAMAGE_INFECTION);

      const aliveAfter = aliveBlocks();
      for (const entry of toDestroy) {
        // Блок выдержал удар: заражение остаётся на нём и сработает снова.
        if (aliveAfter.has(entry.block)) {
          entry.timer = randomInfectionTimer();
          continue;
        }
        // Блок разрушен: заражение идёт дальше.
        if (inf.infected.length >= inf.maxInfected) break;
        const next = findNextInfectionTarget(inf);
        if (!next) break;
        inf.infected.push({ block: next, timer: randomInfectionTimer() });
      }

      dropDeadInfected(inf, aliveAfter);
    }

    if (inf.infected.length === 0) {
      stopInfection();
    }
  }

  Jumper.boxes.infection = { startInfection, stopInfection, updateInfection };
})();
