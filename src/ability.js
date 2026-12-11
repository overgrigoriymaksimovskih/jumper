window.Jumper = window.Jumper || {};

(() => {
  const {
    ABILITY_CIRCLE_RADIUS_CELLS,
    ABILITY_CIRCLE_RESPAWN_MS,
    ABILITY_SHOTS,
    ABILITY_PROJECTILE_RADIUS_RATIO,
    ABILITY_DRAG_MAX_PX,
    ABILITY_DRAG_MIN_RATIO,
    ABILITY_POWER_CURVE,
    ABILITY_POWER_GAIN,
    abilityShotSpeed,
    ABILITY_AIM_DOT_STEP,
    ABILITY_TRAJECTORY_MAX_STEPS,
    ABILITY_EXIT_HOP_SPEED,
    ABILITY_PROJECTILE_LIFE_MS,
    ABILITY_BOUNCE_RESTITUTION,
    ABILITY_BALL_TRAIL_LENGTH,
    ABILITY_BALL_TRAIL_DURATION,
    ABILITY_BALL_BOUNCE_COUNT,
    ABILITY_BALL_BOUNCE_RESTITUTION,
    ABILITY_BALL_BOUNCE_MIN_SPEED,
    ABILITY_BALL_IGNORE_MS,
    ABILITY_BALL_SETTLE_HOLD_MS,
    ABILITY_LIGHTNING_MS,
    ABILITY_LIGHTNING_ZIG_MIN,
    ABILITY_LIGHTNING_ZIG_MAX,
    ABILITY_LIGHTNING_ZIG_STEP,
    ABILITY_LIGHTNING_ZIG_AMP,
    ABILITY_LIGHTNING_ZIG_GAIN,
    ABILITY_LIGHTNING_ZIG_AMP_MAX,
    ABILITY_LIGHTNING_ZIG_AMP_MIN,
    ABILITY_LIGHTNING_BLOCK_RADIUS,
    ABILITY_LIGHTNING_MAX_BLOCKS,
    ABILITY_FIT_MARGIN_PX,
    ABILITY_MIN_ZOOM,
    ABILITY_ZOOM_HOLD_MS,
    ABILITY_RETURN_MS,
    ABILITY_CAMERA_TOP_RATIO,
    GRAVITY,
    MAX_FALL_SPEED,
    MAX_JUMPS,
    POWER_MIN,
  } = Jumper.config;
  const { world, level, fx, ui, ball } = Jumper.state;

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
    a.aim.drag = 0;
    a.aim.startX = 0;
    a.aim.startY = 0;
    a.trajectory.length = 0;
    a.balls.length = 0;
    a.lightning = null;
    a.phase = 'aim';
    a.holdMs = 0;
    a.holdX = 0;
    a.holdY = 0;
    a.returnMs = 0;
    a.zoomMs = 0;
    a.fit = null;
    a.circle = null;
    a.circleTimer = ABILITY_CIRCLE_RESPAWN_MS;

    ball.x = circle.x;
    ball.y = circle.y;
    ball.vx = 0;
    ball.vy = 0;
    ball.airborne = false;
    ball.power = 0;
    ball.falling = false;
    // Камера сразу ставит квадрат на место: по центру экрана и на трети
    // высоты сверху. Целиться можно сразу — не надо ждать, пока камера
    // доедет до квадрата.
    world.aimZoom = 1;
    world.aimFocusX = ball.x;
    world.aimFocusY = ball.y;
    world.aimFocusScreenX = world.screenW / 2;
    world.aimFocusScreenY = world.screenH * ABILITY_CAMERA_TOP_RATIO;
    if (Jumper.player) Jumper.player.applyAimCamera();
    ui.activePointerId = null;
    ui.activeTapX = 0;
  }

  // Обычный режим: шарик снова круглый и падает.
  function deactivate() {
    const a = fx.ability;
    a.active = false;
    a.aiming = false;
    a.trajectory.length = 0;
    a.balls.length = 0;
    a.lightning = null;
    a.phase = 'aim';
    a.holdMs = 0;
    a.returnMs = 0;
    a.zoomMs = 0;
    a.fit = null;
    // Круг вернётся через несколько секунд после конца режима.
    a.circleTimer = ABILITY_CIRCLE_RESPAWN_MS;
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
    // Фокус при этом ставится точно на квадрат, иначе на смене мода
    // камера дёрнулась бы на остаток пути.
    world.aimFocusX = ball.x;
    world.aimFocusY = ball.y;
    world.aimFocusScreenX = world.screenW / 2;
    world.aimFocusScreenY = world.screenH * ABILITY_CAMERA_TOP_RATIO;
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
    // Пока бьёт молния или камера возвращается к квадрату, целиться
    // нельзя.
    if (fx.ability.lightning) return;
    if (fx.ability.phase !== 'aim') return;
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
      a.aim.drag = 0;
      a.trajectory.length = 0;
      return;
    }
    a.aim.dx = dx / len;
    a.aim.dy = dy / len;
    // Сила растёт быстрее замаха: показатель меньше единицы, поэтому
    // половина замаха даёт больше половины силы, а полный замах — полную.
    // Множитель ABILITY_POWER_GAIN добавляет тройной рост: небольшой
    // замах уже даёт заметную часть мощности.
    //
    // Сверху сила не ограничена: чем дальше оттянут палец, тем сильнее
    // выстрел. Раньше сила насыщалась на четверти замаха, и сильный замах
    // выглядел ровно так же, как средний — прицел почти не менялся.
    const t = Math.min(1, len / ABILITY_DRAG_MAX_PX);
    a.aim.drag = len;
    a.aim.power = ABILITY_POWER_GAIN * Math.pow(t, ABILITY_POWER_CURVE);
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

  // Пересекает ли отрезок прямоугольник: метод Liang-Barsky. Возвращает
  // момент входа в прямоугольник (t — доля отрезка) или null.
  function segmentHitsRect(x1, y1, x2, y2, left, top, right, bottom) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const p = [-dx, dx, -dy, dy];
    const q = [x1 - left, right - x1, y1 - top, bottom - y1];
    let t0 = 0;
    let t1 = 1;
    for (let i = 0; i < 4; i++) {
      if (p[i] === 0) {
        // Отрезок параллелен стороне: если он вне прямоугольника, то
        // пересечения нет.
        if (q[i] < 0) return null;
      } else {
        const t = q[i] / p[i];
        if (p[i] < 0) {
          if (t > t1) return null;
          if (t > t0) t0 = t;
        } else {
          if (t < t0) return null;
          if (t < t1) t1 = t;
        }
      }
    }
    return { t: t0 };
  }

  // Остров, в который влетел шар. Острова неразрушаемые, но шар от них
  // отскакивает и может лечь на их вершину — иначе шар проскакивал бы
  // сквозь остров, как сквозь пустое место.
  //
  // Прямоугольник острова расширен на радиус шара: касание считается
  // попаданием.
  function findIslandHit(x1, y1, x2, y2, radius) {
    for (const isl of level.islands) {
      const hit = segmentHitsRect(
        x1, y1, x2, y2,
        isl.x - radius,
        isl.y - radius,
        isl.x + isl.width + radius,
        isl.y + isl.height + radius
      );
      if (!hit) continue;
      // Точка входа: край острова на пути шара.
      return {
        island: isl,
        x: x1 + (x2 - x1) * hit.t,
        y: y1 + (y2 - y1) * hit.t,
      };
    }
    return null;
  }

  // Дуга полёта снаряда при текущем замахе: игрок видит, куда упадёт
  // выстрел. Расчёт идёт тем же шагом, что и физика снаряда, поэтому
  // дуга совпадает с реальным полётом.
  function computeTrajectory() {
    const a = fx.ability;
    const points = a.trajectory;
    points.length = 0;
    if (!a.active || a.aim.power <= 0) return;

    const speed = abilityShotSpeed(a.aim.power);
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

      // Снаряд попал в остров: остров неразрушаемый, но шар от него
      // отскакивает, поэтому дуга обрывается на его краю.
      const island = findIslandHit(prevX, prevY, s.x, s.y, radius);
      if (island) {
        points.push(island.x, island.y);
        break;
      }

      // Снаряд провалился под стену.
      if (s.y > world.groundY) break;
    }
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
    // Пока бьёт молния или камера возвращается к квадрату, стрелять
    // нельзя.
    if (a.lightning) return;
    if (a.phase !== 'aim') return;
    if (a.shotsLeft <= 0) return;
    // Слишком короткий замах выстрелом не считается: сравнивается длина
    // замаха, а не сила: сила теперь растёт с замахом нелинейно.
    if (a.aim.drag < ABILITY_DRAG_MIN_RATIO * ABILITY_DRAG_MAX_PX) return;
    fire();
  }

  // Выпускает шар: он летит в направлении замаха, оставляет тонкий хвост
  // и останавливается там, где встретил блок.
  function fire() {
    const a = fx.ability;
    const speed = abilityShotSpeed(a.aim.power);
    a.shotsLeft -= 1;
    a.balls.push({
      x: ball.x,
      y: ball.y,
      vx: a.aim.dx * speed,
      vy: a.aim.dy * speed,
      radius: ball.radius * ABILITY_PROJECTILE_RADIUS_RATIO,
      // Шар жив, пока не остановился и не улетел за карту.
      alive: true,
      // Остановился ли шар: лежащий шар остаётся на месте.
      resting: false,
      // Сколько отскоков от блоков у шара осталось.
      bouncesLeft: ABILITY_BALL_BOUNCE_COUNT,
      // Блок, о который шар только что ударился: следующим касанием он
      // не считается, иначе отскок превращается в дрожание на месте.
      ignore: null,
      ignoreUntil: 0,
      born: ui.nowMs,
      // Тонкий хвост шара.
      trail: [],
    });
  }

  // Хвост шара: тонкий, как у основного шарика, но втрое тоньше.
  // Точки хвоста тают со временем, поэтому у остановившегося шара хвост
  // постепенно исчезает, а сам шар остаётся лежать.
  function updateBallTrail(b, moving) {
    const pts = b.trail;
    if (moving) {
      const last = pts.length > 0 ? pts[pts.length - 1] : null;
      if (!last || Math.abs(b.x - last.x) > 3 || Math.abs(b.y - last.y) > 3) {
        pts.push({ x: b.x, y: b.y, born: ui.nowMs });
        if (pts.length > ABILITY_BALL_TRAIL_LENGTH) pts.shift();
      }
    }
    while (pts.length > 0 && ui.nowMs - pts[0].born > ABILITY_BALL_TRAIL_DURATION) {
      pts.shift();
    }
  }

  // Шар остановился окончательно: ложится на место и больше не
  // двигается. Если он падал сверху — ложится на верх блока, иначе
  // прилипает к стене с той стороны, откуда прилетел.
  function landOnBlock(b, block) {
    const cx = block.x + block.width / 2;
    const overlaps = b.x + b.radius > block.x && b.x - b.radius < block.x + block.width;
    if (b.vy >= 0 && overlaps) {
      // Падал сверху: ложится на верх блока.
      b.y = block.y - b.radius;
      const left = block.x + b.radius;
      const right = block.x + block.width - b.radius;
      b.x = Math.max(left, Math.min(right, b.x));
    } else if (b.x < cx) {
      b.x = block.x - b.radius;
    } else {
      b.x = block.x + block.width + b.radius;
    }
    b.vx = 0;
    b.vy = 0;
    b.resting = true;
  }

  // Шар ударился о блок и ещё может отскочить: он не замирает, а
  // отскакивает и летит дальше.
  //
  // Удар сверху — шар подпрыгивает и гасит горизонтальную скорость;
  // удар снизу — шар отскакивает вниз; удар сбоку — шар отлетает от
  // стены вбок. Скорость после отскока не меньше минимальной, иначе
  // отскок не видно.
  function bounceOffBlock(b, block, prevY) {
    if (b.bouncesLeft <= 0) return false;
    // Откуда пришёл удар: за шаг шар сдвинулся на moveY, и его кромки
    // до шага сравниваются с краями блока с допуском на этот сдвиг.
    // Так быстрый шар, который нырнул в блок на полкадра, всё равно
    // считается упавшим сверху.
    const moveY = b.y - prevY;
    const bottomBefore = prevY + b.radius;
    const topBefore = prevY - b.radius;
    const blockBottom = block.y + block.height;
    const fromAbove = b.vy > 0 && bottomBefore <= block.y + moveY + 1;
    const fromBelow = b.vy < 0 && topBefore >= blockBottom - moveY - 1;
    b.bouncesLeft -= 1;
    // Тот же блок следующим касанием не считается: иначе шар цепляет
    // его снова и отскок превращается в дрожание на месте.
    b.ignore = block;
    b.ignoreUntil = ui.nowMs + ABILITY_BALL_IGNORE_MS;
    if (fromAbove) {
      b.y = block.y - b.radius;
      b.vy = -Math.max(
        Math.abs(b.vy) * ABILITY_BALL_BOUNCE_RESTITUTION,
        ABILITY_BALL_BOUNCE_MIN_SPEED
      );
      b.vx *= ABILITY_BALL_BOUNCE_RESTITUTION;
    } else if (fromBelow) {
      b.y = blockBottom + b.radius;
      b.vy = Math.max(
        Math.abs(b.vy) * ABILITY_BALL_BOUNCE_RESTITUTION,
        ABILITY_BALL_BOUNCE_MIN_SPEED
      );
    } else {
      // Удар сбоку: шар отлетает от стены вбок.
      const kick = Math.max(
        Math.abs(b.vx) * ABILITY_BALL_BOUNCE_RESTITUTION,
        ABILITY_BALL_BOUNCE_MIN_SPEED
      );
      if (b.x < block.x + block.width / 2) {
        b.x = block.x - b.radius;
        b.vx = -kick;
      } else {
        b.x = block.x + block.width + b.radius;
        b.vx = kick;
      }
    }
    return true;
  }

  // Шар остановился: камера ждёт на этом месте, чтобы игрок увидел,
  // куда шар упал.
  function noteSettled(b) {
    const a = fx.ability;
    a.holdMs = ABILITY_BALL_SETTLE_HOLD_MS;
    a.holdX = b.x;
    a.holdY = b.y;
  }

  // Полёт шаров: они летят по дуге, оставляют тонкий хвост, отскакивают
  // от блоков и в конце ложатся на место. Взрыва нет.
  function updateBalls() {
    const a = fx.ability;
    for (const b of a.balls) {
      if (!b.alive) continue;
      if (b.resting) {
        // Лежащий шар не двигается, но его хвост ещё тает.
        updateBallTrail(b, false);
        continue;
      }

      const prevX = b.x;
      const prevY = b.y;
      b.vy += GRAVITY;
      if (b.vy > MAX_FALL_SPEED) b.vy = MAX_FALL_SPEED;
      b.x += b.vx;
      b.y += b.vy;
      // Отскок от краёв карты: шар отскакивает, а не улетает за них.
      bounceEdges(b, b.radius);
      updateBallTrail(b, true);

      // Столкновение с блоком: шар отскакивает, а если отскоки кончились
      // — ложится на место.
      const ignore = ui.nowMs < b.ignoreUntil ? b.ignore : null;
      const hit = findBlockHit(prevX, prevY, b.x, b.y, b.radius, ignore);
      if (hit) {
        if (!bounceOffBlock(b, hit, prevY)) {
          landOnBlock(b, hit);
          noteSettled(b);
        }
        continue;
      }

      // Столкновение с островом: остров неразрушаемый, но шар от него
      // отскакивает, а не проскакивает насквозь.
      const island = findIslandHit(prevX, prevY, b.x, b.y, b.radius);
      if (island) {
        if (!bounceOffBlock(b, island.island, prevY)) {
          landOnBlock(b, island.island);
          noteSettled(b);
        }
        continue;
      }

      // Шар улетел вниз, за стену: он исчезает.
      if (b.y > world.groundY) {
        b.alive = false;
        continue;
      }

      // Шар провисел слишком долго: исчезает.
      if (ui.nowMs - b.born > ABILITY_PROJECTILE_LIFE_MS) {
        b.alive = false;
      }
    }
  }

  // Все шары остановились или исчезли: можно бить молнией.
  function allBallsSettled() {
    for (const b of fx.ability.balls) {
      if (b.alive && !b.resting) return false;
    }
    return true;
  }

  // Шар, за которым сейчас едет камера: последний из летящих.
  function flyingBall() {
    const balls = fx.ability.balls;
    for (let i = balls.length - 1; i >= 0; i--) {
      const b = balls[i];
      if (b.alive && !b.resting) return b;
    }
    return null;
  }

  // Строит зигзаг разряда между двумя точками.
  //
  // Зигзаг настоящий: разряд отходит от прямой то в одну сторону, то в
  // другую. Именно по зигзагу молния выжигает стену, поэтому число
  // зигзагов и их глубина — это и есть сила удара: чем больше разброс
  // шаров по высоте, тем длиннее зигзаг и тем больше он выбивает.
  //
  // Концы разряда идут точно по шарам, а сама ломаная уходит вбок от
  // прямой — перпендикулярно к пути.
  function makeBolt(x1, y1, x2, y2, pattern, amp) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.sqrt(dx * dx + dy * dy);
    // Перпендикуляр к пути: зигзаг уходит вбок, а не вдоль линии.
    const nx = len > 0 ? -dy / len : 0;
    const ny = len > 0 ? dx / len : 1;
    const pts = [x1, y1];
    for (const p of pattern) {
      // Зубец уходит вбок и затухает к концам разряда.
      const off = p.off * amp * Math.sin(Math.PI * p.t);
      // Зубец не уходит ниже дна мира: разряд всегда в пределах карты.
      const y = Math.min(world.groundY, y1 + dy * p.t + ny * off);
      pts.push(x1 + dx * p.t + nx * off, y);
    }
    pts.push(x2, y2);
    return pts;
  }

  // Рисунок зигзага: где стоят зубцы и насколько они глубокие.
  //
  // Рисунок случайный, иначе разряд выглядит расчёсанным гребнем. Он
  // готовится один раз и используется и для подбора глубины, и для
  // самого разряда — иначе удар и его разрез считались бы по разным
  // рисункам.
  function zigPattern(zigs) {
    const n = Math.max(1, Math.round(zigs));
    const pts = [];
    for (let i = 1; i < n; i++) {
      // Глубина зубца: у всех разная.
      const depth = 0.55 + Math.random() * 0.9;
      // Сторона зигзага чередуется.
      const side = i % 2 === 0 ? -1 : 1;
      // Место зубца: рядом с равномерной сеткой, но не по ней.
      const t = i / n + (Math.random() - 0.5) * 0.6 / n;
      pts.push({ t, off: side * depth });
    }
    return pts;
  }

  // Путь разряда целиком: от первого шара к последнему через
  // промежуточные. Разряд ограничен шарами: за последним шаром он не
  // идёт.
  //
  // Возвращает сам путь и для каждого его отрезка — базовую линию, от
  // которой этот отрезок уходит вбок.
  function boltPath(resting, patterns, amp) {
    const path = [];
    const segBase = [];
    for (let i = 0; i + 1 < resting.length; i++) {
      const from = resting[i];
      const to = resting[i + 1];
      const segment = makeBolt(from.x, from.y, to.x, to.y, patterns[i], amp);
      // Точка стыка двух разрядов — это уже начало следующего: её не
      // повторяем, иначе в пути появится лишний ноль.
      const start = i === 0 ? 0 : 2;
      let pushed = 0;
      for (let k = start; k + 1 < segment.length; k += 2) {
        path.push(segment[k], segment[k + 1]);
        pushed++;
      }
      // Отрезков у участка на один меньше, чем точек: первый отрезок
      // участка соединяет его начало с концом предыдущего участка.
      const segs = pushed - (i === 0 ? 1 : 0);
      for (let s = 0; s < segs; s++) segBase.push(i);
    }
    return { path, segBase };
  }

  // Базовые линии разряда: прямые отрезки между лежащими шарами. Зигзаг
  // уходит вбок от них, поэтому по базе можно заранее прикинуть, до
  // каких блоков разряд вообще дотянется.
  function boltBases(resting) {
    const bases = [];
    for (let i = 0; i + 1 < resting.length; i++) {
      bases.push(resting[i].x, resting[i].y, resting[i + 1].x, resting[i + 1].y);
    }
    return bases;
  }

  // Отрезки пути, сгруппированные по базовой линии.
  function segmentsByBase(segBase, baseCount) {
    const groups = [];
    for (let i = 0; i < baseCount; i++) groups.push([]);
    for (let s = 0; s < segBase.length; s++) groups[segBase[s]].push(s);
    return groups;
  }

  // Рамки отрезков пути с запасом на ширину коридора.
  //
  // По рамкам видно, что блок далеко от отрезка: такой отрезок можно
  // не проверять по расстоянию. Рамки считаются для каждого отрезка
  // один раз за проход подбора глубины.
  function segmentBoxes(path) {
    const r = ABILITY_LIGHTNING_BLOCK_RADIUS;
    const boxes = [];
    for (let i = 0; i + 1 < path.length / 2; i++) {
      const x1 = path[i * 2];
      const y1 = path[i * 2 + 1];
      const x2 = path[(i + 1) * 2];
      const y2 = path[(i + 1) * 2 + 1];
      boxes.push([
        Math.min(x1, x2) - r, Math.min(y1, y2) - r,
        Math.max(x1, x2) + r, Math.max(y1, y2) + r,
      ]);
    }
    return boxes;
  }

  // Разброс шаров по высоте: насколько высоко лежит один шар относительно
  // другого. По нему считается длина и глубина зигзага разряда: чем больше
  // разброс, тем длиннее зигзаг и тем больше молния выжигает.
  function heightSpread(resting) {
    let minY = Infinity;
    let maxY = -Infinity;
    for (const b of resting) {
      minY = Math.min(minY, b.y);
      maxY = Math.max(maxY, b.y);
    }
    return Math.max(0, maxY - minY);
  }

  // Длины отрезков разряда и общая длина пути.
  function pathMetrics(path) {
    const segLen = [];
    let total = 0;
    for (let i = 0; i < path.length / 2 - 1; i++) {
      const dx = path[(i + 1) * 2] - path[i * 2];
      const dy = path[(i + 1) * 2 + 1] - path[i * 2 + 1];
      const len = Math.sqrt(dx * dx + dy * dy);
      segLen.push(len);
      total += len;
    }
    return { segLen, total };
  }

  // Расстояние от точки до разряда и место точки вдоль разряда.
  function pointOnPath(px, py, path, segLen) {
    let best = Infinity;
    let bestAlong = 0;
    let passed = 0;
    for (let i = 0; i < segLen.length; i++) {
      const x1 = path[i * 2];
      const y1 = path[i * 2 + 1];
      const x2 = path[(i + 1) * 2];
      const y2 = path[(i + 1) * 2 + 1];
      const dx = x2 - x1;
      const dy = y2 - y1;
      const len2 = dx * dx + dy * dy;
      const len = Math.sqrt(len2);
      let t = 0;
      if (len2 > 0) {
        t = ((px - x1) * dx + (py - y1) * dy) / len2;
        t = Math.max(0, Math.min(1, t));
      }
      const cx = x1 + dx * t;
      const cy = y1 + dy * t;
      const d = Math.sqrt((px - cx) * (px - cx) + (py - cy) * (py - cy));
      if (d < best) {
        best = d;
        bestAlong = passed + len * t;
      }
      passed += segLen[i];
    }
    return { dist: best, along: bestAlong };
  }

  // Расстояние от точки до прямоугольника.
  function pointRectDistance(px, py, rx, ry, rw, rh) {
    const dx = Math.max(rx - px, 0, px - (rx + rw));
    const dy = Math.max(ry - py, 0, py - (ry + rh));
    return Math.sqrt(dx * dx + dy * dy);
  }

  // Расстояние от отрезка до прямоугольника: ноль, если они пересекаются.
  function segmentRectDistance(x1, y1, x2, y2, rx, ry, rw, rh) {
    // Нечисловые координаты: такого отрезка нет, он никого не задевает.
    if (!Number.isFinite(x1) || !Number.isFinite(y1)) return Infinity;
    if (!Number.isFinite(x2) || !Number.isFinite(y2)) return Infinity;
    // Отрезок заходит в прямоугольник — расстояние ноль.
    if (segmentHitsRect(x1, y1, x2, y2, rx, ry, rx + rw, ry + rh) !== null) return 0;
    let best = pointRectDistance(x1, y1, rx, ry, rw, rh);
    const d2 = pointRectDistance(x2, y2, rx, ry, rw, rh);
    if (d2 < best) best = d2;
    // Углы прямоугольника до отрезка.
    const c1 = pointSegmentDistance(rx, ry, x1, y1, x2, y2);
    if (c1 < best) best = c1;
    const c2 = pointSegmentDistance(rx + rw, ry, x1, y1, x2, y2);
    if (c2 < best) best = c2;
    const c3 = pointSegmentDistance(rx, ry + rh, x1, y1, x2, y2);
    if (c3 < best) best = c3;
    const c4 = pointSegmentDistance(rx + rw, ry + rh, x1, y1, x2, y2);
    if (c4 < best) best = c4;
    return best;
  }

  // Проходит ли разряд через блок.
  //
  // Расстояние считается до прямоугольника блока, а не до его середины:
  // иначе блок, который разряд задел углом, остался бы целым, хотя
  // молния явно прошла по нему.
  function stripHit(b, path, segs, boxes) {
    const r = ABILITY_LIGHTNING_BLOCK_RADIUS;
    const bx0 = b.x - r;
    const bx1 = b.x + b.width + r;
    const by0 = b.y - r;
    const by1 = b.y + b.height + r;
    for (const i of segs) {
      const box = boxes[i];
      if (!box) continue;
      // Отрезок далеко от блока: по рамкам видно сразу.
      if (box[0] > bx1 || box[2] < bx0 || box[1] > by1 || box[3] < by0) continue;
      const d = segmentRectDistance(
        path[i * 2], path[i * 2 + 1],
        path[(i + 1) * 2], path[(i + 1) * 2 + 1],
        b.x, b.y, b.width, b.height
      );
      if (d <= r) return true;
    }
    return false;
  }

  // Сколько блоков задевает разряд: блоки в коридоре вокруг пути.
  // Пересчёт обрывается, как только предел превышен: точный счёт не
  // нужен, нужен только ответ «больше или нет».
  function countStrike(cand, path, boxes, limit) {
    let n = 0;
    for (const c of cand) {
      if (!stripHit(c.block, path, c.segs, boxes)) continue;
      n++;
      if (n > limit) return n;
    }
    return n;
  }

  // Отбор блоков, до которых разряд может дотянуться.
  //
  // Зубец зигзага уходит вбок от базовой линии не дальше, чем на reach,
  // а базовая линия на всю пару шаров одна. Значит, блок, который от
  // базы дальше, разряд не заденет ни при какой глубине зигзага.
  //
  // Отбор считается один раз: при подборе глубины перебираются только
  // отобранные блоки и только их отрезки пути. Без этого длинный разряд
  // стоил бы десятки миллисекунд на каждый проход подбора.
  function pickCandidates(bases, groups, reach) {
    const cand = [];
    for (const b of level.blocks) {
      const segs = [];
      for (let i = 0; i < bases.length / 4; i++) {
        const d = segmentRectDistance(
          bases[i * 4], bases[i * 4 + 1], bases[i * 4 + 2], bases[i * 4 + 3],
          b.x, b.y, b.width, b.height
        );
        if (d > reach) continue;
        for (const s of groups[i]) segs.push(s);
      }
      cand.push({ block: b, segs });
    }
    return cand;
  }

  // Параметры разряда по разбросу шаров: сколько зигзагов и насколько
  // глубокие. Разброс меряется по общей высоте: max(y) − min(y).
  function lightningShape(resting) {
    const spread = heightSpread(resting);
    const zigs = Math.max(
      ABILITY_LIGHTNING_ZIG_MIN,
      Math.min(
        ABILITY_LIGHTNING_ZIG_MAX,
        ABILITY_LIGHTNING_ZIG_MIN + Math.round(spread / ABILITY_LIGHTNING_ZIG_STEP)
      )
    );
    const amp = Math.min(
      ABILITY_LIGHTNING_ZIG_AMP_MAX,
      ABILITY_LIGHTNING_ZIG_AMP + spread * ABILITY_LIGHTNING_ZIG_GAIN
    );
    return { spread, zigs, amp };
  }

  // Масштаб кадра, при котором все шары входят в кадр, и его центр.
  //
  // Кадр должен вместить сами шары, запас вокруг них и весь разряд с его
  // зигзагом. Масштаб меньше единицы — это отъезд камеры: мир на экране
  // становится мельче.
  function fitZoomFor(resting) {
    const shape = lightningShape(resting);
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const b of resting) {
      minX = Math.min(minX, b.x - b.radius);
      maxX = Math.max(maxX, b.x + b.radius);
      minY = Math.min(minY, b.y - b.radius);
      maxY = Math.max(maxY, b.y + b.radius);
    }
    // Зигзаг уходит вбок от разряда: нужен запас со всех сторон.
    minX -= shape.amp;
    maxX += shape.amp;
    minY -= shape.amp;
    maxY += shape.amp + ABILITY_LIGHTNING_BLOCK_RADIUS;
    const width = (maxX - minX) + ABILITY_FIT_MARGIN_PX * 2;
    const height = (maxY - minY) + ABILITY_FIT_MARGIN_PX * 2;
    const zoom = Math.min(1, world.canvasW / width, world.canvasH / height);
    return {
      zoom: Math.max(ABILITY_MIN_ZOOM, zoom),
      centerX: (minX + maxX) / 2,
      // Центр кадра — середина этого прямоугольника: выжженная разрядом
      // стена важнее, чем пустое небо над шарами.
      centerY: (minY + maxY) / 2,
    };
  }

  // Камера отъезжает под все шары: масштаб и центр, в котором видны
  // все шары. Считается один раз, перед паузой, — иначе разряд бьёт
  // в тот же кадр, в который камера только отъехала.
  function startZoom() {
    const a = fx.ability;
    const resting = a.balls.filter((b) => b.alive && b.resting);
    if (resting.length === 0) {
      // Все шары улетели: бить нечем, сразу обычный режим.
      deactivate();
      return;
    }
    a.fit = fitZoomFor(resting);
    a.phase = 'zoom';
    a.zoomMs = ABILITY_ZOOM_HOLD_MS;
  }

  // Подбор глубины зигзага под предел силы молнии.
  //
  // Молния не должна выбивать больше блоков, чем положено. Зигзаг — то,
  // чем можно пожертвовать: чем он мельче, тем меньше блоков он задевает.
  // Глубина подбирается бинарным поиском: глубокий зигзаг упирается в
  // предел, мелкий бьёт слабее.
  //
  // Число зигзагов при подборе не меняется: разряд остаётся зигзагом и
  // по-прежнему доходит до последнего шара.
  function fitAmp(resting, shape, patterns, cand) {
    const countAt = (amp) => {
      const { path } = boltPath(resting, patterns, amp);
      return countStrike(cand, path, segmentBoxes(path), ABILITY_LIGHTNING_MAX_BLOCKS);
    };
    if (countAt(shape.amp) <= ABILITY_LIGHTNING_MAX_BLOCKS) return shape.amp;
    let lo = ABILITY_LIGHTNING_ZIG_AMP_MIN;
    let hi = shape.amp;
    if (countAt(lo) > ABILITY_LIGHTNING_MAX_BLOCKS) return lo;
    // Шаг подбора: погрешность меньше половины пикселя, глазом её не
    // видно, а проходов подбора — вдвое меньше.
    for (let i = 0; i < 8; i++) {
      const mid = (lo + hi) / 2;
      if (countAt(mid) <= ABILITY_LIGHTNING_MAX_BLOCKS) lo = mid;
      else hi = mid;
    }
    return lo;
  }

  // Молния бьёт между шарами: она соединяет те, что остались лежать, и
  // выбивает блоки на своём пути.
  function startLightning() {
    const a = fx.ability;
    const resting = a.balls.filter((b) => b.alive && b.resting);
    // Разряд идёт слева направо: так видно, что он соединяет шары.
    resting.sort((p, q) => p.x - q.x);

    if (resting.length < 2) {
      // Один шар: соединять нечего, разряда нет.
      deactivate();
      return;
    }

    // Камера отъезжает так, чтобы все шары вошли в кадр.
    const fit = a.fit || fitZoomFor(resting);

    // Сила удара зависит от разброса шаров по высоте: чем выше одни
    // шары и чем ниже другие, тем длиннее и глубже зигзаг разряда.
    const shape = lightningShape(resting);

    // Рисунок зигзага на каждый участок пути: свой, чтобы разряды не
    // выглядели одинаковыми.
    const patterns = [];
    for (let i = 0; i + 1 < resting.length; i++) {
      patterns.push(zigPattern(shape.zigs));
    }

    // База разряда и отрезки пути по ней: по базе отбираются блоки, до
    // которых разряд дотянется.
    const bases = boltBases(resting);
    const { segBase } = boltPath(resting, patterns, shape.amp);
    const groups = segmentsByBase(segBase, bases.length / 4);

    // Дальний вылет разряда от базы: по нему отбираются блоки, до которых
    // разряд может дотянуться. Предел считается по самому широкому
    // зигзагу: глубже зигзаг не бывает, а блоки дальше базы разряд не
    // заденет ни при какой глубине.
    let maxOff = 0;
    for (const p of patterns) {
      for (const q of p) maxOff = Math.max(maxOff, Math.abs(q.off));
    }
    let reach = maxOff * ABILITY_LIGHTNING_ZIG_AMP_MAX + ABILITY_LIGHTNING_BLOCK_RADIUS;
    for (let i = 0; i + 1 < resting.length; i++) {
      const wide = makeBolt(
        resting[i].x, resting[i].y, resting[i + 1].x, resting[i + 1].y,
        patterns[i], ABILITY_LIGHTNING_ZIG_AMP_MAX
      );
      const ax = bases[i * 4];
      const ay = bases[i * 4 + 1];
      const bx = bases[i * 4 + 2];
      const by = bases[i * 4 + 3];
      for (let k = 0; k + 1 < wide.length; k += 2) {
        const d = pointSegmentDistance(wide[k], wide[k + 1], ax, ay, bx, by);
        if (d + ABILITY_LIGHTNING_BLOCK_RADIUS > reach) {
          reach = d + ABILITY_LIGHTNING_BLOCK_RADIUS;
        }
      }
    }

    // Блоки-кандидаты: к каждому — отрезки пути, которые могут его
    // задеть.
    const cand = pickCandidates(bases, groups, reach);

    // Сила молнии ограничена: слишком глубокий зигзаг подбирается
    // мельче. Число зигзагов при этом не меняется.
    const amp = fitAmp(resting, shape, patterns, cand);

    // Путь разряда: зигзаг от первого шара к последнему через
    // промежуточные. Разряд ограничен шарами: за последним шаром он не
    // идёт.
    const { path } = boltPath(resting, patterns, amp);
    const { segLen, total } = pathMetrics(path);

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < path.length; i += 2) {
      if (path[i] < minX) minX = path[i];
      if (path[i] > maxX) maxX = path[i];
      if (path[i + 1] < minY) minY = path[i + 1];
      if (path[i + 1] > maxY) maxY = path[i + 1];
    }

    // Ломаются только блоки, которых разряд касается, и узкий коридор
    // вокруг него. Никакого «лезвия»: молния выжигает след вдоль
    // разряда, а не вырубает стену под ним. Расстояние считается до
    // прямоугольника блока, поэтому блок, задетый углом разряда, тоже
    // ломается: молния явно прошла по нему.
    const candidates = [];
    const boxes = segmentBoxes(path);
    for (const c of cand) {
      if (!stripHit(c.block, path, c.segs, boxes)) continue;
      const b = c.block;
      const m = pointOnPath(b.x + b.width / 2, b.y + b.height / 2, path, segLen);
      candidates.push({ block: b, along: m.along });
    }

    // Ломаются по ходу разряда: сначала то, до чего молния дошла.
    candidates.sort((p, q) => p.along - q.along);
    a.lightning = {
      path,
      segLen,
      total,
      pending: candidates,
      elapsed: 0,
      head: 0,
      centerX: (minX + maxX) / 2,
      centerY: (minY + maxY) / 2,
      // Отъезд камеры: масштаб и центр, в котором видны все шары.
      zoom: fit.zoom,
      fitCenterX: fit.centerX,
      fitCenterY: fit.centerY,
    };
    a.phase = 'lightning';
  }

  // Анимация молнии: разряд проходит по своему пути и ломает блоки.
  function updateLightning(dt) {
    const a = fx.ability;
    const L = a.lightning;
    if (!L) return;
    L.elapsed += dt;
    const t = Math.min(1, L.elapsed / ABILITY_LIGHTNING_MS);
    L.head = L.total * t;

    // Блоки, до которых молния уже дошла, ломаются.
    const batch = [];
    while (L.pending.length > 0 && L.pending[0].along <= L.head) {
      batch.push(L.pending.shift().block);
    }
    if (batch.length > 0) {
      const doomed = new Set(batch);
      Jumper.utils.removeBlocks((b) => doomed.has(b), false, Infinity, null);
    }

    // Анимация кончилась: камера возвращается к квадрату, и только потом
    // режим заканчивается — смена мода не должна дёргать кадр.
    if (L.elapsed >= ABILITY_LIGHTNING_MS) {
      a.lightning = null;
      a.phase = 'return';
      a.returnMs = ABILITY_RETURN_MS;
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
  // ignore — блок, который не считается касанием: шар только что от
  // него отскочил, и тот же блок не должен считаться новым ударом.
  function findBlockHit(x1, y1, x2, y2, radius, ignore) {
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
        if (ignore && b === ignore) continue;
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

  // Обновляет всю абилку: круг, попадание в круг, полёт шаров и молнию.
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
    // Камера возвращается к квадрату после разряда: ждать, пока она
    // вернётся, не нужно — просто ждём конца отсчёта.
    if (a.phase === 'return') {
      a.returnMs -= dt;
      if (a.returnMs <= 0) deactivate();
      return;
    }
    // Камера отъехала под все шары: пауза перед разрядом. Игрок видит
    // кадр целиком и только потом видит, куда бьёт молния.
    if (a.phase === 'zoom') {
      a.zoomMs -= dt;
      if (a.zoomMs <= 0) startLightning();
      return;
    }
    // Молния идёт: игрок просто ждёт, пока всё доиграет.
    if (a.lightning) {
      updateLightning(dt);
      return;
    }
    updateBalls();
    // Камера ждёт на месте, пока шар окончательно остановился.
    if (a.holdMs > 0) {
      a.holdMs -= dt;
      if (a.holdMs < 0) a.holdMs = 0;
    }
    // Все три шара выстрелены и остановились: камера отъезжает под
    // них, потом проходит пауза, после неё между шарами проскакивает
    // молния, и после неё режим заканчивается.
    if (a.shotsLeft <= 0 &&
        a.balls.length >= ABILITY_SHOTS &&
        allBallsSettled() &&
        a.holdMs <= 0) {
      startZoom();
    }
  }

  Jumper.ability = {
    isEnabled,
    isActive,
    flyingBall,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    updateAbility,
    circleRadius,
  };
})();
