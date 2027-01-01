window.Jumper = window.Jumper || {};

(() => {
  const { level } = Jumper.state;

  // === Настройки генерации первых пяти уровней.
  const stages = {
    1: { boxes: 0, bonuses: false, wallLevel: 1 },
    2: { boxes: 0, wallLevel: 1 },
    3: { boxes: 3, wallLevel: 1 },
    4: { units: 3, boxes: 0 },
    5: { enemies: true },
  };

  // === Баллы за попытку
  function basePoints(percent) {
    return Math.round(percent / 2);
  }

  // === Прогресс кампании
  const { LEVEL_MAX } = Jumper.config;
  const saveKey = 'jumper.v3.campaign';
  const best = Array(LEVEL_MAX + 1).fill(0);
  let unlocked = 1;
  let earned = 0;
  try {
    const current = localStorage.getItem(saveKey);
    const saved = JSON.parse(current || localStorage.getItem('jumper.v2.campaign'));
    for (let n = 1; n <= LEVEL_MAX; n++) {
      const value = saved?.best?.[n];
      if (Number.isInteger(value) && value > 0 && value <= 100) best[n] = value;
    }
    // При переходе со старой шкалы стоимость навыков тоже выросла в 10 раз.
    const oldRewards = [1, 1, 1, 1, 2, 2, 2, 3, 3, 5, 10];
    const balance = Number.isSafeInteger(saved?.earned) && saved.earned >= 0
      ? saved.earned
      : best.reduce((sum, p) => sum + (oldRewards[p - 90] || 0), 0);
    earned = current ? balance : balance * 10;
    if (Number.isInteger(saved?.unlocked)) unlocked = Math.max(1, Math.min(LEVEL_MAX, saved.unlocked));
  } catch {}
  Jumper.upgrades.restore(earned);

  function begin() {
    level.mission = {
      best: best[level.number], percent: 0, reward: 0, finished: false,
      elapsed: 0, base: 0, panel: 'result', page: Math.floor((level.number - 1) / 10),
    };
    Jumper.achievements.begin();
  }

  function update() {
    const m = level.mission;
    if (!m || m.finished) return;
    // Пока на поле есть хотя бы одна клетка, нельзя показать 100%.
    m.percent = level.blocks.length === 0 && level.destroyedThisLevel > 0
      ? 100
      : Math.min(99, Math.floor(100 * level.destroyedThisLevel / Math.max(1, level.totalBlocks)));
    Jumper.achievements.update();
  }

  // Результат фиксируется после падения и всех эффектов «Последнего удара».
  function finish() {
    const m = level.mission;
    if (m.finished) return;
    update();
    m.finished = true;
    m.base = basePoints(m.percent);
    m.reward = m.base * (m.percent === 100 ? 2 : 1);
    Jumper.state.upgrades.earned += m.reward;
    m.best = best[level.number] = Math.max(m.best, m.percent);
    unlocked = Math.max(unlocked, Math.min(LEVEL_MAX, level.number + 1));
    try { localStorage.setItem(saveKey, JSON.stringify({ best, unlocked, earned: Jumper.state.upgrades.earned })); } catch {}
  }

  Jumper.missions = {
    stages, begin, update, finish,
    getBest: n => best[n],
    getUnlocked: () => unlocked,
  };
})();
