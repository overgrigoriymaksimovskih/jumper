window.Jumper = window.Jumper || {};

(() => {
  const {
    BOMB_FUSE_MS,
    DAMAGE_INSTANT,
    BOMB_BLINK_MAX_MS,
    BOMB_BLINK_MIN_MS,
    BOMB_CIRCLE_COUNT,
    BOMB_CIRCLE_INTERVAL_MS,
    BOMB_CIRCLE_JITTER_MS,
    BOMB_CIRCLE_LIFE_MS,
    BOMB_CIRCLE_GROWTH_MS,
    BOMB_CIRCLE_RADIUS_RATIO,
    BOMB_CIRCLE_SIZE_MIN,
    BOMB_CIRCLE_SIZE_MAX,
    BOMB_CIRCLE_GROWTH_EXP,
    BOMB_FRAGMENT_SPREAD_X_CELLS,
    BOMB_FRAGMENT_SPREAD_Y_CELLS,
    BOMB_SPREAD_COUNT_SCALE,
    BOMB_BLAST_RADIUS_CELLS,
    BOMB_SHARD_COUNT,
    BOMB_SHARD_SPEED_MIN,
    BOMB_SHARD_SPEED_MAX,
    BOMB_SHARD_SPEED_BOOST_MIN,
    BOMB_SHARD_SPEED_BOOST_MAX,
    BOMB_SHARD_SPEED_RAMP_MS,
    BOMB_SHARD_CULL_MARGIN,
    BOMB_SHARD_HORIZONTAL_BIAS,
    BOMB_SHARD_SIDE_SPREAD_DEG,
    BOMB_SHARD_SPAWN_OFFSET_CELLS,
    BOMB_SHARD_ANGLE_JITTER,
    BOMB_SHARD_SCATTER_RADIUS_RATIO,
    BOMB_SHARD_DESTRUCTION_RADIUS,
    BOMB_SHARD_LIFE_MS,
    BOMB_SHARD_FADE_MS,
    BOMB_SHARD_SIZE,
    BOMB_FLASH_MS,
    BOMB_STUN_MS,
    COLOR_BOMB,
    COLOR_BOMB_CIRCLE,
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

  // Палитра кругов взрыва (берётся из конфига, там она посчитана из палитры
  // ленты): большой круг — белый (как было), средний — фиолетовый, маленький
  // — розовый. Раньше круги были белыми.
  const BLAST_PALETTE = (Jumper.config.BLAST_COLORS || []).length >= 3
    ? Jumper.config.BLAST_COLORS
    : ['#ffffff', 'rgb(106, 62, 255)', 'rgb(255, 196, 246)'];

  // Цвет круга по его размеру: чем круг больше, тем он белее, чем меньше —
  // тем фиолетовее и розовее (как у хвоста: фиолетовый конец → розовый шар).
  function circleColor(sizeFactor) {
    const min = BOMB_CIRCLE_SIZE_MIN;
    const max = BOMB_CIRCLE_SIZE_MAX;
    if (typeof sizeFactor !== 'number' || !isFinite(sizeFactor)) {
      return BLAST_PALETTE[0];
    }
    const t = max > min
      ? Math.min(1, Math.max(0, (sizeFactor - min) / (max - min)))
      : 1;
    return BLAST_PALETTE[t > 0.66 ? 0 : (t > 0.33 ? 1 : 2)];
  }

  // Круги взрыва, которые сейчас расширяются: переиспользуется, чтобы за
  // кадр не создавать новый массив.
  const activeCircles = [];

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

  // Направление осколка по доле u (0..1) по кругу. Круг делится на четыре
  // сектора: вправо, вниз, влево, вверх. Боковые сектора узкие
  // (BOMB_SHARD_SIDE_SPREAD_DEG от горизонтали): боковые осколки летят
  // строго вбок и выжигают в стене длинные горизонтальные коридоры.
  // Горизонтальные сектора получают вдвое больше осколков, чем вертикальные
  // (вниз и вверх), поэтому плотность осколков влево и вправо выше
  // ровно вдвое.
  const SHARD_SIDE_HALF = (BOMB_SHARD_SIDE_SPREAD_DEG * Math.PI) / 180;
  function shardAngle(u) {
    const bias = BOMB_SHARD_HORIZONTAL_BIAS;
    const pH = bias / (2 * (bias + 1));
    const pV = 1 / (2 * (bias + 1));
    // Вправо: узкий сектор вокруг горизонтали.
    if (u < pH) return -SHARD_SIDE_HALF + (u / pH) * SHARD_SIDE_HALF * 2;
    // Вниз: от нижней границы бокового сектора до верхней.
    if (u < pH + pV) {
      return SHARD_SIDE_HALF + ((u - pH) / pV) * (Math.PI - SHARD_SIDE_HALF * 2);
    }
    // Влево: такой же узкий сектор вокруг горизонтали.
    if (u < 2 * pH + pV) {
      return Math.PI - SHARD_SIDE_HALF +
        ((u - pH - pV) / pH) * SHARD_SIDE_HALF * 2;
    }
    // Вверх: остаток круга.
    return Math.PI + SHARD_SIDE_HALF +
      ((u - 2 * pH - pV) / pV) * (Math.PI - SHARD_SIDE_HALF * 2);
  }

  // Запускает фитиль бомбы на месте открытого ящика.
  // level — уровень прокачки ящика: на десятом уровне бомба в 2 раза сильнее
  // (шире воронка и больше кругов), на первом — базовая.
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
      circleCount: Math.max(1, Math.round(BOMB_CIRCLE_COUNT * strength)),
    };
  }

  // Взрыв: ящик разлетается на круги, каждый круг — своя область поражения.
  function explode(bomb) {
    const box = bomb.box;
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    const radius = blastRadius(bomb);
    const cell = Jumper.utils.cellSize();
    const circleCount = bomb.circleCount || BOMB_CIRCLE_COUNT;

    // Облако поражения расширяется по горизонтали за счёт числа кругов:
    // каждый дополнительный круг растягивает облако, но слабее, чем растёт
    // радиус взрыва, поэтому воронка остаётся широкой и низкой.
    const countFactor = circleCount / BOMB_CIRCLE_COUNT;
    const spreadScale = 1 + (countFactor - 1) * BOMB_SPREAD_COUNT_SCALE;
    const spreadX = BOMB_FRAGMENT_SPREAD_X_CELLS * spreadScale * cell;
    const spreadY = BOMB_FRAGMENT_SPREAD_Y_CELLS * spreadScale * cell;

    // Центры кругов распределены полосой: по горизонтали — равномерными
    // долями с небольшим случайным сдвигом, по вертикали — случайно, но у
    // краёв полосы разброс меньше, поэтому облако плоское.
    const hitRoots = new Set();
    const slots = [];
    for (let i = 0; i < circleCount; i++) {
      slots.push(((i + 0.5) / circleCount) * 2 - 1);
    }
    // Порядок появления перемешан: иначе волна шла бы слева направо.
    for (let i = slots.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = slots[i];
      slots[i] = slots[j];
      slots[j] = tmp;
    }

    for (let i = 0; i < circleCount; i++) {
      const slot = slots[i];
      const jitter = (Math.random() - 0.5) * (1.6 / circleCount);
      const ux = Math.max(-1, Math.min(1, slot + jitter));
      const fxOffset = spreadX * ux;
      const fyOffset = spreadY * (Math.random() * 2 - 1) * (1 - 0.5 * Math.abs(ux));
      const sizeFactor =
        BOMB_CIRCLE_SIZE_MIN + Math.random() * (BOMB_CIRCLE_SIZE_MAX - BOMB_CIRCLE_SIZE_MIN);

      fx.bombCircles.push({
        hitRoots,
        x: cx + fxOffset,
        y: cy + fyOffset,
        radius: 0,
        maxRadius: radius * BOMB_CIRCLE_RADIUS_RATIO * sizeFactor,
        // Размер нужен для цвета круга (см. circleColor).
        sizeFactor,
        delay: i * BOMB_CIRCLE_INTERVAL_MS + Math.random() * BOMB_CIRCLE_JITTER_MS,
        circleIndex: i,
        circleCount,
        age: 0,
        life: BOMB_CIRCLE_LIFE_MS,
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

  // Осколки-оглушалки: вылетают из ящика во все стороны с сильным стартовым
  // разгоном, который плавно теряется к концу полёта.
  function spawnShards(circle) {
    circle.spawned = true;
    const scatterRadius = shardScatterRadius();
    const circleCount = circle.circleCount || BOMB_CIRCLE_COUNT;
    const totalShardCount = circleCount * BOMB_SHARD_COUNT;
    for (let i = 0; i < BOMB_SHARD_COUNT; i++) {
      // Направления осколков распределяются по всему кругу. Индексы разных
      // кругов чередуются, поэтому в каждом веере есть направления и
      // влево, и вверх, и вправо. Случайный сдвиг убирает строгую
      // «расчёсаность» веера.
      const shardIndex = (i * circleCount + circle.circleIndex) % totalShardCount;
      const u = totalShardCount === 1 ? 0.5 : shardIndex / (totalShardCount - 1);
      const angle = shardAngle(u) + (Math.random() * 2 - 1) * BOMB_SHARD_ANGLE_JITTER;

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

      // Осколок вылетает не из самой точки взрыва, а со смещением вверх-вниз
      // и вбок: веер получается плотнее, и по бокам блоки выжигаются ровнее.
      const offsetMax = BOMB_SHARD_SPAWN_OFFSET_CELLS * Jumper.utils.cellSize();
      const startX = circle.srcX + (Math.random() * 2 - 1) * offsetMax;
      const startY = circle.srcY + (Math.random() * 2 - 1) * offsetMax;

      fx.bombShards.push({
        x: startX,
        y: startY,
        prevX: startX,
        prevY: startY,
        originX: startX,
        originY: startY,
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

  // Разрушает блоки, накрытые кругами взрыва. Все круги проверяются за один
  // проход по блокам: кругов теперь много, обходить блоки по кругу было бы
  // слишком дорого.
  function clearBlastCircles(circles) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const c of circles) {
      minX = Math.min(minX, c.x - c.radius);
      maxX = Math.max(maxX, c.x + c.radius);
      minY = Math.min(minY, c.y - c.radius);
      maxY = Math.max(maxY, c.y + c.radius);
    }

    Jumper.utils.removeBlocks((b) => {
      const bx = b.x + b.width / 2;
      const by = b.y + b.height / 2;
      // Грубая отсечка по общей рамке: большинство блоков далеко.
      if (bx < minX || bx > maxX || by < minY || by > maxY) return false;
      for (let i = 0; i < circles.length; i++) {
        const c = circles[i];
        const dx = bx - c.x;
        const dy = by - c.y;
        if (dx * dx + dy * dy <= c.radius * c.radius) return true;
      }
      return false;
    }, false, DAMAGE_INSTANT);
  }

  // Обновляет круги взрыва: каждый быстро разлетается вокруг своего центра.
  function updateCircles(dt) {
    activeCircles.length = 0;
    let grown = false;

    for (let i = fx.bombCircles.length - 1; i >= 0; i--) {
      const circle = fx.bombCircles[i];
      circle.age += dt;
      if (circle.age < circle.delay) continue;

      // Круги появляются по очереди и каждый даёт свои осколки.
      if (!circle.spawned) {
        spawnShards(circle);
        grown = true;
      }

      // Радиус растёт быстро: круг почти сразу выходит на полный размер,
      // как у настоящего взрыва, а не ползёт постепенно. Рост отделён от
      // жизни круга, поэтому гаснуть круг начинает уже на полном размере.
      const t = Math.min(1, (circle.age - circle.delay) / BOMB_CIRCLE_GROWTH_MS);
      const radius = circle.maxRadius * (1 - Math.pow(1 - t, BOMB_CIRCLE_GROWTH_EXP));
      if (radius > circle.radius) {
        circle.radius = radius;
        Jumper.enemies?.hitPlants?.(circle.x, circle.y, radius, radius, circle.hitRoots);
        grown = true;
      }
      activeCircles.push(circle);

      if (circle.age >= circle.delay + circle.life) fx.bombCircles.splice(i, 1);
    }

    // Круги сносят блоки в своих кругах: один общий проход на кадр.
    if (grown && activeCircles.length > 0) clearBlastCircles(activeCircles);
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
        color: COLOR_BOMB_CIRCLE,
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

  // Обновляет фитиль, круги и осколки бомбы.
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

    updateCircles(dt);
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

    if (Jumper.render.drawBoxTile) {
      Jumper.render.drawBoxTile(ctx,'bomb',x,y,w,bomb.blinkOn ? 1 : .55);
      const left = Math.max(0, 1 - bomb.elapsed / BOMB_FUSE_MS);
      ctx.fillStyle = '#11132c';
      ctx.fillRect(x+w*.1,y+h*.82,w*.8,h*.1);
      ctx.fillStyle = '#fffbea';
      ctx.fillRect(x+w*.1,y+h*.82,w*.8*left,h*.1);
      return;
    }
    ctx.fillStyle = BOX_COLOR_FILL;
    ctx.fillRect(x, y, w, h);

    ctx.lineWidth = 3;
    ctx.strokeStyle = bomb.blinkOn ? COLOR_BOMB_CIRCLE : COLOR_BOMB;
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

  // Рисует круги взрыва: залитые диски, которые быстро разлетаются.
  function drawCircles(cam) {
    for (const circle of fx.bombCircles) {
      if (circle.age < circle.delay) continue;
      const t = Math.min(1, (circle.age - circle.delay) / circle.life);
      if (t >= 1) continue;

      // Круг — это «дочерний взрыв»: сначала он виден во весь размах,
      // потом быстро гаснет, чтобы не заливался весь экран.
      // Перекрывающиеся круги складываются в облако.
      const fade = t < 0.35 ? 1 : (1 - t) / 0.65;
      ctx.globalAlpha = 0.85 * fade;
      // Цвет — из палитры хвоста: по размеру круга.
      ctx.fillStyle = circleColor(circle.sizeFactor);
      ctx.beginPath();
      ctx.arc(circle.x, circle.y + cam, circle.radius, 0, Math.PI * 2);
      ctx.fill();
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
      ctx.fillStyle = COLOR_BOMB_CIRCLE;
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
    ctx.fillStyle = COLOR_BOMB_CIRCLE;
    ctx.fillRect(0, 0, world.screenW, world.screenH);
    ctx.globalAlpha = 1;
  }

  // Рисует дугу оглушения вокруг шарика.
  function drawStun(cam) {
    if (!fx.ballStunned) return;
    const frac = Math.max(0, fx.ballStunTime / BOMB_STUN_MS);
    ctx.globalAlpha = 0.85;
    ctx.lineWidth = 3;
    ctx.strokeStyle = COLOR_BOMB_CIRCLE;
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
    drawCircles,
    drawShards,
    drawFlash,
    drawStun,
    resetBlockGrid,
  };
})();
