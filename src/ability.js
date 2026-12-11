window.Jumper = window.Jumper || {};

(() => {
  const {
    ABILITY_CIRCLE_RADIUS_CELLS,
    ABILITY_CIRCLE_RESPAWN_MS,
    ABILITY_SHOTS,
    ABILITY_PROJECTILE_RADIUS_RATIO,
    ABILITY_DRAG_MAX_PX,
    ABILITY_DRAG_MIN_RATIO,
    ABILITY_AIM_DOT_STEP,
    ABILITY_SHOT_SPEED_MIN,
    ABILITY_SHOT_SPEED_MAX,
    ABILITY_TRAJECTORY_MAX_STEPS,
    ABILITY_EXIT_HOP_SPEED,
    ABILITY_PROJECTILE_LIFE_MS,
    ABILITY_BOUNCE_RESTITUTION,
    ABILITY_CAMERA_HOLD_MS,
    GRAVITY,
    MAX_FALL_SPEED,
    MAX_JUMPS,
    POWER_MIN,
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

  // Создаёт круг-портал: по центру карты, на высоте самого сильного
  // усилителя (x4), чтобы шарик мог до него допрыгнуть.
  //
  // Правило одно и понятное: круг всегда появляется в одном и том же
  // месте — над серединой карты, на высоте x4. Он не телепортируется
  // вслед за камерой: игрок знает, где его искать.
  function spawnCircle() {
    const radius = circleRadius();
    const x = world.mapW / 2;
    const y = Jumper.bonuses.topHeight();
    fx.ability.circle = { x, y, radius };
    return true;
  }

  // Обновляет круг: он появляется, когда его нет, и возвращается после
  // использования. Место у круга постоянное: центр карты и высота x4.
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
    if (a.circle) return;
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
    a.aim.startX = 0;
    a.aim.startY = 0;
    a.trajectory.length = 0;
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
    // Камера снайпера встаёт на текущее место квадрата: переход без рывка.
    world.aimZoom = 1;
    world.aimFocusX = ball.x;
    world.aimFocusY = ball.y;
    world.aimFocusScreenX = (ball.x - world.cameraX) * world.viewScale;
    world.aimFocusScreenY = (ball.y + world.cameraY) * world.viewScale;
    ui.activePointerId = null;
    ui.activeTapX = 0;
  }

  // Обычный режим: шарик снова круглый и падает.
  function deactivate() {
    const a = fx.ability;
    a.active = false;
    a.aiming = false;
    a.projectile = null;
    a.trajectory.length = 0;
    // Круг вернётся через несколько секунд после конца режима.
    a.circleTimer = ABILITY_CIRCLE_RESPAWN_MS;
    a.holdMs = 0;
    ball.airborne = true;
    ball.vx = 0;
    // Небольшой подскок вверх: шарик не просто падает с высоты, а
    // коротко подпрыгивает на месте.
    ball.vy = -ABILITY_EXIT_HOP_SPEED;
    ball.jumpsLeft = MAX_JUMPS;
    ball.falling = false;
    ball.touchedGround = false;
    ball.power = POWER_MIN;
    // Камера возвращается к обычному виду: дальше шарик падает сам.
    if (Jumper.player) Jumper.player.resetAbilityCamera();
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

  // Начало замаха: палец опустился, дальше его тянут.
  function handlePointerDown(x, y) {
    if (!fx.ability.active) return;
    fx.ability.aiming = true;
    // Камера встаёт на квадрат: он должен быть под пальцем.
    if (Jumper.player) Jumper.player.beginAim();
    // Точка, от которой считается замах: сдвиг пальца задаёт и
    // направление, и силу выстрела.
    fx.ability.aim.startX = x;
    fx.ability.aim.startY = y;
    updateAim(x, y);
  }

  // Замах: сдвиг пальца от точки касания задаёт направление выстрела
  // (как в Angry Birds: тянешь назад — летит вперёд), длина — силу.
  //
  // Сдвиг считается в экранных координатах: во время замаха камера
  // едет, показывая дугу, и мировая точка пальца от этого меняется.
  // Экранный сдвиг от такого не зависит, поэтому прицел не «прыгает».
  function updateAim(x, y) {
    const a = fx.ability;
    // Мировые пиксели: экран делится на масштаб кадра.
    const dx = (a.aim.startX - x) / world.viewScale;
    const dy = (a.aim.startY - y) / world.viewScale;
    const len = Math.sqrt(dx * dx + dy * dy);
    if (len < 1) {
      a.aim.dx = 0;
      a.aim.dy = 0;
      a.aim.power = 0;
      a.trajectory.length = 0;
      return;
    }
    a.aim.dx = dx / len;
    a.aim.dy = dy / len;
    a.aim.power = Math.min(1, len / ABILITY_DRAG_MAX_PX);
    computeTrajectory();
  }

  // Отскок от краёв карты: снаряд не улетает за них, а отскакивает.
  // Отскок идёт от края с учётом радиуса снаряда: он остаётся целиком
  // внутри карты. Возвращает true, если был отскок.
  function bounceEdges(s, radius) {
    if (s.x < radius) {
      s.x = radius;
      s.vx = Math.abs(s.vx) * ABILITY_BOUNCE_RESTITUTION;
      return true;
    }
    if (s.x > world.mapW - radius) {
      s.x = world.mapW - radius;
      s.vx = -Math.abs(s.vx) * ABILITY_BOUNCE_RESTITUTION;
      return true;
    }
    return false;
  }

  // Дуга полёта снаряда при текущем замахе: игрок видит, куда упадёт
  // выстрел. Расчёт идёт тем же шагом, что и физика снаряда, поэтому
  // дуга совпадает с реальным полётом.
  function computeTrajectory() {
    const a = fx.ability;
    const points = a.trajectory;
    points.length = 0;
    if (!a.active || a.aim.power <= 0) return;

    const speed = ABILITY_SHOT_SPEED_MIN
      + a.aim.power * (ABILITY_SHOT_SPEED_MAX - ABILITY_SHOT_SPEED_MIN);
    const radius = ball.radius * ABILITY_PROJECTILE_RADIUS_RATIO;
    // Полёт считается так же, как настоящий: те же отскоки от краёв карты,
    // поэтому дуга совпадает с полётом снаряда.
    const s = {
      x: ball.x,
      y: ball.y,
      vx: a.aim.dx * speed,
      vy: a.aim.dy * speed,
    };
    let sinceDot = ABILITY_AIM_DOT_STEP;

    for (let i = 0; i < ABILITY_TRAJECTORY_MAX_STEPS; i++) {
      const prevX = s.x;
      const prevY = s.y;
      s.vy += GRAVITY;
      if (s.vy > MAX_FALL_SPEED) s.vy = MAX_FALL_SPEED;
      s.x += s.vx;
      s.y += s.vy;
      bounceEdges(s, radius);

      // Точки ставятся по расстоянию, а не по шагам: так дуга выглядит
      // одинаково на любом устройстве.
      sinceDot += Math.sqrt(s.vx * s.vx + s.vy * s.vy);
      if (sinceDot >= ABILITY_AIM_DOT_STEP) {
        sinceDot = 0;
        points.push(s.x, s.y);
      }

      // Снаряд попал в блок: дуга обрывается на точке удара.
      const hit = findBlockHit(prevX, prevY, s.x, s.y, radius);
      if (hit) {
        points.push(hit.x + hit.width / 2, hit.y);
        break;
      }

      // Снаряд провалился под стену.
      if (s.y > world.groundY) break;
    }
  }

  // Границы дуги полёта: по ним камера понимает, что показать игроку.
  // Если дуга не помещается в кадр, камера показывает её конец — место
  // удара снаряда.
  function trajectoryBounds() {
    const pts = fx.ability.trajectory;
    if (pts.length < 4) return null;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < pts.length; i += 2) {
      const x = pts[i];
      const y = pts[i + 1];
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    return { minX, maxX, minY, maxY };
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
    // Отскок от краёв карты: снаряд отскакивает, а не улетает за них.
    bounceEdges(p, p.radius);

    // Снаряд провисел слишком долго.
    if (ui.nowMs - p.born > ABILITY_PROJECTILE_LIFE_MS) {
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

  // Индекс блоков по колонкам: попадание снаряда ищется только рядом с
  // отрезком полёта, а не по всей карте. На широком уровне блоков тысячи,
  // и полный перебор в каждом шаге тормозил бы игру.
  let colIndex = null;
  let colIndexVersion = -1;
  let colIndexCount = -1;

  function columnIndex() {
    // Кэш живёт, пока не изменились блоки или их раскладка по колонкам.
    if (colIndex &&
        colIndexVersion === level.blocksVersion &&
        colIndexCount === level.blocks.length) {
      return colIndex;
    }
    const cell = Jumper.utils.cellSize();
    const map = new Map();
    for (const b of level.blocks) {
      const c = Math.round(b.x / cell);
      let list = map.get(c);
      if (!list) {
        list = [];
        map.set(c, list);
      }
      list.push(b);
    }
    colIndex = map;
    colIndexVersion = level.blocksVersion;
    colIndexCount = level.blocks.length;
    return map;
  }

  // Ищет блок, в который попал снаряд. Проверяется весь отрезок
  // движения: снаряд быстрый, за один шаг он может пройти сквозь блок.
  function findBlockHit(x1, y1, x2, y2, radius) {
    const cell = Jumper.utils.cellSize();
    const map = columnIndex();
    // Колонки, которые задел отрезок полёта, с запасом в одну клетку
    // в каждую сторону: блок шире клетки смещается.
    const c0 = Math.floor(Math.min(x1, x2) / cell) - 1;
    const c1 = Math.floor(Math.max(x1, x2) / cell) + 1;
    for (let c = c0; c <= c1; c++) {
      const list = map.get(c);
      if (!list) continue;
      for (const b of list) {
        const cx = b.x + b.width / 2;
        const cy = b.y + b.height / 2;
        // Половина диагонали блока: снаряд считается зацепившим блок,
        // если расстояние до его центра меньше этой величины.
        const reach = (b.width + b.height) / 4 + radius;
        if (pointSegmentDistance(cx, cy, x1, y1, x2, y2) <= reach) return b;
      }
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

  // Предельный размах выстрела из квадрата: камера отъезжает так, чтобы
  // в кадр влезло всё, что может вылететь из квадрата.
  //
  // Размах считается от высоты квадрата, поэтому масштаб кадра один на
  // весь выстрел: во время замаха мир не ползёт под пальцем, а прицел
  // одинаково работает, где бы квадрат ни стоял.
  function aimBounds() {
    // Снаряд не поднимается выше, чем позволяет его скорость.
    const rise = (ABILITY_SHOT_SPEED_MAX * ABILITY_SHOT_SPEED_MAX) / (2 * GRAVITY);
    return {
      minX: ball.x,
      maxX: ball.x,
      minY: ball.y - rise,
      maxY: world.groundTopY,
    };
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
    trajectoryBounds,
    aimBounds,
  };
})();
