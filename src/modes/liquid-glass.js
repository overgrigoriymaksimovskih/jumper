window.Jumper = window.Jumper || {};

(() => {
  const colors = Jumper.liquidColors;
  if (!colors) {
    console.warn('Liquid Glass: liquidColors not loaded');
    return;
  }

  // Скруглённый прямоугольник
  function roundRect(ctx, x, y, w, h, r) {
    const rr = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.lineTo(x + w - rr, y);
    ctx.arcTo(x + w, y, x + w, y + rr, rr);
    ctx.lineTo(x + w, y + h - rr);
    ctx.arcTo(x + w, y + h, x + w - rr, y + h, rr);
    ctx.lineTo(x + rr, y + h);
    ctx.arcTo(x, y + h, x, y + h - rr, rr);
    ctx.lineTo(x, y + rr);
    ctx.arcTo(x, y, x + rr, y, rr);
    ctx.closePath();
  }

  function blockGradient(ctx, x, y, w, h, size) {
    const pair = colors.BLOCK_GRADIENTS[size] || colors.BLOCK_GRADIENTS[1];
    const g = ctx.createLinearGradient(x, y, x + w, y + h);
    g.addColorStop(0, pair.start);
    g.addColorStop(1, pair.end);
    return g;
  }

  // Рисует блок/юнит в Liquid Glass стиле
  function renderBlock(ctx, x, y, w, h, size, hp) {
    const radius = Math.min(w, h) * 0.18;
    ctx.fillStyle = blockGradient(ctx, x, y, w, h, size || 1);
    roundRect(ctx, x, y, w, h, radius);
    ctx.fill();

    ctx.strokeStyle = colors.BLOCK_EDGE;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Лёгкий блик сверху
    ctx.save();
    ctx.globalAlpha = 0.18;
    ctx.fillStyle = '#ffffff';
    roundRect(ctx, x + 1, y + 1, Math.max(0, w - 2), Math.max(0, h * 0.45), Math.max(0, radius - 1));
    ctx.fill();
    ctx.restore();

    // Цифра прочности для юнитов
    if ((size || 1) > 1 && hp > 1) {
      ctx.fillStyle = colors.BLOCK_TEXT;
      ctx.font = `bold ${Math.max(10, Math.floor(h * 0.38))}px Arial, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(hp), x + w / 2, y + h / 2 + 0.5);
    }
  }

  function renderBall(ctx, x, y, radius) {
    ctx.save();
    ctx.shadowColor = colors.BALL_GLOW;
    ctx.shadowBlur = radius * 0.7;
    ctx.fillStyle = colors.BALL_FILL;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = colors.BALL_STROKE;
    ctx.stroke();

    // Блик
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(x - radius * 0.28, y - radius * 0.28, radius * 0.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function trailColor(index, total) {
    const list = colors.TRAIL_COLORS;
    const t = total <= 1 ? 1 : index / (total - 1);
    const pos = t * (list.length - 1);
    return list[Math.round(pos)];
  }

  function renderTrail(ctx, trail, head, count, cam, radius) {
    if (count < 2) return;
    const len = trail.length;
    const segs = Math.min(5, count - 1);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = radius * 0.55;
    for (let s = 0; s < segs; s++) {
      const from = Math.floor((s * count) / segs);
      const to = Math.min(count - 1, Math.floor(((s + 1) * count) / segs));
      if (to <= from) continue;
      ctx.beginPath();
      const first = trail[(head + from) % len];
      ctx.moveTo(first.x, first.y + cam);
      for (let i = from + 1; i <= to; i++) {
        const p = trail[(head + i) % len];
        ctx.lineTo(p.x, p.y + cam);
      }
      ctx.strokeStyle = trailColor(s, segs);
      ctx.stroke();
    }
  }

  Jumper.liquidGlass = {
    roundRect,
    blockGradient,
    renderBlock,
    renderBall,
    renderTrail,
  };
})();
