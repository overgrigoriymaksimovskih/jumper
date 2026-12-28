window.Jumper = window.Jumper || {};

(() => {
  const cfg = Jumper.config;
  const { world, fx, ui, ball } = Jumper.state;
  const { ctx } = Jumper;

  const SIZE = cfg.ENEMY_SIZE_CELLS || 2;
  const FLIGHT_MS = cfg.ENEMY_MINE_FLIGHT_MS || 900;
  const THROW_VX_MIN = cfg.ENEMY_MINE_THROW_VX_MIN || 10;
  const THROW_VX_MAX = cfg.ENEMY_MINE_THROW_VX_MAX || 15;
  const THROW_VY_MIN = cfg.ENEMY_MINE_THROW_VY_MIN || 9;
  const THROW_VY_MAX = cfg.ENEMY_MINE_THROW_VY_MAX || 13;
  const BODY_COLOR = cfg.ENEMY_COLOR_MINE_BODY || '#252833';
  const LIGHT_COLOR = cfg.ENEMY_COLOR_MINE_LIGHT || '#70778d';
  const EDGE_COLOR = cfg.ENEMY_COLOR_MINE_EDGE || '#ff5d5d';
  const CORE_COLOR = cfg.ENEMY_COLOR_MINE_CORE || '#ffd166';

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

  // Создаёт мину 2×2. Она появляется снизу и летит к клетке (col, row),
  // расталкивая блоки на своём пути. Пока летит — не твёрдая.
  function create(col, row) {
    const cell = Jumper.utils.cellSize();
    const w = SIZE * cell;
    const targetY = world.groundTopY + row * cell;
    return {
      id: nextId++,
      type: 'mine',
      col,
      row,
      targetRow: row,
      x: col * cell,
      y: world.groundY + cell * 1.5,
      width: w,
      height: w,
      targetY,
      startY: world.groundY + cell * 1.5,
      state: 'flying',
      elapsed: 0,
      // Все ряды начиная с clearedRow уже свободны под миной.
      clearedRow: world.fieldRows,
      pulse: Math.random() * Math.PI * 2,
    };
  }

  // Обновляет вылет мины. Когда её верх пересекает очередной ряд, блоки
  // этого ряда выталкиваются: в итоге под миной и в её клетках пусто.
  function update(enemy, dt) {
    if (enemy.state !== 'flying') return;
    const cell = Jumper.utils.cellSize();
    const rows = world.fieldRows;
    const topY = world.groundTopY;
    const field = Jumper.enemies.field;

    enemy.elapsed += dt;
    const t = Math.min(1, enemy.elapsed / FLIGHT_MS);
    const eased = 1 - Math.pow(1 - t, 3);
    enemy.y = enemy.startY + (enemy.targetY - enemy.startY) * eased;

    const curRow = Math.max(
      enemy.targetRow,
      Math.min(rows, Math.floor((enemy.y - topY) / cell))
    );
    while (enemy.clearedRow > curRow) {
      enemy.clearedRow -= 1;
      if (field) field.clearRect(enemy.col, enemy.clearedRow, SIZE, SIZE);
    }

    if (t >= 1) {
      enemy.y = enemy.targetY;
      while (enemy.clearedRow > enemy.targetRow) {
        enemy.clearedRow -= 1;
        if (field) field.clearRect(enemy.col, enemy.clearedRow, SIZE, SIZE);
      }
      enemy.state = 'armed';
      enemy.armedAt = ui.nowMs;
    }
  }

  // Взрыв под шариком: мина оглушает его и отбрасывает в случайную
  // сторону. Блоки стены взрыв не задевает.
  function launchBall(enemy) {
    if (Jumper.boxes && Jumper.boxes.bomb && Jumper.boxes.bomb.stunBall) {
      Jumper.boxes.bomb.stunBall();
    } else {
      ball.jumpsLeft = 0;
      fx.ballStunned = true;
      fx.ballStunTime = 900;
    }

    const dir = Math.random() < 0.5 ? -1 : 1;
    const vx = THROW_VX_MIN + Math.random() * (THROW_VX_MAX - THROW_VX_MIN);
    const vy = THROW_VY_MIN + Math.random() * (THROW_VY_MAX - THROW_VY_MIN);
    ball.vx = dir * vx;
    ball.vy = -vy;
    ball.airborne = true;
    ball.touchedGround = false;
    ball.landed = false;
    ball.falling = false;

    const cx = enemy.x + enemy.width / 2;
    const cy = enemy.y + enemy.height / 2;
    // Вспышка-кольцо только визуальная: блоки стены взрыв мины не задевает.
    if (Jumper.combat && Jumper.combat.spawnBlast) {
      Jumper.combat.spawnBlast(cx, cy, enemy.width * 1.15);
    }
    for (let i = 0; i < 18; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 50 + Math.random() * 150;
      fx.particles.push({
        x: cx,
        y: cy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 30,
        life: 480,
        born: ui.nowMs,
        size: 1.5 + Math.random() * 3,
        color: i % 3 === 0 ? CORE_COLOR : EDGE_COLOR,
      });
    }
    return true;
  }

  function draw(enemy, cam) {
    const w = enemy.width;
    const h = enemy.height;
    const x = enemy.x;
    const y = enemy.y + cam;
    const inset = Math.max(1.2, w * 0.055);
    const bx = x + inset;
    const by = y + inset;
    const bw = w - inset * 2;
    const bh = h - inset * 2;
    const cx = x + w / 2;
    const cy = y + h / 2;

    // Огненный след снизу, пока мина летит.
    if (enemy.state === 'flying') {
      ctx.save();
      ctx.globalAlpha = 0.75;
      ctx.fillStyle = EDGE_COLOR;
      for (let i = -1; i <= 1; i++) {
        const fx0 = cx + i * bw * 0.24;
        const len = h * (0.42 + 0.18 * Math.abs(i));
        ctx.beginPath();
        ctx.moveTo(fx0 - bw * 0.07, y + h - inset);
        ctx.lineTo(fx0 + bw * 0.07, y + h - inset);
        ctx.lineTo(fx0, y + h + len);
        ctx.closePath();
        ctx.fill();
      }
      ctx.globalAlpha = 0.9;
      ctx.fillStyle = CORE_COLOR;
      for (let i = -1; i <= 1; i += 2) {
        const fx0 = cx + i * bw * 0.16;
        ctx.beginPath();
        ctx.moveTo(fx0 - bw * 0.035, y + h - inset);
        ctx.lineTo(fx0 + bw * 0.035, y + h - inset);
        ctx.lineTo(fx0, y + h + h * 0.24);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    // Шипы по сторонам.
    ctx.fillStyle = LIGHT_COLOR;
    const tip = Math.max(2.5, w * 0.09);
    ctx.beginPath();
    ctx.moveTo(cx - bw * 0.22, by);
    ctx.lineTo(cx + bw * 0.22, by);
    ctx.lineTo(cx, by - tip);
    ctx.closePath();
    ctx.moveTo(cx - bw * 0.22, by + bh);
    ctx.lineTo(cx + bw * 0.22, by + bh);
    ctx.lineTo(cx, by + bh + tip);
    ctx.closePath();
    ctx.moveTo(bx, cy - bh * 0.22);
    ctx.lineTo(bx, cy + bh * 0.22);
    ctx.lineTo(bx - tip, cy);
    ctx.closePath();
    ctx.moveTo(bx + bw, cy - bh * 0.22);
    ctx.lineTo(bx + bw, cy + bh * 0.22);
    ctx.lineTo(bx + bw + tip, cy);
    ctx.closePath();
    ctx.fill();

    roundedRect(ctx, bx, by, bw, bh, w * 0.13);
    ctx.fillStyle = BODY_COLOR;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = EDGE_COLOR;
    ctx.stroke();

    roundedRect(ctx, bx + bw * 0.15, by + bh * 0.15, bw * 0.7, bh * 0.7, w * 0.07);
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = LIGHT_COLOR;
    ctx.stroke();

    // Болты по углам.
    ctx.fillStyle = LIGHT_COLOR;
    const bolts = [
      [bx + bw * 0.2, by + bh * 0.2],
      [bx + bw * 0.8, by + bh * 0.2],
      [bx + bw * 0.2, by + bh * 0.8],
      [bx + bw * 0.8, by + bh * 0.8],
    ];
    for (const [px, py] of bolts) {
      ctx.beginPath();
      ctx.arc(px, py, Math.max(1, w * 0.035), 0, Math.PI * 2);
      ctx.fill();
    }

    // Пульсирующее красное ядро.
    const pulse = 0.5 + 0.5 * Math.sin(ui.nowMs / 150 + (enemy.pulse || 0));
    const coreR = w * (0.13 + 0.025 * pulse);
    ctx.globalAlpha = 0.32 + 0.25 * pulse;
    ctx.fillStyle = EDGE_COLOR;
    ctx.beginPath();
    ctx.arc(cx, cy, coreR * 1.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.fillStyle = EDGE_COLOR;
    ctx.beginPath();
    ctx.arc(cx, cy, coreR, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = CORE_COLOR;
    ctx.beginPath();
    ctx.arc(cx - coreR * 0.2, cy - coreR * 0.2, coreR * 0.5, 0, Math.PI * 2);
    ctx.fill();
  }

  Jumper.enemies.mine = { create, update, launchBall, draw };
})();
