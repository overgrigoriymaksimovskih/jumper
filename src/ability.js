window.Jumper = window.Jumper || {};

(() => {
  const {
    ABILITY_CIRCLE_RADIUS_CELLS,
    ABILITY_CIRCLE_RESPAWN_MS,
    ABILITY_SHOTS,
    ABILITY_PROJECTILE_RADIUS_RATIO,
    ABILITY_DRAG_MAX_PX,
    ABILITY_DRAG_MIN_RATIO,
    ABILITY_SHOT_SPEED_MIN,
    ABILITY_SHOT_SPEED_MAX,
    ABILITY_PROJECTILE_LIFE_MS,
    ABILITY_CAMERA_HOLD_MS,
    GRAVITY,
    MAX_FALL_SPEED,
    MAX_JUMPS,
    POWER_MAX,
  } = Jumper.config;
  const { world, level, fx, ui, ball } = Jumper.state;

  // Индекс строки таблицы радиуса для самого сильного усилителя (x4):
  // воронка снаряда всегда максимального размера.
  const TOP_RADIUS_INDEX = 3;

  // Включена ли абилка в меню улучшений.
  function isEnabled() {
    return Jumper.upgrades.abilityEnabled() === 1;
  }

  // Идёт ли сейчас режим снайпера: шарик — квадрат, можно стрелять.
  function isActive() {
    return fx.ability.active;
  }

  // Радиус круга-портала.
  function circleRadius() {
    return ABILITY_CIRCLE_RADIUS_CELLS * Jumper.utils.cellSize();
  }

  // Создаёт круг-портал: по центру экрана, на высоте самого сильного
  // усилителя (x4), чтобы шарик мог до него допрыгнуть.
  function spawnCircle() {
    const radius = circleRadius();
    const x = world.cameraX + world.canvasW / 2;
    const y = Jumper.bonuses.topHeight();
    fx.ability.circle = { x, y, radius };
    return true;
  }

  // Обновляет круг: он появляется, когда его нет, и возвращается после
  // использования. Если круг ушёл за край экрана, он возвращается в
  // центр — иначе до него невозможно добраться.
  function updateCircle(dt) {
    const a = fx.ability;
    if (!isEnabled()) {
      a.circle = null;
      a.circleTimer = 0;
      return;
    }
    // Пока идёт режим снайпера, круг не появляется: он вернётся после
    // того, как режим закончится.
    if (a.active) return;
    if (a.circle) {
      const margin = a.circle.radius * 2;
      const left = world.cameraX - margin;
      const right = world.cameraX + world.canvasW + margin;
      if (a.circle.x < left || a.circle.x > right) {
        a.circle.x = world.cameraX + world.canvasW / 2;
      }
      return;
    }
    if (a.circleTimer > 0) {
      a.circleTimer -= dt;
      if (a.circleTimer > 0) return;
    }
    spawnCircle();
  }

  // Включает режим снайпера: шарик встаёт по центру круга и становится
  // квадратом.
  function activate() {
    const a = fx.ability;
    const circle = a.circle;
    a.active = true;
    a.shotsLeft = ABILITY_SHOTS;
    a.aiming = false;
    a.aim.dx = 0;
    a.aim.dy = 0;
    a.aim.power = 0;
    a.aim.px = 0;
    a.aim.py = 0;
    a.projectile = null;
    a.circle = null;
    a.circleTimer = ABILITY_CIRCLE_RESPAWN_MS;

    ball.x = circle.x;
    ball.y = circle.y;
    ball.vx = 0;
    ball.vy = 0;
    ball.airborne = false;
    ball.power = 0;
    ball.falling = false;
    ui.activePointerId = null;
    ui.activeTapX = 0;
  }

  // Обычный режим: шарик снова круглый и падает.
  function deactivate() {
    const a = fx.ability;
    a.active = false;
    a.aiming = false;
    a.projectile = null;
    // Круг вернётся через несколько секунд после конца режима.
    a.circleTimer = ABILITY_CIRCLE_RESPAWN_MS;
    a.holdMs = 0;
    ball.airborne = true;
    ball.vx = 0;
    ball.vy = 0;
    ball.jumpsLeft = MAX_JUMPS;
    ball.falling = false;
    ball.touchedGround = false;
    ui.activePointerId = null;
    ui.activeTapX = 0;
  }

  // Проверяет, не залетел ли шарик в круг-портал.
  function checkCircleHit() {
    const a = fx.ability;
    if (!a.circle || a.active) return;
    if (!ball.airborne) return;
    const dx = ball.x - a.circle.x;
    const dy = ball.y - a.circle.y;
    const rr = ball.radius + a.circle.radius;
    if (dx * dx + dy * dy > rr * rr) return;
    activate();
  }

  // Экранные координаты указателя в мировые.
  function toWorldX(screenX) {
    return screenX / world.viewScale + world.cameraX;
  }

  function toWorldY(screenY) {
    return screenY / world.viewScale - world.cameraY;
  }

  // Начало замаха: палец опустился, дальше его тянут.
  function handlePointerDown(x, y) {
    if (!fx.ability.active) return;
    fx.ability.aiming = true;
    updateAim(x, y);
  }

  // Замах: вектор от указателя к квадрату задаёт направление выстрела
  // (как в Angry Birds: тянешь назад — летит вперёд), длина — силу.
  function updateAim(x, y) {
    const a = fx.ability;
    const px = toWorldX(x);
    const py = toWorldY(y);
    a.aim.px = px;
    a.aim.py = py;
    const dx = ball.x - px;
    const dy = ball.y - py;
    const len = Math.sqrt(dx * dx + dy * dy);
    if (len < 1) {
      a.aim.dx = 0;
      a.aim.dy = 0;
      a.aim.power = 0;
      return;
    }
    a.aim.dx = dx / len;
    a.aim.dy = dy / len;
    a.aim.power = Math.min(1, len / ABILITY_DRAG_MAX_PX);
  }

  function handlePointerMove(x, y) {
    if (!fx.ability.active || !fx.ability.aiming) return;
    updateAim(x, y);
  }

  // Выстрел: палец отпущен.
  function handlePointerUp() {
    const a = fx.ability;
    if (!a.active || !a.aiming) return;
    a.aiming = false;
    // Пока предыдущий снаряд летит, стрелять нельзя.
    if (a.projectile) return;
    if (a.shotsLeft <= 0) return;
    // Слишком короткий замах выстрелом не считается.
    if (a.aim.power < ABILITY_DRAG_MIN_RATIO) return;
    fire();
  }

  // Выпускает снаряд: он летит в направлении замаха.
  function fire() {
    const a = fx.ability;
    const speed = ABILITY_SHOT_SPEED_MIN
      + a.aim.power * (ABILITY_SHOT_SPEED_MAX - ABILITY_SHOT_SPEED_MIN);
    a.shotsLeft -= 1;
    a.projectile = {
      x: ball.x,
      y: ball.y,
      vx: a.aim.dx * speed,
      vy: a.aim.dy * speed,
      radius: ball.radius * ABILITY_PROJECTILE_RADIUS_RATIO,
      born: ui.nowMs,
    };
  }

  // Полёт снаряда: он ломает блоки и падает на землю.
  function updateProjectile(dt) {
    const a = fx.ability;
    const p = a.projectile;
    if (!p) return;

    const prevX = p.x;
    const prevY = p.y;
    p.vy += GRAVITY;
    if (p.vy > MAX_FALL_SPEED) p.vy = MAX_FALL_SPEED;
    p.x += p.vx;
    p.y += p.vy;

    // Снаряд улетел за карту или провисел слишком долго.
    if (p.x < 0 || p.x > world.mapW ||
        ui.nowMs - p.born > ABILITY_PROJECTILE_LIFE_MS) {
      finishShot();
      return;
    }

    // Взрыв при попадании в блок: воронка максимального радиуса, урон
    // как у шарика.
    const hit = findBlockHit(prevX, prevY, p.x, p.y, p.radius);
    if (hit) {
      Jumper.combat.destroyCrater(
        hit.x + hit.width / 2,
        hit.y,
        POWER_MAX,
        TOP_RADIUS_INDEX,
        TOP_RADIUS_INDEX
      );
      finishShot();
      return;
    }

    // Снаряд провалился под стену: выстрел закончен.
    if (p.y > world.groundY) {
      finishShot();
    }
  }

  // Ищет блок, в который попал снаряд. Проверяется весь отрезок
  // движения: снаряд быстрый, за один шаг он может пройти сквозь блок.
  function findBlockHit(x1, y1, x2, y2, radius) {
    for (const b of level.blocks) {
      const cx = b.x + b.width / 2;
      const cy = b.y + b.height / 2;
      // Половина диагонали блока: снаряд считается зацепившим блок,
      // если расстояние до его центра меньше этой величины.
      const reach = (b.width + b.height) / 4 + radius;
      if (pointSegmentDistance(cx, cy, x1, y1, x2, y2) <= reach) return b;
    }
    return null;
  }

  // Расстояние от точки до отрезка.
  function pointSegmentDistance(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len2 = dx * dx + dy * dy;
    let t = 0;
    if (len2 > 0) {
      t = ((px - x1) * dx + (py - y1) * dy) / len2;
      t = Math.max(0, Math.min(1, t));
    }
    const cx = x1 + dx * t;
    const cy = y1 + dy * t;
    return Math.sqrt((px - cx) * (px - cx) + (py - cy) * (py - cy));
  }

  // Снаряд долетел: можно стрелять снова. После третьего выстрела режим
  // заканчивается.
  function finishShot() {
    const a = fx.ability;
    a.projectile = null;
    // Камера ненадолго остаётся на месте взрыва: игрок должен увидеть
    // результат выстрела, а не сразу прыгнуть обратно к квадрату.
    a.holdMs = ABILITY_CAMERA_HOLD_MS;
    if (a.shotsLeft <= 0) deactivate();
  }

  // Обновляет всю абилку: круг, попадание в круг, полёт снаряда.
  function updateAbility(dt) {
    const a = fx.ability;
    if (!isEnabled()) {
      if (a.active) deactivate();
      a.circle = null;
      a.circleTimer = 0;
      return;
    }
    updateCircle(dt);
    checkCircleHit();
    if (!a.active) return;
    if (a.holdMs > 0) a.holdMs -= dt;
    updateProjectile(dt);
  }

  Jumper.ability = {
    isEnabled,
    isActive,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    updateAbility,
    circleRadius,
  };
})();
