window.Jumper = window.Jumper || {};

(() => {
  const cfg = Jumper.config;
  const { world, fx, ui, ball } = Jumper.state;
  const { ctx } = Jumper;

  const SIZE = cfg.ENEMY_SIZE_CELLS || 3;
  const FLIGHT_MS = cfg.ENEMY_MINE_FLIGHT_MS || 900;
  const THROW_VX_MIN = cfg.ENEMY_MINE_THROW_VX_MIN || 10;
  const THROW_VX_MAX = cfg.ENEMY_MINE_THROW_VX_MAX || 15;
  const THROW_VY_MIN = cfg.ENEMY_MINE_THROW_VY_MIN || 9;
  const THROW_VY_MAX = cfg.ENEMY_MINE_THROW_VY_MAX || 13;
  const EDGE_COLOR = '#ff1066';
  const CORE_COLOR = '#fff0fe';

  Jumper.enemies = Jumper.enemies || {};

  let nextId = 1;

  // Создаёт мину 3×3. Она появляется снизу и летит к клетке (col, row),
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

  // Освобождаем сразу все пересечённые за шаг ряды.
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
    const first = Math.max(0, curRow);
    if (first < enemy.clearedRow) {
      if (field && field.ejectRows) field.ejectRows(enemy.col, first, SIZE, enemy.clearedRow - first);
      else if (field) field.clearRect(enemy.col, first, SIZE, enemy.clearedRow - first);
      enemy.clearedRow = first;
    }
    if (t >= 1) {
      enemy.y = enemy.targetY;
      field?.releaseShaftField?.();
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
    // Вместе с шипами мина занимает визуально две клетки внутри прежних трёх.
    const w = enemy.width * 2 / 3;
    const h = enemy.height * 2 / 3;
    const cx = enemy.x + enemy.width / 2;
    const cy = enemy.y + cam + enemy.height / 2;
    const x = cx - w / 2, y = cy - h / 2;
    if (enemy.state === 'flying') {
      ctx.fillStyle = EDGE_COLOR;
      ctx.fillRect(cx-w*.046,y+h*.94,w*.092,h*.58);
      ctx.fillStyle = CORE_COLOR;
      ctx.fillRect(cx-w*.03,y+h*.94,w*.06,h*.4);
    }
    if (Jumper.tiles) ctx.drawImage(Jumper.tiles.sprite('mine'),x,y,w,h);
    else { ctx.fillStyle = '#ff564e'; ctx.fillRect(x,y,w,h); }
    const radius = w * (.043 + .017 * Math.sin(ui.nowMs / 110 + enemy.pulse));
    ctx.fillStyle = '#ff5365';
    ctx.beginPath();
    ctx.arc(cx,cy,radius,0,Math.PI*2);
    ctx.fill();
  }

  Jumper.enemies.mine = { create, update, launchBall, draw };
})();
