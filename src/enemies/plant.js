window.Jumper = window.Jumper || {};

(() => {
  const cfg = Jumper.config;
  const { world, level, fx, ui } = Jumper.state;
  const { ctx } = Jumper;

  const SIZE = cfg.ENEMY_SIZE_CELLS || 2;
  const GROW_MS = cfg.ENEMY_PLANT_GROW_MS || 1200;
  // Предел роста — максимальная высота стены на последнем уровне (включая
  // верхнюю полоску), в рядах. Растение может расти выше текущей стены.
  const MAX_ROWS = cfg.ENEMY_PLANT_MAX_ROWS
    || ((cfg.fieldRowsForLevel ? cfg.fieldRowsForLevel(cfg.LEVEL_MAX || 50) : (cfg.FIELD_ROWS || 12)) + 1);
  const ROOT_COLOR = cfg.ENEMY_COLOR_PLANT_ROOT || '#5a3b22';
  const ROOT_EDGE = cfg.ENEMY_COLOR_PLANT_ROOT_EDGE || '#e0a35c';
  const STEM_COLOR = cfg.ENEMY_COLOR_PLANT_STEM || '#2fbf63';
  const STEM_EDGE = cfg.ENEMY_COLOR_PLANT_STEM_EDGE || '#b9ffcb';
  const STEM_DARK = cfg.ENEMY_COLOR_PLANT_DARK || '#145c35';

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

  function makeSegment(enemy, row) {
    const cell = Jumper.utils.cellSize();
    const w = SIZE * cell;
    const root = enemy.segments.length === 0;
    const seg = {
      x: enemy.col * cell,
      y: world.groundTopY + row * cell,
      width: w,
      height: w,
      col: enemy.col,
      row,
      enemy,
      kind: 'enemy',
      part: root ? 'root' : 'stem',
      bornAt: ui.nowMs,
    };
    enemy.segments.push(seg);
    return seg;
  }

  // Создаёт растение: корень 2×2 у земли. Само место под корень
  // освобождается сразу — блоки стены выталкиваются вверх или вбок.
  function create(col, row) {
    const cell = Jumper.utils.cellSize();
    const enemy = {
      id: nextId++,
      type: 'plant',
      col,
      row,
      x: col * cell,
      y: world.groundTopY + row * cell,
      width: SIZE * cell,
      height: SIZE * cell,
      segments: [],
      growTimer: GROW_MS,
      // Сегментов не больше, чем помещается в высоту стены последнего уровня:
      // корень стоит у земли и каждый следующий сегмент добавляет SIZE рядов.
      maxSegments: Math.max(2, Math.floor(MAX_ROWS / SIZE)),
    };
    if (Jumper.enemies.field) Jumper.enemies.field.clearRect(col, row, SIZE, SIZE);
    makeSegment(enemy, row);
    return enemy;
  }

  function growParticles(seg) {
    const cx = seg.x + seg.width / 2;
    const cy = seg.y + seg.height / 2;
    for (let i = 0; i < 7; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 20 + Math.random() * 70;
      fx.particles.push({
        x: cx,
        y: cy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 20,
        life: 420,
        born: ui.nowMs,
        size: 1.5 + Math.random() * 2,
        color: STEM_COLOR,
      });
    }
  }

  // Растение растёт сегментами 2×2 вверх. Если над верхним сегментом
  // есть блоки, они выталкиваются; ящики, острова и другие противники
  // растение не трогает — рост ждёт, пока место освободится.
  function update(enemy, dt) {
    if (enemy.segments.length >= enemy.maxSegments) return;
    enemy.growTimer -= dt;
    if (enemy.growTimer > 0) return;
    enemy.growTimer = GROW_MS;

    const top = enemy.segments[enemy.segments.length - 1];
    // Ряд может уйти выше верха стены (отрицательный): предел задан
    // maxSegments, а занятые клетки над стеной проверит canPlaceRect.
    const nextRow = top.row - SIZE;
    const field = Jumper.enemies.field;
    if (!field || !field.canPlaceRect(enemy.col, nextRow, SIZE, SIZE)) return;
    field.clearRect(enemy.col, nextRow, SIZE, SIZE);
    const seg = makeSegment(enemy, nextRow);
    growParticles(seg);
  }

  // Шарик сбивает сегмент, на который попал, и все сегменты выше:
  // висящих над разрезом блоков не остаётся.
  function cut(enemy, part) {
    const idx = enemy.segments.indexOf(part);
    if (idx < 0) return false;
    const removed = enemy.segments.splice(idx);
    for (const seg of removed) {
      const cx = seg.x + seg.width / 2;
      const cy = seg.y + seg.height / 2;
      for (let i = 0; i < 6; i++) {
        const angle = Math.random() * Math.PI * 2;
        const speed = 30 + Math.random() * 90;
        fx.particles.push({
          x: cx + (Math.random() - 0.5) * seg.width * 0.6,
          y: cy + (Math.random() - 0.5) * seg.height * 0.6,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 25,
          life: 420,
          born: ui.nowMs,
          size: 1.5 + Math.random() * 2.5,
          color: seg.part === 'root' ? ROOT_EDGE : STEM_COLOR,
        });
      }
    }
    return true;
  }

  function drawLeaf(g, x, y, s, dir) {
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(x + dir * s * 0.9, y - s * 0.7, x + dir * s * 1.5, y);
    g.quadraticCurveTo(x + dir * s * 0.8, y + s * 0.2, x, y);
    g.fill();
  }

  function drawSegment(seg, cam) {
    const w = seg.width;
    const h = seg.height;
    const inset = Math.max(1.2, w * 0.05);
    const x = seg.x + inset;
    const y = seg.y + cam + inset;
    const bw = w - inset * 2;
    const bh = h - inset * 2;

    // Появившийся сегмент чуть подрастает из центра.
    const age = seg.bornAt ? Math.max(0, ui.nowMs - seg.bornAt) : 1000;
    const t = Math.min(1, age / 260);
    const scale = 0.72 + 0.28 * (1 - Math.pow(1 - t, 3));
    const cx = seg.x + w / 2;
    const cy = seg.y + cam + h / 2;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);
    ctx.translate(-cx, -cy);

    const root = seg.part === 'root';
    roundedRect(ctx, x, y, bw, bh, w * 0.13);
    ctx.fillStyle = root ? ROOT_COLOR : STEM_COLOR;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = root ? ROOT_EDGE : STEM_EDGE;
    ctx.stroke();

    // Внутренняя рамка и рисунок.
    roundedRect(ctx, x + bw * 0.16, y + bh * 0.16, bw * 0.68, bh * 0.68, w * 0.08);
    ctx.lineWidth = 1.3;
    ctx.strokeStyle = root ? 'rgba(255, 214, 150, 0.35)' : STEM_DARK;
    ctx.stroke();

    if (root) {
      // Росток на корне: стебелёк и два листа.
      ctx.fillStyle = STEM_EDGE;
      ctx.fillRect(cx - 1.2, cy - bh * 0.06, 2.4, bh * 0.28);
      drawLeaf(ctx, cx, cy - bh * 0.02, w * 0.17, 1);
      drawLeaf(ctx, cx, cy + bh * 0.02, w * 0.17, -1);
      ctx.fillStyle = STEM_DARK;
      ctx.beginPath();
      ctx.arc(cx - bw * 0.2, cy + bh * 0.22, 1.6, 0, Math.PI * 2);
      ctx.arc(cx + bw * 0.23, cy + bh * 0.17, 1.3, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Стебель: тёмная прожилка и листья по бокам.
      ctx.strokeStyle = STEM_DARK;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(cx, cy - bh * 0.42);
      ctx.lineTo(cx, cy + bh * 0.42);
      ctx.stroke();
      ctx.fillStyle = STEM_EDGE;
      ctx.globalAlpha = 0.9;
      drawLeaf(ctx, cx - 1, cy - bh * 0.16, w * 0.16, 1);
      drawLeaf(ctx, cx + 1, cy + bh * 0.14, w * 0.16, -1);
      ctx.globalAlpha = 0.55;
      drawLeaf(ctx, cx + 1, cy - bh * 0.28, w * 0.11, -1);
      drawLeaf(ctx, cx - 1, cy + bh * 0.3, w * 0.11, 1);
      ctx.globalAlpha = 1;
    }

    ctx.restore();
  }

  function draw(enemy, cam) {
    for (const seg of enemy.segments) drawSegment(seg, cam);
  }

  Jumper.enemies.plant = { create, update, cut, draw, drawSegment };
})();
