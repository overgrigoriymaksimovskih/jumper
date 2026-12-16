window.Jumper = window.Jumper || {};

(() => {
  // ============================================================
  // ТЕСТ: СТЕНА ИЗ УЗОРОВ-РОМБОВ (экспериментальная механика)
  // ============================================================
  //
  // Эксперимент: стена собирается не кластерами, а цепочкой узоров.
  // Площадь замощения рисуется «кистью» — ромбом порядка n (квадрат
  // 2n×2n со ступенчатыми углами, как в теореме об ацтекском ромбе).
  // Когда доходит до самого сильного тира, запланированного на уровне,
  // эта площадь заменяется самым большим квадратом; рядом создаётся
  // новый узор, который замощается следующим (меньшим) тиром, и так
  // далее. Клетки узора, не закрытые квадратами, либо засыпаются
  // обычными блоками 1×1, либо остаются пустыми (см. FILL_LEFTOVER).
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
  // Сколько верхних рядов стены занимает пояс узоров.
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

  // Ромб порядка n: ряды 2, 4, ..., 2n, 2n, ..., 4, 2. Каждый ряд —
  // сплошной отрезок, ряды смещены к центру. Это и есть ступенчатая
  // форма, которую рисует кисть-замощение.
  function diamondRows(n) {
    const info = [];
    for (let i = 0; i < 2 * n; i++) {
      const k = Math.min(i, 2 * n - 1 - i);
      info.push({ start: n - 1 - k, len: 2 * (k + 1) });
    }
    return info;
  }

  // Ставит квадраты размера size внутрь ромба порядка n. Квадраты идут
  // полосами высотой size, полосы берутся от середины ромба к краям,
  // внутри полосы квадраты встают по центру — так пятно квадратов
  // читается ромбом. Возвращает список положений.
  function packDiamond(n, size, limit) {
    const info = diamondRows(n);
    const span = 2 * n;
    const used = new Uint8Array(span * span);
    const placed = [];

    // Полосы ромба: от середины к краям.
    const bands = [];
    for (let band = 0; band * size < span; band++) {
      const row0 = band * size;
      if (row0 + size > span) break;
      const center = row0 + size / 2;
      bands.push({ row0, center, distance: Math.abs(center - span / 2) });
    }
    bands.sort((a, b) => a.distance - b.distance);

    for (const band of bands) {
      if (placed.length >= limit) break;
      const row0 = band.row0;

      // Диапазон колонок, где квадрат целиком помещается в этой полосе.
      let lo = 0;
      let hi = span - size;
      for (let r = row0; r < row0 + size; r++) {
        lo = Math.max(lo, info[r].start);
        hi = Math.min(hi, info[r].start + info[r].len - size);
      }
      if (hi < lo) continue;

      const capacity = Math.floor((hi - lo + size) / size);
      const need = Math.min(capacity, limit - placed.length);
      if (need <= 0) continue;

      const width = need * size;
      const first = lo + Math.floor(((hi + size) - lo - width) / 2);
      for (let i = 0; i < need; i++) {
        const col = first + i * size;
        placed.push({ col, row: row0 });
        for (let r = row0; r < row0 + size; r++) {
          for (let c = col; c < col + size; c++) used[r * span + c] = 1;
        }
      }
    }
    return placed;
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
    if (!plan.length) return { units, blocks };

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
    // ящики и острова, не ломаясь.
    function findSpot(row, width, height) {
      for (let col = cursor; col + width <= cols; col++) {
        if (!farFromStart(col, width)) continue;
        if (isFree(col, row, width, height)) return col;
      }
      return -1;
    }

    // --- Самое сильное: площадь замощения заменяется большими квадратами ---
    // Самый крупный тир уровня идёт первым: его квадраты стоят рядом друг
    // с другом без ромба вокруг — замощение здесь просто заменено.
    const strongest = plan[0];
    // Большой квадрат стоит по середине пояса, как и узоры-ромбы.
    const strongRow = Math.max(0, Math.floor((belt - strongest.size) / 2));
    let left = strongest.count;
    while (left > 0) {
      const col = findSpot(strongRow, strongest.size, strongest.size);
      if (col < 0) break;
      placeUnit(col, strongRow, strongest.size);
      cursor = col + strongest.size + randomGap();
      left--;
    }

    // --- Дальше: узоры-ромбы, замощённые следующим (меньшим) тиром ---
    for (let i = 1; i < plan.length; i++) {
      const tier = plan[i];
      const order = Math.max(1, Math.min(maxOrder, tier.size + RING_DEPTH));
      const info = diamondRows(order);
      let rest = tier.count;

      while (rest > 0) {
        // Ромб должен целиком поместиться в свободные клетки.
        let col = -1;
        for (let c = cursor; c + 2 * order <= cols; c++) {
          if (!farFromStart(c, 2 * order)) continue;
          let free = true;
          for (let r = 0; r < info.length && free; r++) {
            const row = info[r];
            for (let x = c + row.start; x < c + row.start + row.len; x++) {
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
          const row = info[r];
          for (let x = col + row.start; x < col + row.start + row.len; x++) {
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

        cursor = col + 2 * order + randomGap();
        rest -= packed.length;
      }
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
