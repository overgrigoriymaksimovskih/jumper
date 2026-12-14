window.Jumper = window.Jumper || {};

(() => {
  const {
    ABILITY_CHARGE_MS,
    ABILITY_LIGHTNING_MARKS,
    ABILITY_MARK_RADIUS_RATIO,
    ABILITY_MARK_LIFETIME_MS,
    ABILITY_MARK_LIFETIME_RANDOM_MS,
    ABILITY_MARK_WARN_MS,
    ABILITY_STRIKE_INTERVAL_MS,
    ABILITY_LIGHTNING_MS,
    ABILITY_LIGHTNING_LINGER_MS,
    ABILITY_LIGHTNING_ZIG_SPACING,
    ABILITY_LIGHTNING_ZIG_MIN,
    ABILITY_LIGHTNING_ZIG_MAX,
    ABILITY_LIGHTNING_ZIG_AMP,
    ABILITY_LIGHTNING_BLOCK_RADIUS,
    ABILITY_LIGHTNING_MAX_BLOCKS,
    ABILITY_STRIKE_HOLD_MS,
    blinkRate,
    GRAVITY,
    MAX_FALL_SPEED,
  } = Jumper.config;
  const { world, level, fx, ball } = Jumper.state;

  // Допуск, в пределах которого метка считается стоящей на опоре.
  const MARK_SUPPORT_EPS = 2;

  // Активна ли молния: её включил ящик «Молния», и время ещё не вышло.
  function isEnabled() {
    return fx.ability.active;
  }

  // Сколько миллисекунд осталось до конца эффекта.
  function timeLeft() {
    return Math.max(0, fx.ability.timeLeft);
  }

  // Включает молнию на указанное время: это делает ящик «Молния».
  //
  // Заряд копится фиксированное время, остальное время эффекта игрок
  // тратит на метки и на разряд.
  function activate(durationMs) {
    const a = fx.ability;
    const duration = Math.max(1, Math.round(durationMs));
    // Новый запуск начинается с чистого листа: старые метки и старый
    // заряд не мешают новому циклу.
    resetCycle();
    a.active = true;
    // Отсчёт времени ещё не идёт: он стартует с последней метки.
    a.started = false;
    a.durationMs = duration;
    a.timeLeft = duration;
    a.chargeMs = ABILITY_CHARGE_MS;
  }

  // Выключает молнию: время эффекта вышло.
  function deactivate() {
    fx.ability.active = false;
    fx.ability.started = false;
    fx.ability.timeLeft = 0;
    resetCycle();
  }

  // Живые метки: провалившиеся под стену и истёкшие по таймеру в разряде
  // не участвуют.
  function liveMarks() {
    return fx.ability.marks.filter((m) => m.alive);
  }

  // Сколько меток ещё живо: их не меньше двух, иначе соединять нечего.
  function aliveCount() {
    let n = 0;
    for (const m of fx.ability.marks) {
      if (m.alive) n += 1;
    }
    return n;
  }

  // Сбрасывает абилку в исходное состояние: заряд пуст, меток нет.
  function resetCycle() {
    const a = fx.ability;
    a.charge = 0;
    a.armed = false;
    a.marks.length = 0;
    a.dropsLeft = 0;
    a.lightning = null;
    a.phase = 'idle';
    a.strikeMs = 0;
    a.strikeTimer = 0;
  }

  // Публичный сброс: новый уровень начинается с пустым зарядом.
  function reset() {
    resetCycle();
    fx.ability.active = false;
    fx.ability.started = false;
    fx.ability.timeLeft = 0;
    fx.ability.durationMs = 0;
    fx.ability.chargeMs = 0;
  }

  // Ставит метку на месте удара шарика: маленький шарик с молнией.
  //
  // support — прямоугольник, по которому шарик ударил. Метка кладётся на
  // его верх и прижимается к его краям: шарик может ударить углом блока,
  // и метка не должна сразу соскальзывать с него.
  //
  // Метка сразу получает физику: она падает под тяжестью с первого кадра
  // и оседает на ближайшем блоке под собой. Висит в воздухе она только
  // до первого обновления.
  //
  // У каждой метки свой таймер жизни: базовое время плюс случайная
  // добавка, поэтому метки гаснут не одновременно.
  function placeMark(x, support) {
    const a = fx.ability;
    const radius = ball.radius * ABILITY_MARK_RADIUS_RATIO;
    const left = support.x + radius;
    const right = support.x + support.width - radius;
    const markX = right > left
      ? Math.max(left, Math.min(right, x))
      : support.x + support.width / 2;
    a.marks.push({
      x: markX,
      // Метка кладётся на поверхность: её центр на радиус выше точки удара.
      y: support.y - radius,
      vy: 0,
      radius,
      alive: true,
      // Метка ещё не стоит: она падает, пока не найдёт опору.
      resting: false,
      // Опора, на которой метка лежит.
      support: null,
      // Сколько метке ещё жить: таймер тикает, как у техно-ящика.
      lifeMs: ABILITY_MARK_LIFETIME_MS + Math.random() * ABILITY_MARK_LIFETIME_RANDOM_MS,
      // Фаза мигания перед исчезновением и её случайный сдвиг: метки
      // мигают вразнобой, а не синхронно.
      blinkPhase: 0,
      blinkOffset: Math.random(),
    });
  }

  // Удар шарика о опору: ставит метку.
  function onImpact(x, support) {
    const a = fx.ability;
    if (a.phase !== 'idle') return;
    // Метки ставятся только по заряженному шарику.
    if (!a.armed || a.dropsLeft <= 0) return;
    placeMark(x, support);
    a.dropsLeft -= 1;
    if (a.dropsLeft <= 0) {
      // Третья метка поставлена: с этого момента идёт отсчёт времени
      // эффекта, и цикл начинается — молния бьёт с частотой.
      a.started = true;
      a.phase = 'strike';
      a.strikeMs = ABILITY_STRIKE_HOLD_MS;
    }
  }

  // Ищет опору под меткой: самый верхний прямоугольник, чей верх не выше
  // заданной отметки.
  //
  // Блоки ищутся только по колонкам рядом с меткой: на широком уровне
  // блоков тысячи, полный перебор в каждом шаге тормозил бы игру.
  function supportUnder(x, radius, minTop) {
    const cell = Jumper.utils.cellSize();
    const map = columnIndex();
    let best = null;
    const c0 = Math.floor((x - radius) / cell) - 1;
    const c1 = Math.floor((x + radius) / cell) + 1;
    for (let c = c0; c <= c1; c++) {
      const list = map.get(c);
      if (!list) continue;
      for (const b of list) {
        if (b.x + b.width < x - radius || b.x > x + radius) continue;
        if (b.y < minTop) continue;
        if (!best || b.y < best.y) best = b;
      }
    }
    // Ящики, платформы и острова в индексе нет: их мало, перебираем напрямую.
    for (const list of [level.boxes, level.platforms, level.islands]) {
      for (const r of list) {
        if (r.x + r.width < x - radius || r.x > x + radius) continue;
        if (r.y < minTop) continue;
        if (!best || r.y < best.y) best = r;
      }
    }
    return best;
  }

  // Обновляет метки: таймер жизни, мигание перед исчезновением и падение,
  // если под меткой рушат блоки.
  function updateMarks(dt) {
    const a = fx.ability;
    for (const m of a.marks) {
      if (!m.alive) continue;

      // Таймер жизни: метка гаснет сама, как техно-ящик перед сменой.
      m.lifeMs -= dt;
      if (m.lifeMs <= 0) {
        m.alive = false;
        continue;
      }
      // Мигание перед исчезновением: в начале окна редко, к концу быстро.
      if (m.lifeMs <= ABILITY_MARK_WARN_MS) {
        const rate = blinkRate(ABILITY_MARK_WARN_MS - m.lifeMs, ABILITY_MARK_WARN_MS);
        m.blinkPhase = (m.blinkPhase + (dt / 1000) * rate) % 1;
      }

      if (m.resting) {
        // Опора на месте: метка просто стоит.
        const support = supportUnder(
          m.x,
          m.radius,
          m.y + m.radius - MARK_SUPPORT_EPS
        );
        if (support && support.y <= m.y + m.radius + MARK_SUPPORT_EPS) {
          m.support = support;
          continue;
        }
        // Опоры больше нет: метка проваливается.
        m.resting = false;
        m.vy = 0;
        continue;
      }

      const prevBottom = m.y + m.radius;
      m.vy += GRAVITY;
      if (m.vy > MAX_FALL_SPEED) m.vy = MAX_FALL_SPEED;
      m.y += m.vy;
      const bottom = m.y + m.radius;

      const support = supportUnder(
        m.x,
        m.radius,
        prevBottom - MARK_SUPPORT_EPS
      );
      if (support && support.y <= bottom + MARK_SUPPORT_EPS) {
        m.y = support.y - m.radius;
        m.vy = 0;
        m.resting = true;
        m.support = support;
        continue;
      }

      // Метка провалилась под стену: она исчезает.
      if (m.y > world.groundY) m.alive = false;
    }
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

  // Строит зигзаг разряда между двумя точками.
  //
  // Зигзаг настоящий: разряд отходит от прямой то в одну сторону, то в
  // другую. Именно по зигзагу молния выжигает стену. Глубина зуба
  // одинаковая на всём разряде, а число зубцов зависит только от длины
  // пути: разброс меток по высоте на силу удара не влияет.
  //
  // Концы разряда идут точно по меткам, а сама ломаная уходит вбок от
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

  // Сколько зубцов делает разряд на участке пути.
  //
  // Зубцы идут через одинаковое расстояние, поэтому длинный путь
  // получает больше зубцов, но выглядит так же, как короткий: иначе
  // на длинном разряде зубцы разбегаются и он смотрится прямой, а на
  // коротком слипаются и выглядят частоколом.
  //
  // Зубцы стоят на границах отрезков: отрезков на участке
  // round(len / SPACING), зубцов на одного меньше — первый и последний
  // отрезки идут от метки к первому зубцу и от последнего зубца к метке.
  function zigCount(len) {
    const steps = Math.round(len / ABILITY_LIGHTNING_ZIG_SPACING);
    return Math.max(
      ABILITY_LIGHTNING_ZIG_MIN,
      Math.min(
        ABILITY_LIGHTNING_ZIG_MAX,
        steps - 1
      )
    );
  }

  // Рисунок зигзага: где стоят зубцы и насколько они глубокие.
  //
  // Рисунок случайный, иначе разряд выглядит расчёсанным гребнем. Он
  // готовится один раз на участок пути и используется и для отбора
  // блоков, и для самого разряда — иначе удар и его разрез считались бы
  // по разным рисункам.
  //
  // count — сколько зубцов на участке пути.
  function zigPattern(count) {
    const n = Math.max(1, Math.round(count));
    const pts = [];
    // Зубцы стоят равномерно, но со сдвигом: иначе выглядят расчёсанным
    // гребнем.
    const step = 1 / (n + 1);
    for (let i = 0; i < n; i++) {
      // Глубина зубца: у всех разная, изредка попадается резкий выброс —
      // именно он делает разряд похожим на молнию, а не на пилу.
      const deep = Math.random() < 0.15
        ? 1.6 + Math.random() * 0.7
        : 0.3 + Math.random() * 0.9;
      // Сторона зигзага чередуется.
      const side = i % 2 === 0 ? -1 : 1;
      // Место зубца: равномерная сетка со случайным сдвигом.
      const t = (i + 1) * step + (Math.random() - 0.5) * 0.9 * step;
      pts.push({ t, off: side * deep });
    }
    return pts;
  }

  // Путь разряда целиком: от первой метки к последней через
  // промежуточные. Разряд ограничен метками: за последней он не идёт.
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

  // Базовые линии разряда: прямые отрезки между метками. Зигзаг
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

  // Отбор блоков, до которых разряд может дотянуться.
  //
  // Зубец зигзага уходит вбок от базовой линии не дальше, чем на reach,
  // а базовая линия на всю пару меток одна. Значит, блок, который от
  // базы дальше, разряд не заденет.
  //
  // Отбор считается один раз: дальше перебираются только отобранные
  // блоки и только их отрезки пути. Без этого длинный разряд стоил бы
  // десятки миллисекунд на каждый перебор.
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

  // Молния бьёт между метками: она соединяет их и выбивает блоки на своём
  // пути.
  function startLightning() {
    const a = fx.ability;
    const resting = liveMarks();
    // Разряд идёт слева направо: так видно, что он соединяет метки.
    resting.sort((p, q) => p.x - q.x);

    if (resting.length < 2) {
      // Одна метка: соединять нечего, разряда нет.
      resetCycle();
      return;
    }

    // Рисунок зигзага на каждый участок пути: свой, чтобы разряды не
    // выглядели одинаковыми. Число зубцов — от длины участка: зубцы идут
    // через одинаковое расстояние, поэтому короткий и длинный разряды
    // выглядят одинаково плотно.
    const patterns = [];
    for (let i = 0; i + 1 < resting.length; i++) {
      const dx = resting[i + 1].x - resting[i].x;
      const dy = resting[i + 1].y - resting[i].y;
      patterns.push(zigPattern(zigCount(Math.sqrt(dx * dx + dy * dy))));
    }

    // База разряда и отрезки пути по ней: по базе отбираются блоки, до
    // которых разряд дотянется.
    const bases = boltBases(resting);
    const { segBase } = boltPath(resting, patterns, ABILITY_LIGHTNING_ZIG_AMP);
    const groups = segmentsByBase(segBase, bases.length / 4);

    // Дальний вылет разряда от базы: по нему отбираются блоки, до которых
    // разряд может дотянуться. Глубина зигзага фиксированная, поэтому
    // дальше этого вылета разряд не заденет ни одного блока.
    let maxOff = 0;
    for (const p of patterns) {
      for (const q of p) maxOff = Math.max(maxOff, Math.abs(q.off));
    }
    let reach = maxOff * ABILITY_LIGHTNING_ZIG_AMP + ABILITY_LIGHTNING_BLOCK_RADIUS;
    for (let i = 0; i + 1 < resting.length; i++) {
      const wide = makeBolt(
        resting[i].x, resting[i].y, resting[i + 1].x, resting[i + 1].y,
        patterns[i], ABILITY_LIGHTNING_ZIG_AMP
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

    // Путь разряда: зигзаг от первой метки к последней через
    // промежуточные. Разряд ограничен метками: за последней он не
    // идёт. Глубина зубьев фиксированная: разряд выглядит одинаково
    // на любом расстоянии, а разница высот между метками на силу удара
    // не влияет.
    const { path } = boltPath(resting, patterns, ABILITY_LIGHTNING_ZIG_AMP);
    const { segLen, total } = pathMetrics(path);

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
    // Предел силы: молния ломает не больше блоков, чем положено.
    // Лишние блоки остаются целыми, но зигзаг от этого не сплющивается:
    // вид разряда не зависит от того, сколько блоков он задел.
    if (candidates.length > ABILITY_LIGHTNING_MAX_BLOCKS) {
      candidates.length = ABILITY_LIGHTNING_MAX_BLOCKS;
    }
    a.lightning = {
      path,
      segLen,
      total,
      pending: candidates,
      elapsed: 0,
      head: 0,
      // Сколько миллисекунд разряд висит на месте, дойдя до последней
      // метки.
      hold: 0,
      // Длительность анимации одного удара.
      duration: ABILITY_LIGHTNING_MS,
    };
    a.phase = 'lightning';
  }

  // Анимация молнии: разряд проходит по своему пути и ломает блоки.
  function updateLightning(dt) {
    const a = fx.ability;
    const L = a.lightning;
    if (!L) return;
    L.elapsed += dt;
    const t = Math.min(1, L.elapsed / L.duration);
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

    // Анимация кончилась: разряд дошёл до последней метки и ещё короткое
    // время висит на месте. Без этой паузы молния гаснет за пару кадров
    // до последнего шарика, и кажется, что она до него не доходит.
    if (L.elapsed >= L.duration) {
      L.head = L.total;
      L.hold += dt;
      if (L.hold >= ABILITY_LIGHTNING_LINGER_MS) {
        a.lightning = null;
        a.phase = 'cycle';
        a.strikeTimer = ABILITY_STRIKE_INTERVAL_MS;
      }
    }
  }

  // Индекс блоков по колонкам: опора под меткой ищется только рядом с
  // ней, а не по всей карте. На широком уровне блоков тысячи, и полный
  // перебор в каждом шаге тормозил бы игру.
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

  // Обновляет всю абилку: заряд, метки и разряд.
  function updateAbility(dt) {
    const a = fx.ability;
    if (!isEnabled()) {
      // Молния не активна: всё сбрасывается, ждём нового ящика.
      if (a.phase !== 'idle' || a.charge > 0 || a.marks.length > 0) resetCycle();
      return;
    }

    // Время эффекта тикает только после постановки последней метки:
    // до неё молния вооружается, и ждать её не нужно. Когда время
    // кончилось, молния гаснет вместе с метками и зарядом.
    if (a.started) {
      a.timeLeft -= dt;
      if (a.timeLeft <= 0) {
        deactivate();
        return;
      }
    }

    // Метки живут всегда: они падают под тяжестью с первого кадра после
    // постановки, оседают на блоке и тикают своим таймером жизни.
    updateMarks(dt);

    if (a.phase === 'idle') {
      // Копится заряд на шарике. Заряд всегда одинаковый: прокачка
      // ящика удлиняет сам разряд, а не ожидание.
      if (!a.armed) {
        a.charge += dt / Math.max(1, a.chargeMs);
        if (a.charge >= 1) {
          a.charge = 1;
          a.armed = true;
          a.dropsLeft = ABILITY_LIGHTNING_MARKS;
        }
      }
      return;
    }

    // Цикл идёт: метки могли истекнуть по таймеру или провалиться под
    // стену. Соединять меньше двух меток нечего — цикл закончен.
    if (aliveCount() < 2) {
      resetCycle();
      return;
    }

    if (a.phase === 'strike') {
      // Пауза перед первым ударом: игрок видит метки и то, куда ударит молния.
      a.strikeMs -= dt;
      if (a.strikeMs <= 0) startLightning();
      return;
    }

    if (a.phase === 'lightning') {
      updateLightning(dt);
      return;
    }

    // Фаза «цикл»: молния бьёт с своей частотой и не ждёт, когда шарик
    // что-то сломает.
    a.strikeTimer -= dt;
    if (a.strikeTimer <= 0) startLightning();
  }

  Jumper.ability = {
    isEnabled,
    activate,
    deactivate,
    timeLeft,
    onImpact,
    updateAbility,
    reset,
  };
})();
