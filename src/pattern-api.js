window.Jumper = window.Jumper || {};

(() => {
  const {
    PATTERN_GRID_COLS,
    PATTERN_GRID_ROWS,
    PATTERN_FREQUENCY_MIN,
    PATTERN_FREQUENCY_MAX,
    PATTERN_FREQUENCY_DEFAULT,
    PATTERN_VARIANTS_MAX,
    PATTERN_GAP_CELLS,
    PATTERN_MAX_PER_LEVEL,
    PATTERN_ANCHOR_TOP,
    PATTERN_ANCHOR_BOTTOM,
    PATTERN_ANCHOR_RANDOM,
    PATTERNS_DRAFT_KEY,
    PATTERNS_FILE_NAME,
    LEVEL_MIN,
    LEVEL_MAX,
    mapColsForLevel,
  } = Jumper.config;
  const { level } = Jumper.state;

  // Текущая версия формата файла паттернов.
  //   1 — старая: ноль означал «клетка не нарисована», фигура вырезалась
  //       по границам рисунка;
  //   2 — новая: ноль — это дыра (блока нет), единица — обычный блок,
  //       2..10 — прочный блок; сетка паттерна переносится целиком;
  //   3 — добавлен якорь anchor: с какого края стены паттерн начинается;
  //   4 — сложность может быть не назначена (null);
  //   5 — сложность убрана: у паттерна есть окно появления (window),
  //       вес (weight), точечные уровни (levels) и исключения (exclude);
  //   6 — вес переименован в частоту (frequency) и теперь означает
  //       число копий паттерна на уровне, а не долю среди кандидатов;
  //   7 — у паттерна появились варианты рисунка (variants): копии
  //       паттерна могут выглядеть по-разному.
  const PATTERNS_FORMAT_VERSION = 7;

  // ============================================================
  // ПАТТЕРНЫ: ХРАНИЛИЩЕ
  // ============================================================
  //
  // Паттерны лежат в физическом файле data/patterns.js: он подключается
  // тегом <script> и потому работает и по file://, и в сборке на любую
  // платформу. Пока файл не записан, правки хранятся черновиком
  // в localStorage — он переживает перезагрузку страницы.

  // Приводит частоту к диапазону 1..10.
  function clampFrequency(value) {
    if (value === null || value === undefined) return PATTERN_FREQUENCY_DEFAULT;
    if (typeof value === 'string' && value.trim() === '') return PATTERN_FREQUENCY_DEFAULT;
    const n = Math.trunc(Number(value));
    if (!Number.isFinite(n)) return PATTERN_FREQUENCY_DEFAULT;
    return Math.min(PATTERN_FREQUENCY_MAX, Math.max(PATTERN_FREQUENCY_MIN, n));
  }

  // Приводит окно появления к виду {from, to} или null (окна нет).
  // Число трактуется как окно в один уровень.
  function normalizeWindow(value) {
    if (value === null || value === undefined) return null;
    if (typeof value === 'number' || typeof value === 'string') {
      const n = Math.trunc(Number(value));
      if (!Number.isFinite(n)) return null;
      const level = Math.min(LEVEL_MAX, Math.max(LEVEL_MIN, n));
      return { from: level, to: level };
    }
    if (typeof value !== 'object') return null;
    const from = Math.trunc(Number(value.from));
    const to = Math.trunc(Number(value.to));
    if (!Number.isFinite(from) || !Number.isFinite(to)) return null;
    const a = Math.min(LEVEL_MAX, Math.max(LEVEL_MIN, from));
    const b = Math.min(LEVEL_MAX, Math.max(LEVEL_MIN, to));
    return { from: Math.min(a, b), to: Math.max(a, b) };
  }

  // Приводит якорь к одному из трёх значений:
  // сверху стены, снизу стены или «где получится».
  function clampAnchor(value) {
    const s = String(value === undefined || value === null ? '' : value).trim().toLowerCase();
    if (s === PATTERN_ANCHOR_TOP) return PATTERN_ANCHOR_TOP;
    if (s === PATTERN_ANCHOR_BOTTOM) return PATTERN_ANCHOR_BOTTOM;
    return PATTERN_ANCHOR_RANDOM;
  }

  // Разбирает назначение уровней: массив номеров или строка «5, 12, 18-20».
  // Возвращает отсортированный список без повторов в диапазоне уровней.
  function parseLevels(value) {
    const out = [];
    const push = (n) => {
      const v = Math.trunc(Number(n));
      if (!Number.isFinite(v)) return;
      if (v < LEVEL_MIN || v > LEVEL_MAX) return;
      if (out.indexOf(v) === -1) out.push(v);
    };
    const addRange = (from, to) => {
      const a = Math.min(from, to);
      const b = Math.max(from, to);
      for (let n = a; n <= b; n++) push(n);
    };

    if (Array.isArray(value)) {
      for (const item of value) {
        const raw = String(item).trim();
        const range = raw.match(/^(\d+)\s*-\s*(\d+)$/);
        if (range) addRange(Number(range[1]), Number(range[2]));
        else push(raw);
      }
    } else if (typeof value === 'string') {
      for (const part of value.split(/[,\s;]+/)) {
        if (!part) continue;
        const range = part.match(/^(\d+)\s*-\s*(\d+)$/);
        if (range) addRange(Number(range[1]), Number(range[2]));
        else push(part);
      }
    }

    out.sort((a, b) => a - b);
    return out;
  }

  // Печатает список уровней: соседние уровни сворачиваются в диапазон.
  function formatLevels(levels) {
    if (!levels || levels.length === 0) return '';
    const parts = [];
    let i = 0;
    while (i < levels.length) {
      let j = i;
      while (j + 1 < levels.length && levels[j + 1] === levels[j] + 1) j += 1;
      if (j > i + 1) parts.push(levels[i] + '–' + levels[j]);
      else if (j === i + 1) parts.push(String(levels[i]), String(levels[j]));
      else parts.push(String(levels[i]));
      i = j + 1;
    }
    return parts.join(', ');
  }

  // Приводит рисунок (сетку клеток) к единому виду.
  // Клетка: 0 — дыра, 1 — обычный блок, 2..10 — прочный.
  function normalizeDrawing(raw, fallbackCols, fallbackRows) {
    const source = raw && typeof raw === 'object' ? raw : {};
    const cols = Math.max(1, Math.trunc(Number(source.cols)) || fallbackCols || PATTERN_GRID_COLS);
    const rows = Math.max(1, Math.trunc(Number(source.rows)) || fallbackRows || PATTERN_GRID_ROWS);
    const rawCells = Array.isArray(source.cells) ? source.cells : [];
    const cells = new Array(cols * rows);
    for (let i = 0; i < cells.length; i++) {
      const raw = rawCells[i];
      // Дырой считается только явный числовой ноль.
      // Пустая клетка или мусор в данных — обычный блок.
      if (raw === 0) {
        cells[i] = 0;
        continue;
      }
      const v = Math.trunc(Number(raw));
      cells[i] = Number.isFinite(v) && v > 0 ? Math.min(10, v) : 1;
    }
    return { cols, rows, cells };
  }

  // Приводит список вариантов рисунка к единому виду.
  function normalizeVariants(value, cols, rows) {
    if (!Array.isArray(value)) return [];
    const out = [];
    for (const item of value) {
      if (out.length >= PATTERN_VARIANTS_MAX) break;
      out.push(normalizeDrawing(item, cols, rows));
    }
    return out;
  }

  // Приводит паттерн к единому виду: сетка, окно появления, частота,
  // уровни, варианты и клетки. Клетка: 0 — дыра, 1 — обычный блок,
  // 2..10 — прочный.
  function normalizePattern(raw, index) {
    const source = raw && typeof raw === 'object' ? raw : {};
    const drawing = normalizeDrawing(source, PATTERN_GRID_COLS, PATTERN_GRID_ROWS);
    return {
      id: typeof source.id === 'string' && source.id ? source.id : 'p' + (index + 1),
      name: typeof source.name === 'string' && source.name
        ? source.name.slice(0, 60)
        : 'Паттерн ' + (index + 1),
      // Якорь: с какого края стены паттерн начинается.
      anchor: clampAnchor(source.anchor),
      // Окно появления: где паттерн может выпасть. null — окна нет.
      window: normalizeWindow(source.window),
      // Частота: сколько копий паттерна ставится на уровне из окна.
      frequency: clampFrequency(
        source.frequency !== undefined ? source.frequency : source.weight
      ),
      // Точечные уровни: на них паттерн стоит гарантированно, один раз.
      levels: parseLevels(source.levels),
      // Исключения: на этих уровнях паттерн не выпадает.
      exclude: parseLevels(source.exclude),
      cols: drawing.cols,
      rows: drawing.rows,
      cells: drawing.cells,
      // Варианты рисунка: копии паттерна выглядят по-разному.
      variants: normalizeVariants(source.variants, drawing.cols, drawing.rows),
    };
  }

  // Приводит набор паттернов к единому виду.
  function normalizeList(list) {
    if (!Array.isArray(list)) return [];
    return list.map(normalizePattern);
  }

  // Есть ли в рисунке что-то кроме обычных блоков.
  function drawingNotEmpty(drawing) {
    if (!drawing || !Array.isArray(drawing.cells)) return false;
    for (let i = 0; i < drawing.cells.length; i++) {
      if (drawing.cells[i] !== 1) return true;
    }
    return false;
  }

  // Рисунки паттерна, которые идут в игру: основной и варианты.
  // Вариант без рисунка пропускается: ставить его нечего.
  function patternVariants(pattern) {
    const out = [];
    if (!pattern) return out;
    const base = { cols: pattern.cols, rows: pattern.rows, cells: pattern.cells };
    if (drawingNotEmpty(base)) out.push(base);
    const variants = Array.isArray(pattern.variants) ? pattern.variants : [];
    for (const v of variants) {
      if (!drawingNotEmpty(v)) continue;
      out.push({ cols: v.cols, rows: v.rows, cells: v.cells });
    }
    // Совсем пустой паттерн: возвращаем основной рисунок, чтобы
    // индексы вариантов не поехали.
    if (out.length === 0) out.push(base);
    return out;
  }

  // Переводит паттерн старого формата (версия 1) в новый.
  // В старом формате ноль означал «клетка не нарисована», а вырезались
  // только нули внутри прямоугольника фигуры. В новом формате ноль —
  // это дыра, поэтому клетки вне фигуры становятся обычными блоками (1),
  // а нули внутри фигуры остаются дырами.
  function migratePatternV1(source) {
    const raw = source && typeof source === 'object' ? source : {};
    const cols = Math.max(1, Math.trunc(Number(raw.cols)) || PATTERN_GRID_COLS);
    const rows = Math.max(1, Math.trunc(Number(raw.rows)) || PATTERN_GRID_ROWS);
    const rawCells = Array.isArray(raw.cells) ? raw.cells : [];

    // Границы фигуры в старом формате: только клетки со значением больше нуля.
    let minC = cols;
    let maxC = -1;
    let minR = rows;
    let maxR = -1;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const v = Math.trunc(Number(rawCells[r * cols + c]));
        if (!Number.isFinite(v) || v <= 0) continue;
        if (c < minC) minC = c;
        if (c > maxC) maxC = c;
        if (r < minR) minR = r;
        if (r > maxR) maxR = r;
      }
    }

    const cells = new Array(cols * rows);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const v = Math.trunc(Number(rawCells[r * cols + c]));
        const i = r * cols + c;
        if (Number.isFinite(v) && v > 0) {
          cells[i] = Math.min(10, v);
          continue;
        }
        const insideFigure = maxC >= 0
          && c >= minC && c <= maxC
          && r >= minR && r <= maxR;
        // Внутри фигуры ноль — дыра, снаружи — обычный блок.
        cells[i] = insideFigure ? 0 : 1;
      }
    }

    return { ...raw, cols, rows, cells };
  }

  // Переводит паттерн формата 4 в формат 5: сложность заменяется
  // окном появления. Сложность N означала «появляется с первого уровня,
  // но не позже своей ступени» — ступень была из пяти уровней.
  // Ручные уровни остаются точечными.
  function migratePatternV4(source) {
    const raw = source && typeof source === 'object' ? source : {};
    const hasComplexity = raw.complexity !== undefined;
    const complexity = Math.trunc(Number(raw.complexity));
    const step = 5;
    let window = null;
    if (Number.isFinite(complexity) && complexity > 0) {
      const to = Math.min(LEVEL_MAX, Math.max(LEVEL_MIN, complexity * step));
      window = { from: LEVEL_MIN, to };
    } else if (!hasComplexity && raw.window === undefined) {
      // Файлы, где поля сложности не было вовсе: раньше для них
      // подставлялась сложность 1, то есть уровни 1–5.
      window = { from: LEVEL_MIN, to: Math.min(LEVEL_MAX, LEVEL_MIN + step - 1) };
    }
    return {
      ...raw,
      window: raw.window !== undefined ? raw.window : window,
      weight: raw.weight !== undefined ? raw.weight : PATTERN_FREQUENCY_DEFAULT,
      exclude: raw.exclude !== undefined ? raw.exclude : [],
      complexity: undefined,
    };
  }

  // Переводит паттерн формата 5 в формат 6: вес становится частотой.
  // Значение переносится как есть, но смысл меняется: теперь это число
  // копий паттерна на уровне, а не доля среди кандидатов окна.
  function migratePatternV6(source) {
    const raw = source && typeof source === 'object' ? source : {};
    const frequency = raw.frequency !== undefined ? raw.frequency : raw.weight;
    return {
      ...raw,
      frequency: frequency === undefined ? PATTERN_FREQUENCY_DEFAULT : frequency,
      weight: undefined,
    };
  }

  // Приводит набор паттернов к текущему формату.
  //   версия 1 — старая семантика клеток: ноль внутри рисунка становится дырой;
  //   версия 2 — семантика клеток уже новая, добавляется только якорь;
  //   версия 3 — сложность обычная, якорь без значения = «где получится»;
  //   версия 4 — сложность может быть не назначена;
  //   версия 5 — сложности нет: окно появления, вес, точки, исключения;
  //   версия 6 — вес переименован в частоту: число копий на уровне.
  function migrateList(list, version) {
    if (!Array.isArray(list)) return [];
    let out = list;
    if (version < 2) out = out.map(migratePatternV1);
    if (version < 5) out = out.map(migratePatternV4);
    if (version < 6) out = out.map(migratePatternV6);
    return normalizeList(out);
  }

  // Читает источник паттернов: файл или черновик.
  function normalizeSource(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const version = Math.trunc(Number(raw.version)) || 1;
    const patterns = migrateList(raw.patterns, version);
    const updated = typeof raw.updated === 'string' ? raw.updated : '';
    return { patterns, updated, time: Date.parse(updated) || 0 };
  }

  // Паттерны из файла data/patterns.js.
  function readFileSource() {
    return normalizeSource(window.JumperPatterns);
  }

  // Паттерны из черновика в localStorage.
  function readDraftSource() {
    try {
      const text = window.localStorage.getItem(PATTERNS_DRAFT_KEY);
      if (!text) return null;
      return normalizeSource(JSON.parse(text));
    } catch (err) {
      return null;
    }
  }

  // Сливает два набора паттернов. Паттерн считается тем же самым,
  // если совпадает его id или название: при совпадении побеждает
  // более свежий источник — у файла и у черновика своя дата.
  //
  // Раньше черновик побеждал всегда, и старый черновик в браузере мог
  // навсегда затенить свежий файл: правки из редактора просто не
  // доходили до игры.
  function mergeSources(file, draft) {
    const patterns = [];
    const indexById = new Map();
    const indexByName = new Map();
    // Дата источника: 0 — неизвестно.
    const fileTime = file ? (file.time || 0) : 0;
    const draftTime = draft ? (draft.time || 0) : 0;
    const add = (p, sourceTime) => {
      const byId = indexById.get(p.id);
      const byName = indexByName.get(p.name);
      const at = byId !== undefined ? byId : byName;
      if (at !== undefined) {
        // Такой паттерн уже есть: побеждает более свежий источник.
        // При равных датах побеждает черновик — так было и раньше.
        if (sourceTime >= patterns[at].time) {
          patterns[at] = { pattern: p, time: sourceTime };
        }
        indexById.set(p.id, at);
        indexByName.set(p.name, at);
        return;
      }
      indexById.set(p.id, patterns.length);
      indexByName.set(p.name, patterns.length);
      patterns.push({ pattern: p, time: sourceTime });
    };
    if (file) for (const p of file.patterns) add(p, fileTime);
    if (draft) for (const p of draft.patterns) add(p, draftTime);
    return patterns.map((entry) => entry.pattern);
  }

  // Текущий набор паттернов: файл и черновик объединяются, а не
  // заменяют друг друга. Раньше побеждал тот, у кого позже дата, и
  // набор из одного источника полностью скрывал другой: новые
  // паттерны в файле были не видны, пока в браузере лежал черновик.
  // Теперь видны оба, а при совпадении id или названия побеждает
  // более свежий источник: файл, если он обновлён позже черновика,
  // иначе черновик.
  function currentSource() {
    const file = readFileSource();
    const draft = readDraftSource();
    if (!file && !draft) return { patterns: [], source: 'empty', updated: '' };
    if (!file) return { patterns: draft.patterns, source: 'draft', updated: draft.updated };
    if (!draft) return { patterns: file.patterns, source: 'file', updated: file.updated };
    const patterns = mergeSources(file, draft);
    const updated = draft.time >= file.time ? draft.updated : file.updated;
    return { patterns, source: 'merged', updated };
  }

  // Паттерны только из файла data/patterns.js.
  function filePatterns() {
    const file = readFileSource();
    return file ? file.patterns : [];
  }

  // Паттерны только из черновика в localStorage.
  function draftPatterns() {
    const draft = readDraftSource();
    return draft ? draft.patterns : [];
  }

  // Все паттерны (копия, чтобы вызывающий код не портил состояние).
  function getAll() {
    return currentSource().patterns.map((p) => ({
      ...p,
      cells: p.cells.slice(),
      levels: p.levels.slice(),
      variants: (p.variants || []).map((v) => ({
        cols: v.cols,
        rows: v.rows,
        cells: v.cells.slice(),
      })),
    }));
  }

  // Заменяет набор паттернов и сохраняет черновик.
  function setAll(list) {
    const patterns = normalizeList(list);
    const source = { version: PATTERNS_FORMAT_VERSION, updated: new Date().toISOString(), patterns };
    try {
      window.localStorage.setItem(PATTERNS_DRAFT_KEY, JSON.stringify(source));
    } catch (err) {
      // localStorage может быть недоступен: это не критично.
    }
    return patterns;
  }

  // Убирает черновик: источником снова становится файл.
  function clearDraft() {
    try {
      window.localStorage.removeItem(PATTERNS_DRAFT_KEY);
    } catch (err) {
      // Игнорируем: черновик просто останется на месте.
    }
  }

  // Общий вид данных паттернов для файла и экспорта.
  function buildPayload(list, updated) {
    return {
      version: PATTERNS_FORMAT_VERSION,
      updated: updated || new Date().toISOString(),
      patterns: normalizeList(list).map((p) => ({
        id: p.id,
        name: p.name,
        // Якорь: с какого края стены паттерн начинается.
        anchor: p.anchor,
        // Окно появления: где паттерн может выпасть. null — окна нет.
        window: p.window ? { from: p.window.from, to: p.window.to } : null,
        // Частота: сколько копий паттерна ставится на уровне из окна.
        frequency: p.frequency,
        // Точечные уровни: на них паттерн стоит гарантированно, один раз.
        levels: p.levels.slice(),
        // Исключения: на этих уровнях паттерн не выпадает.
        exclude: p.exclude.slice(),
        cols: p.cols,
        rows: p.rows,
        cells: p.cells,
        // Варианты рисунка: копии паттерна выглядят по-разному.
        variants: (p.variants || []).map((v) => ({
          cols: v.cols,
          rows: v.rows,
          cells: v.cells,
        })),
      })),
    };
  }

  // Строки файла с клетками рисунка: по одной строке на ряд сетки,
  // чтобы файл оставался читаемым и его можно было править руками.
  function drawingLines(cells, cols, indent) {
    const lines = [];
    for (let r = 0; r * cols < cells.length; r++) {
      const row = cells.slice(r * cols, (r + 1) * cols);
      lines.push(indent + row.join(', '));
    }
    return lines.join(',\n');
  }

  // Текст файла data/patterns.js с указанными паттернами.
  // Клетки печатаются по одной строке на ряд сетки, чтобы файл
  // оставался читаемым и его можно было править руками.
  function serializeFile(list, updated) {
    const payload = buildPayload(list, updated);
    const blocks = payload.patterns.map((p) => {
      const lines = drawingLines(p.cells, p.cols, '        ');
      const variants = p.variants.map((v) => [
        '        {',
        '          "cols": ' + v.cols + ',',
        '          "rows": ' + v.rows + ',',
        '          "cells": [',
        drawingLines(v.cells, v.cols, '          '),
        '          ]',
        '        }',
      ].join('\n'));
      const variantsBlock = variants.length === 0
        ? '      "variants": []'
        : '      "variants": [\n' + variants.join(',\n') + '\n      ]';
      return [
        '    {',
        '      "id": ' + JSON.stringify(p.id) + ',',
        '      "name": ' + JSON.stringify(p.name) + ',',
        '      "anchor": ' + JSON.stringify(p.anchor) + ',',
        '      "window": ' + (p.window ? '{ "from": ' + p.window.from + ', "to": ' + p.window.to + ' }' : 'null') + ',',
        '      "frequency": ' + p.frequency + ',',
        '      "levels": ' + JSON.stringify(p.levels) + ',',
        '      "exclude": ' + JSON.stringify(p.exclude) + ',',
        '      "cols": ' + p.cols + ',',
        '      "rows": ' + p.rows + ',',
        '      "cells": [',
        lines,
        '      ],',
        variantsBlock,
        '    }',
      ].join('\n');
    });

    return '// Паттерны Jumper: физическое хранилище паттернов.\n'
      + '// Файл подключается тегом <script> и переносится вместе с игрой.\n'
      + '// Формат клетки: 0 — дыра (блока нет), 1 — обычный блок, 2..10 — прочный блок.\n'
      + '// Окно появления: { from, to } — уровни, где паттерн может выпасть;\n'
      + '//   null — окна нет, паттерн живёт только на точечных уровнях.\n'
      + '// Частота: 1..10 — сколько копий паттерна ставится на уровне из окна.\n'
      + '// Варианты: дополнительные рисунки паттерна, чтобы копии не были одинаковыми.\n'
      + '// Точечные уровни: на них паттерн появляется гарантированно, один раз.\n'
      + '// Исключения: на этих уровнях паттерн не появляется вовсе.\n'
      + '// Якорь: top — сверху стены, bottom — снизу стены, random — где получится.\n'
      + 'window.JumperPatterns = {\n'
      + '  "version": ' + payload.version + ',\n'
      + '  "updated": ' + JSON.stringify(payload.updated) + ',\n'
      + '  "patterns": [\n'
      + blocks.join(',\n')
      + '\n  ]\n'
      + '};\n';
  }

  // Тот же набор в виде чистого JSON — для переноса на другие платформы.
  function serializeJson(list, updated) {
    return JSON.stringify(buildPayload(list, updated), null, 2);
  }

  // Разбирает импортированный файл: понимает и JS-обёртку, и чистый JSON.
  function parse(text) {
    const raw = String(text || '');
    const trimmed = raw.trim();
    if (trimmed.startsWith('{')) {
      const data = JSON.parse(trimmed);
      return migrateList(data.patterns, Math.trunc(Number(data.version)) || 1);
    }
    // Файл data/patterns.js: достаём значение из присваивания.
    const match = trimmed.match(/window\.JumperPatterns\s*=\s*([\s\S]*?);\s*$/);
    if (!match) throw new Error('Не удалось разобрать файл паттернов');
    const data = JSON.parse(match[1]);
    return migrateList(data.patterns, Math.trunc(Number(data.version)) || 1);
  }

  // Имя файла, который сохраняет паттерны.
  function fileName() {
    return PATTERNS_FILE_NAME;
  }

  // ============================================================
  // ПАТТЕРНЫ: ОКНО ПОЯВЛЕНИЯ И РАСКЛАДКА ПО УРОВНЯМ
  // ============================================================

  // Кандидаты для уровня:
  //   explicit — паттерны, у которых уровень стоит в точечных уровнях;
  //              каждый из них ставится на уровне ровно один раз;
  //   auto     — паттерны, у которых окно появления покрывает уровень;
  //              каждый ставится столько копий, сколько задано его
  //              частотой (frequency).
  // Исключения отменяют любое появление: проверка идёт первой.
  function candidatesForLevel(levelNumber, list) {
    const level = Math.trunc(Number(levelNumber)) || LEVEL_MIN;
    const all = Array.isArray(list) ? list : getAll();
    const explicit = [];
    const auto = [];
    for (const p of all) {
      // Исключённый уровень — паттерн тут не появляется вовсе.
      if (p.exclude.indexOf(level) !== -1) continue;
      // Точечный уровень: появление гарантировано, ровно один раз.
      if (p.levels.indexOf(level) !== -1) {
        explicit.push(p);
        continue;
      }
      // Дальше — авто-выбор по окну появления.
      if (!p.window) continue;
      if (level < p.window.from || level > p.window.to) continue;
      auto.push(p);
    }
    return { explicit, auto };
  }

  // Уникальные авто-кандидаты уровня: по одному паттерну из окна.
  function autoCandidatesForLevel(levelNumber, list) {
    const all = Array.isArray(list) ? list : getAll();
    const level = Math.trunc(Number(levelNumber)) || LEVEL_MIN;
    const out = [];
    for (const p of all) {
      if (p.exclude.indexOf(level) !== -1) continue;
      if (p.levels.indexOf(level) !== -1) continue;
      if (!p.window) continue;
      if (level < p.window.from || level > p.window.to) continue;
      out.push(p);
    }
    return out;
  }

  // Описание распределения паттерна по уровням — для списка в редакторе.
  function describePattern(pattern) {
    const parts = [];
    if (pattern.window) parts.push('окно ' + pattern.window.from + '–' + pattern.window.to);
    else parts.push('окна нет');
    parts.push('частота ' + pattern.frequency);
    // Высота фигуры: сколько строк паттерн занимает на стене.
    parts.push('высота ' + trimmedRows(pattern).height);
    if (pattern.levels.length > 0) parts.push('точки ' + formatLevels(pattern.levels));
    if (pattern.exclude.length > 0) parts.push('минус ' + formatLevels(pattern.exclude));
    return parts.join(' · ');
  }

  // Паттерн без окна и без точечных уровней не выпадает никогда.
  function neverDrops(pattern) {
    return !pattern.window && pattern.levels.length === 0;
  }

  // Уровни, на которых паттерн может выпасть автоматически:
  // окно минус исключения (точечные уровни тут не считаются).
  function autoLevels(pattern) {
    if (!pattern.window) return [];
    const out = [];
    for (let lv = pattern.window.from; lv <= pattern.window.to; lv++) {
      if (pattern.exclude.indexOf(lv) !== -1) continue;
      out.push(lv);
    }
    return out;
  }

  // Примерное число копий паттернов на уровне.
  // Считаем так же, как расставляет уровень: сколько копий влезает в
  // карту по ширине, и как они делятся между кандидатами. Если места
  // хватает на все заявки, у каждого паттерна ровно своя частота.
  // Если места меньше, копии делятся пропорционально частоте: у кого
  // частота выше, у того больше доля мест.
  // Паттерны делятся на полосы стены: «сверху» и «снизу» стоят в своих
  // полосах и не мешают друг другу, «где получится» — в любой свободной.
  function estimateCopies(levelNumber, list) {
    const all = Array.isArray(list) ? list : getAll();
    const level = Math.trunc(Number(levelNumber)) || LEVEL_MIN;
    const auto = autoCandidatesForLevel(level, all);
    const counts = new Map();
    for (const p of auto) counts.set(p.id, 0);
    if (auto.length === 0) return counts;

    // Раскладываем кандидатов по полосам стены.
    const groups = new Map();
    for (const p of auto) {
      const key = p.anchor === PATTERN_ANCHOR_TOP
        ? PATTERN_ANCHOR_TOP
        : p.anchor === PATTERN_ANCHOR_BOTTOM
          ? PATTERN_ANCHOR_BOTTOM
          : PATTERN_ANCHOR_RANDOM;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(p);
    }

    const mapCols = mapColsForLevel(level);
    const shares = [];
    for (const [, items] of groups) {
      // Сколько копий влезает в полосу по ширине.
      let colsSum = 0;
      let demand = 0;
      for (const p of items) {
        colsSum += p.cols;
        demand += p.frequency;
      }
      if (demand <= 0) continue;
      const avgCols = colsSum / items.length;
      const capacity = Math.max(
        0,
        Math.floor((mapCols + PATTERN_GAP_CELLS) / (avgCols + PATTERN_GAP_CELLS))
      );
      if (capacity <= 0) continue;
      // Места делятся пропорционально частоте, но не больше своей
      // заявки: если мест хватает, выходит ровно частота.
      for (const p of items) {
        shares.push({
          id: p.id,
          value: Math.min(p.frequency, capacity * p.frequency / demand),
        });
      }
    }

    // На уровне не больше PATTERN_MAX_PER_LEVEL копий: если полос
    // хватает с запасом, доли уменьшаются пропорционально.
    let total = 0;
    for (const s of shares) total += s.value;
    const scale = total > PATTERN_MAX_PER_LEVEL ? PATTERN_MAX_PER_LEVEL / total : 1;
    for (const s of shares) counts.set(s.id, s.value * scale);
    return counts;
  }

  // Число копий паттерна на уровне: гарантированная копия точечного
  // уровня плюс оценка копий из окна появления.
  function expectedPerLevel(pattern, levelNumber, list) {
    const all = Array.isArray(list) ? list : getAll();
    const level = Math.trunc(Number(levelNumber)) || LEVEL_MIN;
    // В списке может лежать устаревшая копия паттерна: редактор меняет
    // частоту раньше, чем записывает его в список. Поэтому считаем по
    // актуальной копии — она заменяет старую, а если паттерна в
    // списке нет, он добавляется как новый кандидат.
    const pool = [];
    let hasOwn = false;
    for (const p of all) {
      if (p.id === pattern.id) {
        if (hasOwn) continue;
        hasOwn = true;
        pool.push(pattern);
        continue;
      }
      pool.push(p);
    }
    if (!hasOwn) pool.push(pattern);

    // Точечный уровень: паттерн встаёт на уровень гарантированно.
    const levels = Array.isArray(pattern.levels) ? pattern.levels : [];
    const exclude = Array.isArray(pattern.exclude) ? pattern.exclude : [];
    const guaranteed = levels.indexOf(level) !== -1
      && exclude.indexOf(level) === -1 ? 1 : 0;

    const counts = estimateCopies(level, pool);
    return guaranteed + (counts.get(pattern.id) || 0);
  }

  // Индекс блоков по клеткам сетки: ключ — ряд * колонки.
  function buildBlockIndex(cols, cell, topY) {
    const index = new Map();
    for (const b of level.blocks) {
      const c = Math.round(b.x / cell);
      const r = Math.round((b.y - topY) / cell);
      index.set(r * cols + c, b);
    }
    return index;
  }

  // Сколько копий шириной width влезает в свободный участок карты.
  // Между копиями остаётся зазор PATTERN_GAP_CELLS, по краям зазора нет.
  function runCapacity(run, width) {
    const length = run.to - run.from + 1;
    return Math.max(0, Math.floor((length + PATTERN_GAP_CELLS) / (width + PATTERN_GAP_CELLS)));
  }

  // Сохраняет ли копия, поставленная в колонку col, вместимость
  // участка: после неё должно остаться место для остальных копий.
  function keepsCapacity(run, col, width) {
    const leftLen = col - PATTERN_GAP_CELLS - run.from;
    const rightLen = run.to - (col + width - 1) - PATTERN_GAP_CELLS;
    let rest = 0;
    if (leftLen >= 0) rest += Math.floor((leftLen + PATTERN_GAP_CELLS) / (width + PATTERN_GAP_CELLS));
    if (rightLen >= 0) rest += Math.floor((rightLen + PATTERN_GAP_CELLS) / (width + PATTERN_GAP_CELLS));
    return rest >= runCapacity(run, width) - 1;
  }

  // Значимая высота паттерна: строки, где есть дыры или прочные блоки.
  // Серый блок (1) — фон стены, высоты фигуры он не задаёт, поэтому
  // пустые по смыслу строки обрезаются. Внутри фигуры серые строки
  // остаются: они часть рисунка.
  // Возвращает первую и последнюю значимые строки сетки и высоту фигуры.
  function trimmedRows(pattern) {
    let first = -1;
    let last = -1;
    for (let r = 0; r < pattern.rows; r++) {
      for (let c = 0; c < pattern.cols; c++) {
        const value = pattern.cells[r * pattern.cols + c];
        // Серый блок высоту не задаёт.
        if (value === 1) continue;
        if (first < 0) first = r;
        last = r;
        break;
      }
    }
    if (first < 0) return { first: 0, last: -1, height: 0 };
    return { first, last, height: last - first + 1 };
  }

  // Полоса стены, которую занимает фигура: видимые ряды.
  function bandOf(row, height, rows) {
    const top = Math.max(0, row);
    const bottom = Math.min(rows - 1, row + height - 1);
    return { top, bottom, height: Math.max(0, bottom - top + 1) };
  }

  // Ряды стены, на которых может стоять фигура при заданном якоре.
  //   top    — фигура прижата к верху стены;
  //   bottom — прижата к низу стены;
  //   random — любой ряд, порядок случайный.
  function anchorRows(anchor, height, rows, random) {
    const maxRow = rows - height;
    // Фигура выше стены: встаёт как есть, лишнее обрезается.
    if (maxRow <= 0) return [0];
    if (anchor === PATTERN_ANCHOR_TOP) return [0];
    if (anchor === PATTERN_ANCHOR_BOTTOM) return [maxRow];
    const out = [];
    for (let r = 0; r <= maxRow; r++) out.push(r);
    // Перемешиваем: случайный якорь выбирает ряд случайно.
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      const tmp = out[i];
      out[i] = out[j];
      out[j] = tmp;
    }
    return out;
  }

  // Свободные участки карты в одной полосе стены: колонки, где в рядах
  // этой полосы нет ни островов, ни ранее поставленных копий. Копия,
  // чья полоса пересекается с текущей, занимает свои колонки и зазор
  // вокруг них: рядом с ней копия не встаёт. Копии из других полос
  // (сверху и снизу) колонки не занимают — их можно ставить в одни
  // и те же места.
  function freeRunsForBand(band, context, state) {
    const blocked = new Set(context.islandCols);
    for (const copy of state.copies) {
      const other = bandOf(copy.row, copy.height, context.rows);
      if (other.height === 0) continue;
      if (other.bottom < band.top || other.top > band.bottom) continue;
      const from = copy.col - PATTERN_GAP_CELLS;
      const to = copy.col + copy.width - 1 + PATTERN_GAP_CELLS;
      for (let c = from; c <= to; c++) {
        if (c >= 0 && c < context.cols) blocked.add(c);
      }
    }
    const runs = [];
    let start = -1;
    for (let c = 0; c <= context.cols; c++) {
      const free = c < context.cols && !blocked.has(c);
      if (free && start < 0) start = c;
      if (!free && start >= 0) {
        runs.push({ from: start, to: c - 1 });
        start = -1;
      }
    }
    return runs;
  }

  // Ищет место под фигуру паттерна: не поверх островов, их зазоров и
  // ранее поставленных копий. Якорь задаёт полосу стены, внутри полосы
  // копии встают в свободный участок с зазором друг от друга.
  // shape — рисунок, который в этот раз ставится: основной или вариант.
  function findSpot(shape, context, random, state) {
    const trim = trimmedRows(shape);
    // Паттерн без значимых клеток нечего ставить.
    if (trim.height <= 0) return null;
    const width = shape.cols;

    for (const row of anchorRows(shape.anchor, trim.height, context.rows, random)) {
      const band = bandOf(row, trim.height, context.rows);
      if (band.height <= 0) continue;
      const runs = freeRunsForBand(band, context, state);
      // Из участков выбираем самый просторный: так на карте поместится
      // максимум копий. Среди равных — случайно, чтобы копии не вставали
      // каждый раз в одно и то же место.
      let best = 0;
      let bestRuns = [];
      for (const run of runs) {
        const cap = runCapacity(run, width);
        if (cap > best) {
          best = cap;
          bestRuns = [run];
        } else if (cap === best && cap > 0) {
          bestRuns.push(run);
        }
      }
      if (best <= 0) continue;

      const run = bestRuns[Math.floor(random() * bestRuns.length)];
      // Колонка внутри участка: такая, после которой место ещё останется.
      // Из равноценных — случайная.
      const positions = [];
      for (let col = run.from; col + width - 1 <= run.to; col++) {
        if (keepsCapacity(run, col, width)) positions.push(col);
      }
      const pool = positions.length > 0 ? positions : [run.from];
      const col = pool[Math.floor(random() * pool.length)];
      return { col, row, trim };
    }
    return null;
  }

  // Убирает вырезанные блоки из массива уровня.
  function removeCutBlocks(cut) {
    if (cut.size === 0) return;
    const blocks = level.blocks;
    let write = 0;
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i];
      if (cut.has(b)) continue;
      blocks[write] = b;
      write += 1;
    }
    blocks.length = write;
  }

  // Ставит рисунок паттерна на поле: клетка 0 вырезает дыру в стене,
  // клетка 1 оставляет обычный блок, клетка 2..10 делает блок прочным.
  // Ставится только значимая часть фигуры: строки с одними серыми
  // блоками в стену не переносятся.
  function stampPattern(shape, spot, context) {
    const { cols, rows, topY, cell, occupiedCells, spawnCol } = context;
    const index = buildBlockIndex(cols, cell, topY);
    const cut = new Set();
    const trim = spot.trim;

    for (let i = 0; i < trim.height; i++) {
      const row = spot.row + i;
      if (row < 0 || row >= rows) continue;
      for (let c = 0; c < shape.cols; c++) {
        const col = spot.col + c;
        if (col < 0 || col >= cols) continue;
        const key = row * cols + col;
        // Ящик на месте — клетку не трогаем.
        if (occupiedCells.has(key)) continue;

        const value = shape.cells[(trim.first + i) * shape.cols + c] | 0;
        const block = index.get(key);
        if (value === 0) {
          // Под стартом шарика стена остаётся целой: иначе он сразу провалится.
          if (col === spawnCol) continue;
          if (block) cut.add(block);
          continue;
        }
        if (!block) continue;
        // Клетка 1 — обычный блок, 2..10 — прочный с такой прочностью.
        block.maxHp = value;
        block.hp = value;
      }
    }

    removeCutBlocks(cut);
  }

  // Раскладывает паттерны по уровню и возвращает список поставленных.
  // Сначала ставятся паттерны с точечным уровнем: они должны попасть
  // на уровень обязательно, поэтому идут первыми.
  // Потом добавляются авто-паттерны: каждый столько копий, сколько
  // задано его частотой. Если места не хватает, копии достаются тем
  // паттернам, у которых частота выше: выбор случайный, но взвешенный
  // по частоте, поэтому паттерн из начала списка не забирает всё место.
  function applyToLevel(random, context) {
    const { explicit, auto } = candidatesForLevel(level.number);
    if (explicit.length === 0 && auto.length === 0) return [];

    const placed = [];
    // Уже поставленные копии: по ним видно, какие ряды стены
    // заняты и где нельзя ставить новую копию.
    const state = { copies: [] };

    // Выбор вариантов рисунка: у каждого паттерна свой перемешанный
    // список вариантов, копии берут варианты по очереди. Поэтому при
    // частоте 3 и трёх вариантах на уровне встанут все три (по одному
    // разу), при частоте 1 — один случайный вариант, а при частоте 3
    // и одном варианте — три раза один и тот же.
    const variantPickers = new Map();

    const variantPicker = (pattern) => {
      let picker = variantPickers.get(pattern.id);
      if (!picker) {
        const variants = patternVariants(pattern);
        const order = [];
        for (let i = 0; i < variants.length; i++) order.push(i);
        // Перемешиваем: одинаковые варианты не должны стоять подряд.
        for (let i = order.length - 1; i > 0; i--) {
          const j = Math.floor(random() * (i + 1));
          const tmp = order[i];
          order[i] = order[j];
          order[j] = tmp;
        }
        picker = { variants, order, cursor: 0 };
        variantPickers.set(pattern.id, picker);
      }
      return picker;
    };

    const place = (pattern, isExplicit) => {
      const picker = variantPicker(pattern);
      // На точечном уровне копия ровно одна: берём случайный вариант.
      // Авто-копии идут по очереди: сначала все разные варианты,
      // потом они повторяются. Если выбранный вариант не влезает,
      // пробуем следующий.
      const attempts = isExplicit ? 1 : picker.order.length;
      for (let a = 0; a < attempts; a++) {
        const position = isExplicit
          ? Math.floor(random() * picker.order.length)
          : (picker.cursor + a) % picker.order.length;
        const variantIndex = picker.order[position];
        const drawing = picker.variants[variantIndex];
        const shape = {
          cols: drawing.cols,
          rows: drawing.rows,
          cells: drawing.cells,
          anchor: pattern.anchor,
        };
        const spot = findSpot(shape, context, random, state);
        if (!spot) continue;
        stampPattern(shape, spot, context);
        state.copies.push({
          col: spot.col,
          row: spot.row,
          width: shape.cols,
          height: spot.trim.height,
        });
        placed.push({
          id: pattern.id,
          name: pattern.name,
          frequency: pattern.frequency,
          col: spot.col,
          row: spot.row,
          width: shape.cols,
          height: spot.trim.height,
          explicit: isExplicit,
          variant: variantIndex,
        });
        // Вариант засчитывается только после успешной постановки:
        // неудачное место не должно съедать вариант.
        if (!isExplicit) picker.cursor = position + 1;
        return true;
      }
      return false;
    };

    // Паттерны с точечным уровнем: каждый ровно один раз.
    for (const pattern of explicit) {
      if (!place(pattern, true)) break;
    }

    // Авто-паттерны: у каждого своя заявка — сколько копий он хочет
    // (его частота). Место раздаётся случайно, но вес заявки равен
    // частоте: у кого частота выше, у того больше шанс получить
    // копию. Порядок в списке не важен — первый паттерн не забирает
    // всё место, а последние тоже появляются.
    const demand = new Map();
    for (const pattern of auto) demand.set(pattern.id, pattern.frequency);
    // Паттерн, который больше не влезает в свободные участки карты,
    // выбывает: свободное место только уменьшается, обратно он уже
    // не поместится.
    const dropped = new Set();
    let autoPlaced = 0;
    while (autoPlaced < PATTERN_MAX_PER_LEVEL) {
      let total = 0;
      for (const pattern of auto) {
        if (dropped.has(pattern.id)) continue;
        total += demand.get(pattern.id);
      }
      if (total <= 0) break;

      // Выбор с весом: шанс пропорционален остатку заявки.
      let roll = random() * total;
      let picked = null;
      for (const pattern of auto) {
        if (dropped.has(pattern.id)) continue;
        const left = demand.get(pattern.id);
        if (left <= 0) continue;
        roll -= left;
        if (roll < 0) {
          picked = pattern;
          break;
        }
      }
      // Страховка от погрешности случайного числа: берём последнего
      // паттерна с непустой заявкой.
      if (!picked) {
        for (let i = auto.length - 1; i >= 0; i--) {
          if (dropped.has(auto[i].id)) continue;
          if (demand.get(auto[i].id) > 0) {
            picked = auto[i];
            break;
          }
        }
      }
      if (!picked) break;

      if (place(picked, false)) {
        demand.set(picked.id, demand.get(picked.id) - 1);
        autoPlaced += 1;
      } else {
        // Не влез: забираем его из раздачи, место достанется другим.
        dropped.add(picked.id);
      }
    }

    return placed;
  }

  // Предупреждает в консоли, если в игре участвует черновик:
  // он живёт только в этом браузере и не переедет вместе с игрой.
  function warnAboutSource() {
    const source = currentSource();
    if (source.source === 'draft' && source.patterns.length > 0) {
      console.warn(
        'Jumper: паттерны взяты из черновика (localStorage), а не из файла data/patterns.js. '
        + 'Сохраните паттерны в файл из редактора.'
      );
    } else if (source.source === 'merged' && source.patterns.length > 0) {
      console.warn(
        'Jumper: паттерны взяты из файла data/patterns.js и из черновика (localStorage) одновременно. '
        + 'Сохраните объединённый набор в файл из редактора, чтобы черновик перестал влиять на игру.'
      );
    }
    return source;
  }

  Jumper.patterns = {
    getAll,
    setAll,
    clearDraft,
    serializeFile,
    serializeJson,
    parse,
    fileName,
    candidatesForLevel,
    autoCandidatesForLevel,
    describePattern,
    neverDrops,
    autoLevels,
    expectedPerLevel,
    estimateCopies,
    parseLevels,
    formatLevels,
    applyToLevel,
    warnAboutSource,
    currentSource,
    filePatterns,
    draftPatterns,
    trimmedRows,
    patternVariants,
    gridCols: PATTERN_GRID_COLS,
    gridRows: PATTERN_GRID_ROWS,
  };
})();
