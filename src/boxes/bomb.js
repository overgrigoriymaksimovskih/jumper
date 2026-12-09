window.Jumper = window.Jumper || {};

(() => {
  const {
    BOMB_FUSE_MS,
    DAMAGE_INSTANT,
    BOMB_BLINK_MAX_MS,
    BOMB_BLINK_MIN_MS,
    BOMB_RING_COUNT,
    BOMB_RING_INTERVAL_MS,
    BOMB_RING_JITTER_MS,
    BOMB_RING_LIFE_MS,
    BOMB_RING_RADIUS_RATIO,
    BOMB_RING_SIZE_MIN,
    BOMB_RING_SIZE_MAX,
    BOMB_FRAGMENT_SPREAD_X_CELLS,
    BOMB_FRAGMENT_SPREAD_Y_CELLS,
    BOMB_BLAST_RADIUS_CELLS,
    BOMB_SHARD_COUNT,
    BOMB_SHARD_SPEED_MIN,
    BOMB_SHARD_SPEED_MAX,
    BOMB_SHARD_SPEED_BOOST_MIN,
    BOMB_SHARD_SPEED_BOOST_MAX,
    BOMB_SHARD_SPEED_RAMP_MS,
    BOMB_SHARD_CULL_MARGIN,
    BOMB_SHARD_SPREAD_ANGLE,
    BOMB_SHARD_ANGLE_JITTER,
    BOMB_SHARD_SCATTER_RADIUS_RATIO,
    BOMB_SHARD_DESTRUCTION_RADIUS,
    BOMB_SHARD_LIFE_MS,
    BOMB_SHARD_FADE_MS,
    BOMB_SHARD_SIZE,
    BOMB_FLASH_MS,
    BOMB_STUN_MS,
    COLOR_BOMB,
    COLOR_BOMB_RING,
    BOX_COLOR_FILL,
    BOX_COLOR_INNER,
    PARTICLE_TIME_SCALE,
    POWER_REF_HEIGHT,
    GROUND_EMPTY_ROWS,
    bombLevelStrength,
  } = Jumper.config;
  const { world, level, fx, ui, ball } = Jumper.state;
  const { ctx } = Jumper;

  Jumper.boxes = Jumper.boxes || {};

  // Множество разрушенных блоков за шаг: переиспользуется, чтобы не
  // создавать новое множество на каждом шаге осколков.
  const destroyedBlocks = new Set();

  // Быстрое затухание скорости кольца.
  function easeOut(t) {
    return 1 - (1 - t) * (1 - t);
  }

  // Радиус взрыва: круг задан в клетках мира, поэтому одинаков на любом
  // устройстве. Уровень ящика увеличивает радиус.
  function blastRadius(bomb) {
    const cells = bomb && bomb.blastRadiusCells
      ? bomb.blastRadiusCells
      : BOMB_BLAST_RADIUS_CELLS;
    return cells * Jumper.utils.cellSize();
  }

  // Осколки разлетаются дальше ширины карты, поэтому веер проходит через
  // всю ширину уровня. Размер окна на это не влияет.
  function shardScatterRadius() {
    return world.mapW * BOMB_SHARD_SCATTER_RADIUS_RATIO;
  }

  // Запускает фитиль бомбы на месте открытого ящика.
  // level — уровень прокачки ящика: на десятом уровне бомба на 40% сильнее
  // (шире воронка и больше колец), на первом — базовая.
  function startBomb(box, level) {
    if (box.armed) return;
    box.armed = true;
    const strength = bombLevelStrength(level);
    fx.bomb = {
      box,
      elapsed: 0,
      blinkPhase: 0,
      blinkOn: true,
      blastRadiusCells: BOMB_BLAST_RADIUS_CELLS * strength,
      ringCount: Math.max(1, Math.round(BOMB_RING_COUNT * strength)),
    };
  }

  // Взрыв: ящик разлетается на куски, каждый кусок даёт своё кольцо.
  function explode(bomb) {
    const box = bomb.box;
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    const radius = blastRadius(bomb);
    const cell = Jumper.utils.cellSize();
    const spreadX = BOMB_FRAGMENT_SPREAD_X_CELLS * cell;
    const spreadY = BOMB_FRAGMENT_SPREAD_Y_CELLS * cell;
    const ringCount = bomb.ringCount || BOMB_RING_COUNT;

    // Куски разлетаются по месту взрыва как отдельные кратеры: у каждого
    // своя случайная позиция и свой случайный размер.
    for (let i = 0; i < ringCount; i++) {
      // Точка разброса берётся равномерно внутри эллипса, поэтому куски
      // не липнут к краям и не выстраиваются в ровную линию.
      const offsetAngle = Math.random() * Math.PI * 2;
      const offsetDist = Math.sqrt(Math.random());
      const fxOffset = Math.cos(offsetAngle) * spreadX * offsetDist;
      const fyOffset = Math.sin(offsetAngle) * spreadY * offsetDist;
      const sizeFactor =
        BOMB_RING_SIZE_MIN + Math.random() * (BOMB_RING_SIZE_MAX - BOMB_RING_SIZE_MIN);

      fx.bombRings.push({
        x: cx + fxOffset,
        y: cy + fyOffset,
        radius: 0,
        maxRadius: radius * BOMB_RING_RADIUS_RATIO * sizeFactor,
        cleared: 0,
        delay: i * BOMB_RING_INTERVAL_MS + Math.random() * BOMB_RING_JITTER_MS,
        shardRingIndex: i,
        ringCount,
        age: 0,
        life: BOMB_RING_LIFE_MS,
        srcX: cx,
        srcY: cy,
        spawned: false,
      });
    }

    fx.bombFlash = BOMB_FLASH_MS;

    // Взрыв сбивает шарик с опоры: без этого он завис бы в воздухе.
    if (!ball.airborne) {
      const bdx = ball.x - cx;
      const bdy = ball.y - cy;
      if (bdx * bdx + bdy * bdy <= radius * radius) {
        ball.airborne = true;
        ball.touchedGround = false;
      }
    }

    // Взорванный ящик убирается с карты.
    const idx = level.boxes.indexOf(box);
    if (idx !== -1) level.boxes.splice(idx, 1);
    fx.bomb = null;
  }

  // Осколки-оглушалки: вылетают из ящика широким веером вверх и в стороны
  // с сильным стартовым разгоном, который плавно теряется к концу полёта.
  function spawnShards(ring) {
    ring.spawned = true;
    const scatterRadius = shardScatterRadius();
    const totalShardCount = (ring.ringCount || BOMB_RING_COUNT) * BOMB_SHARD_COUNT;
    for (let i = 0; i < BOMB_SHARD_COUNT; i++) {
      // Направления всех ракет распределяются равномерно по всему вееру.
      // Индексы разных кусков чередуются, поэтому в каждом веере есть
      // направления и влево, и вверх, и вправо. Случайный сдвиг убирает
      // строгую «расчёсаность» веера.
      const shardIndex = (i * (ring.ringCount || BOMB_RING_COUNT) + ring.shardRingIndex) % totalShardCount;
      const side = totalShardCount === 1
        ? 0
        : (shardIndex / (totalShardCount - 1)) * 2 - 1;
      const angle = -Math.PI / 2 + side * BOMB_SHARD_SPREAD_ANGLE +
        (Math.random() * 2 - 1) * BOMB_SHARD_ANGLE_JITTER;

      // Конечная скорость распределена равномерно в узком диапазоне.
      const speedFraction = (shardIndex + 0.5) / totalShardCount;
      const endSpeed = BOMB_SHARD_SPEED_MIN +
        (BOMB_SHARD_SPEED_MAX - BOMB_SHARD_SPEED_MIN) * speedFraction;

      // На старте ракета получает случайный разгон, который затем теряет.
      const boost = BOMB_SHARD_SPEED_BOOST_MIN +
        Math.random() * (BOMB_SHARD_SPEED_BOOST_MAX - BOMB_SHARD_SPEED_BOOST_MIN);
      const startSpeed = endSpeed + boost;
      const rampMs = BOMB_SHARD_SPEED_RAMP_MS * (0.8 + Math.random() * 0.4);
      const directionX = Math.cos(angle);
      const directionY = Math.sin(angle);
      const vx = directionX * startSpeed;
      const vy = directionY * startSpeed;

      fx.bombShards.push({
        x: ring.srcX,
        y: ring.srcY,
        prevX: ring.srcX,
        prevY: ring.srcY,
        originX: ring.srcX,
        originY: ring.srcY,
        maxRadius: scatterRadius,
        travel: 0,
        vx,
        vy,
        directionX,
        directionY,
        startSpeed,
        endSpeed,
        rampMs,
        size: BOMB_SHARD_SIZE * (0.7 + Math.random() * 0.6),
        angle: Math.atan2(vy, vx),
        age: 0,
        life: BOMB_SHARD_LIFE_MS,
      });
    }
  }

  // Разрушает блоки, накрытые волной взрыва.
  function clearBlastArea(cx, cy, radius) {
    const r2 = radius * radius;
    Jumper.utils.removeBlocks((b) => {
      const dx = b.x + b.width / 2 - cx;
      const dy = b.y + b.height / 2 - cy;
      return dx * dx + dy * dy <= r2;
    }, false, DAMAGE_INSTANT);
  }

  // Обновляет кольца взрыва: каждое расширяется вокруг своего куска.
  function updateRings(dt) {
    for (let i = fx.bombRings.length - 1; i >= 0; i--) {
      const ring = fx.bombRings[i];
      ring.age += dt;
      if (ring.age < ring.delay) continue;

      // Куски появляются по очереди и каждый даёт своё кольцо и осколки.
      if (!ring.spawned) spawnShards(ring);

      const t = Math.min(1, (ring.age - ring.delay) / ring.life);
      ring.radius = ring.maxRadius * easeOut(t);

      // Кольцо сносит блоки в своём круге.
      if (ring.radius > ring.cleared) {
        ring.cleared = ring.radius;
        clearBlastArea(ring.x, ring.y, ring.radius);
      }
      if (ring.age >= ring.delay + ring.life) fx.bombRings.splice(i, 1);
    }
  }

  // Осколок сбивает шарик: тот теряет все прыжки, но продолжает лететь.
  function stunBall() {
    ball.jumpsLeft = 0;
    fx.ballStunned = true;
    fx.ballStunTime = BOMB_STUN_MS;

    for (let i = 0; i < 10; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 40 + Math.random() * 90;
      fx.particles.push({
        x: ball.x,
        y: ball.y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 30,
        life: 500,
        born: ui.nowMs,
        size: 1.5 + Math.random() * 2.5,
        color: COLOR_BOMB_RING,
      });
    }
  }

  // Расстояние от точки до отрезка: осколок не должен проскочить сквозь шарик.
  function distanceToSegment(px, py, ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    if (len2 === 0) return Math.hypot(px - ax, py - ay);
    let t = ((px - ax) * dx + (py - ay) * dy) / len2;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
  }

  // Проверяет, пересекает ли отрезок полёта прямоугольник блока.
  function segmentHitsBlock(ax, ay, bx, by, block, radius) {
    const minX = block.x - radius;
    const maxX = block.x + block.width + radius;
    const minY = block.y - radius;
    const maxY = block.y + block.height + radius;

    // Быстрая отсечка: отрезок вообще не заходит в прямоугольник блока.
    if (Math.max(ax, bx) < minX || Math.min(ax, bx) > maxX) return false;
    if (Math.max(ay, by) < minY || Math.min(ay, by) > maxY) return false;

    const dx = bx - ax;
    const dy = by - ay;
    let tMin = 0;
    let tMax = 1;

    if (dx === 0) {
      if (ax < minX || ax > maxX) return false;
    } else {
      let t1 = (minX - ax) / dx;
      let t2 = (maxX - ax) / dx;
      if (t1 > t2) {
        const swap = t1;
        t1 = t2;
        t2 = swap;
      }
      tMin = Math.max(tMin, t1);
      tMax = Math.min(tMax, t2);
      if (tMin > tMax) return false;
    }

    if (dy === 0) {
      if (ay < minY || ay > maxY) return false;
    } else {
      let t1 = (minY - ay) / dy;
      let t2 = (maxY - ay) / dy;
      if (t1 > t2) {
        const swap = t1;
        t1 = t2;
        t2 = swap;
      }
      tMin = Math.max(tMin, t1);
      tMax = Math.min(tMax, t2);
      if (tMin > tMax) return false;
    }

    return true;
  }

  // Буфер сетки блоков: переиспользуется между шагами, чтобы не создавать
  // новый массив на каждом шаге (на 50-м уровне это тысячи элементов).
  let gridBuffer = [];
  let gridUsed = [];
  let gridLoose = [];
  let gridCols = 0;
  let gridRows = 0;

  // Освобождает буфер сетки: ссылки на блоки прошлого уровня не нужны.
  function resetBlockGrid() {
    for (let i = 0; i < gridUsed.length; i++) gridBuffer[gridUsed[i]] = null;
    gridUsed.length = 0;
    gridLoose.length = 0;
  }

  // Индекс блоков по клеткам сетки: позволяет искать блоки рядом с осколком,
  // не перебирая всю карту. Блоки вне сетки попадают в список loose.
  function buildBlockGrid() {
    const cell = Jumper.utils.cellSize();
    const cols = Jumper.utils.colsCount();
    // Сетка покрывает стену блоков и пустые ряды под ней: их число
    // одинаково на любом устройстве.
    const rows = Math.max(1, world.fieldRows + GROUND_EMPTY_ROWS);

    // Занятые клетки прошлого шага освобождаем, буфер переиспользуем.
    for (let i = 0; i < gridUsed.length; i++) gridBuffer[gridUsed[i]] = null;
    gridUsed.length = 0;
    if (gridCols !== cols || gridRows !== rows) {
      gridCols = cols;
      gridRows = rows;
      gridBuffer = new Array(rows * cols).fill(null);
    }
    gridLoose.length = 0;

    for (const b of level.blocks) {
      const c = Math.round(b.x / cell);
      const r = Math.round((b.y - world.groundTopY) / cell);
      const onGrid =
        Math.abs(b.x - c * cell) < 0.5 &&
        Math.abs(b.y - (world.groundTopY + r * cell)) < 0.5;
      if (!onGrid || c < 0 || c >= cols || r < 0 || r >= rows) {
        gridLoose.push(b);
        continue;
      }
      const key = r * cols + c;
      if (gridBuffer[key]) gridLoose.push(b);
      else {
        gridBuffer[key] = b;
        gridUsed.push(key);
      }
    }

    return { grid: gridBuffer, loose: gridLoose, cols, rows, cell };
  }

  // Проверяет, задет ли блок одним из отрезков полёта осколков.
  function segmentsHitBlock(block, segs, radius) {
    for (let i = 0; i < segs.length; i += 4) {
      if (segmentHitsBlock(
        segs[i], segs[i + 1], segs[i + 2], segs[i + 3],
        block,
        radius
      )) return true;
    }
    return false;
  }

  // Обновляет осколки, разрушает блоки и ловит попадания в шарик.
  function updateShards(dt) {
    const scale = dt * PARTICLE_TIME_SCALE;
    // Отрезки полёта за этот шаг: все осколки сносят блоки одним проходом.
    const segs = [];

    for (let i = fx.bombShards.length - 1; i >= 0; i--) {
      const shard = fx.bombShards[i];
      shard.age += dt;

      // Ракета плавно теряет стартовый разгон и выходит на конечную скорость.
      const rampT = Math.min(1, shard.age / shard.rampMs);
      const smoothRamp = rampT * rampT * (3 - 2 * rampT);
      const speed = shard.startSpeed +
        (shard.endSpeed - shard.startSpeed) * smoothRamp;
      shard.vx = shard.directionX * speed;
      shard.vy = shard.directionY * speed;

      shard.prevX = shard.x;
      shard.prevY = shard.y;
      shard.x += shard.vx * scale;
      shard.y += shard.vy * scale;
      shard.angle = Math.atan2(shard.vy, shard.vx);
      shard.travel = Math.hypot(shard.x - shard.originX, shard.y - shard.originY);

      // Ракета сносит обычные блоки на всём пройденном отрезке: отрезок
      // запоминаем, разрушение делаем один раз для всех осколков.
      segs.push(shard.prevX, shard.prevY, shard.x, shard.y);

      // Осколок живёт, пока не улетит за пределы карты: по бокам — за краями
      // поля, снизу — за нижним краем мира, сверху — выше самой высокой
      // точки, до которой может подняться камера. Дополнительно он гаснет
      // на конце радиуса разлёта. Таймер жизни — только страховка.
      // Предел камеры считается от земли через тот же запас, что и ведение
      // камеры, поэтому одинаков на всех устройствах.
      const maxCamY = POWER_REF_HEIGHT - Jumper.utils.cameraHeadroom();
      const out =
        shard.y > world.canvasH + BOMB_SHARD_CULL_MARGIN ||
        shard.y < -maxCamY - BOMB_SHARD_CULL_MARGIN ||
        shard.x < -BOMB_SHARD_CULL_MARGIN ||
        shard.x > world.mapW + BOMB_SHARD_CULL_MARGIN ||
        shard.travel >= shard.maxRadius;
      if (out || shard.age >= shard.life) {
        fx.bombShards.splice(i, 1);
        continue;
      }

      // Пока осколок проявляется, он мельче и не так опасен.
      const grow = Math.min(1, shard.age / BOMB_SHARD_FADE_MS);
      const rr = ball.radius + shard.size * 0.6 * grow;
      const dist = distanceToSegment(
        ball.x, ball.y,
        shard.prevX, shard.prevY,
        shard.x, shard.y
      );
      if (dist <= rr) {
        fx.bombShards.splice(i, 1);
        stunBall();
      }
    }

    if (segs.length === 0) return;

    // --- Разрушение блоков: один проход по сетке вместо прохода на осколок ---
    const index = buildBlockGrid();
    const destroyed = destroyedBlocks;
    destroyed.clear();
    const radius = BOMB_SHARD_DESTRUCTION_RADIUS;

    for (let i = 0; i < segs.length; i += 4) {
      const ax = segs[i];
      const ay = segs[i + 1];
      const bx = segs[i + 2];
      const by = segs[i + 3];

      // Кандидаты: только клетки, которые накрывает отрезок с запасом.
      const minX = Math.min(ax, bx) - radius;
      const maxX = Math.max(ax, bx) + radius;
      const minY = Math.min(ay, by) - radius;
      const maxY = Math.max(ay, by) + radius;
      const c0 = Math.max(0, Math.floor(minX / index.cell));
      const c1 = Math.min(index.cols - 1, Math.floor(maxX / index.cell));
      const r0 = Math.max(0, Math.floor((minY - world.groundTopY) / index.cell));
      const r1 = Math.min(index.rows - 1, Math.floor((maxY - world.groundTopY) / index.cell));

      for (let r = r0; r <= r1; r++) {
        const base = r * index.cols;
        for (let c = c0; c <= c1; c++) {
          const b = index.grid[base + c];
          if (!b || destroyed.has(b)) continue;
          if (segmentHitsBlock(ax, ay, bx, by, b, radius)) destroyed.add(b);
        }
      }
    }

    // Редкие блоки вне сетки проверяем обычным перебором отрезков.
    for (const b of index.loose) {
      if (destroyed.has(b)) continue;
      if (segmentsHitBlock(b, segs, radius)) destroyed.add(b);
    }

    if (destroyed.size > 0) {
      // Взрыв ломает прочные блоки сразу.
      Jumper.utils.removeBlocks((b) => destroyed.has(b), false, DAMAGE_INSTANT);
    }
  }

  // Обновляет фитиль, кольца и осколки бомбы.
  function updateBomb(dt) {
    if (fx.bomb) {
      const bomb = fx.bomb;
      bomb.elapsed += dt;

      // Чем ближе взрыв, тем чаще мигает бомба.
      const progress = Math.min(1, bomb.elapsed / BOMB_FUSE_MS);
      const period = BOMB_BLINK_MAX_MS + (BOMB_BLINK_MIN_MS - BOMB_BLINK_MAX_MS) * progress;
      bomb.blinkPhase += dt;
      if (bomb.blinkPhase >= period) {
        bomb.blinkPhase -= period;
        bomb.blinkOn = !bomb.blinkOn;
      }

      if (bomb.elapsed >= BOMB_FUSE_MS) explode(bomb);
    }

    updateRings(dt);
    updateShards(dt);

    // Оглушение шарика длится ограниченное время.
    if (fx.ballStunned) {
      fx.ballStunTime = Math.max(0, fx.ballStunTime - dt);
      if (fx.ballStunTime <= 0) {
        fx.ballStunned = false;
        fx.ballStunTime = 0;
      }
    }

    if (fx.bombFlash > 0) fx.bombFlash = Math.max(0, fx.bombFlash - dt);
  }

  // Рисует мигающую бомбу с уменьшающимся центральным квадратом.
  function drawBomb(cam) {
    const bomb = fx.bomb;
    if (!bomb) return;

    const box = bomb.box;
    const x = box.x;
    const y = box.y + cam;
    const w = box.width;
    const h = box.height;

    ctx.fillStyle = BOX_COLOR_FILL;
    ctx.fillRect(x, y, w, h);

    ctx.lineWidth = 3;
    ctx.strokeStyle = bomb.blinkOn ? COLOR_BOMB_RING : COLOR_BOMB;
    ctx.strokeRect(x + 1.5, y + 1.5, w - 3, h - 3);
    ctx.lineWidth = 2;
    ctx.strokeStyle = BOX_COLOR_INNER;
    ctx.strokeRect(x + 6, y + 6, w - 12, h - 12);

    // Квадрат в центре показывает остаток фитиля и уменьшается к взрыву.
    const left = Math.max(0, 1 - bomb.elapsed / BOMB_FUSE_MS);
    const squareSize = Math.min(w, h) * 0.56 * left;
    const centerX = x + w / 2;
    const centerY = y + h / 2;
    ctx.globalAlpha = bomb.blinkOn ? 0.95 : 0.4;
    ctx.fillStyle = COLOR_BOMB;
    ctx.fillRect(
      centerX - squareSize / 2,
      centerY - squareSize / 2,
      squareSize,
      squareSize
    );
    ctx.globalAlpha = 1;
  }

  // Рисует белые кольца взрыва.
  function drawRings(cam) {
    for (const ring of fx.bombRings) {
      if (ring.age < ring.delay) continue;
      const t = Math.min(1, (ring.age - ring.delay) / ring.life);
      if (t >= 1) continue;

      ctx.globalAlpha = (1 - t) * 0.9;
      ctx.lineWidth = Math.max(1, 6 * (1 - t));
      ctx.strokeStyle = COLOR_BOMB_RING;
      ctx.beginPath();
      ctx.arc(ring.x, ring.y + cam, ring.radius, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  // Рисует осколки ракетами: острый корпус направлен по вектору скорости,
  // сзади остаётся бирюзовый выхлоп.
  function drawShards(cam) {
    for (const shard of fx.bombShards) {
      const grow = Math.min(1, shard.age / BOMB_SHARD_FADE_MS);
      // Осколок горит на всю жизнь и гаснет у внешней границы разлёта.
      const tail = Math.min(1, (shard.life - shard.age) / 500);
      const edgeFade = Math.min(
        1,
        Math.max(0, (shard.maxRadius - shard.travel) / (shard.maxRadius * 0.12))
      );
      const alpha = grow * tail * edgeFade;
      const size = shard.size * grow;

      // Мягкий ореол вокруг ракеты, чтобы её было видно на тёмном фоне.
      ctx.globalAlpha = alpha * 0.35;
      ctx.fillStyle = COLOR_BOMB;
      ctx.beginPath();
      ctx.arc(shard.x, shard.y + cam, size * 1.05, 0, Math.PI * 2);
      ctx.fill();

      ctx.save();
      ctx.translate(shard.x, shard.y + cam);
      ctx.rotate(shard.angle);

      // Бирюзовый реактивный след позади корпуса.
      ctx.globalAlpha = alpha * 0.7;
      ctx.strokeStyle = COLOR_BOMB;
      ctx.lineWidth = size * 0.72;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-size * 2.8, 0);
      ctx.lineTo(-size * 0.35, 0);
      ctx.stroke();

      // Светлый клиновидный корпус с бирюзовой каймой.
      ctx.globalAlpha = alpha;
      ctx.fillStyle = COLOR_BOMB_RING;
      ctx.beginPath();
      ctx.moveTo(size * 1.65, 0);
      ctx.lineTo(-size * 0.45, size * 0.72);
      ctx.lineTo(-size * 0.9, 0);
      ctx.lineTo(-size * 0.45, -size * 0.72);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = COLOR_BOMB;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  // Рисует белую вспышку в момент взрыва.
  function drawFlash() {
    if (fx.bombFlash <= 0) return;
    ctx.globalAlpha = (fx.bombFlash / BOMB_FLASH_MS) * 0.55;
    ctx.fillStyle = COLOR_BOMB_RING;
    ctx.fillRect(0, 0, world.screenW, world.screenH);
    ctx.globalAlpha = 1;
  }

  // Рисует дугу оглушения вокруг шарика.
  function drawStun(cam) {
    if (!fx.ballStunned) return;
    const frac = Math.max(0, fx.ballStunTime / BOMB_STUN_MS);
    ctx.globalAlpha = 0.85;
    ctx.lineWidth = 3;
    ctx.strokeStyle = COLOR_BOMB_RING;
    ctx.beginPath();
    ctx.arc(
      ball.x,
      ball.y + cam,
      ball.radius + 8,
      -Math.PI / 2,
      -Math.PI / 2 + frac * Math.PI * 2
    );
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  Jumper.boxes.bomb = {
    startBomb,
    updateBomb,
    stunBall,
    drawBomb,
    drawRings,
    drawShards,
    drawFlash,
    drawStun,
    resetBlockGrid,
  };
})();
