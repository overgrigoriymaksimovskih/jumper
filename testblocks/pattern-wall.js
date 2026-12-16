window.Jumper = window.Jumper || {};

(() => {
  // ============================================================
  // ТЕСТ: СТЕНА ИЗ УЗОРОВ-РОМБОВ (экспериментальная механика)
  // ============================================================
  //
  // Эксперимент: стена собирается не кластерами, а цепочкой узоров.
  // Площадь узора рисуется «кистью» — ромбом порядка n (квадрат
  // 2n×2n со ступенчатыми углами, как в теореме об ацтекском ромбе).
  // Самый сильный тир уровня заменяет свою площадь большими квадратами:
  // замощения вокруг них нет. Рядом идёт узор-ромб, замощённый квадратами
  // следующего (меньшего) тира, и так до конца плана. Клетки ромба, не
  // закрытые квадратами, либо засыпаются обычными блоками 1×1, либо
  // остаются пустыми (см. FILL_LEFTOVER).
  //
  // Модуль полностью отдельный: старый генератор стены (src/units.js)
  // не тронут и работает как запасной путь. Откат:
  //   1) удалить папку testblocks;
  //   2) убрать одну строку <script> из index.html;
  //   3) вернуть вызов Jumper.units.buildWall в src/level.js.
  //
  // Включение: index.html?testblocks=1. Без флага игра как раньше.

  const { UNIT_TIER_LEVELS } = Jumper.config;

  // --- Настройки эксперимента ---
  // Сколько верхних рядов стены занимает пояс узоров. Ромб должен
  // помещаться в пояс целиком, поэтому его порядок не больше половины
  // высоты пояса.
  const BELT_ROWS = 12;
  // На сколько клеток ромб шире квадрата, который в него вписан.
  const RING_DEPTH = 2;
  // Зазор между соседними узорами (случайный).
  const GAP_MIN = 0;
  const GAP_MAX = 2;
  // Отступ от старта шарика: узоры рядом со стартом не ставим.
  const START_MARGIN = 3;
  // Засыпать ли клетки ромба, не закрытые квадратами: true — обычными
  // блоками 1×1, false — оставить пустыми (тогда видна ступенчатая
  // форма ромба, а пустоты становятся дырами в стене).
  const FILL_LEFTOVER = true;

  // План уровня: тиры по убыванию размера и сколько квадратов каждого
  // размера нужно на стене. Источник — UNIT_TIER_LEVELS: размер
  // открывается с unlockLevel, дальше каждые countStep уровней
  // добавляется ещё один квадрат, но не больше countMax.
  function planForLevel(levelNumber) {
    const plan = [];
    for (const entry of UNIT_TIER_LEVELS) {
      if (levelNumber < entry.unlockLevel) continue;
      const count = Math.min(
        entry.countMax,
        Math.floor((levelNumber - entry.unlockLevel) / entry.countStep) + 1
      );
      if (count <= 0) continue;
      plan.push({ size: entry.size, count });
    }
    plan.sort((a, b) => b.size - a.size);
    return plan;
  }

  // Общее количество усиленных блоков, нужное уровню.
  function unitCountForLevel(levelNumber) {
    let sum = 0;
    for (const item of planForLevel(levelNumber)) sum += item.count;
    return sum;
  }

  // Включён ли эксперимент: ?testblocks=1 в адресной строке.
  function enabled() {
    try {
      const params = new URLSearchParams(window.location.search);
      const value = params.get('testblocks');
      return value !== null && value !== '0' && value !== 'false';
    } catch (err) {
      return false;
    }
  }

  // Чем засыпать остатки ромба. Значение можно переопределить из адресной
  // строки: ?testblocks=1&fill=0 — остаются пустыми (видна форма ромба),
  // ?testblocks=1&fill=1 — засыпаются обычными блоками.
  function fillLeftover() {
    try {
      const params = new URLSearchParams(window.location.search);
      const value = params.get('fill');
      if (value === null) return FILL_LEFTOVER;
      return value !== '0' && value !== 'false';
    } catch (err) {
      return FILL_LEFTOVER;
    }
  }

  // Ромб порядка n: ряды 2, 4, ..., 2n, 2n, ..., 4, 2. Каждый ряд —
  // сплошной отрезок, ряды смещены к центру. Это и есть ступенчатая
  // форма, которую рисует кисть-замощение.
  function diamondRows(n) {
    const info = [];
    for (let i = 0; i < 2 * n; i++) {
      const k = Math.min(i, 2 * n - 1 - i);
      info.push({ r: i, start: n - 1 - k, len: 2 * (k + 1) });
    }
    return info;
  }

  // Замощает ромб порядка n квадратами размера size. Квадраты стоят на
  // решётке: их верхние левые углы отличаются на целое число клеток по
  // обеим осям, поэтому они не перекрываются и пятно читается ромбом.
  // Решётка перебирается по всем сдвигам и выбирается та, что закрывает
  // ромб плотнее всего.
  //
  // Возвращает список положений квадратов (до limit штук).
  function packDiamond(n, size, limit) {
    const info = diamondRows(n);
    const span = 2 * n;
    let best = [];

    for (let rowPhase = 0; rowPhase < size; rowPhase++) {
      for (let colPhase = 0; colPhase < size; colPhase++) {
        const placed = [];
        for (let row = rowPhase; row + size <= span; row += size) {
          // Диапазон колонок, где квадрат целиком помещается в этой полосе.
          let lo = 0;
          let hi = span - size;
          for (let i = 0; i < size; i++) {
            const line = info[row + i];
            lo = Math.max(lo, line.start);
            hi = Math.min(hi, line.start + line.len - size);
          }
          if (hi < lo) continue;
          for (let col = colPhase; col <= hi; col += size) {
            if (col < lo) continue;
            placed.push({ col, row });
            if (placed.length >= limit) break;
          }
          if (placed.length >= limit) break;
        }
        if (placed.length > best.length) best = placed;
        if (best.length >= limit) return best.slice(0, limit);
      }
    }
    return best;
  }

  // Собирает стену из узоров. Контракт тот же, что у Jumper.units.buildWall:
  // на входе параметры карты, на выходе { units, blocks }.
  function buildPatternWall(opts) {
    const {
      cols,
      rows,
      topY,
      cell,
      gap,
      blockSize,
      random,
      levelNumber,
      occupied,
      startCol,
    } = opts;

    const units = [];
    const blocks = [];
    const taken = new Uint8Array(cols * rows);
    if (occupied) taken.set(occupied);

    const start = startCol === undefined ? Math.floor(cols / 2) : startCol;
    const plan = planForLevel(levelNumber);

    // Пояс узоров: верхние ряды стены. Ромб должен в него помещаться
    // целиком, поэтому его порядок ограничен половиной высоты пояса.
    const belt = Math.min(rows, BELT_ROWS);
    const maxOrder = Math.max(1, Math.floor(belt / 2));

    // Цепочка узоров идёт слева направо.
    let cursor = 0;

    const randomGap = () => GAP_MIN + Math.floor(random() * (GAP_MAX - GAP_MIN + 1));

    // Свободен ли прямоугольник клеток.
    function isFree(col, row, width, height) {
      if (col < 0 || col + width > cols || row < 0 || row + height > rows) return false;
      for (let r = row; r < row + height; r++) {
        for (let c = col; c < col + width; c++) {
          if (taken[r * cols + c]) return false;
        }
      }
      return true;
    }

    // Узор не должен накрывать старт шарика.
    function farFromStart(col, width) {
      return !(col <= start + START_MARGIN && col + width > start - START_MARGIN);
    }

    // Ставит квадрат размера size и отмечает его клетки занятыми.
    function placeUnit(col, row, size) {
      const unit = Jumper.units.createUnit(
        col, row, size, topY, cell, gap, Jumper.units.livesFor(size)
      );
      units.push(unit);
      for (let r = row; r < row + size; r++) {
        for (let c = col; c < col + size; c++) {
          taken[r * cols + c] = 1;
        }
      }
      return unit;
    }

    // Ищет колонку, где узор размера width помещается: сначала от текущей
    // позиции цепочки, потом дальше по карте. Так цепочка перешагивает
    // ящики и острова, не ломаясь. Если дальше места нет — ищутся пропуски
    // перед цепочкой, начиная с самых близких к её концу.
    function findSpot(row, width, height) {
      for (let col = cursor; col + width <= cols; col++) {
        if (!farFromStart(col, width)) continue;
        if (isFree(col, row, width, height)) return col;
      }
      for (let col = cursor - 1; col >= 0; col--) {
        if (!farFromStart(col, width)) continue;
        if (isFree(col, row, width, height)) return col;
      }
      return -1;
    }

    // Квадраты тира подряд: запасной путь, когда в ромбы не влезает.
    // Возвращает, сколько квадратов удалось поставить.
    function placeRow(count, size) {
      let left = count;
      while (left > 0) {
        const col = findSpot(0, size, size);
        if (col < 0) break;
        placeUnit(col, 0, size);
        cursor = col + size + randomGap();
        left--;
      }
      return count - left;
    }

    // --- Цепочка тиров: от самого сильного к самому слабому ---
    for (let i = 0; i < plan.length; i++) {
      const tier = plan[i];
      let rest = tier.count;

      // Самый сильный тир: площадь замощения заменяется большими
      // квадратами — ромба вокруг них нет.
      if (i === 0) {
        placeRow(rest, tier.size);
        continue;
      }

      // Остальные тиры: узор-ромб, замощённый квадратами этого тира.
      const order = Math.max(1, Math.min(maxOrder, tier.size + RING_DEPTH));
      const info = diamondRows(order);
      const span = 2 * order;

      while (rest > 0) {
        // Ромб должен целиком поместиться в свободные клетки.
        let col = -1;
        for (let c = cursor; c + span <= cols; c++) {
          if (!farFromStart(c, span)) continue;
          let free = true;
          for (let r = 0; r < info.length && free; r++) {
            const line = info[r];
            for (let x = c + line.start; x < c + line.start + line.len; x++) {
              if (taken[r * cols + x]) { free = false; break; }
            }
          }
          if (free) { col = c; break; }
        }
        if (col < 0) break;

        const packed = packDiamond(order, tier.size, rest);
        if (!packed.length) break;
        for (const item of packed) placeUnit(col + item.col, item.row, tier.size);

        // Клетки ромба, не закрытые квадратами: засыпаются обычными
        // блоками или остаются пустыми. В обоих случаях клетки считаются
        // занятыми — иначе их засыпал бы финальный проход по стене.
        const fill = fillLeftover();
        for (let r = 0; r < info.length; r++) {
          const line = info[r];
          for (let x = col + line.start; x < col + line.start + line.len; x++) {
            if (taken[r * cols + x]) continue;
            taken[r * cols + x] = 1;
            if (!fill) continue;
            blocks.push({
              x: x * cell,
              y: topY + r * cell,
              width: blockSize,
              height: blockSize,
              hp: 1,
              maxHp: 1,
            });
          }
        }

        cursor = col + span + randomGap();
        rest -= packed.length;
      }

      // Ромбов не хватило: остаток тира ставим квадратами подряд, чтобы
      // количество усиленных блоков на уровне всегда совпадало с планом.
      if (rest > 0) placeRow(rest, tier.size);
    }

    // Остальные клетки — обычные одиночные блоки.
    for (const unit of units) {
      for (const b of Jumper.units.blocksForUnit(unit, topY, cell, blockSize)) blocks.push(b);
    }
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        if (taken[row * cols + col]) continue;
        blocks.push({
          x: col * cell,
          y: topY + row * cell,
          width: blockSize,
          height: blockSize,
          hp: 1,
          maxHp: 1,
        });
      }
    }

    return { units, blocks };
  }

  Jumper.testblocks = {
    buildPatternWall,
    planForLevel,
    unitCountForLevel,
    enabled,
  };
})();
