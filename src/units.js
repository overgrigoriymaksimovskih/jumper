window.Jumper = window.Jumper || {};

(() => {
  const {
    UNIT_BY_SIZE,
    UNIT_TIER_LEVELS,
    UNIT_SHELL_LAYERS,
    UNIT_BUDGET_START,
    UNIT_BUDGET_RATIO,
    UNIT_BUDGET_POWER,
    UNIT_BUDGET_SMALL_SHARE,
    UNIT_BUDGET_SMALL_MAX,
    UNIT_AREA_START_MARGIN,
    UNIT_AREA_GAP,
    LEVEL_MIN,
    LEVEL_MAX,
  } = Jumper.config;

  // ============================================================
  // ЮНИТЫ: УКРУПНЁННЫЕ БЛОКИ СТЕНЫ, УРОН И РАСПАД
  // ============================================================
  //
  // Юнит — это квадрат из клеток: 2×2, 3×3, 4×4, 5×5 или 6×6. Жизни
  // юнита равны числу его единичных клеток: 2×2 — четыре жизни, 3×3 —
  // девять, 6×6 — тридцать шесть. Каждый удар снимает столько жизней,
  // сколько единичных клеток он накрыл: обычный удар накрывает одну
  // клетку, сильный — сразу несколько.
  //
  // Юнит состоит из обычных блоков-клеток: ими считают урон, по ним
  // строятся индексы колонок и работают остальные механики. Одиночные
  // клетки стены остаются простыми блоками без юнита.

  // Счётчик идентификаторов: он нужен только для отладки.
  let nextUnitId = 1;

  // Создаёт юнит: квадрат со стороной size клеток и заданным числом жизней.
  // Юнит занимает столько же места, сколько занимали бы его клетки по
  // отдельно: края клеток у него общие, зазор — только внешний.
  function createUnit(col, row, size, topY, cell, gap, lives) {
    return {
      id: nextUnitId++,
      col,
      row,
      size,
      x: col * cell,
      y: topY + row * cell,
      width: size * cell - gap,
      height: size * cell - gap,
      lives,
      maxLives: lives,
      // Что показывает счётчик: обновляется после отскока от удара.
      shownLives: lives,
      // Метка времени начала импульса от удара (-1 — импульса нет).
      hitAnimAt: -1,
      flashUntil: 0,
      // Вспышка жёлтым после взрыва: пережил юнит удар — вспыхнул.
      flashYellowUntil: 0,
    };
  }

  // Жизни юнита: столько, сколько в нём единичных блоков. 2×2 — четыре,
  // 3×3 — девять, 6×6 — тридцать шесть. Размер не меняет прочность по
  // уровням: у юнита всегда ровно столько жизней, сколько в нём клеток.
  function livesFor(size) {
    const tier = UNIT_BY_SIZE.get(size);
    return tier ? tier.lives : size * size;
  }

  // Цветовой уровень юнита по его размеру.
  function tierFor(size) {
    return UNIT_BY_SIZE.get(size) || UNIT_BY_SIZE.get(1);
  }

  // Слои оболочки вокруг ядра размера size: цепочка размеров от ядра
  // наружу. Вариант выбирается случайно, вес варианта задаёт, как часто
  // он выпадает: полная пирамида встречается чаще простой оболочки.
  function shellLayersFor(size, random) {
    const variants = UNIT_SHELL_LAYERS[size] || [];
    if (!variants.length) return [];
    let total = 0;
    for (const variant of variants) total += variant.weight || 1;
    let pick = random() * total;
    for (const variant of variants) {
      pick -= variant.weight || 1;
      if (pick < 0) return variant.layers;
    }
    return variants[variants.length - 1].layers;
  }

  // Дети юнита: самые крупные куски, на которые он распадается.
  //   Чётный размер делится на четыре равные части вдвое меньше:
  //   2×2 — четыре 1×1, 4×4 — четыре 2×2, 6×6 — четыре 3×3.
  //   Нечётный размер на равные части не делится, поэтому от него
  //   отделяется один крупный кусок (size-1)×(size-1), а остаток
  //   рассыпается по 1×1: 3×3 — один 2×2 и пять 1×1,
  //   5×5 — один 4×4 и девять 1×1.
  // Каждый ребёнок получает полные жизни своего размера: столько, сколько
  // в нём единичных блоков. Сумма жизней детей равна жизни родителя.
  //
  // Нечётный юнит отдаёт крупный кусок (size−1)×(size−1) и остаток по
  // 1×1. Кусок встаёт не в левый верхний угол, а прижимается к соседям:
  // по горизонтали — к самому крепкому соседу слева или справа, по
  // вертикали — к самому крепкому сверху или снизу. Если соседа нет,
  // кусок остаётся в левом верхнем углу.
  function splitUnit(units, unit, topY, cell, gap) {
    const children = [];
    const size = unit.size;
    if (size < 2) return children;

    // Чётный размер — четыре равные части вдвое меньше.
    if (size % 2 === 0) {
      const half = size / 2;
      for (let dy = 0; dy < 2; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          children.push(createUnit(
            unit.col + dx * half,
            unit.row + dy * half,
            half,
            topY,
            cell,
            gap,
            livesFor(half)
          ));
        }
      }
      return children;
    }

    // Нечётный размер — один крупный кусок, остаток по 1×1.
    const big = size - 1;
    const near = strongNeighbors(units, unit);
    // Куда сдвинуть кусок по каждой оси: к самому крепкому соседу
    // с этой стороны. Соседа нет — остаётся как было, слева и сверху.
    const dx = near.right && (!near.left || stronger(near.right, near.left)) ? 1 : 0;
    const dy = near.bottom && (!near.top || stronger(near.bottom, near.top)) ? 1 : 0;
    children.push(createUnit(
      unit.col + dx, unit.row + dy, big, topY, cell, gap, livesFor(big)
    ));
    // Всё, что крупный кусок не закрыл, рассыпается на одиночные блоки.
    for (let row = 0; row < size; row++) {
      for (let col = 0; col < size; col++) {
        const insideBig = row >= dy && row < dy + big && col >= dx && col < dx + big;
        if (insideBig) continue;
        children.push(createUnit(unit.col + col, unit.row + row, 1, topY, cell, gap, 1));
      }
    }
    return children;
  }

  // Самый крепкий сосед юнита с каждой стороны: слева, справа, сверху,
  // снизу. Крепче — значит больше жизней, то есть крупнее. Соседом
  // считается только составной юнит: одиночные блоки вокруг ничего не
  // решают, и без них кусок остаётся в левом верхнем углу.
  function strongNeighbors(units, unit) {
    const best = { left: null, right: null, top: null, bottom: null };
    const left = unit.col;
    const right = unit.col + unit.size;
    const top = unit.row;
    const bottom = unit.row + unit.size;

    for (const other of units) {
      if (other === unit) continue;
      // Одиночный блок — не опора для крупного куска.
      if (other.size <= 1) continue;
      const otherLeft = other.col;
      const otherRight = other.col + other.size;
      const otherTop = other.row;
      const otherBottom = other.row + other.size;

      // Пересекающиеся юниты — не соседи: это части одного блока.
      if (otherLeft < right && left < otherRight && otherTop < bottom && top < otherBottom) {
        continue;
      }
      // Сосед должен соприкасаться: иначе это блок через дорогу.
      if (otherRight < left || otherLeft > right || otherBottom < top || otherTop > bottom) {
        continue;
      }

      if (otherRight <= left && stronger(other, best.left)) best.left = other;
      else if (otherLeft >= right && stronger(other, best.right)) best.right = other;
      if (otherBottom <= top && stronger(other, best.top)) best.top = other;
      else if (otherTop >= bottom && stronger(other, best.bottom)) best.bottom = other;
    }
    return best;
  }

  // Крепче ли новый сосед, чем уже найденный: больше жизней — крепче,
  // при равных жизнях — крупнее.
  function stronger(other, current) {
    if (!current) return true;
    if (other.lives !== current.lives) return other.lives > current.lives;
    return other.size > current.size;
  }

  // ============================================================
  // АРЕАЛЫ: ЯДРО В ЦЕНТРЕ, БЛОКИ РАЗНЫХ РАЗМЕРОВ ВОКРУГ
  // ============================================================
  //
  // Ареал — это кластер: в центре стоит сильное ядро, вокруг него
  // вплотную прилегают юниты меньшего размера, а за пределами ареала —
  // обычные одиночные блоки.
  //
  // Оболочка кластера может быть многослойной: сначала блоки одного
  // размера вплотную к ядру, снаружи от них — блоки ещё мельче. Получается
  // смешанный кластер: большой в центре, мелкие по бокам по уменьшению.
  // Для ядра 5×5 с двумя слоями:
  //
  //   2 2 | 3 3 3 | 5 5 5 5 5 | 3 3 3 | 2 2
  //   2 2 | 3 3 3 | 5 5 5 5 5 | 3 3 3 | 2 2
  //   . . | . . . | 5 5 5 5 5 | . . . | . .
  //
  // Ядро всегда начинается с самого верха стены: над кластером не должно
  // оставаться пустых клеток, поэтому оболочка растёт вниз и в стороны.

  // Раскладка оболочки ареала: слои юнитов меньшего размера вокруг ядра.
  // Слои заданы цепочкой (см. UNIT_SHELL_LAYERS): первый примыкает к
  // ядру, следующий стоит снаружи от него, и каждый следующий мельче
  // предыдущего.
  //
  // Каждый слой начинается с верхнего ряда ядра и идёт вниз блоками, пока
  // хватает высоты. Слой не опускается ниже предыдущего: иначе мелкие
  // блоки повисали бы над пустотой сбоку от ядра. Поэтому мелкие блоки
  // стоят сбоку, начиная с верха, а низ кластера остаётся открытым —
  // под ядром обычная стена.
  //
  // Оболочка прижимается к ядру вплотную: между ядром и блоками оболочки
  // нет мелких затычек.
  function shellLayout(size, layers) {
    const items = [];
    if (!layers || !layers.length) return items;

    // Сколько столбцов оболочка занимает с каждой стороны от ядра и какой
    // высоты хватает слою.
    let width = 0;
    let height = size;
    for (const layerSize of layers) {
      if (!layerSize || layerSize >= size) continue;
      const count = Math.floor(height / layerSize);
      for (let i = 0; i < count; i++) {
        const row = i * layerSize;
        items.push({ col: -width - layerSize, row, size: layerSize });
        items.push({ col: size + width, row, size: layerSize });
      }
      width += layerSize;
      height = count * layerSize;
    }
    return items;
  }

  // Границы ареала относительно ядра: по колонкам — от края оболочки
  // слева до края справа, по рядам — до низа ядра. Внутри этих границ
  // стоят ядро и оболочка; незакрытые углы остаются обычной стеной.
  function areaBounds(size, layers) {
    const items = shellLayout(size, layers);
    let minOffset = 0;
    let maxOffset = size;
    let maxRow = size;
    for (const item of items) {
      if (item.col < minOffset) minOffset = item.col;
      if (item.col + item.size > maxOffset) maxOffset = item.col + item.size;
      if (item.row + item.size > maxRow) maxRow = item.row + item.size;
    }
    return { minOffset, maxOffset, maxRow };
  }

  // Бюджет усиленных блоков на уровне: сколько клеток стены отдано под
  // ареалы. Растёт плавно от одного 2×2 до пятой части стены.
  function areaBudget(levelNumber, totalCells) {
    const span = LEVEL_MAX - LEVEL_MIN;
    const t = span > 0
      ? Math.max(0, Math.min(1, (levelNumber - LEVEL_MIN) / span))
      : 0;
    const ratio = UNIT_BUDGET_RATIO * totalCells;
    const grown = Math.pow(t, UNIT_BUDGET_POWER);
    return UNIT_BUDGET_START + (ratio - UNIT_BUDGET_START) * grown;
  }

  // Цена ареала в клетках стены: ядро плюс блоки оболочки. Чем крупнее
  // ядро, тем дороже ареал: у ядра без оболочки цена равна его площади.
  // Цена зависит от состава оболочки, поэтому считается по конкретной
  // раскладке, а не по одному размеру.
  function areaPrice(size, layers) {
    let price = size * size;
    for (const item of shellLayout(size, layers)) {
      price += item.size * item.size;
    }
    return price;
  }

  // Профиль уровня: сколько ареалов каждого размера может стоять на
  // стене. Крупные размеры перечислены первыми: им нужно больше места.
  function areaProfile(levelNumber) {
    const profile = [];
    for (const entry of UNIT_TIER_LEVELS) {
      if (levelNumber < entry.unlockLevel) continue;
      const count = Math.min(
        entry.countMax,
        Math.floor((levelNumber - entry.unlockLevel) / entry.countStep) + 1
      );
      if (count <= 0) continue;
      profile.push({
        size: entry.size,
        count,
      });
    }
    profile.sort((a, b) => b.size - a.size);
    return profile;
  }

  // Перемешивает массив на месте.
  function shuffle(list, random) {
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      const tmp = list[i];
      list[i] = list[j];
      list[j] = tmp;
    }
    return list;
  }

  // Свободен ли прямоугольник клеток.
  function isFree(taken, cols, col, row, width, height) {
    for (let r = row; r < row + height; r++) {
      for (let c = col; c < col + width; c++) {
        if (taken[r * cols + c]) return false;
      }
    }
    return true;
  }

  // Можно ли поставить ареал с ядром в колонке coreCol. Ядро всегда стоит
  // в верхнем ряду стены. Проверяются границы карты, занятость клеток,
  // зазор до соседних ареалов и старт шарика.
  function canPlaceArea(taken, cols, rows, coreCol, size, layers, startCol) {
    const { minOffset, maxOffset, maxRow } = areaBounds(size, layers);

    // Весь ареал должен целиком поместиться в стене.
    const left = coreCol + minOffset;
    const width = maxOffset - minOffset;
    if (left < 0 || left + width > cols) return false;
    if (maxRow > rows) return false;

    // Старт шарика: рядом с ним ареалов нет.
    if (left <= startCol + UNIT_AREA_START_MARGIN
      && left + width > startCol - UNIT_AREA_START_MARGIN) {
      return false;
    }

    // Прямоугольник ареала должен быть свободен: внутри него лежат ядро
    // и оболочка, незакрытые углы остаются обычной стеной.
    if (!isFree(taken, cols, left, 0, width, maxRow)) return false;

    // Зазор между ареалами: соседние кластеры не должны смыкаться.
    // Сверху кластеры начинаются с верха стены, поэтому зазор нужен
    // только с боков — по колонкам рядом с прямоугольником.
    if (left - UNIT_AREA_GAP >= 0
      && !isFree(taken, cols, left - UNIT_AREA_GAP, 0, UNIT_AREA_GAP, maxRow)) {
      return false;
    }
    if (left + width + UNIT_AREA_GAP <= cols
      && !isFree(taken, cols, left + width, 0, UNIT_AREA_GAP, maxRow)) {
      return false;
    }
    return true;
  }

  // Ищет место для ареала: сначала в своём участке карты, потом по всей
  // стене слева направо. Ядро всегда в верхнем ряду.
  function findAreaSpot(taken, cols, rows, size, layers, segStart, segEnd, random, startCol) {
    const { minOffset, maxOffset } = areaBounds(size, layers);
    const minCoreCol = Math.max(0, -minOffset);
    const maxCoreCol = cols - maxOffset;
    if (minCoreCol > maxCoreCol) return null;

    // Свой участок карты: ареалы не должны слипаться в одном месте.
    // Внутри участка кластер встаёт с зазором от его краёв, чтобы между
    // соседними кластерами оставалась свободная полоска.
    const low = segStart + UNIT_AREA_GAP - minOffset;
    const high = segEnd - UNIT_AREA_GAP - maxOffset;
    for (let attempt = 0; attempt < 30; attempt++) {
      let coreCol = minCoreCol + Math.floor(random() * (maxCoreCol - minCoreCol + 1));
      if (low <= high) {
        coreCol = Math.max(low, Math.min(coreCol, high));
      }
      if (canPlaceArea(taken, cols, rows, coreCol, size, layers, startCol)) {
        return { coreCol };
      }
    }

    // Любое свободное место: слева направо.
    for (let coreCol = minCoreCol; coreCol <= maxCoreCol; coreCol++) {
      if (canPlaceArea(taken, cols, rows, coreCol, size, layers, startCol)) {
        return { coreCol };
      }
    }
    return null;
  }

  // Ставит ареал: ядро и вплотную прилегающую оболочку из юнитов
  // меньшего размера. Мелких затычек между ядром и оболочкой нет:
  // незакрытые углы ареала остаются обычной стеной.
  function placeArea(taken, cols, rows, size, layers, coreCol, topY, cell, gap, units) {
    const add = (col, row, unitSize) => {
      for (let r = row; r < row + unitSize; r++) {
        for (let c = col; c < col + unitSize; c++) {
          taken[r * cols + c] = 1;
        }
      }
      units.push(createUnit(
        col, row, unitSize, topY, cell, gap, livesFor(unitSize)
      ));
    };

    // Ядро — самый сильный юнит ареала.
    add(coreCol, 0, size);

    // Оболочка — блоки меньшего размера по бокам от ядра, вплотную к нему.
    for (const item of shellLayout(size, layers)) {
      add(coreCol + item.col, item.row, item.size);
    }
  }

  // Собирает стену из юнитов и обычных блоков.
  // Обычные одиночные блоки засыпают всю стену, а усиленные юниты стоят
  // кластерами: сильное ядро в центре, вокруг него — блоки меньшего
  // размера, иногда двумя слоями по уменьшению. Сколько и каких кластеров
  // будет — решает уровень: у него есть бюджет клеток стены под усиленные
  // блоки.
  //
  // opts:
  //   cols, rows — размер стены в клетках;
  //   topY, cell — положение и размер клетки в мировых пикселях;
  //   gap — зазор между юнитами в пикселях;
  //   blockSize — размер обычного блока в пикселях;
  //   random — генератор случайных чисел;
  //   levelNumber — номер уровня: по нему считается бюджет ареалов;
  //   occupied — маска занятых клеток (ящики, острова);
  //   startCol — колонка старта шарика: рядом с ней ареалов нет.
  function buildWall(opts) {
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
    const taken = new Uint8Array(cols * rows);
    if (occupied) taken.set(occupied);

    // Старт шарика — середина карты: рядом с ним кластеров нет.
    const start = startCol === undefined ? Math.floor(cols / 2) : startCol;

    // Сколько кластеров и каких: сколько позволяет бюджет уровня.
    // Бюджет делится на две части: мелкие кластеры (2×2, 3×3)
    // резервируют свою долю, крупные (4×4, 5×5, 6×6) берут остаток.
    // Благодаря резерву появление нового крупного размера не вытесняет
    // мелкие кластеры со стены.
    const profile = areaProfile(levelNumber);
    const budget = areaBudget(levelNumber, cols * rows);

    // Кандидаты в ареалы: у каждого своя раскладка оболочки, поэтому
    // и цена своя. Оболочка выбирается случайно: у ядер одного размера
    // раскладки разные, иначе стена выглядела бы однообразно.
    const groups = new Map();
    for (const entry of profile) {
      const list = [];
      for (let i = 0; i < entry.count; i++) {
        const layers = shellLayersFor(entry.size, random);
        list.push({
          size: entry.size,
          layers,
          price: areaPrice(entry.size, layers),
        });
      }
      groups.set(entry.size, list);
    }

    const small = new Map();
    const large = new Map();
    for (const [size, list] of groups) {
      (size <= UNIT_BUDGET_SMALL_MAX ? small : large).set(size, list);
    }

    // Мелкие кластеры получают долю бюджета, но не меньше, чем нужно для
    // одного кластера каждого открытого размера.
    const smallAreas = fitAreas(
      small, Math.max(budget * UNIT_BUDGET_SMALL_SHARE, oneEachPrice(small))
    );
    // Крупным — остаток бюджета, но тоже не меньше одного кластера.
    const largeAreas = fitAreas(
      large,
      Math.max(budget - areasPrice(smallAreas), oneEachPrice(large))
    );

    const areas = smallAreas.concat(largeAreas);
    // Порядок по карте перемешиваем, чтобы кластеры не шли подряд.
    shuffle(areas, random);

    // Каждый кластер получает свой участок карты, чтобы они не слипались.
    const count = areas.length;
    const seg = count > 0 ? Math.max(1, Math.floor(cols / count)) : cols;
    for (let i = 0; i < count; i++) {
      const area = areas[i];
      const segStart = i * seg;
      const segEnd = i === count - 1 ? cols : Math.min(cols, (i + 1) * seg);
      const spot = findAreaSpot(
        taken, cols, rows, area.size, area.layers, segStart, segEnd, random, start
      );
      if (!spot) continue;
      placeArea(
        taken, cols, rows, area.size, area.layers, spot.coreCol, topY, cell, gap, units
      );
    }

    // Добираем цели задания в свободных местах по правилам ареалов.
    while (units.length < opts.minUnits) {
      const spot = findAreaSpot(taken, cols, rows, 2, [], 0, cols, random, start);
      if (!spot) break;
      placeArea(taken, cols, rows, 2, [], spot.coreCol, topY, cell, gap, units);
    }

    // Остальные клетки — одиночные блоки: минимальный юнит.
    const blocks = [];
    for (const unit of units) {
      for (const b of blocksForUnit(unit, topY, cell, blockSize)) blocks.push(b);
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
          flashYellowUntil: 0,
        });
      }
    }

    return { units, blocks };
  }

  // Блоки-клетки юнита: по одному блоку на клетку. Клетка составного
  // юнита занимает всю клетку целиком: её центр — это центр клетки,
  // поэтому по нему считается, сколько клеток накрыл удар.
  function blocksForUnit(unit, topY, cell, blockSize) {
    const blocks = [];
    const lives = unit.lives;
    for (let r = 0; r < unit.size; r++) {
      for (let c = 0; c < unit.size; c++) {
        const col = unit.col + c;
        const row = unit.row + r;
        const single = unit.size <= 1;
        blocks.push({
          x: col * cell,
          y: topY + row * cell,
          width: single ? blockSize : cell,
          height: single ? blockSize : cell,
          hp: lives,
          maxHp: unit.maxLives,
          flashYellowUntil: 0,
          // Ссылка на юнит: по ней урон идёт в общий счётчик жизней.
          unit: single ? null : unit,
        });
      }
    }
    return blocks;
  }

  // Подгоняет число ареалов под бюджет. Сначала каждому открытому
  // размеру достаётся по одному ареалу, остаток бюджета распределяется
  // по кругу — по одному ареалу каждому размеру, у которого хватает
  // места. Размеры обходятся от мелкого к крупному: так мелких ареалов
  // на стене больше, а крупные не съедают весь бюджет.
  // Работает с кандидатами: у каждого своя раскладка оболочки и своя цена.
  function fitAreas(groups, budget) {
    const sizes = [...groups.keys()].sort((a, b) => a - b);
    const picked = [];
    let rest = budget;

    // Берёт очередной ареал размера size, если он есть и в него влезает.
    const take = (size) => {
      const list = groups.get(size);
      // Из невзятых подходит любой, что влезает в остаток бюджета.
      const candidate = list.find((item) => !item.taken && item.price <= rest);
      if (!candidate) return false;
      candidate.taken = true;
      rest -= candidate.price;
      picked.push(candidate);
      return true;
    };

    // По одному ареалу каждого размера.
    for (const size of sizes) take(size);
    // Остаток — по кругу.
    let added = true;
    while (added) {
      added = false;
      for (const size of sizes) {
        if (take(size)) added = true;
      }
    }
    return picked;
  }

  // Цена одного ареала каждого размера из списка: столько нужно, чтобы
  // на стене был хоть один ареал каждого открытого размера. Считается
  // по самому дешёвому кандидату: состав оболочки у ареалов разный.
  function oneEachPrice(groups) {
    let sum = 0;
    for (const list of groups.values()) {
      let best = Infinity;
      for (const item of list) best = Math.min(best, item.price);
      if (Number.isFinite(best)) sum += best;
    }
    return sum;
  }

  // Сколько клеток стены занимают поставленные ареалы.
  function areasPrice(items) {
    let sum = 0;
    for (const item of items) sum += item.price;
    return sum;
  }

  Jumper.units = {
    createUnit,
    livesFor,
    tierFor,
    shellLayersFor,
    shellLayout,
    areaBounds,
    areaBudget,
    areaPrice,
    areaProfile,
    splitUnit,
    strongNeighbors,
    stronger,
    buildWall,
    blocksForUnit,
  };
})();
