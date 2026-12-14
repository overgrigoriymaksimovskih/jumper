window.Jumper = window.Jumper || {};

(() => {
  const {
    EDITOR_CELL_SIZE,
    PATTERN_GRID_COLS,
    PATTERN_GRID_ROWS,
    PATTERN_FREQUENCY_MIN,
    PATTERN_FREQUENCY_MAX,
    PATTERN_FREQUENCY_DEFAULT,
    PATTERN_VARIANTS_MAX,
    COLOR_BLOCK,
    COLOR_DURABLE,
    EDITOR_GRID_BG,
    EDITOR_GRID_LINE,
    EDITOR_GRID_LINE_STRONG,
    EDITOR_CANVAS_BG,
    EDITOR_HOLE_BG,
    EDITOR_HOLE_MARK,
    PATTERN_ANCHOR_TOP,
    PATTERN_ANCHOR_BOTTOM,
    PATTERN_ANCHOR_RANDOM,
    EDITOR_SORT_ORDER,
    EDITOR_SORT_WINDOW_START,
    EDITOR_SORT_WINDOW_END,
    EDITOR_SORT_FREQUENCY,
    EDITOR_SORT_LEVELS,
    EDITOR_SORT_NAME,
    EDITOR_STRIPE_WIDTH,
    EDITOR_STRIPE_HEIGHT,
    EDITOR_STRIPE_PAD,
    EDITOR_STRIPE_BAR_H,
    EDITOR_STRIPE_TRACK_H,
    EDITOR_STRIPE_GAP,
    EDITOR_STRIPE_EDGE,
    EDITOR_STRIPE_BG,
    EDITOR_STRIPE_TRACK,
    EDITOR_STRIPE_TICK,
    EDITOR_STRIPE_TICK_STRONG,
    EDITOR_STRIPE_WINDOW_EDGE,
    EDITOR_STRIPE_LEVEL,
    EDITOR_STRIPE_EXCLUDE,
    EDITOR_STRIPE_TEXT,
    EDITOR_STRIPE_BAR,
    EDITOR_STRIPE_BAR_ACTIVE,
    EDITOR_STRIPE_RULER_H,
    LEVEL_MIN,
    LEVEL_MAX,
  } = Jumper.config;

  const patterns = Jumper.patterns;

  const els = {
    grid: document.getElementById('editor-grid'),
    brushes: document.getElementById('editor-brushes'),
    fill: document.getElementById('editor-fill'),
    mirrorX: document.getElementById('editor-mirror-x'),
    mirrorY: document.getElementById('editor-mirror-y'),
    clear: document.getElementById('editor-clear'),
    drawingLabel: document.getElementById('editor-drawing-label'),
    variants: document.getElementById('editor-variants'),
    variantsAdd: document.getElementById('editor-variants-add'),
    variantsDelete: document.getElementById('editor-variants-delete'),
    variantsNote: document.getElementById('editor-variants-note'),
    name: document.getElementById('editor-name'),
    levels: document.getElementById('editor-levels'),
    exclude: document.getElementById('editor-exclude'),
    anchorTop: document.getElementById('editor-anchor-top'),
    anchorBottom: document.getElementById('editor-anchor-bottom'),
    anchorRandom: document.getElementById('editor-anchor-random'),
    ruler: document.getElementById('editor-ruler'),
    windowFrom: document.getElementById('editor-window-from'),
    windowTo: document.getElementById('editor-window-to'),
    windowNone: document.getElementById('editor-window-none'),
    windowAll: document.getElementById('editor-window-all'),
    frequencyValue: document.getElementById('editor-frequency-value'),
    frequencyDown: document.getElementById('editor-frequency-down'),
    frequencyUp: document.getElementById('editor-frequency-up'),
    frequencyHint: document.getElementById('editor-frequency-hint'),
    applyAll: document.getElementById('editor-apply-all'),
    filterFrom: document.getElementById('editor-filter-from'),
    filterTo: document.getElementById('editor-filter-to'),
    filterReset: document.getElementById('editor-filter-reset'),
    newPattern: document.getElementById('editor-new'),
    duplicate: document.getElementById('editor-duplicate'),
    remove: document.getElementById('editor-delete'),
    saveFile: document.getElementById('editor-save-file'),
    saveDraft: document.getElementById('editor-save-draft'),
    exportJs: document.getElementById('editor-export-js'),
    exportJson: document.getElementById('editor-export-json'),
    importBtn: document.getElementById('editor-import'),
    importFile: document.getElementById('editor-import-file'),
    dropDraft: document.getElementById('editor-drop-draft'),
    status: document.getElementById('editor-status'),
    list: document.getElementById('editor-list'),
    listCount: document.getElementById('editor-list-count'),
    sort: document.getElementById('editor-sort'),
    source: document.getElementById('editor-source'),
  };

  // Модуль паттернов не загрузился (файл перезаписан или страница из
  // старого кэша) — редактор без него не работает, поэтому говорим
  // прямо вместо того, чтобы падать.
  if (!patterns) {
    els.status.textContent = 'Не загрузился модуль src/pattern-api.js — редактор не работает. '
      + 'Обнови страницу с очисткой кэша (Ctrl+F5) и проверь, что файл на месте.';
    els.source.textContent = 'модуль паттернов не найден';
    return;
  }

  // Состояние редактора: текущая сетка, инструменты и список паттернов.
  // Клетка 0 — дыра, 1 — обычный блок, 2..10 — прочный блок.
  const state = {
    cells: new Array(PATTERN_GRID_COLS * PATTERN_GRID_ROWS).fill(1),
    brush: 2,
    fill: false,
    // Окно появления: {from, to} или null — окна нет.
    window: { from: LEVEL_MIN, to: LEVEL_MAX },
    // Частота: сколько копий паттерна ставится на уровне из окна.
    frequency: PATTERN_FREQUENCY_DEFAULT,
    // Якорь: с какого края стены паттерн начинается.
    anchor: PATTERN_ANCHOR_RANDOM,
    // Сортировка списка паттернов в редакторе.
    sort: EDITOR_SORT_ORDER,
    // Фильтр списка по уровням: null — граница не задана.
    filterFrom: null,
    filterTo: null,
    // Точечные уровни текущего паттерна.
    levels: [],
    // Исключения текущего паттерна.
    exclude: [],
    // Рисунок, который сейчас редактируется: 0 — основной,
    // 1 и дальше — варианты паттерна.
    variantIndex: 0,
    currentId: null,
    patterns: [],
    // Строки списка: id паттерна → элементы строки (подпись и полоска).
    rows: new Map(),
    // Записка «список пуст» в списке паттернов.
    emptyNote: null,
    // Идёт ли перетаскивание полоски: список в это время не пересобираем.
    dragging: false,
    dirty: false,
  };

  // ============================================================
  // СЕТКА
  // ============================================================

  // Значимые строки рисунка: с дырами и прочными блоками.
  // Серые строки высоту фигуры не задают — при размещении они
  // обрезаются, поэтому на сетке их гасят.
  function trimmedGridRows() {
    let first = -1;
    let last = -1;
    for (let r = 0; r < PATTERN_GRID_ROWS; r++) {
      for (let c = 0; c < PATTERN_GRID_COLS; c++) {
        const value = state.cells[r * PATTERN_GRID_COLS + c];
        if (value === 1) continue;
        if (first < 0) first = r;
        last = r;
        break;
      }
    }
    return { first, last };
  }

  // Рисует сетку паттерна: дыры (крестик), обычные блоки и прочные с цифрами.
  function drawGrid() {
    const ctx = els.grid.getContext('2d');
    ctx.fillStyle = EDITOR_CANVAS_BG;
    ctx.fillRect(0, 0, els.grid.width, els.grid.height);

    for (let r = 0; r < PATTERN_GRID_ROWS; r++) {
      for (let c = 0; c < PATTERN_GRID_COLS; c++) {
        const value = state.cells[r * PATTERN_GRID_COLS + c];
        const x = c * EDITOR_CELL_SIZE;
        const y = r * EDITOR_CELL_SIZE;

        if (value === 0) {
          // Дыра: блока тут нет — рисуем пустую клетку с крестиком.
          ctx.fillStyle = EDITOR_HOLE_BG;
          ctx.fillRect(x + 1, y + 1, EDITOR_CELL_SIZE - 2, EDITOR_CELL_SIZE - 2);
          ctx.strokeStyle = EDITOR_HOLE_MARK;
          ctx.lineWidth = 2;
          const inset = 10;
          ctx.beginPath();
          ctx.moveTo(x + inset, y + inset);
          ctx.lineTo(x + EDITOR_CELL_SIZE - inset, y + EDITOR_CELL_SIZE - inset);
          ctx.moveTo(x + EDITOR_CELL_SIZE - inset, y + inset);
          ctx.lineTo(x + inset, y + EDITOR_CELL_SIZE - inset);
          ctx.stroke();
        } else if (value === 1) {
          // Обычный блок — серый, без цифры.
          ctx.fillStyle = COLOR_BLOCK;
          ctx.fillRect(x + 2, y + 2, EDITOR_CELL_SIZE - 4, EDITOR_CELL_SIZE - 4);
        } else {
          const color = COLOR_DURABLE[Math.min(COLOR_DURABLE.length - 1, value - 1)];
          ctx.fillStyle = color;
          ctx.fillRect(x + 2, y + 2, EDITOR_CELL_SIZE - 4, EDITOR_CELL_SIZE - 4);
          ctx.fillStyle = '#ffffff';
          ctx.font = 'bold 12px Arial, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(String(value), x + EDITOR_CELL_SIZE / 2, y + EDITOR_CELL_SIZE / 2 + 1);
        }

        ctx.lineWidth = 1;
        ctx.strokeStyle = (c % 3 === 0 || r % 3 === 0)
          ? EDITOR_GRID_LINE_STRONG
          : EDITOR_GRID_LINE;
        ctx.strokeRect(x + 0.5, y + 0.5, EDITOR_CELL_SIZE - 1, EDITOR_CELL_SIZE - 1);
      }
    }

    // Гасим строки, которые при размещении обрезаются: фигура
    // занимает только строки с дырами и прочными блоками.
    const trim = trimmedGridRows();
    if (trim.first >= 0) {
      ctx.fillStyle = 'rgba(6, 9, 13, 0.72)';
      if (trim.first > 0) {
        ctx.fillRect(0, 0, els.grid.width, trim.first * EDITOR_CELL_SIZE);
      }
      if (trim.last < PATTERN_GRID_ROWS - 1) {
        const y = (trim.last + 1) * EDITOR_CELL_SIZE;
        ctx.fillRect(0, y, els.grid.width, els.grid.height - y);
      }
    }
  }

  // Клетка под указателем.
  function cellAt(e) {
    const rect = els.grid.getBoundingClientRect();
    const x = (e.clientX - rect.left) * (els.grid.width / rect.width);
    const y = (e.clientY - rect.top) * (els.grid.height / rect.height);
    const c = Math.floor(x / EDITOR_CELL_SIZE);
    const r = Math.floor(y / EDITOR_CELL_SIZE);
    if (c < 0 || c >= PATTERN_GRID_COLS || r < 0 || r >= PATTERN_GRID_ROWS) return null;
    return { c, r };
  }

  // Ставит значение в клетку.
  function setCell(cell, value) {
    const i = cell.r * PATTERN_GRID_COLS + cell.c;
    if (state.cells[i] === value) return;
    state.cells[i] = value;
    state.dirty = true;
    drawGrid();
    refreshVariantViews();
  }

  // Заливает область одного значения выбранным.
  function floodFill(cell, value) {
    const start = cell.r * PATTERN_GRID_COLS + cell.c;
    const target = state.cells[start];
    if (target === value) return;
    const stack = [cell];
    while (stack.length > 0) {
      const cur = stack.pop();
      const i = cur.r * PATTERN_GRID_COLS + cur.c;
      if (state.cells[i] !== target) continue;
      state.cells[i] = value;
      const neighbours = [
        { c: cur.c - 1, r: cur.r },
        { c: cur.c + 1, r: cur.r },
        { c: cur.c, r: cur.r - 1 },
        { c: cur.c, r: cur.r + 1 },
      ];
      for (const n of neighbours) {
        if (n.c < 0 || n.c >= PATTERN_GRID_COLS) continue;
        if (n.r < 0 || n.r >= PATTERN_GRID_ROWS) continue;
        const j = n.r * PATTERN_GRID_COLS + n.c;
        if (state.cells[j] === target) stack.push(n);
      }
    }
    state.dirty = true;
    drawGrid();
    refreshVariantViews();
  }

  // Отражает сетку по горизонтали или вертикали.
  function mirror(axis) {
    const next = new Array(state.cells.length).fill(1);
    for (let r = 0; r < PATTERN_GRID_ROWS; r++) {
      for (let c = 0; c < PATTERN_GRID_COLS; c++) {
        const srcR = axis === 'y' ? PATTERN_GRID_ROWS - 1 - r : r;
        const srcC = axis === 'x' ? PATTERN_GRID_COLS - 1 - c : c;
        next[r * PATTERN_GRID_COLS + c] = state.cells[srcR * PATTERN_GRID_COLS + srcC];
      }
    }
    state.cells = next;
    state.dirty = true;
    drawGrid();
    refreshVariantViews();
  }

  // ============================================================
  // ИНСТРУМЕНТЫ
  // ============================================================

  // Кнопки кисти: 0 — дыра, 1 — обычный блок, 2..10 — прочный блок.
  function buildBrushButtons() {
    els.brushes.innerHTML = '';
    for (let hp = 0; hp <= COLOR_DURABLE.length; hp++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'editor-brush';
      btn.textContent = String(hp);
      btn.title = hp === 0
        ? 'Дыра — блока тут не будет'
        : hp === 1
          ? 'Обычный блок'
          : 'Прочный блок, прочность ' + hp;
      if (hp === 0) {
        btn.classList.add('hole');
        btn.style.background = EDITOR_HOLE_BG;
        btn.style.color = EDITOR_HOLE_MARK;
      } else {
        btn.style.background = COLOR_DURABLE[hp - 1];
      }
      btn.addEventListener('click', () => {
        state.brush = hp;
        state.fill = false;
        updateToolButtons();
      });
      els.brushes.appendChild(btn);
    }
  }

  // Подсвечивает активные инструменты.
  function updateToolButtons() {
    els.fill.classList.toggle('active', state.fill);
    const buttons = els.brushes.querySelectorAll('.editor-brush');
    for (let i = 0; i < buttons.length; i++) {
      buttons[i].classList.toggle('active', !state.fill && i === state.brush);
    }
  }

  // Подсвечивает выбранный якорь размещения.
  function updateAnchorButtons() {
    els.anchorTop.classList.toggle('active', state.anchor === PATTERN_ANCHOR_TOP);
    els.anchorBottom.classList.toggle('active', state.anchor === PATTERN_ANCHOR_BOTTOM);
    els.anchorRandom.classList.toggle('active', state.anchor === PATTERN_ANCHOR_RANDOM);
  }

  // Выбирает якорь размещения паттерна.
  function setAnchor(anchor) {
    state.anchor = anchor;
    updateAnchorButtons();
    syncCurrent();
  }

  // ============================================================
  // СПИСОК ПАТТЕРНОВ
  // ============================================================

  // Новый идентификатор паттерна.
  function newId() {
    return 'p' + Date.now().toString(36) + Math.floor(Math.random() * 1000).toString(36);
  }

  // Содержателен ли рисунок: есть ли клетка, отличная от обычного блока.
  // Все клетки «1» — это просто стена без рисунка, такой паттерн не нужен.
  function gridNotEmpty() {
    return drawingNotEmpty({ cells: state.cells });
  }

  // Есть ли в рисунке хоть что-то, кроме обычных блоков.
  function drawingNotEmpty(drawing) {
    if (!drawing || !Array.isArray(drawing.cells)) return false;
    for (let i = 0; i < drawing.cells.length; i++) {
      if (drawing.cells[i] !== 1) return true;
    }
    return false;
  }

  // Рисунок паттерна по номеру: 0 — основной, дальше — варианты.
  function drawingOf(pattern, index) {
    if (!pattern) return null;
    if (index === 0) {
      return { cols: pattern.cols, rows: pattern.rows, cells: pattern.cells };
    }
    const v = pattern.variants[index - 1];
    if (!v) return null;
    return { cols: v.cols, rows: v.rows, cells: v.cells };
  }

  // Есть ли у паттерна вариант с рисунком: без рисунка паттерн в игру
  // не идёт, но варианты могут его спасти.
  function hasVariantDrawing(pattern) {
    if (!pattern || !Array.isArray(pattern.variants)) return false;
    for (const v of pattern.variants) {
      if (drawingNotEmpty(v)) return true;
    }
    return false;
  }

  // Сколько рисунков паттерна реально идут в игру: пустые не считаются.
  function effectiveVariantCount(pattern) {
    let count = 0;
    for (const drawing of liveDrawings(pattern)) {
      if (drawingNotEmpty(drawing)) count += 1;
    }
    return count;
  }

  // Рисунки паттерна с учётом того, что правится прямо сейчас:
  // нарисованное живёт в state.cells, пока не записано в паттерн.
  function liveDrawings(pattern) {
    const out = [];
    if (!pattern) return out;
    const isCurrent = pattern.id === state.currentId;
    const variants = pattern.variants || [];
    out.push({
      cols: pattern.cols,
      rows: pattern.rows,
      cells: isCurrent && state.variantIndex === 0 ? state.cells : pattern.cells,
    });
    for (let i = 0; i < variants.length; i++) {
      const v = variants[i];
      const isLive = isCurrent && i === state.variantIndex - 1;
      out.push({
        cols: v.cols,
        rows: v.rows,
        cells: isLive ? state.cells : v.cells,
      });
    }
    return out;
  }

  // Текущий рисунок становится паттерном в списке.
  // Пустая сетка паттерном не считается: такие записи только мешают.
  // quiet — не пересобирать список: пока тянут полоску, строки списка
  // должны остаться на своих местах.
  // keepId — паттерн, который нельзя выбрасывать (тот, к которому тянут).
  function commitCurrent(options) {
    const opts = options || {};
    const quiet = !!opts.quiet;
    const keepId = opts.keepId || null;

    const current = state.patterns.find((p) => p.id === state.currentId) || null;

    // Вариант без рисунка в игру не идёт: убираем его.
    if (current && state.variantIndex > 0 && !gridNotEmpty()) {
      current.variants.splice(state.variantIndex - 1, 1);
      state.variantIndex = Math.max(0, state.variantIndex - 1);
      const drawing = drawingOf(current, state.variantIndex);
      state.cells = drawing
        ? drawing.cells.slice()
        : new Array(PATTERN_GRID_COLS * PATTERN_GRID_ROWS).fill(1);
    }

    // Пустая сетка паттерном не считается: такие записи только мешают.
    // Но если у паттерна есть варианты с рисунком — он остаётся.
    if (!gridNotEmpty() && !hasVariantDrawing(current)) {
      const dropped = state.currentId;
      if (dropped && dropped !== keepId) {
        state.patterns = state.patterns.filter((p) => p.id !== dropped);
        state.currentId = null;
        state.variantIndex = 0;
        if (quiet) {
          removeRow(dropped);
          updateListCount(filteredPatterns().length);
        } else {
          renderList();
        }
      }
      renderVariants();
      return state.patterns;
    }

    // В тихом режиме без выбранного паттерна рисунок некуда положить.
    if (quiet && !state.currentId) return state.patterns;

    const name = els.name.value.trim() || 'Паттерн';
    const entry = {
      id: state.currentId || newId(),
      name,
      anchor: state.anchor,
      window: state.window ? { from: state.window.from, to: state.window.to } : null,
      frequency: state.frequency,
      levels: state.levels.slice(),
      exclude: state.exclude.slice(),
      cols: PATTERN_GRID_COLS,
      rows: PATTERN_GRID_ROWS,
      // Основной рисунок меняется, только когда он и есть на экране.
      cells: state.variantIndex === 0
        ? state.cells.slice()
        : (current ? current.cells.slice() : state.cells.slice()),
      // Варианты: текущий вариант переписывается нарисованным.
      variants: current
        ? current.variants.map((v, i) => ({
          cols: v.cols,
          rows: v.rows,
          cells: i === state.variantIndex - 1 ? state.cells.slice() : v.cells.slice(),
        }))
        : [],
    };
    const idx = state.patterns.findIndex((p) => p.id === entry.id);
    if (idx >= 0) state.patterns[idx] = entry;
    else state.patterns.push(entry);
    state.currentId = entry.id;
    state.dirty = false;
    if (quiet) refreshList();
    else renderList();
    renderVariants();
    return state.patterns;
  }

  // Выбирает паттерн: сетка, правая панель и подсветка в списке.
  function selectPattern(pattern) {
    if (!pattern) return;
    state.cells = new Array(PATTERN_GRID_COLS * PATTERN_GRID_ROWS).fill(1);
    const rows = Math.min(pattern.rows || PATTERN_GRID_ROWS, PATTERN_GRID_ROWS);
    const cols = Math.min(pattern.cols || PATTERN_GRID_COLS, PATTERN_GRID_COLS);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        state.cells[r * PATTERN_GRID_COLS + c] = pattern.cells[r * pattern.cols + c] | 0;
      }
    }
    state.currentId = pattern.id;
    // На экране основной рисунок: варианты выбираются отдельно.
    state.variantIndex = 0;
    state.anchor = pattern.anchor || PATTERN_ANCHOR_RANDOM;
    state.window = pattern.window ? { from: pattern.window.from, to: pattern.window.to } : null;
    state.frequency = pattern.frequency;
    state.levels = pattern.levels.slice();
    state.exclude = pattern.exclude.slice();
    els.name.value = pattern.name;
    els.levels.value = patterns.formatLevels(state.levels);
    els.exclude.value = patterns.formatLevels(state.exclude);
    state.dirty = false;
    updateWindowFields();
    updateFrequency();
    updateAnchorButtons();
    drawGrid();
    refreshList();
    renderVariants();
  }

  // Загружает паттерн в сетку.
  function loadPattern(pattern) {
    // Нарисованное не должно потеряться.
    commitCurrent({ quiet: true, keepId: pattern.id });
    selectPattern(pattern);
    renderList();
  }

  // ============================================================
  // ВАРИАНТЫ РИСУНКА
  // ============================================================

  // Переключает редактируемый рисунок: основной или один из вариантов.
  function selectVariant(index) {
    const current = state.patterns.find((p) => p.id === state.currentId);
    if (!current) return;
    if (index === state.variantIndex) return;
    // Нарисованное уходит в паттерн, чтобы не пропало.
    commitCurrent({ quiet: true, keepId: current.id });
    const pattern = state.patterns.find((p) => p.id === current.id);
    if (!pattern) return;
    state.variantIndex = index;
    const drawing = drawingOf(pattern, index);
    state.cells = drawing
      ? drawing.cells.slice()
      : new Array(PATTERN_GRID_COLS * PATTERN_GRID_ROWS).fill(1);
    state.dirty = false;
    drawGrid();
    renderVariants();
    refreshList();
  }

  // Добавляет вариант текущему паттерну. За основу берётся основной
  // рисунок — чтобы вариант можно было быстро изменить.
  function addVariant() {
    const current = state.patterns.find((p) => p.id === state.currentId);
    if (!current) {
      setStatus('Выбери паттерн, чтобы добавить вариант.');
      return;
    }
    if (current.variants.length >= PATTERN_VARIANTS_MAX) {
      setStatus('Больше ' + PATTERN_VARIANTS_MAX + ' вариантов у паттерна не бывает.');
      return;
    }
    commitCurrent({ quiet: true, keepId: current.id });
    const pattern = state.patterns.find((p) => p.id === current.id);
    if (!pattern) return;
    // Если основной рисунок пустой, берём за основу текущий.
    const source = drawingNotEmpty({ cells: pattern.cells }) ? pattern.cells : state.cells;
    pattern.variants.push({
      cols: pattern.cols,
      rows: pattern.rows,
      cells: source.slice(),
    });
    state.variantIndex = pattern.variants.length;
    state.cells = pattern.variants[state.variantIndex - 1].cells.slice();
    state.dirty = true;
    drawGrid();
    renderVariants();
    refreshList();
    setStatus('Добавлен вариант ' + state.variantIndex + ' паттерна «' + pattern.name
      + '». Измени рисунок — копии паттерна станут разными.');
  }

  // Убирает редактируемый вариант: основной рисунок остаётся.
  function deleteVariant() {
    const current = state.patterns.find((p) => p.id === state.currentId);
    if (!current) return;
    if (state.variantIndex === 0) {
      setStatus('Основной рисунок удалить нельзя — это сам паттерн.');
      return;
    }
    commitCurrent({ quiet: true, keepId: current.id });
    const pattern = state.patterns.find((p) => p.id === current.id);
    if (!pattern) return;
    pattern.variants.splice(state.variantIndex - 1, 1);
    state.variantIndex = 0;
    state.cells = pattern.cells.slice();
    state.dirty = true;
    drawGrid();
    renderVariants();
    refreshList();
    setStatus('Вариант удалён.');
  }

  // Список рисунков выбранного паттерна: основной и варианты.
  function renderVariants() {
    if (!els.variants) return;
    els.variants.innerHTML = '';
    const pattern = state.patterns.find((p) => p.id === state.currentId);
    if (!pattern) {
      els.drawingLabel.textContent = 'Рисунок: паттерн не выбран';
      els.variantsNote.textContent = 'Выбери паттерн в списке.';
      els.variantsDelete.disabled = true;
      return;
    }
    const drawings = liveDrawings(pattern);
    for (let i = 0; i < drawings.length; i++) {
      const drawing = drawings[i];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'editor-variant' + (i === state.variantIndex ? ' active' : '');
      btn.title = i === 0 ? 'Основной рисунок паттерна' : 'Вариант ' + i + ' паттерна';
      btn.appendChild(drawPreview(drawing));
      const label = document.createElement('span');
      label.className = 'editor-variant-label';
      // Пустой рисунок в игру не идёт — помечаем его.
      const empty = drawingNotEmpty(drawing) ? '' : ' (пустой)';
      label.textContent = (i === 0 ? 'основной' : 'вариант ' + i) + empty;
      btn.appendChild(label);
      btn.addEventListener('click', () => selectVariant(i));
      els.variants.appendChild(btn);
    }
    els.drawingLabel.textContent = state.variantIndex === 0
      ? 'Рисунок: основной'
      : 'Рисунок: вариант ' + state.variantIndex;
    els.variantsDelete.disabled = state.variantIndex === 0;
    els.variantsNote.textContent = variantsNoteText(pattern);
  }

  // Обновляет подписи и превью вариантов, не пересобирая список:
  // список кнопок трогать нельзя во время рисования.
  function refreshVariantViews() {
    if (!els.variants) return;
    const pattern = state.patterns.find((p) => p.id === state.currentId);
    if (!pattern) return;
    const drawings = liveDrawings(pattern);
    const buttons = els.variants.querySelectorAll('.editor-variant');
    for (let i = 0; i < buttons.length && i < drawings.length; i++) {
      const drawing = drawings[i];
      const label = buttons[i].querySelector('.editor-variant-label');
      if (label) {
        const empty = drawingNotEmpty(drawing) ? '' : ' (пустой)';
        label.textContent = (i === 0 ? 'основной' : 'вариант ' + i) + empty;
      }
      const preview = buttons[i].querySelector('canvas');
      if (preview) drawPreview(drawing, preview);
      buttons[i].classList.toggle('active', i === state.variantIndex);
    }
    if (els.variantsNote) els.variantsNote.textContent = variantsNoteText(pattern);
  }

  // Как варианты лягут на уровне: их число сравнивается с частотой.
  function variantsNoteText(pattern) {
    const count = effectiveVariantCount(pattern);
    const freq = pattern.frequency;
    if (count <= 1) return 'Вариантов нет: все копии паттерна одинаковые.';
    if (count === freq) {
      return 'Вариантов ' + count + ', частота ' + freq
        + ': на уровне встанут все варианты по одному разу.';
    }
    if (count < freq) {
      return 'Вариантов ' + count + ', частота ' + freq
        + ': копий больше, чем вариантов — варианты повторятся.';
    }
    return 'Вариантов ' + count + ', частота ' + freq + ': на уровне встанут ' + freq
      + ' случайных вариантов из ' + count + '.';
  }

  // Создаёт новый паттерн: предыдущий рисунок сохраняется в списке.
  // source — паттерн-образец для копии, null для пустого паттерна.
  function createPattern(source) {
    const entry = {
      id: newId(),
      name: source
        ? source.name + ' (копия)'
        : 'Паттерн ' + (state.patterns.length + 1),
      anchor: source ? (source.anchor || PATTERN_ANCHOR_RANDOM) : state.anchor,
      window: source && source.window
        ? { from: source.window.from, to: source.window.to }
        : (state.window ? { from: state.window.from, to: state.window.to } : null),
      frequency: source && source.frequency ? source.frequency : state.frequency,
      levels: source ? source.levels.slice() : [],
      exclude: source ? source.exclude.slice() : [],
      cols: PATTERN_GRID_COLS,
      rows: PATTERN_GRID_ROWS,
      cells: source
        ? source.cells.slice()
        : new Array(PATTERN_GRID_COLS * PATTERN_GRID_ROWS).fill(1),
      variants: source && source.variants
        ? source.variants.map((v) => ({
          cols: v.cols,
          rows: v.rows,
          cells: v.cells.slice(),
        }))
        : [],
    };

    state.patterns.push(entry);
    // Нарисованное не должно потеряться: loadPattern сохраняет его
    // в прежний паттерн, пока не подменит сетку новым.
    loadPattern(entry);
    setStatus(source
      ? 'Создана копия «' + entry.name + '».'
      : 'Создан новый паттерн «' + entry.name + '». Нарисуй фигуру и сохрани.');
  }

  // Удаляет паттерн из списка.
  function deletePattern(pattern) {
    state.patterns = state.patterns.filter((p) => p.id !== pattern.id);
    if (state.currentId === pattern.id) {
      state.currentId = null;
      state.variantIndex = 0;
    }
    renderList();
    renderVariants();
    setStatus('Паттерн «' + pattern.name + '» удалён из списка. Сохрани черновик или файл.');
  }

  // Мини-превью паттерна для списка.
  // canvas — если задан, рисуем в него (превью уже в списке).
  function drawPreview(pattern, canvas) {
    const cell = 6;
    const target = canvas || document.createElement('canvas');
    target.width = pattern.cols * cell;
    target.height = pattern.rows * cell;
    if (!canvas) target.className = 'editor-preview';
    const ctx = target.getContext('2d');
    for (let r = 0; r < pattern.rows; r++) {
      for (let c = 0; c < pattern.cols; c++) {
        const value = pattern.cells[r * pattern.cols + c] | 0;
        // Дыра — блока нет, её в превью не рисуем.
        if (value === 0) continue;
        ctx.fillStyle = value === 1
          ? COLOR_BLOCK
          : COLOR_DURABLE[Math.min(COLOR_DURABLE.length - 1, value - 1)];
        ctx.fillRect(c * cell, r * cell, cell - 1, cell - 1);
      }
    }
    return target;
  }

  // Короткая подпись якоря размещения для списка паттернов.
  function anchorLabel(anchor) {
    if (anchor === PATTERN_ANCHOR_TOP) return 'сверху';
    if (anchor === PATTERN_ANCHOR_BOTTOM) return 'снизу';
    return 'рандомно';
  }

  // Число уровней, на которых паттерн может появиться: окно без
  // исключений плюс точечные уровни.
  function appearanceLevels(pattern) {
    const out = patterns.autoLevels(pattern).slice();
    for (const lv of pattern.levels) {
      if (pattern.exclude.indexOf(lv) !== -1) continue;
      if (out.indexOf(lv) === -1) out.push(lv);
    }
    out.sort((a, b) => a - b);
    return out;
  }

  // Паттерн появляется хотя бы на одном уровне из диапазона.
  function appearsInRange(pattern, from, to) {
    const levels = appearanceLevels(pattern);
    for (const lv of levels) {
      if (lv >= from && lv <= to) return true;
    }
    return false;
  }

  // Сортирует паттерны для показа в списке. Порядок в файле не меняется:
  // сортировка живёт только в редакторе.
  function sortPatterns(list) {
    const copy = list.slice();
    const byName = (a, b) => a.name.localeCompare(b.name, 'ru');
    // Паттерны без окна и без точек идут в конце при сортировке по окну.
    const startOf = (p) => (p.window ? p.window.from : Infinity);
    const endOf = (p) => (p.window ? p.window.to : -Infinity);
    const firstLevel = (p) => (p.levels.length > 0 ? p.levels[0] : Infinity);
    if (state.sort === EDITOR_SORT_WINDOW_START) {
      copy.sort((a, b) => startOf(a) - startOf(b) || byName(a, b));
    } else if (state.sort === EDITOR_SORT_WINDOW_END) {
      copy.sort((a, b) => endOf(a) - endOf(b) || byName(a, b));
    } else if (state.sort === EDITOR_SORT_FREQUENCY) {
      copy.sort((a, b) => b.frequency - a.frequency || byName(a, b));
    } else if (state.sort === EDITOR_SORT_LEVELS) {
      copy.sort((a, b) => firstLevel(a) - firstLevel(b) || byName(a, b));
    } else if (state.sort === EDITOR_SORT_NAME) {
      copy.sort(byName);
    }
    return copy;
  }

  // Фильтр по диапазону уровней: оставляем паттерны, которые могут
  // появиться хотя бы на одном уровне из диапазона.
  function filteredPatterns() {
    const from = state.filterFrom;
    const to = state.filterTo;
    if (from === null && to === null) return state.patterns;
    const low = from === null ? LEVEL_MIN : Math.min(from, to);
    const high = to === null ? LEVEL_MAX : Math.max(from, to);
    return state.patterns.filter((p) => appearsInRange(p, low, high));
  }

  // Подпись паттерна в списке: где появляется и с какой частотой.
  function patternMeta(pattern) {
    const parts = [patterns.describePattern(pattern), anchorLabel(pattern.anchor)];
    const variants = effectiveVariantCount(pattern);
    if (variants > 1) parts.push('вариантов ' + variants);
    if (patterns.neverDrops(pattern)) parts.push('не выпадает');
    return parts.join(' · ');
  }

  // Паттерн по id: ссылки на паттерн в строках списка могут устареть
  // после загрузки файла, поэтому ищем его заново.
  function patternById(id) {
    return state.patterns.find((p) => p.id === id) || null;
  }

  // Перерисовывает список паттернов. Строки не пересоздаются: полоска
  // активности живёт в своём canvas и должна пережить перерисовку.
  function renderList() {
    const shown = sortPatterns(filteredPatterns());
    updateListCount(shown.length);

    // Убираем строки, которых больше нет в списке.
    for (const [id, refs] of state.rows) {
      if (!shown.some((p) => p.id === id)) {
        refs.item.remove();
        state.rows.delete(id);
      }
    }

    // Список пуст — показываем записку вместо строк.
    if (shown.length === 0) {
      if (!state.emptyNote) {
        state.emptyNote = document.createElement('div');
        state.emptyNote.className = 'editor-note editor-list-empty';
        els.list.appendChild(state.emptyNote);
      }
      state.emptyNote.textContent = state.patterns.length === 0
        ? 'Пока пусто. Нарисуй фигуру и сохрани.'
        : 'В этом диапазоне уровней паттернов нет.';
      return;
    }
    if (state.emptyNote) {
      state.emptyNote.remove();
      state.emptyNote = null;
    }

    // Ставим строки в нужном порядок. Уже верные строки не трогаем:
    // перестановка элемента отпускает захват указателя.
    let cursor = null;
    for (const pattern of shown) {
      let refs = state.rows.get(pattern.id);
      if (!refs) {
        refs = createRow(pattern.id);
        state.rows.set(pattern.id, refs);
      }
      const expected = cursor ? cursor.nextSibling : els.list.firstChild;
      if (refs.item !== expected) els.list.insertBefore(refs.item, expected);
      cursor = refs.item;
    }
    refreshList();
  }

  // Счётчик паттернов рядом со списком.
  function updateListCount(shown) {
    if (state.patterns.length === 0) {
      els.listCount.textContent = '0 паттернов';
    } else if (shown === state.patterns.length) {
      els.listCount.textContent = state.patterns.length
        + (state.patterns.length === 1 ? ' паттерн' : ' паттернов');
    } else {
      els.listCount.textContent = shown + ' из ' + state.patterns.length;
    }
  }

  // Создаёт строку паттерна: подпись сверху, полоска активности снизу.
  // Строка — это блок в списке: карточка с паттерном и кнопка «+»
  // под ней, чтобы добавить паттерн ниже.
  function createRow(patternId) {
    const pattern = patternById(patternId);
    const item = document.createElement('div');
    item.className = 'editor-list-item';
    item.dataset.id = patternId;

    const row = document.createElement('div');
    row.className = 'editor-list-row';

    const head = document.createElement('div');
    head.className = 'editor-list-head';

    // Ручка перетаскивания: строки двигаются, как слои.
    const grip = document.createElement('span');
    grip.className = 'editor-list-grip';
    grip.title = 'Тяни, чтобы изменить порядок паттернов';

    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'editor-list-open';
    const preview = drawPreview(pattern);
    open.appendChild(preview);
    const label = document.createElement('span');
    label.className = 'editor-list-name';
    label.textContent = pattern.name;
    open.appendChild(label);

    const meta = document.createElement('span');
    meta.className = 'editor-list-meta';

    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'editor-btn small';
    del.textContent = 'удалить';

    // Кнопка вариантов: добавляет паттерну ещё один рисунок, чтобы
    // его копии на уровне не выглядели одинаково.
    const variantsBtn = document.createElement('button');
    variantsBtn.type = 'button';
    variantsBtn.className = 'editor-btn small';
    variantsBtn.textContent = 'варианты';
    variantsBtn.title = 'Добавить вариант рисунка паттерна';

    open.addEventListener('click', () => {
      const target = patternById(patternId);
      if (target) loadPattern(target);
    });
    del.addEventListener('click', () => {
      const target = patternById(patternId);
      if (target) deletePattern(target);
    });
    variantsBtn.addEventListener('click', () => {
      const target = patternById(patternId);
      if (!target) return;
      // Варианты правятся в общей сетке: сначала выбираем паттерн.
      if (state.currentId !== patternId) loadPattern(target);
      addVariant();
    });

    head.appendChild(grip);
    head.appendChild(open);
    head.appendChild(meta);
    head.appendChild(variantsBtn);
    head.appendChild(del);

    const stripe = document.createElement('canvas');
    stripe.className = 'editor-stripe';
    stripe.width = EDITOR_STRIPE_WIDTH;
    stripe.height = EDITOR_STRIPE_HEIGHT;
    attachStripe(stripe, patternId);

    row.appendChild(head);
    row.appendChild(stripe);
    item.appendChild(row);

    // Кнопка «+»: новый паттерн встанет сразу под этим.
    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'editor-list-add';
    add.textContent = '+';
    add.title = 'Добавить паттерн ниже';
    add.addEventListener('click', () => addPatternAfter(patternId));
    item.appendChild(add);

    const refs = {
      id: patternId,
      item,
      row,
      head,
      grip,
      open,
      label,
      meta,
      del,
      variantsBtn,
      add,
      preview,
      stripe,
      sig: null,
      cells: pattern.cells,
    };

    // Слушатель вешаем после сборки строки: refs уже готов.
    // Дальше тяга ведётся на окне — указатель может уйти с ручки.
    grip.addEventListener('pointerdown', (e) => onGripDown(e, refs));
    return refs;
  }

  // Обновляет подпись и полоску строки паттерна.
  function refreshRow(refs, pattern) {
    const active = pattern.id === state.currentId;
    refs.label.textContent = pattern.name;
    refs.meta.textContent = patternMeta(pattern);
    refs.meta.classList.toggle('editor-list-warn', patterns.neverDrops(pattern));
    refs.row.classList.toggle('editor-list-row-active', active);
    // Превью перерисовываем, только когда рисунок изменился.
    if (refs.cells !== pattern.cells) {
      refs.cells = pattern.cells;
      drawPreview(pattern, refs.preview);
    }
    // Полоску перерисовываем, только когда появление изменилось.
    const sig = stripeSignature(pattern, active);
    if (refs.sig !== sig) {
      refs.sig = sig;
      drawStripe(refs.stripe, pattern, active);
    }
  }

  // Обновляет подписи и полоски, не пересобирая список.
  // force — перерисовать всё (например, после смены размера окна).
  function refreshList(force) {
    for (const [id, refs] of state.rows) {
      const pattern = patternById(id);
      if (!pattern) continue;
      if (force) refs.sig = null;
      refreshRow(refs, pattern);
    }
  }

  // Убирает строку паттерна из списка.
  function removeRow(id) {
    const refs = state.rows.get(id);
    if (!refs) return;
    refs.item.remove();
    state.rows.delete(id);
  }

  // ============================================================
  // ПОРЯДОК ПАТТЕРНОВ
  // ============================================================

  // Ручная перестановка имеет смысл только в порядке «как добавлены»:
  // при другой сортировке список всё равно встал бы по своим правилам.
  function resetSortToManual() {
    if (state.sort === EDITOR_SORT_ORDER) return false;
    state.sort = EDITOR_SORT_ORDER;
    els.sort.value = EDITOR_SORT_ORDER;
    return true;
  }

  // Сбрасывает фильтр уровней: без него новый паттерн может не попасть
  // в список и пользователь его не увидит.
  function resetFilter() {
    if (state.filterFrom === null && state.filterTo === null) return false;
    state.filterFrom = null;
    state.filterTo = null;
    els.filterFrom.value = '';
    els.filterTo.value = '';
    return true;
  }

  // Имя нового паттерна: «Паттерн N», где N не совпадает с уже занятыми.
  function nextPatternName() {
    const used = new Set(state.patterns.map((p) => p.name));
    let n = state.patterns.length + 1;
    while (used.has('Паттерн ' + n)) n++;
    return 'Паттерн ' + n;
  }

  // Новый паттерн сразу под тем, у которого нажали «+».
  function addPatternAfter(prevId) {
    // Нарисованное не должно потеряться: текущий рисунок сначала
    // уходит в свой паттерн. Пустой паттерн под кнопкой «+» не трогаем:
    // строка должна остаться на своём месте.
    commitCurrent({ quiet: true, keepId: prevId || state.currentId });
    const prev = prevId ? patternById(prevId) : null;
    const notes = [];
    if (resetSortToManual()) notes.push('сортировка сброшена на «как добавлены»');
    const entry = {
      id: newId(),
      name: nextPatternName(),
      // Настройки появления наследуются от соседа: новый паттерн
      // встаёт рядом с ним и ведёт себя так же.
      anchor: prev ? prev.anchor : state.anchor,
      window: prev && prev.window
        ? { from: prev.window.from, to: prev.window.to }
        : (state.window ? { from: state.window.from, to: state.window.to } : null),
      frequency: prev ? prev.frequency : state.frequency,
      levels: [],
      exclude: [],
      cols: PATTERN_GRID_COLS,
      rows: PATTERN_GRID_ROWS,
      cells: new Array(PATTERN_GRID_COLS * PATTERN_GRID_ROWS).fill(1),
      variants: [],
    };
    // В файле паттерн встаёт сразу после того, под которым нажали «+».
    const at = prevId ? state.patterns.findIndex((p) => p.id === prevId) : -1;
    const index = at >= 0 ? at + 1 : state.patterns.length;
    state.patterns.splice(index, 0, entry);
    // Фильтр мог спрятать новый паттерн — тогда показываем всё.
    if (!filteredPatterns().some((p) => p.id === entry.id) && resetFilter()) {
      notes.push('фильтр уровней сброшен');
    }
    selectPattern(entry);
    renderList();
    setStatus('Добавлен паттерн «' + entry.name + '»'
      + (notes.length ? ' (' + notes.join(', ') + ')' : '')
      + '. Нарисуй фигуру — он уже выбран, но без рисунка не сохранится.');
  }

  // Перетаскивание строки: паттерны меняются местами, как слои.
  let listDrag = null;

  function onGripDown(e, refs) {
    if (e.button !== undefined && e.button !== 0) return;
    e.preventDefault();
    if (!patternById(refs.id)) return;
    if (resetSortToManual()) {
      renderList();
      setStatus('Сортировка сброшена на «как добавлены» — строки можно переставлять.');
    }
    listDrag = {
      refs,
      patternId: refs.id,
      startY: e.clientY,
      moved: false,
      target: 0,
    };
    // Слушаем окно: указатель может уйти с ручки, а тянем мы её.
    window.addEventListener('pointermove', onGripMove);
    window.addEventListener('pointerup', onGripUp);
    window.addEventListener('pointercancel', onGripUp);
  }

  function onGripMove(e) {
    if (!listDrag) return;
    const dy = e.clientY - listDrag.startY;
    if (!listDrag.moved) {
      if (Math.abs(dy) < 4) return;
      listDrag.moved = true;
      listDrag.refs.item.classList.add('editor-list-item-dragging');
    }
    listDrag.refs.item.style.transform = 'translateY(' + dy + 'px)';
    updateDropTarget(e.clientY);
  }

  function onGripUp() {
    if (!listDrag) return;
    const drag = listDrag;
    listDrag = null;
    window.removeEventListener('pointermove', onGripMove);
    window.removeEventListener('pointerup', onGripUp);
    window.removeEventListener('pointercancel', onGripUp);
    drag.refs.item.classList.remove('editor-list-item-dragging');
    drag.refs.item.style.transform = '';
    hideDropLine();
    if (!drag.moved) return;
    applyDrop(drag);
  }

  // Строки списка без перетаскиваемой.
  function otherItems(drag) {
    return Array.from(els.list.querySelectorAll('.editor-list-item'))
      .filter((it) => it !== drag.refs.item);
  }

  // Считает, между какими строками встанет паттерн, и показывает линию.
  function updateDropTarget(clientY) {
    const items = otherItems(listDrag);
    if (items.length === 0) {
      listDrag.target = 0;
      hideDropLine();
      return;
    }
    let target = items.length;
    for (let i = 0; i < items.length; i++) {
      const rect = items[i].getBoundingClientRect();
      if (clientY < rect.top + rect.height / 2) {
        target = i;
        break;
      }
    }
    listDrag.target = target;
    const listRect = els.list.getBoundingClientRect();
    // Линия живёт в содержимом списка, поэтому её координата — от
    // начала содержимого, а не от видимого края окна списка.
    const offset = els.list.scrollTop;
    let top;
    if (target === 0) {
      top = items[0].getBoundingClientRect().top - listRect.top - 1 + offset;
    } else {
      top = items[target - 1].getBoundingClientRect().bottom - listRect.top + 1 + offset;
    }
    showDropLine(top);
  }

  // Показывает линию вставки.
  function showDropLine(top) {
    let line = els.list.querySelector('.editor-list-drop');
    if (!line) {
      line = document.createElement('div');
      line.className = 'editor-list-drop';
    }
    // Линия всегда последняя в списке: так она не мешает
    // перестановке строк при перерисовке.
    els.list.appendChild(line);
    line.style.top = Math.round(top) + 'px';
  }

  // Убирает линию вставки.
  function hideDropLine() {
    const line = els.list.querySelector('.editor-list-drop');
    if (line) line.remove();
  }

  // Ставит паттерн на новое место в списке.
  function applyDrop(drag) {
    const list = state.patterns;
    const from = list.findIndex((p) => p.id === drag.patternId);
    if (from < 0) return;
    const items = otherItems(drag);
    const moved = list.splice(from, 1)[0];
    let to = list.length;
    if (items.length === 0) {
      // Других видимых строк нет — место не меняем.
      to = Math.min(from, list.length);
    } else if (drag.target < items.length) {
      // Перед какой строкой встанет паттерн.
      const nextId = items[drag.target].dataset.id;
      const at = list.findIndex((p) => p.id === nextId);
      if (at >= 0) to = at;
    } else {
      // В самый конец видимого списка: после последней показанной строки.
      const lastId = items[items.length - 1].dataset.id;
      const at = list.findIndex((p) => p.id === lastId);
      if (at >= 0) to = at + 1;
    }
    list.splice(to, 0, moved);
    renderList();
    setStatus('Порядок изменён: «' + moved.name + '» теперь на новом месте.');
  }

  // ============================================================
  // ФАЙЛЫ
  // ============================================================

  // Показывает сообщение внизу панели.
  function setStatus(text) {
    els.status.textContent = text;
  }

  // Скачивает текст как файл.
  function downloadText(name, text, type) {
    const blob = new Blob([text], { type: type || 'text/javascript' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  // Сохраняет паттерны в файл data/patterns.js.
  // Если браузер умеет писать на диск (Chrome/Edge по https или localhost),
  // файл выбирается вручную. Иначе файл скачивается — его нужно положить
  // в папку data рядом с игрой.
  async function saveToFile() {
    const list = commitCurrent();
    const text = patterns.serializeFile(list);

    if (typeof window.showSaveFilePicker === 'function') {
      try {
        const handle = await window.showSaveFilePicker({
          suggestedName: patterns.fileName(),
          types: [{
            description: 'Паттерны Jumper',
            accept: { 'text/javascript': ['.js'] },
          }],
        });
        const writable = await handle.createWritable();
        await writable.write(text);
        await writable.close();

        // Файл записали туда, куда указал пользователь. Если это не
        // data/patterns.js, игра не подхватит паттерны — предупреждаем.
        if (handle.name !== patterns.fileName()) {
          setStatus('Сохранено как ' + handle.name + '. Это не patterns.js: '
            + 'перенеси файл в папку data и переименуй в patterns.js, иначе игра его не увидит.');
        } else {
          setStatus('Сохранено: ' + handle.name + '. Файл должен лежать в папке data '
            + 'рядом с игрой — обнови игру, чтобы она подхватила паттерны.');
        }
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') {
          setStatus('Сохранение отменено.');
          return;
        }
        // Запись на диск недоступна — скачиваем файл.
      }
    }

    downloadText(patterns.fileName(), text);
    setStatus('Файл patterns.js скачан. Замени им data/patterns.js в папке игры.');
  }

  // Сохраняет черновик в localStorage.
  function saveDraft() {
    const list = commitCurrent();
    patterns.setAll(list);
    updateSource();
    setStatus('Черновик сохранён в браузере. Сохрани в файл, чтобы паттерны переехали с игрой.');
  }

  // Убирает черновик: остаются только паттерны из файла.
  function dropDraft() {
    // Паттерны, которых нет в файле, при сбросе пропадут.
    const draftOnly = patterns.draftPatterns()
      .filter((d) => !patterns.filePatterns().some((f) => f.id === d.id || f.name === d.name));
    if (draftOnly.length > 0) {
      const ok = window.confirm(
        'В черновике есть ' + draftOnly.length + ' паттернов, которых нет в файле. '
        + 'После сброса они пропадут. Сохранить объединённый набор в файл вместо сброса?'
      );
      if (!ok) return;
    }
    patterns.clearDraft();
    state.patterns = patterns.getAll();
    if (state.patterns.length > 0) loadPattern(state.patterns[0]);
    renderList();
    updateSource();
    setStatus('Черновик удалён, источник — файл data/patterns.js.');
  }

  // Импортирует паттерны из файла.
  function importFile(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const list = patterns.parse(reader.result);
        state.patterns = list;
        if (list.length > 0) loadPattern(list[0]);
        renderList();
        setStatus('Импортировано паттернов: ' + list.length + '. Сохрани в файл.');
      } catch (err) {
        setStatus('Не удалось прочитать файл: ' + (err && err.message ? err.message : err));
      }
    };
    reader.onerror = () => setStatus('Не удалось прочитать файл.');
    reader.readAsText(file);
  }

  // Обновляет подпись источника паттернов.
  function updateSource() {
    const source = patterns.currentSource();
    const fileCount = patterns.filePatterns().length;
    const draftCount = patterns.draftPatterns().length;
    if (source.source === 'file') {
      els.source.textContent = 'источник: data/patterns.js (' + fileCount + ')';
    } else if (source.source === 'draft') {
      els.source.textContent = 'источник: черновик в браузере (' + draftCount + ')';
    } else if (source.source === 'merged') {
      els.source.textContent = 'источник: data/patterns.js (' + fileCount
        + ') + черновик в браузере (' + draftCount + ')';
    } else {
      els.source.textContent = 'источник: пусто';
    }
  }

  // ============================================================
  // ПОЛОСКИ АКТИВНОСТИ
  // ============================================================

  // Ширина одной ступени уровня (в пикселях полоски).
  function stripeCellWidth(width) {
    return (width - EDITOR_STRIPE_PAD * 2) / (LEVEL_MAX - LEVEL_MIN + 1);
  }

  // Левый край уровня на полоске.
  function levelX(level, width) {
    return EDITOR_STRIPE_PAD + (level - LEVEL_MIN) * stripeCellWidth(width);
  }

  // Уровень под координатой x на полоске.
  function levelAtX(x, width) {
    const cell = stripeCellWidth(width);
    const n = Math.floor((x - EDITOR_STRIPE_PAD) / cell) + LEVEL_MIN;
    return Math.min(LEVEL_MAX, Math.max(LEVEL_MIN, n));
  }

  // Полоса окна появления — верх полоски.
  function stripeBarRect(width) {
    return {
      x: EDITOR_STRIPE_PAD,
      y: 2,
      w: width - EDITOR_STRIPE_PAD * 2,
      h: EDITOR_STRIPE_BAR_H,
    };
  }

  // Дорожка точечных уровней и исключений — низ полоски.
  function stripeTrackRect(width) {
    const bar = stripeBarRect(width);
    return {
      x: bar.x,
      y: bar.y + bar.h + EDITOR_STRIPE_GAP,
      w: bar.w,
      h: EDITOR_STRIPE_TRACK_H,
    };
  }

  // Логическая ширина полоски: сколько места она занимает на экране.
  function stripeWidth(canvas) {
    return canvas.clientWidth || EDITOR_STRIPE_WIDTH;
  }

  // Подгоняет размер canvas под ширину колонки и масштаб экрана,
  // чтобы полоска не мылась.
  function syncCanvasSize(canvas, cssHeight) {
    const dpr = window.devicePixelRatio || 1;
    const width = canvas.clientWidth || EDITOR_STRIPE_WIDTH;
    const w = Math.max(1, Math.round(width * dpr));
    const h = Math.max(1, Math.round(cssHeight * dpr));
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    return { width, height: cssHeight, dpr };
  }

  // Что нарисовано на полоске: окно, точки, исключения. Меняется только
  // при правке появления — тогда полоску и перерисовывать.
  function stripeSignature(pattern, active) {
    const win = pattern.window ? pattern.window.from + '-' + pattern.window.to : '-';
    return win + '|' + pattern.levels.join(',') + '|' + pattern.exclude.join(',')
      + '|' + (active ? '1' : '0');
  }

  // Рисует полоску активности паттерна: окно появления сверху,
  // точечные уровни и исключения снизу.
  function drawStripe(canvas, pattern, active) {
    const size = syncCanvasSize(canvas, EDITOR_STRIPE_HEIGHT);
    const ctx = canvas.getContext('2d');
    ctx.setTransform(size.dpr, 0, 0, size.dpr, 0, 0);
    const w = size.width;
    const h = size.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = EDITOR_STRIPE_BG;
    ctx.fillRect(0, 0, w, h);

    const bar = stripeBarRect(w);
    const track = stripeTrackRect(w);
    const cell = stripeCellWidth(w);

    // Дорожка точек и исключений.
    ctx.fillStyle = EDITOR_STRIPE_TRACK;
    ctx.fillRect(track.x, track.y, track.w, track.h);

    // Деления уровней: каждая пятая — заметнее.
    for (let lv = LEVEL_MIN; lv <= LEVEL_MAX; lv++) {
      const x = Math.round(levelX(lv, w) + cell / 2);
      const strong = lv % 5 === 0;
      ctx.fillStyle = strong ? EDITOR_STRIPE_TICK_STRONG : EDITOR_STRIPE_TICK;
      ctx.fillRect(x, track.y, 1, strong ? track.h : 3);
    }

    // Окно появления — полоса активности, как слой в After Effects.
    if (pattern.window) {
      const x1 = levelX(pattern.window.from, w);
      const x2 = levelX(pattern.window.to + 1, w);
      ctx.fillStyle = active ? EDITOR_STRIPE_BAR_ACTIVE : EDITOR_STRIPE_BAR;
      ctx.fillRect(x1, bar.y, x2 - x1, bar.h);
      ctx.fillStyle = EDITOR_STRIPE_WINDOW_EDGE;
      ctx.fillRect(Math.round(x1), bar.y, 2, bar.h);
      ctx.fillRect(Math.round(x2) - 2, bar.y, 2, bar.h);
    }

    // Точечные уровни — синие точки.
    ctx.fillStyle = EDITOR_STRIPE_LEVEL;
    for (const level of pattern.levels) {
      const x = levelX(level, w) + cell / 2;
      const y = track.y + track.h / 2;
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, Math.PI * 2);
      ctx.fill();
    }

    // Исключения — красные крестики.
    ctx.strokeStyle = EDITOR_STRIPE_EXCLUDE;
    ctx.lineWidth = 2;
    for (const level of pattern.exclude) {
      const x = levelX(level, w) + cell / 2;
      const y = track.y + track.h / 2;
      ctx.beginPath();
      ctx.moveTo(x - 3, y - 3);
      ctx.lineTo(x + 3, y + 3);
      ctx.moveTo(x + 3, y - 3);
      ctx.lineTo(x - 3, y + 3);
      ctx.stroke();
    }
  }

  // Рисует линейку уровней над списком паттернов.
  function drawRuler() {
    if (!els.ruler) return;
    const size = syncCanvasSize(els.ruler, EDITOR_STRIPE_RULER_H);
    const ctx = els.ruler.getContext('2d');
    ctx.setTransform(size.dpr, 0, 0, size.dpr, 0, 0);
    const w = size.width;
    const h = size.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = EDITOR_STRIPE_BG;
    ctx.fillRect(0, 0, w, h);

    ctx.font = '10px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    const cell = stripeCellWidth(w);
    for (let lv = LEVEL_MIN; lv <= LEVEL_MAX; lv++) {
      const x = levelX(lv, w) + cell / 2;
      const strong = lv % 5 === 0;
      ctx.fillStyle = strong ? EDITOR_STRIPE_TICK_STRONG : EDITOR_STRIPE_TICK;
      ctx.fillRect(Math.round(x), h - (strong ? 7 : 4), 1, strong ? 7 : 4);
      if (strong) {
        ctx.fillStyle = EDITOR_STRIPE_TEXT;
        ctx.fillText(String(lv), x, h - 9);
      }
    }
  }

  // Координаты указателя внутри полоски.
  function stripePoint(e, canvas) {
    const rect = canvas.getBoundingClientRect();
    const width = stripeWidth(canvas);
    const sx = width / (rect.width || width);
    const sy = EDITOR_STRIPE_HEIGHT / (rect.height || EDITOR_STRIPE_HEIGHT);
    return { x: (e.clientX - rect.left) * sx, y: (e.clientY - rect.top) * sy };
  }

  // Режим перетаскивания окна: край слева, край справа, сдвиг или
  // новое окно.
  let stripeDrag = null;

  // Полоска активности паттерна: окно появления, точечные уровни и
  // исключения. Всё правится прямо на полоске, как на таймлайне.
  function attachStripe(canvas, patternId) {
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    canvas.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      const pattern = patternById(patternId);
      if (!pattern) return;
      const width = stripeWidth(canvas);
      const p = stripePoint(e, canvas);
      const level = levelAtX(p.x, width);

      // Нарисованное не должно потеряться, а панель справа — показать
      // тот паттерн, полоску которого тянут.
      commitCurrent({ quiet: true, keepId: patternId });
      selectPattern(pattern);

      // Дорожка снизу: точечные уровни и исключения.
      const track = stripeTrackRect(width);
      if (p.y >= track.y && p.y <= track.y + track.h) {
        if (e.button === 2) toggleExclude(level);
        else toggleLevel(level);
        return;
      }

      // Полоса сверху: окно появления.
      const bar = stripeBarRect(width);
      if (p.y < bar.y || p.y > bar.y + bar.h) return;

      const win = pattern.window;
      if (!win) {
        stripeDrag = { canvas, patternId, mode: 'new', anchor: level };
        setWindow(level, level);
      } else {
        const x1 = levelX(win.from, width);
        const x2 = levelX(win.to + 1, width);
        if (Math.abs(p.x - x1) <= EDITOR_STRIPE_EDGE) {
          stripeDrag = { canvas, patternId, mode: 'from' };
        } else if (Math.abs(p.x - x2) <= EDITOR_STRIPE_EDGE) {
          stripeDrag = { canvas, patternId, mode: 'to' };
        } else if (p.x > x1 && p.x < x2) {
          stripeDrag = {
            canvas,
            patternId,
            mode: 'move',
            offset: level - win.from,
            width: win.to - win.from,
          };
        } else {
          stripeDrag = { canvas, patternId, mode: 'new', anchor: level };
          setWindow(level, level);
        }
      }
      state.dragging = true;
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch (err) {
        // Захват указателя может быть недоступен — тянем без него.
      }
    });

    canvas.addEventListener('pointermove', (e) => {
      if (!stripeDrag || stripeDrag.canvas !== canvas) return;
      if (!state.window) return;
      const width = stripeWidth(canvas);
      const level = levelAtX(stripePoint(e, canvas).x, width);
      if (stripeDrag.mode === 'from') {
        setWindow(Math.min(level, state.window.to), state.window.to);
      } else if (stripeDrag.mode === 'to') {
        setWindow(state.window.from, Math.max(level, state.window.from));
      } else if (stripeDrag.mode === 'move') {
        const span = stripeDrag.width;
        let from = level - stripeDrag.offset;
        from = Math.min(LEVEL_MAX - span, Math.max(LEVEL_MIN, from));
        setWindow(from, from + span);
      } else if (stripeDrag.mode === 'new') {
        const anchor = stripeDrag.anchor;
        setWindow(Math.min(anchor, level), Math.max(anchor, level));
      }
    });

    const stopDrag = () => {
      if (!stripeDrag || stripeDrag.canvas !== canvas) return;
      stripeDrag = null;
      state.dragging = false;
      renderList();
    };
    canvas.addEventListener('pointerup', stopDrag);
    canvas.addEventListener('pointercancel', stopDrag);
    canvas.addEventListener('lostpointercapture', stopDrag);
  }

  // Обновляет поля «от» и «до» под текущее окно.
  // silent — не трогать поля: пока пользователь печатает, значение
  // в поле должно остаться его собственным.
  function updateWindowFields(silent) {
    if (silent) return;
    if (state.window) {
      els.windowFrom.value = String(state.window.from);
      els.windowTo.value = String(state.window.to);
    } else {
      els.windowFrom.value = '';
      els.windowTo.value = '';
    }
  }

  // Обновляет показ частоты.
  function updateFrequency() {
    state.frequency = Math.min(
      PATTERN_FREQUENCY_MAX,
      Math.max(PATTERN_FREQUENCY_MIN, state.frequency)
    );
    els.frequencyValue.textContent = String(state.frequency);
    updateHint();
  }

  // Обновляет подсказку «≈ N раз на уровне».
  function updateHint() {
    els.frequencyHint.textContent = frequencyHintText();
  }

  // Ожидаемое число копий паттерна на уровне — по всему окну.
  // Карта растёт с уровнем, поэтому копий на разных уровнях может
  // быть разное число: показываем диапазон.
  function frequencyHintText() {
    if (!state.window) {
      if (state.levels.length === 0) return 'нет окна и точек — паттерн не выпадает';
      return 'нет окна: только точечные уровни';
    }
    const current = state.patterns.find((p) => p.id === state.currentId);
    const probe = current
      ? {
        ...current,
        window: state.window,
        frequency: state.frequency,
        levels: state.levels,
        exclude: state.exclude,
      }
      : {
        id: 'probe',
        name: 'probe',
        cols: PATTERN_GRID_COLS,
        rows: PATTERN_GRID_ROWS,
        cells: [],
        window: state.window,
        frequency: state.frequency,
        levels: state.levels,
        exclude: state.exclude,
      };
    let min = Infinity;
    let max = -Infinity;
    let count = 0;
    for (let lv = state.window.from; lv <= state.window.to; lv++) {
      if (state.exclude.indexOf(lv) !== -1) continue;
      const perLevel = patterns.expectedPerLevel(probe, lv, state.patterns);
      if (perLevel < min) min = perLevel;
      if (perLevel > max) max = perLevel;
      count += 1;
    }
    if (count === 0) return 'все уровни окна исключены — паттерн не выпадает';
    if (min === max) return '≈ ' + copiesText(min) + ' ' + timesWord(min) + ' на уровне';
    return '≈ ' + copiesText(min) + '–' + copiesText(max) + ' ' + timesWord(max) + ' на уровне';
  }

  // Число копий текстом: целое — как есть, дробное — с одной цифрой
  // после запятой («2,7»).
  function copiesText(value) {
    if (!Number.isFinite(value)) return '0';
    const rounded = Math.round(value * 10) / 10;
    if (Number.isInteger(rounded)) return String(rounded);
    return String(rounded).replace('.', ',');
  }

  // Слово «раз» по-русски: 1 раз, 2 раза, 5 раз. У дробного
  // значения всегда «раза»: «2,7 раза».
  function timesWord(n) {
    if (!Number.isInteger(n)) return 'раза';
    const mod100 = Math.abs(n) % 100;
    const mod10 = Math.abs(n) % 10;
    if (mod100 >= 11 && mod100 <= 14) return 'раз';
    if (mod10 === 1) return 'раз';
    if (mod10 >= 2 && mod10 <= 4) return 'раза';
    return 'раз';
  }

  // Записывает настройки появления в выбранный паттерн списка,
  // чтобы полоски в списке видели изменения сразу.
  function syncCurrent() {
    state.dirty = true;
    const current = state.patterns.find((p) => p.id === state.currentId);
    if (current) {
      current.window = state.window ? { from: state.window.from, to: state.window.to } : null;
      current.frequency = state.frequency;
      current.levels = state.levels.slice();
      current.exclude = state.exclude.slice();
      current.anchor = state.anchor;
    }
    // Во время перетаскивания полоски список не пересобираем:
    // перестановка строк отпустила бы захват указателя.
    refreshList();
    if (!state.dragging) renderList();
    // Подсказка про варианты зависит от частоты — обновляем её.
    if (current && els.variantsNote) els.variantsNote.textContent = variantsNoteText(current);
  }

  // Задаёт окно появления.
  function setWindow(from, to, silent) {
    const a = Math.min(LEVEL_MAX, Math.max(LEVEL_MIN, from));
    const b = Math.min(LEVEL_MAX, Math.max(LEVEL_MIN, to));
    state.window = { from: Math.min(a, b), to: Math.max(a, b) };
    updateWindowFields(silent);
    updateHint();
    syncCurrent();
  }

  // Убирает окно: паттерн живёт только на точечных уровнях.
  function setWindowNull(silent) {
    state.window = null;
    updateWindowFields(silent);
    updateHint();
    syncCurrent();
  }

  // Точечный уровень: на нём паттерн появляется гарантированно.
  function toggleLevel(level) {
    const idx = state.levels.indexOf(level);
    if (idx >= 0) state.levels.splice(idx, 1);
    else {
      state.levels.push(level);
      state.levels.sort((a, b) => a - b);
      // Уровень не может быть одновременно точкой и исключением.
      const ex = state.exclude.indexOf(level);
      if (ex >= 0) state.exclude.splice(ex, 1);
    }
    els.levels.value = patterns.formatLevels(state.levels);
    updateHint();
    syncCurrent();
  }

  // Исключение: на этом уровне паттерн не появляется.
  function toggleExclude(level) {
    const idx = state.exclude.indexOf(level);
    if (idx >= 0) state.exclude.splice(idx, 1);
    else {
      state.exclude.push(level);
      state.exclude.sort((a, b) => a - b);
      const lv = state.levels.indexOf(level);
      if (lv >= 0) state.levels.splice(lv, 1);
    }
    els.exclude.value = patterns.formatLevels(state.exclude);
    updateHint();
    syncCurrent();
  }

  // Значение фильтра уровней: пустое поле — граница не задана.
  function parseFilterValue(el) {
    const raw = String(el.value || '').trim();
    if (raw === '') return null;
    const n = Math.trunc(Number(raw));
    if (!Number.isFinite(n)) return null;
    return Math.min(LEVEL_MAX, Math.max(LEVEL_MIN, n));
  }

  // ============================================================
  // СОБЫТИЯ
  // ============================================================

  let painting = false;
  let paintValue = 1;

  els.grid.addEventListener('contextmenu', (e) => e.preventDefault());

  els.grid.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    const cell = cellAt(e);
    if (!cell) return;
    try {
      els.grid.setPointerCapture(e.pointerId);
    } catch (err) {
      // Захват указателя может быть недоступен: рисуем без него.
    }

    // Правая кнопка мыши — дыра: блока в этой клетке не будет.
    const value = e.button === 2 ? 0 : state.brush;

    if (state.fill) {
      floodFill(cell, value);
      return;
    }

    painting = true;
    paintValue = value;
    setCell(cell, paintValue);
  });

  els.grid.addEventListener('pointermove', (e) => {
    if (!painting) return;
    const cell = cellAt(e);
    if (!cell) return;
    setCell(cell, paintValue);
  });

  const stopPainting = () => {
    painting = false;
  };
  els.grid.addEventListener('pointerup', stopPainting);
  els.grid.addEventListener('pointercancel', stopPainting);
  els.grid.addEventListener('lostpointercapture', stopPainting);

  els.fill.addEventListener('click', () => {
    state.fill = !state.fill;
    updateToolButtons();
  });

  els.mirrorX.addEventListener('click', () => mirror('x'));
  els.mirrorY.addEventListener('click', () => mirror('y'));

  els.clear.addEventListener('click', () => {
    // Очистка возвращает обычные блоки: дыр и прочных блоков нет.
    state.cells = new Array(PATTERN_GRID_COLS * PATTERN_GRID_ROWS).fill(1);
    state.dirty = true;
    drawGrid();
    refreshVariantViews();
  });

  els.name.addEventListener('input', () => {
    state.dirty = true;
  });

  // Поле точечных уровней: список номеров через запятую или диапазоны.
  els.levels.addEventListener('input', () => {
    state.levels = patterns.parseLevels(els.levels.value);
    syncCurrent();
  });

  // Поле исключений: список номеров через запятую или диапазоны.
  els.exclude.addEventListener('input', () => {
    state.exclude = patterns.parseLevels(els.exclude.value);
    syncCurrent();
  });

  // ============================================================
  // ПЕРЕРИСОВКА ПОЛОС
  // ============================================================

  // Ширина колонки изменилась — перерисовываем линейку и полоски.
  window.addEventListener('resize', () => {
    drawRuler();
    refreshList(true);
  });

  // Числа окна: «от» и «до». Пока пользователь печатает, поля не
  // переписываются — иначе цифры дописывались бы сами.
  const applyWindowInputs = () => {
    const from = parseFilterValue(els.windowFrom);
    const to = parseFilterValue(els.windowTo);
    if (from === null && to === null) {
      setWindowNull(true);
      return;
    }
    const a = from === null ? to : from;
    const b = to === null ? from : to;
    setWindow(a, b, true);
  };
  els.windowFrom.addEventListener('input', applyWindowInputs);
  els.windowTo.addEventListener('input', applyWindowInputs);
  // Потеря фокуса — нормализуем значения в полях.
  els.windowFrom.addEventListener('change', () => updateWindowFields());
  els.windowTo.addEventListener('change', () => updateWindowFields());
  // Фокус на поле — выделяем содержимое, чтобы печать заменяла число.
  for (const el of [els.windowFrom, els.windowTo]) {
    el.addEventListener('focus', () => el.select());
  }

  // Кнопка «нет окна»: паттерн живёт только на точечных уровнях.
  els.windowNone.addEventListener('click', () => {
    setWindowNull();
  });

  // Пресеты окон.
  for (const btn of document.querySelectorAll('[data-window-from]')) {
    btn.addEventListener('click', () => {
      setWindow(Number(btn.dataset.windowFrom), Number(btn.dataset.windowTo));
    });
  }

  // Окно всем паттернам сразу: у каждого паттерна своё окно, а прочные
  // блоки из паттернов должны появляться на всех уровнях. Частоты не
  // трогаем — у каждого паттерна она своя. Точечные уровни и исключения
  // тоже остаются как есть.
  if (els.windowAll) {
    els.windowAll.addEventListener('click', () => {
      for (const p of state.patterns) {
        p.window = { from: LEVEL_MIN, to: LEVEL_MAX };
      }
      setWindow(LEVEL_MIN, LEVEL_MAX);
      renderList();
      renderVariants();
      updateWindowFields();
      setStatus('Окно 1–50 применено ко всем паттернам (' + state.patterns.length + '). '
        + 'Сохрани черновик или файл, чтобы окно уехало в игру.');
    });
  }

  // Частота.
  els.frequencyDown.addEventListener('click', () => {
    state.frequency = state.frequency - 1;
    updateFrequency();
    syncCurrent();
  });
  els.frequencyUp.addEventListener('click', () => {
    state.frequency = state.frequency + 1;
    updateFrequency();
    syncCurrent();
  });

  // Применить окно и частоту ко всем паттернам списка.
  els.applyAll.addEventListener('click', () => {
    for (const p of state.patterns) {
      p.window = state.window ? { from: state.window.from, to: state.window.to } : null;
      p.frequency = state.frequency;
    }
    renderList();
    renderVariants();
    setStatus('Окно и частота применены ко всем паттернам. Сохрани черновик или файл.');
  });

  els.newPattern.addEventListener('click', () => {
    createPattern(null);
  });

  els.duplicate.addEventListener('click', () => {
    // Копия отталкивается от того, что сейчас нарисовано.
    const current = state.patterns.find((p) => p.id === state.currentId);
    const source = current && gridNotEmpty()
      ? {
        ...current,
        cells: state.cells.slice(),
        levels: state.levels.slice(),
        exclude: state.exclude.slice(),
        anchor: state.anchor,
        variants: (current.variants || []).map((v) => ({
          cols: v.cols,
          rows: v.rows,
          cells: v.cells.slice(),
        })),
      }
      : {
        name: 'Паттерн ' + (state.patterns.length + 1),
        anchor: state.anchor,
        window: state.window ? { from: state.window.from, to: state.window.to } : null,
        frequency: state.frequency,
        levels: state.levels.slice(),
        exclude: state.exclude.slice(),
        cells: state.cells.slice(),
        variants: [],
      };
    createPattern(source);
  });

  // Варианты рисунка: добавить новый или убрать текущий.
  els.variantsAdd.addEventListener('click', () => addVariant());
  els.variantsDelete.addEventListener('click', () => deleteVariant());

  els.remove.addEventListener('click', () => {
    const current = state.patterns.find((p) => p.id === state.currentId);
    if (!current) {
      setStatus('Выбери паттерн в списке, чтобы удалить его.');
      return;
    }
    deletePattern(current);
  });

  // Якорь размещения паттерна в стене.
  els.anchorTop.addEventListener('click', () => setAnchor(PATTERN_ANCHOR_TOP));
  els.anchorBottom.addEventListener('click', () => setAnchor(PATTERN_ANCHOR_BOTTOM));
  els.anchorRandom.addEventListener('click', () => setAnchor(PATTERN_ANCHOR_RANDOM));

  // Сортировка списка паттернов: меняется только порядок показа.
  els.sort.addEventListener('change', () => {
    state.sort = els.sort.value;
    renderList();
  });

  // Фильтр списка по диапазону уровней.
  const updateFilter = () => {
    state.filterFrom = parseFilterValue(els.filterFrom);
    state.filterTo = parseFilterValue(els.filterTo);
    renderList();
  };
  els.filterFrom.addEventListener('input', updateFilter);
  els.filterTo.addEventListener('input', updateFilter);
  for (const el of [els.filterFrom, els.filterTo]) {
    el.addEventListener('focus', () => el.select());
  }
  els.filterReset.addEventListener('click', () => {
    els.filterFrom.value = '';
    els.filterTo.value = '';
    state.filterFrom = null;
    state.filterTo = null;
    renderList();
  });

  els.saveFile.addEventListener('click', () => {
    saveToFile().catch((err) => {
      setStatus('Ошибка сохранения: ' + (err && err.message ? err.message : err));
    });
  });

  els.saveDraft.addEventListener('click', saveDraft);

  els.exportJs.addEventListener('click', () => {
    const list = commitCurrent();
    downloadText(patterns.fileName(), patterns.serializeFile(list));
    setStatus('Файл patterns.js скачан. Замени им data/patterns.js в папке игры.');
  });

  els.exportJson.addEventListener('click', () => {
    const list = commitCurrent();
    downloadText('patterns.json', patterns.serializeJson(list), 'application/json');
    setStatus('Файл patterns.json скачан — он пригодится при переносе на другие платформы.');
  });

  els.importBtn.addEventListener('click', () => els.importFile.click());

  els.importFile.addEventListener('change', () => {
    const file = els.importFile.files && els.importFile.files[0];
    if (file) importFile(file);
    els.importFile.value = '';
  });

  els.dropDraft.addEventListener('click', dropDraft);

  // ============================================================
  // СТАРТ
  // ============================================================

  buildBrushButtons();
  updateToolButtons();
  updateAnchorButtons();
  state.patterns = patterns.getAll();
  if (state.patterns.length > 0) loadPattern(state.patterns[0]);
  else {
    updateWindowFields();
    updateFrequency();
  }
  renderList();
  drawRuler();
  updateSource();
  drawGrid();
  const source = patterns.currentSource();
  setStatus(source.source === 'merged'
    ? 'Показаны паттерны из файла и из черновика в браузере. Сохрани объединённый набор в файл.'
    : 'Паттерны лежат в файле data/patterns.js — он переносится вместе с игрой.');
})();
