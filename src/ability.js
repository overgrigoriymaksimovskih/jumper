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
    ABILITY_AIM_DOT_STEP,
    ABILITY_SHOT_SPEED_MIN,
    ABILITY_SHOT_SPEED_MAX,
    ABILITY_TRAJECTORY_MAX_STEPS,
    ABILITY_EXIT_HOP_SPEED,
    ABILITY_PROJECTILE_LIFE_MS,
    ABILITY_BOUNCE_RESTITUTION,
    ABILITY_BALL_TRAIL_LENGTH,
    ABILITY_BALL_TRAIL_DURATION,
    ABILITY_LIGHTNING_MS,
    ABILITY_LIGHTNING_SEGMENTS,
    ABILITY_LIGHTNING_JITTER,
    ABILITY_LIGHTNING_DEPTH,
    ABILITY_LIGHTNING_BLOCK_RADIUS,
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
    // Пока бьёт молния, целиться нельзя.
    if (fx.ability.lightning) return;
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
    // замах уже даёт почти полную мощность.
    const t = Math.min(1, len / ABILITY_DRAG_MAX_PX);
    a.aim.drag = len;
    a.aim.power = Math.min(1, ABILITY_POWER_GAIN * Math.pow(t, ABILITY_POWER_CURVE));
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

  function handlePointerMove(x, y) {
    if (!fx.ability.active || !fx.ability.aiming) return;
    updateAim(x, y);
  }

  // Выстрел: палец отпущен.
  function handlePointerUp() {
    const a = fx.ability;
    if (!a.active || !a.aiming) return;
    a.aiming = false;
    // Пока бьёт молния, стрелять нельзя.
    if (a.lightning) return;
    if (a.shotsLeft <= 0) return;
    // Слишком короткий замах выстрелом не считается.
    if (a.aim.power < ABILITY_DRAG_MIN_RATIO) return;
    fire();
  }

  // Выпускает шар: он летит в направлении замаха, оставляет тонкий хвост
  // и останавливается там, где встретил блок.
  function fire() {
    const a = fx.ability;
    const speed = ABILITY_SHOT_SPEED_MIN
      + a.aim.power * (ABILITY_SHOT_SPEED_MAX - ABILITY_SHOT_SPEED_MIN);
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

  // Шар остановился: если он падал сверху — ложится на верх блока,
  // иначе прилипает к стене с той стороны, откуда прилетел.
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

  // Полёт шаров: они летят по дуге, оставляют тонкий хвост и останавливаются
  // там, где встретили блок. Взрыва нет: шар просто ложится на место.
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

      // Столкновение с блоком: шар останавливается и лежит на месте.
      const hit = findBlockHit(prevX, prevY, b.x, b.y, b.radius);
      if (hit) {
        landOnBlock(b, hit);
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
  // Зигзаг уходит вниз: разряд не скользит по поверхности стены, а
  // вгрызается в неё — иначе шары, лежащие на одной высоте, дали бы
  // разряд, который ничего не ломает.
  function makeBolt(x1, y1, x2, y2) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const pts = [];
    for (let i = 0; i <= ABILITY_LIGHTNING_SEGMENTS; i++) {
      const t = i / ABILITY_LIGHTNING_SEGMENTS;
      // Концы разряда идут точно по шарам, середина дёргается.
      const edge = Math.sin(Math.PI * t);
      // Точки попеременно лежат на прямой и глубже в стене.
      const bite = (i % 2 === 1 ? 1 : 0.3) * ABILITY_LIGHTNING_DEPTH * edge;
      const jx = (Math.random() * 2 - 1) * ABILITY_LIGHTNING_JITTER * edge;
      const jy = (Math.random() * 2 - 1) * ABILITY_LIGHTNING_JITTER * edge;
      const y = Math.min(world.groundY, y1 + dy * t + jy + bite);
      pts.push(x1 + dx * t + jx, y);
    }
    return pts;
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
        bestAlong = passed + Math.sqrt(len2) * t;
      }
      passed += segLen[i];
    }
    return { dist: best, along: bestAlong };
  }

  // Молния бьёт между шарами: она соединяет те, что остались лежать, и
  // выбивает блоки на своём пути.
  function startLightning() {
    const a = fx.ability;
    const resting = a.balls.filter((b) => b.alive && b.resting);
    // Разряд идёт слева направо: так видно, что он соединяет шары.
    resting.sort((p, q) => p.x - q.x);

    if (resting.length === 0) {
      // Все шары улетели: бить нечем, сразу обычный режим.
      deactivate();
      return;
    }

    // Путь разряда: от первого шара к последнему через промежуточные.
    const path = [];
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < resting.length; i++) {
      const from = resting[i];
      const to = i + 1 < resting.length ? resting[i + 1] : null;
      // Один шар остался: разряд уходит от него вниз, к земле.
      const endX = to ? to.x : from.x;
      const endY = to ? to.y : world.groundY;
      const segment = makeBolt(from.x, from.y, endX, endY);
      // Точка стыка двух разрядов — это уже начало следующего: её не
      // повторяем, иначе в пути появится лишний ноль.
      const start = i === 0 ? 0 : 2;
      for (let k = start; k + 1 < segment.length; k += 2) {
        path.push(segment[k], segment[k + 1]);
        if (segment[k] < minX) minX = segment[k];
        if (segment[k] > maxX) maxX = segment[k];
        if (segment[k + 1] < minY) minY = segment[k + 1];
        if (segment[k + 1] > maxY) maxY = segment[k + 1];
      }
    }

    const { segLen, total } = pathMetrics(path);

    // Блоки под разряд: они ломаются по мере того, как молния доходит
    // до них.
    const pending = [];
    for (const b of level.blocks) {
      const m = pointOnPath(b.x + b.width / 2, b.y + b.height / 2, path, segLen);
      if (m.dist <= ABILITY_LIGHTNING_BLOCK_RADIUS + b.width / 2) {
        pending.push({ block: b, along: m.along });
      }
    }
    pending.sort((p, q) => p.along - q.along);

    a.lightning = {
      path,
      segLen,
      total,
      pending,
      elapsed: 0,
      head: 0,
      centerX: (minX + maxX) / 2,
      centerY: (minY + maxY) / 2,
    };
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

    // Анимация кончилась: возвращаем обычный режим.
    if (L.elapsed >= ABILITY_LIGHTNING_MS) {
      a.lightning = null;
      deactivate();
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
    // Молния идёт: игрок просто ждёт, пока всё доиграет.
    if (a.lightning) {
      updateLightning(dt);
      return;
    }
    updateBalls();
    // Все три шара выстрелены и остановились: между ними проскакивает
    // молния, и после неё режим заканчивается.
    if (a.shotsLeft <= 0 && a.balls.length >= ABILITY_SHOTS && allBallsSettled()) {
      startLightning();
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
