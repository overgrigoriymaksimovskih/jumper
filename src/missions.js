window.Jumper = window.Jumper || {};

(() => {
  const { level } = Jumper.state;

  // === Первые пять уровней. Дополнительные звёзды — за разрушение стены.
  const stages = {
    1: { wall: 30, extra: [50, 70], boxes: 0, bonuses: false, wallLevel: 1 },
    2: { wall: 40, extra: [60, 80], boxes: 0, wallLevel: 1 },
    3: { boxesOpened: 2, extra: [50, 75], boxes: 3, wallLevel: 1 },
    4: { units: 3, extra: [55, 80], boxes: 0 },
    5: { wall: 60, extra: [75, 90], enemies: true },
  };

  function begin() {
    const stage = stages[level.number];
    level.mission = null;
    if (!stage) return;
    const boxes = Math.min(stage.boxesOpened || 0, level.boxes.length);
    const units = Math.min(stage.units || 0, level.units.length);
    const key = 'jumper.v1.stars.' + level.number;
    let best = 0;
    try {
      const saved = Number(localStorage.getItem(key));
      if (Number.isInteger(saved) && saved >= 0 && saved <= 3) best = saved;
    } catch {}
    level.mission = {
      key, best, extra: stage.extra, count: 0, stars: 0, percent: 0,
      kind: boxes ? 'boxes' : units ? 'units' : 'wall',
      title: boxes ? 'Открыть ящики' : units ? 'Разбить юниты' : 'Разрушить стену',
      target: boxes || units || stage.wall || 40,
      finishButton: null,
    };
  }

  function record(kind, amount = 1) {
    const m = level.mission;
    if (m && m.kind === kind) m.count += amount;
  }

  function update() {
    const m = level.mission;
    if (!m) return;
    const percent = Math.floor(100 * level.destroyedThisLevel / Math.max(1, level.totalBlocks));
    // Растение может добавить клетки после взятия звезды.
    m.percent = Math.max(m.percent, Math.min(100, percent));
    if (m.kind === 'wall') m.count = m.percent;
    if (m.count < m.target) return;
    m.stars = 1 + Number(m.percent >= m.extra[0]) + Number(m.percent >= m.extra[1]);
    if (m.stars > m.best) {
      m.best = m.stars;
      try { localStorage.setItem(m.key, String(m.best)); } catch {}
    }
  }

  Jumper.missions = { stages, begin, record, update };
})();
