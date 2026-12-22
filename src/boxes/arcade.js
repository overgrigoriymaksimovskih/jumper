window.Jumper = window.Jumper || {};

(() => {
  const {
    ARCADE_MAX_BALLS,
    ARCADE_TOTAL_BALLS,
    ARCADE_BALL_SPEED_MIN,
    ARCADE_BALL_SPEED_MAX,
    ARCADE_BLAST_CELLS_MIN,
    ARCADE_BLAST_CELLS_MAX,
    ARCADE_ANGLE_MIN_DEG,
    ARCADE_ANGLE_MAX_DEG,
    DAMAGE_INSTANT,
    COLOR_ARCADE_BALL,
    boxLevelProgress,
    arcadeBallRadiusFor,
  } = Jumper.config;
  const { world, level, fx, ball } = Jumper.state;

  Jumper.boxes = Jumper.boxes || {};

  // Включает режим арканоидных шариков.
  // level — уровень прокачки ящика: шариков больше.
  function activateArcadeMode(level) {
    const progress = boxLevelProgress(level);
    fx.arcadeActive = true;
    fx.arcadeBalls = [];
    fx.arcadeTotalBalls = ARCADE_TOTAL_BALLS;
    fx.arcadeMaxBalls = ARCADE_MAX_BALLS;
    fx.arcadeBallsLeft = fx.arcadeTotalBalls;
    fx.arcadeBallRadius = arcadeBallRadiusFor(Jumper.utils.cellSize(), progress);
    fx.arcadeBallSpeed =
      ARCADE_BALL_SPEED_MIN + (ARCADE_BALL_SPEED_MAX - ARCADE_BALL_SPEED_MIN) * progress;
    fx.arcadeBlastCells =
      ARCADE_BLAST_CELLS_MIN + (ARCADE_BLAST_CELLS_MAX - ARCADE_BLAST_CELLS_MIN) * progress;
  }

  // Выпускает арканоидный шарик из точки удара.
  function spawnArcadeBall(sx, sy) {
    if (!fx.arcadeActive) return;
    if (fx.arcadeBallsLeft <= 0) return;
    if (fx.arcadeBalls.length >= fx.arcadeMaxBalls) return;
    fx.arcadeBallsLeft -= 1;

    const radius = fx.arcadeBallRadius;
    const speed = fx.arcadeBallSpeed;
    const spawnX = Math.max(radius, Math.min(sx, world.mapW - radius));
    const spawnY = world.canvasH - radius;

    const angleDeg = ARCADE_ANGLE_MIN_DEG +
      Math.random() * (ARCADE_ANGLE_MAX_DEG - ARCADE_ANGLE_MIN_DEG);
    const angle = (angleDeg * Math.PI) / 180;
    const dir = ball.vx < 0 ? -1 : 1;
    const nx = Math.cos(angle) * dir;
    const ny = -Math.sin(angle);

    fx.arcadeBalls.push({
      x: spawnX,
      y: spawnY,
      radius,
      speed,
      vx: nx * speed,
      vy: ny * speed,
      angleDeg: angleDeg,
    });
  }

  // Обновляет отскоки арканоидных шариков.
  function updateArcadeBalls() {
    if (!fx.arcadeActive) return;
    for (let i = fx.arcadeBalls.length - 1; i >= 0; i--) {
      const ab = fx.arcadeBalls[i];
      ab.x += ab.vx;
      ab.y += ab.vy;

      if (ab.x - ab.radius < 0) { ab.x = ab.radius; ab.vx = Math.abs(ab.vx); }
      if (ab.x + ab.radius > world.mapW) { ab.x = world.mapW - ab.radius; ab.vx = -Math.abs(ab.vx); }
      if (ab.y + ab.radius > world.canvasH) {
        ab.y = world.canvasH - ab.radius;
        ab.angleDeg = ARCADE_ANGLE_MIN_DEG +
          Math.random() * (ARCADE_ANGLE_MAX_DEG - ARCADE_ANGLE_MIN_DEG);
        const dir = ab.vx < 0 ? -1 : 1;
        const a = (ab.angleDeg * Math.PI) / 180;
        ab.vx = Math.cos(a) * dir * ab.speed;
        ab.vy = -Math.sin(a) * ab.speed;
      }

      if (ab.y + ab.radius < 0) {
        fx.arcadeBalls.splice(i, 1);
        continue;
      }

      let hit = null;
      for (const b of level.blocks) {
        const closestX = Math.max(b.x, Math.min(ab.x, b.x + b.width));
        const closestY = Math.max(b.y, Math.min(ab.y, b.y + b.height));
        const dx = ab.x - closestX;
        const dy = ab.y - closestY;
        const dist2 = dx * dx + dy * dy;
        if (dist2 > ab.radius * ab.radius) continue;
        hit = b;
        const overlapX = ab.radius - Math.abs(dx);
        const overlapY = ab.radius - Math.abs(dy);
        if (overlapX < overlapY) {
          ab.vx = dx >= 0 ? Math.abs(ab.vx) : -Math.abs(ab.vx);
        } else {
          ab.vy = dy >= 0 ? Math.abs(ab.vy) : -Math.abs(ab.vy);
        }
        if (overlapX < overlapY) {
          ab.x += dx >= 0 ? overlapX : -overlapX;
        } else {
          ab.y += dy >= 0 ? overlapY : -overlapY;
        }
        break;
      }
      if (hit) {
        // От удара шарик выбивает воронку: на первом уровне прокачки
        // только тот блок, которого коснулся, на высшей — область вокруг.
        // Прочный блок арканоидный шарик ломает сразу, как и обычный.
        // Круг взрыва — в цвет шарика: видно, где он прошёл.
        Jumper.combat.destroyWithNeighbors(
          hit,
          fx.arcadeBlastCells,
          DAMAGE_INSTANT,
          COLOR_ARCADE_BALL
        );
      }
    }

    if (fx.arcadeBallsLeft <= 0 && fx.arcadeBalls.length === 0) {
      fx.arcadeActive = false;
    }
  }

  Jumper.boxes.arcade = { activateArcadeMode, spawnArcadeBall, updateArcadeBalls };
})();
