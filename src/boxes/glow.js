window.Jumper = window.Jumper || {};

(() => {
  const { BOX_GLOW_HITS, BOX_GLOW_RED_COLOR, BOX_GLOW_RED_MAX_ALPHA, BOX_GLOW_RED_MIN_ALPHA } = Jumper.config;
  const { world, level, ui } = Jumper.state;
  const { ctx } = Jumper;

  Jumper.boxes = Jumper.boxes || {};

  // Возвращает текущую силу подсветки.
  function boxGlowStrength() {
    const max = ui.boxGlowMaxHits > 0 ? ui.boxGlowMaxHits : BOX_GLOW_HITS;
    return Math.max(0, Math.min(1, ui.boxGlowHits / max));
  }

  // Пересчитывает полосы полностью пустых колонок.
  function rebuildBoxGlow() {
    const cell = Jumper.utils.cellSize();
    const cols = Jumper.utils.colsCount();
    ui.boxGlowBars = [];
    let c = 0;
    while (c < cols) {
      if (level.blockCountsByCol[c] > 0) { c += 1; continue; }
      let end = c;
      while (end < cols && level.blockCountsByCol[end] === 0) end += 1;
      ui.boxGlowBars.push({ x: c * cell, w: (end - c) * cell });
      c = end;
    }
    ui.boxGlowDirty = false;
  }

  // Рисует полосы подсветки пустых колонок.
  function drawBoxGlow() {
    if (ui.boxGlowHits <= 0) return;
    if (ui.boxGlowDirty) rebuildBoxGlow();
    if (ui.boxGlowBars.length === 0) return;

    if (ui.boxGlowFillStyleHits !== ui.boxGlowHits) {
      const strength = boxGlowStrength();
      const redAlpha =
        BOX_GLOW_RED_MIN_ALPHA +
        (BOX_GLOW_RED_MAX_ALPHA - BOX_GLOW_RED_MIN_ALPHA) * strength;
      ui.boxGlowFillStyle = `rgba(${BOX_GLOW_RED_COLOR[0]}, ${BOX_GLOW_RED_COLOR[1]}, ${BOX_GLOW_RED_COLOR[2]}, ${redAlpha})`;
      ui.boxGlowFillStyleHits = ui.boxGlowHits;
    }
    ctx.fillStyle = ui.boxGlowFillStyle;
    for (const bar of ui.boxGlowBars) {
      ctx.fillRect(bar.x, 0, bar.w, world.canvasH / world.aimZoom);
    }
  }

  Jumper.boxes.glow = { boxGlowStrength, rebuildBoxGlow, drawBoxGlow };
})();
