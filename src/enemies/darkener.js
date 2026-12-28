window.Jumper = window.Jumper || {};

(() => {
  const cfg = Jumper.config;
  const { world, ball, ui } = Jumper.state;
  const { ctx } = Jumper;

  const SIZE = cfg.ENEMY_SIZE_CELLS || 2;
  const BODY_COLOR = cfg.ENEMY_COLOR_DARKENER_BODY || '#1a1027';
  const EDGE_COLOR = cfg.ENEMY_COLOR_DARKENER_EDGE || '#b388ff';
  const CORE_COLOR = cfg.ENEMY_COLOR_DARKENER_CORE || '#f1e5ff';
  const SHADOW_COLOR = cfg.ENEMY_SHADOW_COLOR || '#030207';
  const SHADOW_SPREAD = cfg.ENEMY_SHADOW_SPREAD || 0.45;

  Jumper.enemies = Jumper.enemies || {};

  let nextId = 1;

  function roundedRect(g, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    g.beginPath();
    g.moveTo(x + rr, y);
    g.lineTo(x + w - rr, y);
    g.arcTo(x + w, y, x + w, y + rr, rr);
    g.lineTo(x + w, y + h - rr);
    g.arcTo(x + w, y + h, x + w - rr, y + h, rr);
    g.lineTo(x + rr, y + h);
    g.arcTo(x, y + h, x, y + h - rr, rr);
    g.lineTo(x, y + rr);
    g.arcTo(x, y, x + rr, y, rr);
    g.closePath();
  }

  // Создаёт затемнитель 2×2. Блоки на его месте выталкиваются.
  function create(col, row) {
    const cell = Jumper.utils.cellSize();
    const w = SIZE * cell;
    const enemy = {
      id: nextId++,
      type: 'darkener',
      col,
      row,
      x: col * cell,
      y: world.groundTopY + row * cell,
      width: w,
      height: w,
      bornAt: ui.nowMs,
    };
    if (Jumper.enemies.field) Jumper.enemies.field.clearRect(col, row, SIZE, SIZE);
    return enemy;
  }

  // Тень активна только пока шарик выше верхней грани затемнителя.
  function isShadowActive(enemy) {
    return ball.y < enemy.y;
  }

  // Тень — конус вниз от нижней грани до земли. Рисуется после всех
  // элементов мира, поэтому скрывает всё, что в неё попало.
  function drawShadow(enemy, cam) {
    if (!isShadowActive(enemy)) return;
    const cx = enemy.x + enemy.width / 2;
    const topY = enemy.y + enemy.height + cam;
    const bottomY = world.groundY + cam;
    const halfTop = enemy.width / 2;
    const depth = Math.max(0, bottomY - topY);
    const halfBottom = halfTop + depth * SHADOW_SPREAD;

    ctx.save();
    ctx.fillStyle = SHADOW_COLOR;
    ctx.beginPath();
    ctx.moveTo(cx - halfTop, topY);
    ctx.lineTo(cx + halfTop, topY);
    ctx.lineTo(cx + halfBottom, bottomY);
    ctx.lineTo(cx - halfBottom, bottomY);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function draw(enemy, cam) {
    const w = enemy.width;
    const h = enemy.height;
    const inset = Math.max(1.2, w * 0.055);
    const x = enemy.x + inset;
    const y = enemy.y + cam + inset;
    const bw = w - inset * 2;
    const bh = h - inset * 2;
    const cx = x + bw / 2;
    const cy = y + bh / 2;

    // Лёгкое полупрозрачное свечение вокруг — видно на фоне стены.
    ctx.save();
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = EDGE_COLOR;
    roundedRect(ctx, x - 2, y - 2, bw + 4, bh + 4, w * 0.17);
    ctx.fill();
    ctx.restore();

    roundedRect(ctx, x, y, bw, bh, w * 0.13);
    ctx.fillStyle = BODY_COLOR;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = EDGE_COLOR;
    ctx.stroke();

    roundedRect(ctx, x + bw * 0.14, y + bh * 0.14, bw * 0.72, bh * 0.72, w * 0.08);
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = 'rgba(179, 136, 255, 0.42)';
    ctx.stroke();

    // Полумесяц: светлый круг, из которого вырезан тёмный.
    const r = w * 0.21;
    const wobble = 0.5 + 0.5 * Math.sin(ui.nowMs / 520 + enemy.id);
    ctx.fillStyle = CORE_COLOR;
    ctx.globalAlpha = 0.82 + 0.18 * wobble;
    ctx.beginPath();
    ctx.arc(cx - r * 0.12, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.fillStyle = BODY_COLOR;
    ctx.beginPath();
    ctx.arc(cx + r * 0.32, cy - r * 0.18, r * 0.9, 0, Math.PI * 2);
    ctx.fill();

    // Маленькая искра рядом с полумесяцем.
    ctx.fillStyle = EDGE_COLOR;
    ctx.beginPath();
    ctx.arc(cx + r * 0.95, cy + r * 0.45, Math.max(1.2, w * 0.035), 0, Math.PI * 2);
    ctx.fill();
  }

  Jumper.enemies.darkener = { create, draw, drawShadow, isShadowActive };
})();
