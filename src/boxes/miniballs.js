window.Jumper = window.Jumper || {};

(() => {
  const { GRAVITY, MAX_FALL_SPEED, MINI_BALL_COUNT, MINI_BALL_RADIUS, MINI_BALL_SPEEDS, MINI_BALL_SPAWN_STEP_MS, MINI_BALL_BLAST_RADIUS_CELLS, boxLevelSizeScale } = Jumper.config;
  const { world, level, fx, ui, ball } = Jumper.state;

  // Цвет круга взрыва мини-шара: оранжевый, как сам мини-шар.
  // Читается с запасом: из старого кэша config.js его может не быть.
  const COLOR_BLAST_MINI = Jumper.config.COLOR_BLAST_MINI || '#ff9f1c';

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
        // Шар ещё летит. Севший шар ждёт общей волны взрыва.
        landed: false,
        // Клетка, в центре которой будет взрыв.
        blastCol: 0,
        blastRow: 0,
        blastCells: miniBallBlastCells(),
      });
      fx.miniBallTimer += MINI_BALL_SPAWN_STEP_MS;
    }
  }

  // Ищет самый верхний блок, которого касается падающий мини-шар.
  // Из всех пересечённых берётся верхний: по нему шар и сядет.
  function findBlock(mb) {
    let hit = null;
    for (const b of level.blocks) {
      const horiz = mb.x + mb.radius > b.x && mb.x - mb.radius < b.x + b.width;
      const vert = mb.y + mb.radius >= b.y && mb.y - mb.radius <= b.y + b.height;
      if (!horiz || !vert) continue;
      if (!hit || b.y < hit.y) hit = b;
    }
    return hit;
  }

  // Мини-шар сел: он больше не летит и ждёт волны взрыва.
  // Отскока нет: шар остаётся ровно там, где коснулся (блока или земли).
  function landMiniBall(mb, block) {
    const cell = Jumper.utils.cellSize();
    mb.landed = true;
    mb.vx = 0;
    mb.vy = 0;
    if (block) {
      // Сел на блок: стоит на его верхней грани.
      mb.y = block.y - mb.radius;
      mb.blastCol = Math.round(block.x / cell);
      mb.blastRow = Math.round((block.y - world.groundTopY) / cell);
      return;
    }
    // Блока под ним нет: шар лёг на землю, у подножия стены.
    mb.y = world.groundY - mb.radius;
    mb.blastCol = Math.round(mb.x / cell);
    mb.blastRow = Math.round((mb.y - world.groundTopY) / cell);
  }

  // Обновляет полёт мини-шаров и их столкновения.
  function updateMiniBalls() {
    for (let i = fx.miniBalls.length - 1; i >= 0; i--) {
      const mb = fx.miniBalls[i];
      // Севший шар ждёт взрыва и больше не летит.
      if (mb.landed) continue;

      mb.vy += GRAVITY;
      if (mb.vy > MAX_FALL_SPEED) mb.vy = MAX_FALL_SPEED;
      mb.x += mb.vx;
      mb.y += mb.vy;

      if (mb.x - mb.radius < 0) { mb.x = mb.radius; mb.vx = Math.abs(mb.vx); }
      if (mb.x + mb.radius > world.mapW) { mb.x = world.mapW - mb.radius; mb.vx = -Math.abs(mb.vx); }

      if (mb.vy >= 0) {
        const hit = findBlock(mb);
        if (hit) {
          // Мини-шар не отскакивает и не взрывается сразу: он остаётся
          // там, где коснулся блока, и ждёт удара основного шарика.
          landMiniBall(mb, hit);
          continue;
        }
      }

      if (mb.y - mb.radius > world.canvasH) {
        // Упал ниже дна: остаётся лежать на земле.
        landMiniBall(mb, null);
      }
    }

    tryExplodeMiniBalls();
  }

  // Взрывает севшие мини-шары. Взрыв один на всех: круг поражения
  // показывает радиус, и по нему видно, что именно было разрушено.
  function explodeMiniBalls() {
    for (const mb of fx.miniBalls) {
      Jumper.combat.blastAroundCell(
        mb.blastCol,
        mb.blastRow,
        mb.blastCells,
        undefined,
        COLOR_BLAST_MINI
      );
    }
    fx.miniBalls.length = 0;
  }

  // Мини-шары взрываются разом в тот момент, когда основной шарик
  // приземлился, а сами шары уже сели на свои места. Если шары ещё летят,
  // взрыв ждёт их: иначе они взорвались бы поодиночке.
  function tryExplodeMiniBalls() {
    if (fx.miniBalls.length === 0) return;
    // Очередь не пуста: часть шаров ещё не вылетела.
    if (fx.miniBallQueue > 0) return;
    // Основной шарик ещё не приземлился: ждём его удара о землю.
    if (!ball.landed) return;
    // Кто-то из шаров ещё в полёте: взрыв ждёт его.
    for (let i = 0; i < fx.miniBalls.length; i++) {
      if (!fx.miniBalls[i].landed) return;
    }
    explodeMiniBalls();
  }

  Jumper.boxes.miniballs = {
    spawnMiniBalls,
    updateMiniBallQueue,
    updateMiniBalls,
    explodeMiniBalls,
  };
})();
