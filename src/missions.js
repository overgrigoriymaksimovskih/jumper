window.Jumper = window.Jumper || {};

(() => {
  const { level } = Jumper.state;

  // === Вводные задания первых пяти уровней.
  const stages = {
    1: { wall: 30, boxes: 0, bonuses: false, wallLevel: 1 },
    2: { wall: 40, boxes: 0, wallLevel: 1 },
    3: { boxesOpened: 2, boxes: 3, wallLevel: 1 },
    4: { units: 3, boxes: 0 },
    5: { wall: 60, enemies: true },
  };

  // === Очки навыков за попытку, начиная с 90%.
  const rewards = [1, 1, 1, 1, 2, 2, 2, 3, 3, 5, 10];
  const milestones = rewards.flatMap((points, i) =>
    points === rewards[i - 1] ? [] : [{ threshold: 90 + i, points }]
  );
  function rewardFor(percent) {
    return rewards[percent - 90] ?? 0;
  }

  // === Прогресс кампании
  const { LEVEL_MAX } = Jumper.config;
  const saveKey = 'jumper.v2.campaign';
  const best = Array(LEVEL_MAX + 1).fill(0);
  let unlocked = 1;
  let earned = 0;
  try {
    const saved = JSON.parse(localStorage.getItem(saveKey));
    for (let n = 1; n <= LEVEL_MAX; n++) {
      const value = saved?.best?.[n];
      if (Number.isInteger(value) && value > 0 && value <= 100) best[n] = value;
    }
    // В старом сохранении есть только лучший результат каждой карты.
    earned = Number.isSafeInteger(saved?.earned) && saved.earned >= 0
      ? saved.earned
      : best.reduce((sum, percent) => sum + rewardFor(percent), 0);
    if (Number.isInteger(saved?.unlocked)) unlocked = Math.max(1, Math.min(LEVEL_MAX, saved.unlocked));
  } catch {}
  Jumper.upgrades.restore(earned);

  function begin() {
    const stage = stages[level.number];
    const boxes = Math.min(stage?.boxesOpened || 0, level.boxes.length);
    const units = Math.min(stage?.units || 0, level.units.length);
    level.mission = {
      best: best[level.number], count: 0, percent: 0, reward: 0, finished: false,
      kind: boxes ? 'boxes' : units ? 'units' : 'wall',
      title: boxes ? 'Открыть ящики' : units ? 'Разбить юниты' : 'Разрушить стену',
      target: boxes || units || stage?.wall || 100,
      panel: 'result', page: Math.floor((level.number - 1) / 10),
    };
  }

  function record(kind, amount = 1) {
    const m = level.mission;
    if (m && m.kind === kind) m.count += amount;
  }

  function update() {
    const m = level.mission;
    if (!m) return;
    // Пока на поле есть хотя бы одна клетка, нельзя показать 100%.
    m.percent = level.blocks.length === 0 && level.destroyedThisLevel > 0
      ? 100
      : Math.min(99, Math.floor(100 * level.destroyedThisLevel / Math.max(1, level.totalBlocks)));
    if (m.kind === 'wall') m.count = m.percent;
  }

  // Результат фиксируется после падения и всех эффектов «Последнего удара».
  function finish() {
    const m = level.mission;
    if (m.finished) return;
    update();
    m.finished = true;
    m.reward = m.best === 100 ? 0 : rewardFor(m.percent);
    Jumper.state.upgrades.earned += m.reward;
    m.best = best[level.number] = Math.max(m.best, m.percent);
    unlocked = Math.max(unlocked, Math.min(LEVEL_MAX, level.number + 1));
    try { localStorage.setItem(saveKey, JSON.stringify({ best, unlocked, earned: Jumper.state.upgrades.earned })); } catch {}
  }

  Jumper.missions = {
    stages, begin, record, update, finish, rewardFor, milestones,
    getBest: n => best[n],
    getUnlocked: () => unlocked,
  };
})();
