window.Jumper = window.Jumper || {};

(() => {
  const { MAX_JUMPS, DURABLE_HP_MAX, BONUS_LABELS, BONUS_TYPE_BY_ID, BOX_COLOR_FILL, BOX_COLOR_INNER, BOX_COLOR_ACCENT, BOX_COLOR_WARN_MS, BOX_BLINK_FACTOR, BOX_DIM_FACTOR, BOX_LEVEL_MAX, UPGRADE_LEVEL_MAX, ABILITY_SHOTS, ABILITY_AIM_DOT_STEP, ABILITY_AIM_DOT_RADIUS_MIN, ABILITY_AIM_DOT_RADIUS_MAX, ABILITY_AIM_BAND_WIDTH_MIN, ABILITY_AIM_BAND_WIDTH_MAX, ABILITY_AIM_DOT_COUNT, ABILITY_AIM_DOT_MIN_ALPHA, ABILITY_DRAG_MAX_PX, ABILITY_BALL_TRAIL_WIDTH_RATIO, COLOR_PURPLE, COLOR_PURPLE_RING_BG, COLOR_ARCADE_BALL, COLOR_ARCADE_BALL_STROKE, COLOR_INFECTED, COLOR_BG, COLOR_BLOCK, COLOR_MAP_EDGE, COLOR_MAP_EDGE_LINE, COLOR_STRIPE, STRIPE_PARALLAX, STRIPE_LAYOUT, COLOR_BALL_FILL, COLOR_BALL_STROKE, COLOR_MINI_BALL_FILL, COLOR_MINI_BALL_STROKE, TRAIL_SEGMENTS, TRAIL_SEGMENT_COLORS, COLOR_JUMP_DOT_ON, COLOR_JUMP_DOT_OFF, COLOR_INDICATOR, COLOR_BONUS_BG, COLOR_ABILITY_CIRCLE, COLOR_ABILITY_CIRCLE_FILL, COLOR_ABILITY_AIM, COLOR_ABILITY_PROJECTILE, COLOR_ABILITY_PROJECTILE_STROKE, COLOR_ABILITY_LIGHTNING, COLOR_ABILITY_LIGHTNING_GLOW, COLOR_ABILITY_SQUARE, COLOR_ABILITY_SQUARE_STROKE, COLOR_OVERLAY, COLOR_RING_BG, COLOR_TEXT, COLOR_HINT, COLOR_HUD_MAIN, COLOR_HUD_TOTAL, COLOR_HEART, COLOR_ISLAND, COLOR_ISLAND_EDGE, COLOR_PANEL_BG, COLOR_PANEL_BORDER, COLOR_BUTTON_BG, COLOR_BUTTON_BORDER, COLOR_BUTTON_TEXT, durableColor } = Jumper.config;
  const { world, level, fx, ui, ball, bonuses } = Jumper.state;
  const { ctx } = Jumper;

  // Штриховые узоры задаются константами, чтобы не создавать массивы каждый кадр.
  const DASH_PATTERN = [8, 6];
  const NO_DASH = [];

  // Рисует фон. Фон заливает весь экран, поэтому в экранных координатах.
  function drawBackground() {
    ctx.fillStyle = COLOR_BG;
    ctx.fillRect(0, 0, world.screenW, world.screenH);
  }

  // Фоновые полосы высоты: шкала от низа экрана вверх до высоты пятого
  // прыжка. Самая нижняя полоса — самая толстая, выше полосы тоньше, а
  // выше самой тонкой шкала заканчивается — там пусто.
  // Полосы — дальний план, поэтому у них своя камера: она едет за
  // настоящей, но медленнее (STRIPE_PARALLAX). Отставание одинаковое для
  // всех полос, поэтому шкала не расползается: мир уходит вниз быстрее
  // полос, и по этому расхождению видно, как меняется высота, когда на
  // экране нет ничего, кроме шарика.
  function drawHeightStripes(cam, camX) {
    // Камера дальнего плана: доля настоящего сдвига.
    const stripeCam = cam * STRIPE_PARALLAX;
    // Видимая часть мира: во время замаха снайпера кадр шире и выше.
    const viewW = world.canvasW / world.aimZoom;
    const viewH = world.canvasH / world.aimZoom;

    ctx.fillStyle = COLOR_STRIPE;
    // Низ шкалы — низ экрана, верх — высота пятого прыжка (в мире полос
    // шкала короче на отставание камеры).
    const base = viewH;
    for (let i = 0; i < STRIPE_LAYOUT.length; i++) {
      const band = STRIPE_LAYOUT[i];
      const bottom = base - band.offset + stripeCam;
      const top = bottom - band.height;
      // Полоса целиком выше кадра: дальше полосы тоже нет.
      if (bottom <= 0) break;
      // Полоса целиком ниже кадра: пропускаем её.
      if (top >= viewH) continue;
      // Прозрачность полосы своя у каждой: снизу наполовину прозрачная,
      // к верхней полосе совсем непрозрачная.
      ctx.globalAlpha = band.alpha;
      ctx.fillRect(camX, top, viewW, band.height);
    }
    ctx.globalAlpha = 1;
  }

  // Края карты: за ними шарик не летает. Видимая часть за краем красится
  // чуть иначе, чтобы граница карты была видна.
  // По вертикали заливка всегда идёт от края кадра до края: сдвиг камеры
  // по вертикали в ctx не входит, а мир рисуется со сдвигом вручную.
  // Если сдвигать заливку вместе с миром, её низ отрывался бы от низа
  // экрана и граница карты «скакала» по вертикали.
  function drawMapEdges(camX) {
    // Во время замаха снайпера кадр шире и выше: за краем карты видно
    // больше, а полоса за краем должна доставать до низа экрана.
    const viewRight = camX + world.canvasW / world.aimZoom;
    const viewH = world.canvasH / world.aimZoom;

    ctx.fillStyle = COLOR_MAP_EDGE;
    if (camX < 0) ctx.fillRect(camX, 0, -camX, viewH);
    if (viewRight > world.mapW) {
      ctx.fillRect(world.mapW, 0, viewRight - world.mapW, viewH);
    }

    // Тонкая линия по самому краю карты.
    ctx.fillStyle = COLOR_MAP_EDGE_LINE;
    if (camX < 0) ctx.fillRect(-2, 0, 2, viewH);
    if (viewRight > world.mapW) ctx.fillRect(world.mapW, 0, 2, viewH);
  }

  // Рисует значок взрыва вектором: эмодзи в системе может не быть,
  // и его первая отрисовка упирается в подстановку шрифта (заминка в кадре).
  function drawBurstIcon(g, x, y, r, color) {
    g.strokeStyle = color;
    g.lineWidth = 2;
    g.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.2;
      g.moveTo(x + Math.cos(a) * (r + 1), y + Math.sin(a) * (r + 1));
      g.lineTo(x + Math.cos(a) * (r + 5), y + Math.sin(a) * (r + 5));
    }
    g.stroke();

    g.fillStyle = color;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }

  // Рисует сердечко вектором — без зависимости от символов шрифта.
  function drawHeartIcon(g, x, y, size, color) {
    const w = size;
    const h = size * 0.92;
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(x, y + h * 0.42);
    g.bezierCurveTo(x - w * 0.62, y - h * 0.22, x - w * 0.28, y - h * 0.62, x, y - h * 0.18);
    g.bezierCurveTo(x + w * 0.28, y - h * 0.62, x + w * 0.62, y - h * 0.22, x, y + h * 0.42);
    g.fill();
  }

  // Перерисовывает HUD в закадровый канвас (текст с эмодзи дорого рисовать каждый кадр).
  function renderHudCache() {
    const cache = ui.hudCanvas;
    const hctx = ui.hudCtx;
    hctx.clearRect(0, 0, cache.width, cache.height);

    hctx.textAlign = 'left';
    hctx.textBaseline = 'top';
    hctx.font = 'bold 15px Arial, sans-serif';
    hctx.fillStyle = COLOR_HUD_MAIN;
    drawBurstIcon(hctx, 20, 20, 5, COLOR_HUD_MAIN);
    hctx.fillText(String(level.destroyedThisLevel), 33, 12);
    hctx.font = '12px Arial, sans-serif';
    hctx.fillStyle = COLOR_HUD_TOTAL;
    hctx.fillText('всего: ' + level.totalDestroyed, 12, 32);

    // Номер уровня: он же задан в адресной строке.
    hctx.textAlign = 'right';
    hctx.font = 'bold 13px Arial, sans-serif';
    hctx.fillStyle = COLOR_HUD_MAIN;
    hctx.fillText('ур. ' + level.number, 248, 12);
    hctx.textAlign = 'left';

    for (let i = 0; i < fx.lives; i++) {
      drawHeartIcon(hctx, 21 + i * 20, 60, 16, COLOR_HEART);
    }
  }

  // HUD: счётчик уничтоженных блоков (за уровень) и общий за всю игру
  function drawHud() {
    if (!ui.hudCanvas) {
      ui.hudCanvas = document.createElement('canvas');
      ui.hudCanvas.width = 260;
      ui.hudCanvas.height = 80;
      ui.hudCtx = ui.hudCanvas.getContext('2d');
      ui.hudKey = '';
    }

    const key = level.destroyedThisLevel + '|' + level.totalDestroyed + '|' + fx.lives + '|' + level.number;
    if (key !== ui.hudKey) {
      ui.hudKey = key;
      renderHudCache();
    }

    ctx.drawImage(ui.hudCanvas, 0, 0);
  }

  // Рисует неразрушаемые острова: сплошные колонны во всю высоту поля.
  // Острова стоят в мире, поэтому рисуются со сдвигом камеры по вертикали,
  // иначе они «плыли» бы относительно блоков.
  function drawIslands(cam) {
    for (const isl of level.islands) {
      const y = isl.y + cam;
      ctx.fillStyle = COLOR_ISLAND;
      ctx.fillRect(isl.x, y, isl.width, isl.height);
      // Светлая кромка делает остров заметным среди блоков.
      ctx.fillStyle = COLOR_ISLAND_EDGE;
      ctx.fillRect(isl.x, y, 2, isl.height);
      ctx.fillRect(isl.x + isl.width - 2, y, 2, isl.height);
    }
  }

  // Группы прочных блоков по текущей прочности: массивы переиспользуются,
  // чтобы не создавать их каждый кадр.
  const durableGroups = [];
  for (let i = 0; i < DURABLE_HP_MAX - 1; i++) durableGroups.push([]);

  // Рисует обычные и заражённые блоки одним заполнением на цвет.
  function drawBlocks(cam) {
    const infected = fx.infection ? fx.infection.infected : [];
    const infectedSet = infected.length > 0 ? new Set(infected.map((e) => e.block)) : null;

    // Карта может быть втрое шире экрана: блоки за кадром не рисуем.
    // Во время замаха камера отъехала, поэтому кадр шире обычного.
    const cell = Jumper.utils.cellSize();
    const viewL = world.cameraX - cell;
    const viewR = world.cameraX + world.canvasW / world.aimZoom + cell;

    for (let i = 0; i < durableGroups.length; i++) durableGroups[i].length = 0;

    // Обычные блоки — одним путём и одним заполнением, как раньше.
    // Прочные блоки складываются в группы по своей прочности.
    // Прочный блок, сбитый до единицы, рисуется как обычный серый.
    ctx.beginPath();
    for (const b of level.blocks) {
      if (b.x + b.width < viewL || b.x > viewR) continue;
      if (infectedSet && infectedSet.has(b)) continue;
      const hp = b.hp === undefined ? 1 : b.hp;
      if (hp > 1) {
        // Группа по текущей прочности: цвет блока показывает прочность.
        durableGroups[Math.min(durableGroups.length - 1, hp - 2)].push(b);
        continue;
      }
      ctx.rect(b.x, b.y + cam, b.width, b.height);
    }
    ctx.fillStyle = COLOR_BLOCK;
    ctx.fill();

    // Прочные блоки: у каждой прочности свой цвет.
    for (let i = 0; i < durableGroups.length; i++) {
      const list = durableGroups[i];
      if (list.length === 0) continue;
      const hp = i + 2;

      ctx.beginPath();
      for (const b of list) ctx.rect(b.x, b.y + cam, b.width, b.height);
      ctx.fillStyle = durableColor(hp);
      ctx.fill();
    }

    if (!infectedSet) return;

    ctx.beginPath();
    for (const b of level.blocks) {
      if (b.x + b.width < viewL || b.x > viewR) continue;
      if (!infectedSet.has(b)) continue;
      ctx.rect(b.x, b.y + cam, b.width, b.height);
    }
    ctx.fillStyle = COLOR_INFECTED;
    ctx.fill();
  }

  // Разбирает hex-цвет в каналы.
  function parseColor(color) {
    if (typeof color !== 'string' || color.charAt(0) !== '#') return null;
    let hex = color.slice(1);
    if (hex.length === 3) {
      hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
    }
    if (hex.length !== 6) return null;
    const num = parseInt(hex, 16);
    if (!Number.isFinite(num)) return null;
    return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
  }

  // Затемняет цвет без исключений: для фона и внутренней рамки ящика.
  function darkenColor(color, factor) {
    const rgb = parseColor(color);
    if (!rgb) return color;
    return 'rgb(' + Math.round(rgb.r * factor) + ',' + Math.round(rgb.g * factor) + ',' +
      Math.round(rgb.b * factor) + ')';
  }

  // Цвет мигания: тёмный оттенок своего цвета, чтобы во время
  // предупреждения тип ящика оставался узнаваемым. Совсем тёмные цвета
  // (чёрный ящик) чуть поднимаются вверх — иначе мигание не видно.
  function blinkColor(color, factor) {
    const rgb = parseColor(color);
    if (!rgb) return color;
    const dark = {
      r: rgb.r * factor,
      g: rgb.g * factor,
      b: rgb.b * factor,
    };
    const max = Math.max(dark.r, dark.g, dark.b);
    if (max === 0) {
      // Чистый чёрный: темнее некуда, поэтому чуть светлее.
      const lift = 70;
      return 'rgb(' + Math.min(255, Math.round(rgb.r + lift)) + ',' +
        Math.min(255, Math.round(rgb.g + lift)) + ',' +
        Math.min(255, Math.round(rgb.b + lift)) + ')';
    }
    // Слишком тёмный оттенок сливается с фоном ящика: поднимаем яркость
    // до минимальной, сохраняя пропорции каналов, то есть тот же цвет.
    if (max < 45) {
      const scale = 45 / max;
      dark.r *= scale;
      dark.g *= scale;
      dark.b *= scale;
    }
    return 'rgb(' + Math.round(dark.r) + ',' + Math.round(dark.g) + ',' +
      Math.round(dark.b) + ')';
  }

  // Рисует техно-ящики.
  function drawBoxes(cam) {
    for (const box of level.boxes) {
      // Взведённая бомба рисуется отдельно: с миганием и шкалой фитиля.
      if (fx.bomb && fx.bomb.box === box) continue;

      const x = box.x;
      const y = box.y + cam;
      const w = box.width;
      const h = box.height;
      const type = Jumper.boxes.types[box.type];
      const ownColor = type ? type.color : BOX_COLOR_ACCENT;
      let accent = ownColor;
      let fill = BOX_COLOR_FILL;
      let inner = BOX_COLOR_INNER;

      // Приближается смена цвета: ящик мигает СВОИМ цветом (чуть темнее),
      // поэтому во время предупреждения его тип остаётся узнаваемым.
      // Мигание начинается редко и ускоряется к моменту смены типа.
      const left = Jumper.boxes.timeToChange(box);
      if (left !== null && left <= BOX_COLOR_WARN_MS) {
        // Фон и внутренняя рамка всегда чуть темнее — видно, что ящик
        // предупреждает о смене, даже когда не мигает.
        fill = darkenColor(fill, BOX_DIM_FACTOR);
        inner = darkenColor(inner, BOX_DIM_FACTOR);
        // Фаза мигания копится по темпу (см. updateBoxes): тёмная половина
        // цикла — тёмный акцент, светлая — обычный. У каждого ящика свой
        // сдвиг фазы, поэтому ящики не мигают в унисон.
        const phase = ((box.blinkPhase || 0) + (box.blinkOffset || 0)) % 1;
        if (phase < 0.5) {
          accent = blinkColor(ownColor, BOX_BLINK_FACTOR);
        }
      }

      ctx.fillStyle = fill;
      ctx.fillRect(x, y, w, h);
      ctx.lineWidth = 3;
      ctx.strokeStyle = accent;
      ctx.strokeRect(x + 1.5, y + 1.5, w - 3, h - 3);
      ctx.lineWidth = 2;
      ctx.strokeStyle = inner;
      ctx.strokeRect(x + 6, y + 6, w - 12, h - 12);
      ctx.lineWidth = 2;
      ctx.strokeStyle = accent;
      ctx.beginPath();
      ctx.moveTo(x + 8, y + 8);
      ctx.lineTo(x + w - 8, y + h - 8);
      ctx.moveTo(x + w - 8, y + 8);
      ctx.lineTo(x + 8, y + h - 8);
      ctx.stroke();
      ctx.fillStyle = accent;
      const rivets = [
        [x + 5, y + 5], [x + w - 5, y + 5],
        [x + 5, y + h - 5], [x + w - 5, y + h - 5],
      ];
      for (const [rx, ry] of rivets) {
        ctx.beginPath();
        ctx.arc(rx, ry, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Рисует частицы открытия ящиков.
  function drawParticles(cam) {
    for (const p of fx.particles) {
      const age = ui.nowMs - p.born;
      const t = 1 - Math.max(0, Math.min(1, age / p.life));
      ctx.globalAlpha = t;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y + cam, p.size * (0.5 + t * 0.5), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // Рисует хвост шарика: отрезки сплошного цвета с нарастающей прозрачностью.
  // Затухание ступенчатое вместо плавного: новый градиент на каждом кадре
  // заставлял Chrome строить новый шейдер и стоил в разы дороже штрихов.
  function drawTrail(cam) {
    if (ui.trailCount < 2) return;

    const len = ui.trail.length;
    const head = ui.trailHead;
    const count = ui.trailCount;
    const lastIndex = TRAIL_SEGMENT_COLORS.length - 1;
    const segs = Math.min(TRAIL_SEGMENTS, count - 1);

    // Концы отрезков встык: скруглённые концы накладывались бы друг на
    // друга и давали заметные «бусинки» на стыках.
    ctx.lineCap = 'butt';
    ctx.lineJoin = 'round';
    ctx.lineWidth = ball.radius * 0.5;

    for (let s = 0; s < segs; s++) {
      const from = Math.floor((s * count) / segs);
      const to = Math.min(count - 1, Math.floor(((s + 1) * count) / segs));
      if (to <= from) continue;

      // Прозрачность отрезка — по его началу: так ступеньки повторяют градиент.
      const colorIndex = (segs === 1 || s === segs - 1)
        ? lastIndex
        : Math.round((s * lastIndex) / (segs - 1));

      ctx.beginPath();
      const first = ui.trail[(head + from) % len];
      ctx.moveTo(first.x, first.y + cam);
      for (let i = from + 1; i <= to; i++) {
        const p = ui.trail[(head + i) % len];
        ctx.lineTo(p.x, p.y + cam);
      }
      ctx.strokeStyle = TRAIL_SEGMENT_COLORS[colorIndex];
      ctx.stroke();
    }
  }

  // Рисует основной шарик.
  function drawBall(cam) {
    // В режиме снайпера шарик — квадрат.
    if (Jumper.ability.isActive()) {
      const half = ball.radius;
      ctx.fillStyle = COLOR_ABILITY_SQUARE;
      ctx.fillRect(ball.x - half, ball.y + cam - half, half * 2, half * 2);
      ctx.lineWidth = 3;
      ctx.strokeStyle = COLOR_ABILITY_SQUARE_STROKE;
      ctx.strokeRect(
        ball.x - half + 1.5,
        ball.y + cam - half + 1.5,
        half * 2 - 3,
        half * 2 - 3
      );
      return;
    }
    ctx.beginPath();
    ctx.arc(ball.x, ball.y + cam, ball.radius, 0, Math.PI * 2);
    ctx.fillStyle = COLOR_BALL_FILL;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = COLOR_BALL_STROKE;
    ctx.stroke();
  }

  // Рисует круг-портал абилки: в него залетает шарик.
  function drawAbilityCircle(cam) {
    const circle = fx.ability.circle;
    if (!circle) return;
    ctx.beginPath();
    ctx.arc(circle.x, circle.y + cam, circle.radius, 0, Math.PI * 2);
    ctx.fillStyle = COLOR_ABILITY_CIRCLE_FILL;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = COLOR_ABILITY_CIRCLE;
    ctx.stroke();
  }

  // Экранные координаты точки мира: во время замаха камера отъезжает
  // и меняет масштаб, поэтому мир на экране меньше.
  function screenX(wx) {
    return (wx - world.cameraX) * world.viewScale * world.aimZoom;
  }

  function screenY(wy) {
    return (wy + world.cameraY) * world.viewScale * world.aimZoom;
  }

  // Раскладывает точки по ломаной с постоянным шагом: между соседними
  // кружочками всегда step мировых пикселей, независимо от длины дуги.
  //
  // Если дуга короче, чем points на шаг, точки продолжаются за её концом
  // по последнему направлению полёта: видно, куда снаряд летел бы,
  // если бы не встретил блок.
  function dotsByStep(points, count, step) {
    const n = Math.floor(points.length / 2);
    if (n === 0) return [];
    if (n === 1 || count < 1) return [[points[0], points[1]]];

    // Длины отрезков ломаной.
    const segLen = [];
    for (let i = 0; i < n - 1; i++) {
      const dx = points[(i + 1) * 2] - points[i * 2];
      const dy = points[(i + 1) * 2 + 1] - points[i * 2 + 1];
      segLen.push(Math.sqrt(dx * dx + dy * dy));
    }

    const out = [];
    let seg = 0;
    let passed = 0; // длина пути до начала текущего отрезка
    for (let k = 1; k <= count; k++) {
      const target = k * step;
      // Идём по отрезкам, пока не наберём нужную длину пути.
      while (seg < segLen.length - 1 && passed + segLen[seg] < target) {
        passed += segLen[seg];
        seg++;
      }
      let x;
      let y;
      if (seg >= segLen.length - 1) {
        // Дуга кончилась: продолжаем по последнему направлению.
        const last = segLen.length - 1;
        const dx = points[(last + 1) * 2] - points[last * 2];
        const dy = points[(last + 1) * 2 + 1] - points[last * 2 + 1];
        const len = segLen[last] || 1;
        const over = target - (passed + len);
        x = points[(last + 1) * 2] + (dx / len) * over;
        y = points[(last + 1) * 2 + 1] + (dy / len) * over;
      } else {
        const t = segLen[seg] > 0 ? (target - passed) / segLen[seg] : 0;
        x = points[seg * 2] + (points[(seg + 1) * 2] - points[seg * 2]) * t;
        y = points[seg * 2 + 1] + (points[(seg + 1) * 2 + 1] - points[seg * 2 + 1]) * t;
      }
      out.push([x, y]);
    }
    return out;
  }

  // Рисует прицел: дугу полёта снаряда и резинку, оттянутую от квадрата.
  //
  // Всё рисуется в экранных координатах: мировые размеры превратились бы
  // в нечитаемые точки. На экране прицел всегда одного размера —
  // независимо от высоты квадрата и от масштаба кадра.
  function drawAbilityAim() {
    const a = fx.ability;
    if (!a.active || !a.aiming || a.aim.power <= 0) return;

    const bx = screenX(ball.x);
    const by = screenY(ball.y);

    // Резинка: от квадрата назад, против направления выстрела — как
    // в Angry Birds. Её длина на экране равна замаху: конец резинки
    // доходит до пальца.
    //
    // Сила замаха в долях: 0 — палец не сдвинут, 1 — самый дальний
    // замах. По ней растут и резинка, и кружочки прицела: сильный
    // замах должен быть виден сразу, по самому прицелу.
    const strength = Math.min(1, a.aim.drag / ABILITY_DRAG_MAX_PX);
    const bandWidth = ABILITY_AIM_BAND_WIDTH_MIN
      + (ABILITY_AIM_BAND_WIDTH_MAX - ABILITY_AIM_BAND_WIDTH_MIN) * strength;
    const dotRadius = ABILITY_AIM_DOT_RADIUS_MIN
      + (ABILITY_AIM_DOT_RADIUS_MAX - ABILITY_AIM_DOT_RADIUS_MIN) * strength;

    const pull = Math.min(a.aim.drag, ABILITY_DRAG_MAX_PX) * world.viewScale;
    ctx.strokeStyle = COLOR_ABILITY_AIM;
    ctx.lineWidth = bandWidth;
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.lineTo(bx - a.aim.dx * pull, by - a.aim.dy * pull);
    ctx.stroke();

    // Дуга полёта: ровно ABILITY_AIM_DOT_COUNT кружочков с постоянным
    // шагом ABILITY_AIM_DOT_STEP. Прозрачность падает от первой точки к
    // последней: последняя видна на ABILITY_AIM_DOT_MIN_ALPHA.
    const path = [ball.x, ball.y].concat(a.trajectory);
    const dots = dotsByStep(path, ABILITY_AIM_DOT_COUNT, ABILITY_AIM_DOT_STEP);
    ctx.fillStyle = COLOR_ABILITY_AIM;
    for (let i = 0; i < dots.length; i++) {
      const t = dots.length > 1 ? i / (dots.length - 1) : 0;
      ctx.globalAlpha = 1 - t * (1 - ABILITY_AIM_DOT_MIN_ALPHA);
      ctx.beginPath();
      ctx.arc(screenX(dots[i][0]), screenY(dots[i][1]), dotRadius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // Рисует тонкий хвост маленького шара: такой же, как у основного
  // шарика, только втрое тоньше.
  function drawBallTrail(b, cam) {
    const pts = b.trail;
    if (pts.length < 2) return;
    const segs = Math.min(TRAIL_SEGMENTS, pts.length - 1);
    const lastIndex = TRAIL_SEGMENT_COLORS.length - 1;

    ctx.lineCap = 'butt';
    ctx.lineJoin = 'round';
    ctx.lineWidth = b.radius * ABILITY_BALL_TRAIL_WIDTH_RATIO;

    for (let s = 0; s < segs; s++) {
      const from = Math.floor((s * pts.length) / segs);
      const to = Math.min(pts.length - 1, Math.floor(((s + 1) * pts.length) / segs));
      if (to <= from) continue;
      // Прозрачность отрезка — по его началу: так ступеньки повторяют градиент.
      const colorIndex = (segs === 1 || s === segs - 1)
        ? lastIndex
        : Math.round((s * lastIndex) / (segs - 1));

      ctx.beginPath();
      ctx.moveTo(pts[from].x, pts[from].y + cam);
      for (let i = from + 1; i <= to; i++) {
        ctx.lineTo(pts[i].x, pts[i].y + cam);
      }
      ctx.strokeStyle = TRAIL_SEGMENT_COLORS[colorIndex];
      ctx.stroke();
    }
  }

  // Рисует раскиданные шары снайпера и их тонкие хвосты.
  function drawAbilityBalls(cam) {
    for (const b of fx.ability.balls) {
      if (!b.alive) continue;
      drawBallTrail(b, cam);
      ctx.beginPath();
      ctx.arc(b.x, b.y + cam, b.radius, 0, Math.PI * 2);
      ctx.fillStyle = COLOR_ABILITY_PROJECTILE;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = COLOR_ABILITY_PROJECTILE_STROKE;
      ctx.stroke();
    }
  }

  // Часть разряда, которая уже успела прорисоваться: точки до головы
  // молнии и сама голова.
  function lightningHead(path, segLen, head) {
    const pts = [path[0], path[1]];
    let passed = 0;
    for (let i = 0; i < segLen.length; i++) {
      const len = segLen[i];
      if (passed + len >= head) {
        const t = len > 0 ? (head - passed) / len : 0;
        const x1 = path[i * 2];
        const y1 = path[i * 2 + 1];
        const x2 = path[(i + 1) * 2];
        const y2 = path[(i + 1) * 2 + 1];
        pts.push(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t);
        break;
      }
      passed += len;
      pts.push(path[(i + 1) * 2], path[(i + 1) * 2 + 1]);
    }
    return pts;
  }

  // Обводит ломаную линию.
  function strokePath(pts, cam) {
    ctx.beginPath();
    ctx.moveTo(pts[0], pts[1] + cam);
    for (let i = 2; i < pts.length; i += 2) {
      ctx.lineTo(pts[i], pts[i + 1] + cam);
    }
    ctx.stroke();
  }

  // Рисует молнию между шарами: яркая сердцевина и мягкое свечение.
  function drawAbilityLightning(cam) {
    const L = fx.ability.lightning;
    if (!L) return;
    const pts = lightningHead(L.path, L.segLen, L.head);
    if (pts.length < 4) return;

    // Молния дрожит: промежуточные точки слегка смещаются каждый кадр.
    for (let i = 2; i < pts.length - 2; i += 2) {
      pts[i] += (Math.random() * 2 - 1) * 2.5;
      pts[i + 1] += (Math.random() * 2 - 1) * 2.5;
    }

    // Разряд мигает: яркость скачет от кадра к кадру.
    const flicker = 0.75 + 0.25 * Math.abs(Math.sin(ui.nowMs / 40));
    ctx.globalAlpha = flicker;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // Свечение вокруг разряда.
    ctx.strokeStyle = COLOR_ABILITY_LIGHTNING_GLOW;
    ctx.lineWidth = 10;
    strokePath(pts, cam);

    // Яркая сердцевина.
    ctx.strokeStyle = COLOR_ABILITY_LIGHTNING;
    ctx.lineWidth = 3;
    strokePath(pts, cam);

    ctx.globalAlpha = 1;
  }

  // Рисует точки оставшихся выстрелов и подсказку под квадратом.
  // Экранные координаты: при отъездевшей камере мировые размеры
  // превратились бы в нечитаемые точки.
  function drawAbilityShots() {
    const a = fx.ability;
    if (!a.active) return;
    const bx = screenX(ball.x);
    const by = screenY(ball.y);
    for (let i = 0; i < ABILITY_SHOTS; i++) {
      const x = bx + (i - (ABILITY_SHOTS - 1) / 2) * 16;
      ctx.beginPath();
      ctx.arc(x, by - 30, 5, 0, Math.PI * 2);
      ctx.fillStyle = i < a.shotsLeft ? COLOR_ABILITY_CIRCLE : COLOR_JUMP_DOT_OFF;
      ctx.fill();
    }
    ctx.fillStyle = COLOR_HINT;
    ctx.font = '12px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('тяни и отпусти', bx, by + 30);
  }

  // Рисует мини-шары.
  function drawMiniBalls(cam) {
    for (const mb of fx.miniBalls) {
      ctx.beginPath();
      ctx.arc(mb.x, mb.y + cam, mb.radius, 0, Math.PI * 2);
      ctx.fillStyle = COLOR_MINI_BALL_FILL;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = COLOR_MINI_BALL_STROKE;
      ctx.stroke();
    }
  }

  // Рисует арканоидные шарики.
  function drawArcadeBalls(cam) {
    for (const ab of fx.arcadeBalls) {
      ctx.beginPath();
      ctx.arc(ab.x, ab.y + cam, ab.radius, 0, Math.PI * 2);
      ctx.fillStyle = COLOR_ARCADE_BALL;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = COLOR_ARCADE_BALL_STROKE;
      ctx.stroke();
    }
  }

  // Рисует бонусы и подпись активного бонуса.
  function drawBonuses(cam) {
    const radius = Jumper.utils.bonusRadius();
    for (const b of bonuses.active) {
      const t = BONUS_TYPE_BY_ID.get(b.type);
      // Перед исчезновением усилитель мигает, как техно-ящик перед сменой
      // цвета: рамка и подпись гаснут в темноту своего цвета.
      let color = t.color;
      const phase = ((b.blinkPhase || 0) + (b.blinkOffset || 0)) % 1;
      if (b.blinking && phase < 0.5) {
        color = blinkColor(t.color, BOX_BLINK_FACTOR);
      }
      ctx.beginPath();
      ctx.arc(b.x, b.y + cam, radius, 0, Math.PI * 2);
      ctx.fillStyle = COLOR_BONUS_BG;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = color;
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.font = 'bold 11px Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(BONUS_LABELS[b.multIndex] || 'x' + b.mult, b.x, b.y + cam);
    }

    if (bonuses.on) {
      const t = BONUS_TYPE_BY_ID.get(bonuses.on.type);
      ctx.fillStyle = t.color;
      ctx.font = 'bold 12px Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(
        BONUS_LABELS[bonuses.on.multIndex] || 'x' + bonuses.on.mult,
        ball.x,
        ball.y + cam - ball.radius * 2 - 44
      );
    }
  }

  // Рисует индикатор оставшихся прыжков.
  function drawJumpDots(cam) {
    if (!ball.airborne || fx.purpleActive) return;
    const spacing = 22;
    const startX = ball.x - ((MAX_JUMPS - 1) / 2) * spacing;
    const dotsY = ball.y + cam - ball.radius - 24;
    for (let i = 0; i < MAX_JUMPS; i++) {
      ctx.beginPath();
      ctx.arc(startX + i * spacing, dotsY, 6, 0, Math.PI * 2);
      ctx.fillStyle = i < ball.jumpsLeft ? COLOR_JUMP_DOT_ON : COLOR_JUMP_DOT_OFF;
      ctx.fill();
    }
  }

  // Рисует радиус разрушения вокруг шарика.
  function drawPowerIndicator(cam) {
    if (fx.purpleActive) return;
    ctx.beginPath();
    ctx.arc(ball.x, ball.y + cam, ui.indicatorRadius, 0, Math.PI * 2);
    ctx.setLineDash(DASH_PATTERN);
    ctx.lineWidth = 2;
    ctx.strokeStyle = bonuses.on ? BONUS_TYPE_BY_ID.get(bonuses.on.type).color : COLOR_INDICATOR;
    ctx.stroke();
    ctx.setLineDash(NO_DASH);
  }

  // Рисует таймер фиолетового режима.
  function drawPurpleIndicator(cam) {
    if (!fx.purpleActive) return;
    const cx = ball.x;
    const cy = ball.y + cam;
    const radius = fx.purpleRadiusPx;

    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.lineWidth = 5;
    ctx.strokeStyle = COLOR_PURPLE_RING_BG;
    ctx.stroke();

    const frac = Math.max(0, fx.purpleTimeLeft / fx.purpleDurationMs);
    ctx.beginPath();
    if (frac >= 1) {
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    } else if (frac > 0) {
      ctx.arc(cx, cy, radius, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2);
    }
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.strokeStyle = COLOR_PURPLE;
    ctx.stroke();
    ctx.lineCap = 'butt';
  }

  // Раскладка панели прокачки ящиков на экране завершения уровня.
  // Панель — элемент интерфейса, поэтому она в экранных координатах.
  function boxLevelPanelLayout(typeCount) {
    const W = world.screenW;
    const H = world.screenH;
    const outer = Math.max(10, Math.min(24, Math.round(Math.min(W, H) * 0.04)));
    const panelW = Math.min(560, Math.max(200, W - outer * 2));
    const panelX = Math.round((W - panelW) / 2);

    const titleH = 34;
    const barH = 20;
    const subtitleH = 26;
    const footerH = 46;
    const available = H - outer * 2 - titleH - barH - subtitleH - footerH;
    const rowH = Math.max(24, Math.min(40, Math.floor(available / Math.max(1, typeCount))));
    const panelH = titleH + barH + subtitleH + rowH * typeCount + footerH;
    const panelY = Math.round(Math.max(outer, (H - panelH) / 2));
    const pad = Math.max(10, Math.min(18, Math.round(panelW * 0.04)));

    const btnSize = Math.max(24, Math.min(34, rowH - 8));
    const levelW = Math.max(38, Math.round(btnSize * 1.5));
    const incX = panelX + panelW - pad - btnSize;
    const decX = incX - 8 - levelW - 8 - btnSize;

    return {
      x: panelX,
      y: panelY,
      w: panelW,
      h: panelH,
      pad,
      rowH,
      btnSize,
      decX,
      incX,
      titleY: panelY + titleH / 2,
      barY: panelY + titleH + 6,
      subtitleY: panelY + titleH + barH + subtitleH / 2,
      rowsTop: panelY + titleH + barH + subtitleH,
      footerY: panelY + panelH - footerH / 2,
    };
  }
  // Рисует кнопку панели.
  function drawPanelButton(g, x, y, w, h, label) {
    g.fillStyle = COLOR_BUTTON_BG;
    g.fillRect(x, y, w, h);
    g.lineWidth = 1;
    g.strokeStyle = COLOR_BUTTON_BORDER;
    g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    g.fillStyle = COLOR_BUTTON_TEXT;
    g.font = 'bold 18px Arial, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(label, x + w / 2, y + h / 2 + 1);
  }

  // Рисует панель прокачки ящиков в заданный контекст.
  // Возвращает прямоугольники кнопок и рамку панели.
  function renderLevelCompletePanel(g, types, layout) {
    g.fillStyle = COLOR_PANEL_BG;
    g.fillRect(layout.x, layout.y, layout.w, layout.h);
    g.lineWidth = 1;
    g.strokeStyle = COLOR_PANEL_BORDER;
    g.strokeRect(layout.x + 0.5, layout.y + 0.5, layout.w - 1, layout.h - 1);

    // Заголовок и процент разрушения.
    g.textBaseline = 'middle';
    g.textAlign = 'left';
    g.font = 'bold 20px Arial, sans-serif';
    g.fillStyle = COLOR_TEXT;
    g.fillText('Уровень ' + level.number + ' завершён', layout.x + layout.pad, layout.titleY);
    g.textAlign = 'right';
    g.fillStyle = COLOR_INDICATOR;
    g.fillText(Math.round(ui.levelPercent) + '%', layout.x + layout.w - layout.pad, layout.titleY);

    // Полоса прогресса уровня.
    const barW = layout.w - layout.pad * 2;
    g.fillStyle = COLOR_RING_BG;
    g.fillRect(layout.x + layout.pad, layout.barY, barW, 8);
    const frac = Math.max(0, Math.min(1, ui.levelPercent / 100));
    g.fillStyle = COLOR_INDICATOR;
    g.fillRect(layout.x + layout.pad, layout.barY, barW * frac, 8);

    // Подпись панели прокачки.
    g.textAlign = 'left';
    g.font = '13px Arial, sans-serif';
    g.fillStyle = COLOR_HINT;
    g.fillText('Уровни ящиков (тест)', layout.x + layout.pad, layout.subtitleY);

    // Строки: тип ящика, его уровень и кнопки «−»/«+».
    const buttons = [];
    for (let i = 0; i < types.length; i++) {
      const item = types[i];
      const rowY = layout.rowsTop + i * layout.rowH;
      const cy = rowY + layout.rowH / 2;

      g.fillStyle = item.color;
      g.fillRect(layout.x + layout.pad, cy - 7, 14, 14);
      g.lineWidth = 1;
      g.strokeStyle = COLOR_PANEL_BORDER;
      g.strokeRect(layout.x + layout.pad + 0.5, cy - 6.5, 13, 13);

      g.textAlign = 'left';
      g.textBaseline = 'middle';
      g.font = '14px Arial, sans-serif';
      g.fillStyle = COLOR_TEXT;
      g.fillText(item.label, layout.x + layout.pad + 22, cy);

      if (!item.upgradable) {
        g.textAlign = 'right';
        g.font = '13px Arial, sans-serif';
        g.fillStyle = COLOR_HINT;
        g.fillText('без уровня', layout.x + layout.w - layout.pad, cy);
        continue;
      }

      const btnY = cy - layout.btnSize / 2;
      drawPanelButton(g, layout.decX, btnY, layout.btnSize, layout.btnSize, '−');
      drawPanelButton(g, layout.incX, btnY, layout.btnSize, layout.btnSize, '+');
      buttons.push({
        type: item.id,
        delta: -1,
        x: layout.decX,
        y: btnY,
        w: layout.btnSize,
        h: layout.btnSize,
      });
      buttons.push({
        type: item.id,
        delta: 1,
        x: layout.incX,
        y: btnY,
        w: layout.btnSize,
        h: layout.btnSize,
      });

      g.textAlign = 'center';
      g.font = 'bold 15px Arial, sans-serif';
      g.fillStyle = item.level >= BOX_LEVEL_MAX ? COLOR_INDICATOR : COLOR_TEXT;
      g.fillText(
        item.level + '/' + BOX_LEVEL_MAX,
        (layout.decX + layout.btnSize + layout.incX) / 2,
        cy
      );
    }
    // Кнопка перехода к следующему уровню.
    const contW = Math.min(180, layout.w - layout.pad * 2);
    const contH = 28;
    const contX = layout.x + (layout.w - contW) / 2;
    const contY = layout.footerY - contH / 2;
    drawPanelButton(g, contX, contY, contW, contH, 'Продолжить');
    buttons.push({ action: 'continue', x: contX, y: contY, w: contW, h: contH });

    // Подсказка под панелью: вне панели тоже можно продолжить.
    const hintY = layout.y + layout.h + 18;
    if (hintY < world.screenH - 8) {
      g.textAlign = 'center';
      g.font = '13px Arial, sans-serif';
      g.fillStyle = COLOR_HINT;
      g.fillText(
        'Нажмите вне панели, чтобы продолжить',
        layout.x + layout.w / 2,
        hintY
      );
    }

    return {
      buttons,
      panel: { x: layout.x, y: layout.y, w: layout.w, h: layout.h },
    };
  }

  // Кэш экрана завершения уровня: панель рисуется в закадровый канвас и
  // перерисовывается только когда меняется её содержимое. Раньше панель
  // со всеми надписями рисовалась заново на каждом кадре.
  const levelPanelCache = {
    canvas: null,
    ctx: null,
    key: '',
    buttons: [],
    panel: null,
    offsetX: 0,
    offsetY: 0,
  };

  // Ключ панели: размеры окна, номер уровня, процент и уровни ящиков.
  function levelPanelKey() {
    return [
      world.screenW,
      world.screenH,
      level.number,
      Math.round(ui.levelPercent),
      Jumper.boxes.getBoxStateVersion(),
    ].join('|');
  }

  // Готовит закадровый канвас с панелью, если её содержимое изменилось.
  function ensureLevelPanel() {
    const key = levelPanelKey();
    if (levelPanelCache.key === key) return levelPanelCache;

    const types = Jumper.boxes.getBoxTypeList();
    const layout = boxLevelPanelLayout(types.length);
    const hintBelow = layout.y + layout.h + 18 < world.screenH - 8;
    const width = Math.max(1, layout.w);
    const height = Math.max(1, layout.h + (hintBelow ? 40 : 0));

    if (!levelPanelCache.canvas) {
      levelPanelCache.canvas = document.createElement('canvas');
      levelPanelCache.ctx = levelPanelCache.canvas.getContext('2d');
    }
    if (levelPanelCache.canvas.width !== width) levelPanelCache.canvas.width = width;
    if (levelPanelCache.canvas.height !== height) levelPanelCache.canvas.height = height;

    const g = levelPanelCache.ctx;
    g.clearRect(0, 0, width, height);
    g.save();
    g.translate(-layout.x, -layout.y);
    const result = renderLevelCompletePanel(g, types, layout);
    g.restore();

    levelPanelCache.key = key;
    levelPanelCache.buttons = result.buttons;
    levelPanelCache.panel = result.panel;
    levelPanelCache.offsetX = layout.x;
    levelPanelCache.offsetY = layout.y;
    return levelPanelCache;
  }

  // Рисует экран завершения уровня: процент и панель прокачки ящиков.
  function drawLevelComplete() {
    ctx.fillStyle = COLOR_OVERLAY;
    ctx.fillRect(0, 0, world.screenW, world.screenH);

    const cache = ensureLevelPanel();
    ctx.drawImage(cache.canvas, cache.offsetX, cache.offsetY);
    ui.boxLevelButtons = cache.buttons;
    ui.boxLevelPanel = cache.panel;
  }

  // Раскладка меню улучшений: панель по центру экрана, две строки
  // улучшений и кнопка закрытия.
  function upgradeMenuLayout(itemCount) {
    const W = world.screenW;
    const H = world.screenH;
    const outer = Math.max(10, Math.min(24, Math.round(Math.min(W, H) * 0.04)));
    const panelW = Math.min(520, Math.max(240, W - outer * 2));
    const panelX = Math.round((W - panelW) / 2);

    const titleH = 42;
    const rowH = Math.max(58, Math.min(76, Math.round(H * 0.12)));
    const footerH = 46;
    const panelH = titleH + rowH * itemCount + footerH;
    const panelY = Math.round(Math.max(outer, (H - panelH) / 2));
    const pad = Math.max(10, Math.min(18, Math.round(panelW * 0.04)));

    const btnSize = Math.max(26, Math.min(34, Math.round(rowH * 0.5)));
    const levelW = Math.max(42, Math.round(btnSize * 1.5));
    const incX = panelX + panelW - pad - btnSize;
    const decX = incX - 8 - levelW - 8 - btnSize;

    return {
      x: panelX,
      y: panelY,
      w: panelW,
      h: panelH,
      pad,
      rowH,
      btnSize,
      decX,
      incX,
      titleY: panelY + titleH / 2,
      rowsTop: panelY + titleH,
      footerY: panelY + panelH - footerH / 2,
    };
  }

  // Рисует мелкую подпись строки улучшения. Текст не должен заезжать на
  // кнопки: если он не помещается в одну строку, но в строке есть место,
  // подпись переносится на две строки, иначе обрезается многоточием.
  function fillHintText(g, text, x, y, maxWidth, secondY) {
    if (!(maxWidth > 0)) return;
    const str = String(text);
    if (g.measureText(str).width <= maxWidth) {
      g.fillText(str, x, y);
      return;
    }

    if (secondY !== undefined) {
      const words = str.split(' ');
      let first = '';
      let second = '';
      for (const word of words) {
        const candidate = first ? first + ' ' + word : word;
        if (g.measureText(candidate).width <= maxWidth) {
          first = candidate;
        } else if (!second) {
          second = word;
        } else {
          second += ' ' + word;
        }
      }
      if (second && g.measureText(second).width <= maxWidth) {
        // Короткое слово («px») не должно оставаться само по себе: переносим
        // последнее слово первой строки вместе с ним.
        if (second.length < 4) {
          const firstWords = first.split(' ');
          const last = firstWords.pop();
          if (last && g.measureText(last + ' ' + second).width <= maxWidth) {
            first = firstWords.join(' ');
            second = last + ' ' + second;
          }
        }
        g.fillText(first, x, y);
        g.fillText(second, x, secondY);
        return;
      }
    }

    let cut = str;
    while (cut.length > 1 && g.measureText(cut + '…').width > maxWidth) {
      cut = cut.slice(0, -1);
    }
    g.fillText(cut + '…', x, y);
  }

  // Рисует меню улучшений в заданный контекст.
  // Возвращает прямоугольники кнопок и рамку панели.
  function renderUpgradeMenu(g, layout, items) {
    g.fillStyle = COLOR_PANEL_BG;
    g.fillRect(layout.x, layout.y, layout.w, layout.h);
    g.lineWidth = 1;
    g.strokeStyle = COLOR_PANEL_BORDER;
    g.strokeRect(layout.x + 0.5, layout.y + 0.5, layout.w - 1, layout.h - 1);

    g.textAlign = 'left';
    g.textBaseline = 'middle';
    g.font = 'bold 19px Arial, sans-serif';
    g.fillStyle = COLOR_TEXT;
    g.fillText('Улучшения', layout.x + layout.pad, layout.titleY);

    const buttons = [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const rowY = layout.rowsTop + i * layout.rowH;
      const twoLines = layout.rowH >= 62;
      const nameY = rowY + layout.rowH / 2 - (twoLines ? 18 : 12);
      const hintY = rowY + layout.rowH / 2 + (twoLines ? 4 : 12);
      const hintY2 = twoLines ? hintY + 15 : undefined;

      g.textAlign = 'left';
      g.textBaseline = 'middle';
      g.font = 'bold 15px Arial, sans-serif';
      g.fillStyle = COLOR_TEXT;
      g.fillText(item.label, layout.x + layout.pad, nameY);

      g.font = '12px Arial, sans-serif';
      g.fillStyle = COLOR_HINT;
      fillHintText(
        g,
        item.hint,
        layout.x + layout.pad,
        hintY,
        layout.decX - layout.pad - 14,
        hintY2
      );

      const btnY = rowY + layout.rowH / 2 - layout.btnSize / 2;

      // Переключатель: одна кнопка «вкл/выкл» вместо пары «−»/«+».
      if (item.toggle) {
        const bw = Math.max(layout.btnSize * 1.7, 58);
        const bx = layout.incX + layout.btnSize - bw;
        drawPanelButton(g, bx, btnY, bw, layout.btnSize, item.on ? 'вкл' : 'выкл');
        buttons.push({
          id: item.id,
          action: 'toggle',
          x: bx,
          y: btnY,
          w: bw,
          h: layout.btnSize,
        });
        continue;
      }

      drawPanelButton(g, layout.decX, btnY, layout.btnSize, layout.btnSize, '−');
      drawPanelButton(g, layout.incX, btnY, layout.btnSize, layout.btnSize, '+');
      buttons.push({
        id: item.id,
        delta: -1,
        x: layout.decX,
        y: btnY,
        w: layout.btnSize,
        h: layout.btnSize,
      });
      buttons.push({
        id: item.id,
        delta: 1,
        x: layout.incX,
        y: btnY,
        w: layout.btnSize,
        h: layout.btnSize,
      });

      g.textAlign = 'center';
      g.font = 'bold 15px Arial, sans-serif';
      g.fillStyle = item.level >= UPGRADE_LEVEL_MAX ? COLOR_INDICATOR : COLOR_TEXT;
      g.fillText(
        item.level + '/' + UPGRADE_LEVEL_MAX,
        (layout.decX + layout.btnSize + layout.incX) / 2,
        rowY + layout.rowH / 2
      );
    }

    // Кнопка закрытия меню.
    const closeW = Math.min(180, layout.w - layout.pad * 2);
    const closeH = 28;
    const closeX = layout.x + (layout.w - closeW) / 2;
    const closeY = layout.footerY - closeH / 2;
    drawPanelButton(g, closeX, closeY, closeW, closeH, 'Закрыть');
    buttons.push({ action: 'close', x: closeX, y: closeY, w: closeW, h: closeH });

    return {
      buttons,
      panel: { x: layout.x, y: layout.y, w: layout.w, h: layout.h },
    };
  }

  // Рисует меню улучшений поверх кадра.
  function drawUpgradeMenu() {
    ctx.fillStyle = COLOR_OVERLAY;
    ctx.fillRect(0, 0, world.screenW, world.screenH);

    const items = Jumper.upgrades.getList();
    const layout = upgradeMenuLayout(items.length);
    const result = renderUpgradeMenu(ctx, layout, items);
    ui.upgradeButtons = result.buttons;
    ui.upgradePanel = result.panel;
  }

  // Рисует кнопку открытия меню улучшений: она поверх всего, поэтому меню
  // можно открыть и на экране завершения уровня.
  function drawMenuButton() {
    const W = world.screenW;
    const w = Math.max(76, Math.min(108, Math.round(W * 0.16)));
    const h = 28;
    const x = W - 12 - w;
    const y = 44;

    ctx.fillStyle = 'rgba(16, 20, 25, 0.65)';
    ctx.fillRect(x, y, w, h);
    ctx.lineWidth = 1;
    ctx.strokeStyle = COLOR_PANEL_BORDER;
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);

    ctx.fillStyle = COLOR_HUD_MAIN;
    ctx.font = '12px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('апгрейды', x + w / 2, y + h / 2 + 1);

    ui.menuButton = { x, y, w, h };
  }

  // Собирает полный кадр игры.
  function draw() {
    const cam = Math.round(world.cameraY);
    const camX = Math.round(world.cameraX);

    drawBackground();

    // Режим пустого фона: только заливка, без мира. Нужен для сравнения
    // стоимости самой игры и стоимости браузера (см. ?blank).
    if (world.blankMode) return;

    // Мир сдвинут по горизонтали: карта шире экрана.
    // Масштаб кадра: мир всегда в эталонных пикселях, экран показывает его
    // целиком — крупнее (десктоп) или мельче (телефон). Во время замаха
    // снайпера камера ещё и отъезжает: мир виден мельче, зато в кадр
    // влезают дуга полёта и квадрат вместе.
    // Сдвиг камеры задаётся после масштаба, поэтому в мировых пикселях.
    ctx.save();
    ctx.scale(world.viewScale * world.aimZoom, world.viewScale * world.aimZoom);
    ctx.translate(-camX, 0);

    drawHeightStripes(cam, camX);
    drawMapEdges(camX);
    drawIslands(cam);
    drawBlocks(cam);
    drawBoxes(cam);
    Jumper.boxes.bomb.drawBomb(cam);
    drawParticles(cam);
    Jumper.boxes.glow.drawBoxGlow();
    Jumper.boxes.black.drawPlatforms(cam);
    drawAbilityCircle(cam);
    drawTrail(cam);
    drawBall(cam);
    drawAbilityBalls(cam);
    drawAbilityLightning(cam);
    drawMiniBalls(cam);
    drawArcadeBalls(cam);
    Jumper.boxes.bomb.drawCircles(cam);
    Jumper.boxes.bomb.drawShards(cam);
    Jumper.boxes.last.drawBombs(cam);
    drawBonuses(cam);
    drawJumpDots(cam);
    drawPurpleIndicator(cam);
    drawPowerIndicator(cam);
    Jumper.boxes.bomb.drawStun(cam);
    Jumper.boxes.white.drawWhiteDot(cam);
    Jumper.boxes.white.drawDrill(cam);

    ctx.restore();

    // Прицел снайпера рисуется поверх мира, в экранных координатах:
    // камера во время замаха отъезжает, и мировые размеры превратились
    // бы в нечитаемые точки.
    drawAbilityAim();
    drawAbilityShots();

    // HUD рисуется поверх мира: иначе заливка края карты затирала бы
    // счётчик в левом верхнем углу.
    drawHud();

    // Вспышка и экран завершения рисуются поверх кадра, без сдвига мира.
    Jumper.boxes.bomb.drawFlash();

    if (ui.gameState === 'levelComplete') {
      drawLevelComplete();
    } else {
      ui.boxLevelButtons = [];
    }

    // Меню улучшений поверх кадра, кнопка открытия — поверх всего.
    if (ui.gameState === 'menu') {
      drawUpgradeMenu();
    } else {
      ui.upgradeButtons = [];
      ui.upgradePanel = null;
    }
    drawMenuButton();
  }

  Jumper.render = { draw };
})();
