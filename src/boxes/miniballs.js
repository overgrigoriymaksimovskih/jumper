window.Jumper = window.Jumper || {};

(() => {
  const { GRAVITY, MAX_FALL_SPEED, MINI_BALL_COUNT, MINI_BALL_RADIUS, MINI_BALL_SPEEDS, MINI_BALL_SPAWN_STEP_MS, MINI_BALL_BLAST_RADIUS_CELLS, boxLevelSizeScale } = Jumper.config;
  const { world, level, fx, ui, ball } = Jumper.state;

  Jumper.boxes = Jumper.boxes || {};

  // Радиус кратера мини-шара: растёт вместе с уровнем ящика.
  function miniBallBlastCells() {
    return MINI_BALL_BLAST_RADIUS_CELLS * boxLevelSizeScale(fx.miniBallLevel);
  }

  // Ставит мини-шары в очередь после прыжка.
  function spawnMiniBalls() {
    const dir = Jumper.utils.flightDirection();
    const angleDeg = 60 + (Math.random() * 30 - 15);
    const angle = angleDeg * Math.PI / 180;
    fx.miniBallDirX = Math.cos(angle) * dir;
    fx.miniBallDirY = -Math.sin(angle);
    fx.miniBallQueue = MINI_BALL_COUNT;
    fx.miniBallTimer = 0;
  }

  // Выпускает мини-шары из очереди по таймеру.
  function updateMiniBallQueue(dt) {
    if (fx.miniBallQueue <= 0) return;
    fx.miniBallTimer -= dt;
    while (fx.miniBallTimer <= 0 && fx.miniBallQueue > 0) {
      fx.miniBallQueue -= 1;
      const idx = MINI_BALL_COUNT - 1 - fx.miniBallQueue;
      const s = MINI_BALL_SPEEDS[Math.min(idx, MINI_BALL_SPEEDS.length - 1)];
      fx.miniBalls.push({
        x: ball.x,
        y: ball.y,
        radius: MINI_BALL_RADIUS,
        vx: fx.miniBallDirX * s,
        vy: fx.miniBallDirY * s,
        airborne: true,
        blastCells: miniBallBlastCells(),
      });
      fx.miniBallTimer += MINI_BALL_SPAWN_STEP_MS;
    }
  }

  // Ищет блок, которого касается падающий мини-шар.
  function findBlock(mb) {
    for (const b of level.blocks) {
      const horiz = mb.x + mb.radius > b.x && mb.x - mb.radius < b.x + b.width;
      const vert = mb.y + mb.radius >= b.y && mb.y - mb.radius <= b.y + b.height;
      if (horiz && vert) return b;
    }
    return null;
  }

  // Обновляет полёт мини-шаров и их столкновения.
  // Мини-шар взрывается сразу, как только коснулся блока: ждать приземления
  // основного шарика не нужно, никакого таймера взрыва тоже.
  function updateMiniBalls() {
    for (let i = fx.miniBalls.length - 1; i >= 0; i--) {
      const mb = fx.miniBalls[i];
      mb.vy += GRAVITY;
      if (mb.vy > MAX_FALL_SPEED) mb.vy = MAX_FALL_SPEED;
      mb.x += mb.vx;
      mb.y += mb.vy;

      if (mb.x - mb.radius < 0) { mb.x = mb.radius; mb.vx = Math.abs(mb.vx); }
      if (mb.x + mb.radius > world.mapW) { mb.x = world.mapW - mb.radius; mb.vx = -Math.abs(mb.vx); }

      if (mb.vy >= 0) {
        const hit = findBlock(mb);
        if (hit) {
          // Взрыв на месте касания: круглый кратер и белая область взрыва.
          Jumper.combat.destroyWithNeighbors(hit, mb.blastCells);
          fx.miniBalls.splice(i, 1);
          continue;
        }
      }

      if (mb.y - mb.radius > world.canvasH) {
        // Упал ниже дна: исчезает, ничего не разрушая.
        fx.miniBalls.splice(i, 1);
      }
    }
  }

  Jumper.boxes.miniballs = { spawnMiniBalls, updateMiniBallQueue, updateMiniBalls };
})();
