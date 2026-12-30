window.Jumper = window.Jumper || {};

(() => {
  const { MAX_JUMPS, DURABLE_HP_MAX, BONUS_LABELS, BONUS_TYPE_BY_ID, BOX_COLOR_ACCENT, BOX_COLOR_WARN_MS, BOX_BLINK_FACTOR, BOX_DIM_FACTOR, BOX_LEVEL_MAX, UPGRADE_LEVEL_MAX, ABILITY_MARK_WARN_MS, ABILITY_MARK_RADIUS_RATIO, COLOR_PURPLE, COLOR_PURPLE_RING_BG, COLOR_ARCADE_BALL, COLOR_ARCADE_BALL_STROKE, COLOR_INFECTED, COLOR_BG, COLOR_MAP_EDGE, COLOR_MAP_EDGE_LINE, COLOR_STRIPE, STRIPE_PARALLAX, COLOR_BALL_FILL, COLOR_BALL_STROKE, COLOR_MINI_BALL_FILL, COLOR_MINI_BALL_STROKE, TRAIL_SEGMENTS, COLOR_INDICATOR, COLOR_BONUS_BG, COLOR_ABILITY_MARK, COLOR_ABILITY_MARK_STROKE, COLOR_ABILITY_MARK_BOLT, COLOR_ABILITY_LIGHTNING, COLOR_ABILITY_LIGHTNING_GLOW, COLOR_OVERLAY, COLOR_RING_BG, COLOR_TEXT, COLOR_HINT, COLOR_HUD_MAIN, COLOR_HUD_TOTAL, COLOR_HEART, COLOR_ISLAND, COLOR_ISLAND_EDGE, COLOR_PANEL_BG, COLOR_PANEL_BORDER, COLOR_BUTTON_BG, COLOR_BUTTON_BORDER, COLOR_BUTTON_TEXT, UNIT_BY_SIZE, UNIT_FLASH_COLOR, UNIT_EDGE_WIDTH, UNIT_TEXT_HALO, UNIT_TEXT_FONT, UNIT_TEXT_RATIO, UNIT_TEXT_MIN_PX, UNIT_TEXT_MAX_PX, UNIT_TEXT_MAX_WIDTH_RATIO, UNIT_TEXT_HALO_WIDTH, UNIT_TEXT_COLOR, durableColor, COLOR_LONELY_EDGE, COLOR_SCORE_LABEL, COLOR_SCORE_LABEL_SHADOW, LONELY_EDGE_WIDTH, LABEL_RISE_PX, LABEL_FONT_SIZE } = Jumper.config;
  const { world, level, fx, ui, ball, bonuses } = Jumper.state;
  const { ctx } = Jumper;

  // Штриховые узоры задаются константами, чтобы не создавать массивы каждый кадр.
  const DASH_PATTERN = [8, 6];
  const NO_DASH = [];

  // Настройки кольцевой шкалы прыжков. Читаются с запасом: из старого
  // кэша config.js их может не быть (смешанный кэш — см. AGENTS.md).
  const JUMP_GAUGE_RADIUS_RATIO = Jumper.config.JUMP_GAUGE_RADIUS_RATIO || 0.8;
  const JUMP_GAUGE_WIDTH_RATIO = Jumper.config.JUMP_GAUGE_WIDTH_RATIO || 0.28;
  const JUMP_GAUGE_SECTOR_GAP_DEG = Jumper.config.JUMP_GAUGE_SECTOR_GAP_DEG || 12;
  // Оформление лампочек шкалы: цвета и доли толщины полосы. Читаются с
  // запасом: из старого кэша config.js их может не быть (смешанный кэш).
  const JUMP_GAUGE_BEZEL_RATIO = Jumper.config.JUMP_GAUGE_BEZEL_RATIO || 0.28;
  const JUMP_GAUGE_CORE_INSET_RATIO = Jumper.config.JUMP_GAUGE_CORE_INSET_RATIO || 0.3;
  const JUMP_GAUGE_GLINT_RATIO = Jumper.config.JUMP_GAUGE_GLINT_RATIO || 0.12;
  const COLOR_JUMP_LAMP_BEZEL = Jumper.config.COLOR_JUMP_LAMP_BEZEL || '#171b22';
  const COLOR_JUMP_LAMP_ON = Jumper.config.COLOR_JUMP_LAMP_ON || '#ff9c1a';
  const COLOR_JUMP_LAMP_ON_CORE = Jumper.config.COLOR_JUMP_LAMP_ON_CORE || '#fff2cf';
  const COLOR_JUMP_LAMP_OFF = Jumper.config.COLOR_JUMP_LAMP_OFF || '#39404a';
  const COLOR_JUMP_LAMP_OFF_CORE = Jumper.config.COLOR_JUMP_LAMP_OFF_CORE || '#4a515c';
  const COLOR_JUMP_LAMP_GLINT = Jumper.config.COLOR_JUMP_LAMP_GLINT || '#ffffff';
  const JUMP_GAUGE_GLOW_WIDTHS = Jumper.config.JUMP_GAUGE_GLOW_WIDTHS?.length === 2
    ? Jumper.config.JUMP_GAUGE_GLOW_WIDTHS : [0.19, 0.095];
  const JUMP_GAUGE_GLOW_ALPHAS = Jumper.config.JUMP_GAUGE_GLOW_ALPHAS?.length === 2
    ? Jumper.config.JUMP_GAUGE_GLOW_ALPHAS : [0.32, 0.65];
  const COLOR_JUMP_LAMP_GLOW = Jumper.config.COLOR_JUMP_LAMP_GLOW || '#ffa42a';

  // Настройки кругов взрыва читаются с запасом: из старого кэша config.js
  // их может не быть (смешанный кэш — см. AGENTS.md).
  const BLAST_CIRCLE_COUNT = Jumper.config.BLAST_CIRCLE_COUNT || 3;
  const BLAST_CIRCLE_INNER_RATIO = Jumper.config.BLAST_CIRCLE_INNER_RATIO || 0.33;
  const BLAST_CIRCLE_START = Jumper.config.BLAST_CIRCLE_START || [0, 0.25, 0.5];
  const BLAST_CIRCLE_LIFE = Jumper.config.BLAST_CIRCLE_LIFE || [0.7, 0.45, 0.3];
  const BLAST_CIRCLE_KEEP = Jumper.config.BLAST_CIRCLE_KEEP || [0.85, 1.45, 1.4];
  const BLAST_CIRCLE_ALPHA = Jumper.config.BLAST_CIRCLE_ALPHA || [1.45, 1.15, 0.9];
  const BLAST_FILL_ALPHA = Jumper.config.BLAST_FILL_ALPHA || 0.1;
  const BLAST_RING_ALPHA = Jumper.config.BLAST_RING_ALPHA || 0.5;
  // Самое большое кольцо — вдвое прозрачнее остальных: и яркий край, и
  // середина. Читается с запасом (старый кэш config.js).
  const BLAST_BIG_RING_ALPHA = Jumper.config.BLAST_BIG_RING_ALPHA || 0.25;
  const BLAST_BIG_FILL_ALPHA = Jumper.config.BLAST_BIG_FILL_ALPHA || 0.05;
  const BLAST_RING_WIDTH_PX = Jumper.config.BLAST_RING_WIDTH_PX || null;
  const BLAST_RING_SHARE = Jumper.config.BLAST_RING_SHARE || [0.07, 0.19, 0.3];
  const BLAST_FADE_IN_SHARE = Jumper.config.BLAST_FADE_IN_SHARE || 0.12;
  const COLOR_BLAST = Jumper.config.COLOR_BLAST || '#ffffff';

  // Вспышка жёлтым после взрыва: блоки, что остались вокруг воронки, и
  // те, что выдержали удар (с прочностью), коротко подсвечиваются и гаснут.
  const FLASH_YELLOW_COLOR = Jumper.config.FLASH_YELLOW_COLOR || '#ffe600';
  const FLASH_YELLOW_ALPHA = Jumper.config.FLASH_YELLOW_ALPHA || 0.95;
  const FLASH_LIFE_MS = Jumper.config.FLASH_LIFE_MS || 260;

  // Импульс юнита от удара: сдвиг вниз в промежутках между блоками и
  // длительность. Читаются с запасом из старого кэша config.js
  // (смешанный кэш).
  const UNIT_HIT_SHIFT_GAPS = typeof Jumper.config.UNIT_HIT_SHIFT_GAPS === 'number'
    ? Jumper.config.UNIT_HIT_SHIFT_GAPS
    : 2;
  const BLOCK_HIT_SHIFT_GAPS = typeof Jumper.config.BLOCK_HIT_SHIFT_GAPS === 'number'
    ? Jumper.config.BLOCK_HIT_SHIFT_GAPS
    : 1;
  const UNIT_HIT_ANIM_MS = typeof Jumper.config.UNIT_HIT_ANIM_MS === 'number'
    ? Jumper.config.UNIT_HIT_ANIM_MS
    : 340;

  // Скруглённый прямоугольник в текущий путь. В старом браузере без
  // roundRect углы остаются прямыми, игра работает.
  function addBlockRect(x, y, w, h, r) {
    if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, w, h, r);
    else ctx.rect(x, y, w, h);
  }

  // Прямоугольник со скруглениями по каждому углу отдельно (tl, tr, br, bl).
  // Клетка стены: скруглены только углы, которые выходят на пустоту, —
  // поэтому соседние клетки сливаются в один бесшовный силуэт.
  // Пишется в переданный путь (ctx или Path2D).
  function addRadiiRectOn(g, x, y, w, h, tl, tr, br, bl) {
    const lim = Math.min(w / 2, h / 2);
    const a = Math.max(0, Math.min(tl || 0, lim));
    const b = Math.max(0, Math.min(tr || 0, lim));
    const c = Math.max(0, Math.min(br || 0, lim));
    const d = Math.max(0, Math.min(bl || 0, lim));
    if (a <= 0 && b <= 0 && c <= 0 && d <= 0) {
      g.rect(x, y, w, h);
      return;
    }
    g.moveTo(x + a, y);
    g.lineTo(x + w - b, y);
    if (b > 0) g.arcTo(x + w, y, x + w, y + b, b);
    else g.lineTo(x + w, y);
    g.lineTo(x + w, y + h - c);
    if (c > 0) g.arcTo(x + w, y + h, x + w - c, y + h, c);
    else g.lineTo(x + w, y + h);
    g.lineTo(x + d, y + h);
    if (d > 0) g.arcTo(x, y + h, x, y + h - d, d);
    else g.lineTo(x, y + h);
    g.lineTo(x, y + a);
    if (a > 0) g.arcTo(x, y, x + a, y, a);
    else g.lineTo(x, y);
    g.closePath();
  }

  function addRadiiRect(x, y, w, h, tl, tr, br, bl) {
    addRadiiRectOn(ctx, x, y, w, h, tl, tr, br, bl);
  }

  // Вогнутый угол силуэта: у вершины, где две соседние по стороне клетки
  // заняты, а диагональная между ними пуста, стена закругляется заплаткой
  // с дугой радиуса r в этой пустой клетке. corner: 0 — левый верхний,
  // 1 — правый верхний, 2 — правый нижний, 3 — левый нижний угол клетки.
  // Обмотка та же, что у клеток (положительная площадь), поэтому
  // nonzero-заполнение и clip объединяют заплатку с силуэтом.
  function addConcaveFilletOn(g, corner, x, y, cell, r) {
    if (!(r > 0)) return;
    if (corner === 0) {
      g.moveTo(x, y);
      g.lineTo(x - r, y);
      g.arc(x - r, y - r, r, Math.PI / 2, 0, true);
      g.closePath();
    } else if (corner === 1) {
      const vx = x + cell;
      g.moveTo(vx, y);
      g.lineTo(vx, y - r);
      g.arc(vx + r, y - r, r, Math.PI, Math.PI / 2, true);
      g.closePath();
    } else if (corner === 2) {
      const vx = x + cell;
      const vy = y + cell;
      g.moveTo(vx, vy);
      g.lineTo(vx + r, vy);
      g.arc(vx + r, vy + r, r, Math.PI * 1.5, Math.PI, true);
      g.closePath();
    } else {
      const vy = y + cell;
      g.moveTo(x, vy);
      g.lineTo(x, vy + r);
      g.arc(x - r, vy + r, r, 0, -Math.PI / 2, true);
      g.closePath();
    }
  }

  // Радиус юнита — скругление как у обычных блоков стены: половина
  // стороны единичного блока. Юнит остаётся квадратом с мягкими углами,
  // а не кругом.
  function unitCornerRadius(unit) {
    return Math.min(stripCornerRadius(), Math.min(unit.width, unit.height) / 2);
  }

  // Радиус скругления обычного блока стены: половина стороны блока.
  // Одиночный блок 1×1 становится кругом, серия — капсулой с полукруглыми
  // концами. Размер блока сам масштабируется с клеткой, поэтому и радиус
  // тоже. Из старого кэша utils.js функции blockSize может не быть —
  // тогда остаётся прежний мягкий радиус.
  function stripCornerRadius() {
    if (typeof Jumper.utils.blockSize === 'function') {
      return Jumper.utils.blockSize() * .18;
    }
    return 4 * (Jumper.utils.cellSize() / (Jumper.config.BASE_CELL || 17));
  }

  // Промежуток между блоками в мировых пикселях: на него сдвигаются блоки
  // прямо под ударенным юнитом. Из старого кэша utils.js функции blockGap
  // может не быть — тогда берём UNIT_GAP_PX.
  function hitGapPx() {
    if (typeof Jumper.utils.blockGap === 'function') {
      const gap = Jumper.utils.blockGap();
      if (gap > 0) return gap;
    }
    return typeof Jumper.config.UNIT_GAP_PX === 'number'
      ? Jumper.config.UNIT_GAP_PX
      : 2;
  }

  // Импульс удара за время t (0..1): быстро вниз за первые 30 % и плавно
  // обратно за остальные 70 %. В начале и в конце импульс равен нулю.
  function hitImpulse(t) {
    return t < 0.3
      ? Math.sin((t / 0.3) * Math.PI / 2)
      : Math.cos(((t - 0.3) / 0.7) * Math.PI / 2);
  }

  // Сдвиг юнита вниз за время импульса t (0..1): на UNIT_HIT_SHIFT_GAPS
  // промежутков. Высота юнита не меняется — он сдвигается целиком.
  function unitHitShift(t) {
    return UNIT_HIT_SHIFT_GAPS * hitGapPx() * hitImpulse(t);
  }

  // Активные импульсы кадра. Блоки прямо под ударенным юнитом сдвигаются
  // на BLOCK_HIT_SHIFT_GAPS промежутков: вместе с юнитом на два промежутка
  // они остаются вплотную к нему и не наезжают друг на друга. Карты
  // пересобираются каждый кадр; null — активных импульсов нет.
  let hitPushedCells = null;
  let hitPushedUnits = null;
  // Есть ли в кадре активный импульс удара: пока он идёт, клетки стены
  // сдвигаются и кэш статического пути силуэта не используется.
  let hitAnimActive = false;

  function hitImpulseAt(hitAnimAt) {
    if (typeof hitAnimAt !== 'number' || hitAnimAt < 0) return 0;
    const age = ui.nowMs - hitAnimAt;
    if (age < 0 || age >= UNIT_HIT_ANIM_MS) return 0;
    return hitImpulse(age / UNIT_HIT_ANIM_MS);
  }

  function prepareHitAnim() {
    hitPushedCells = null;
    hitPushedUnits = null;
    hitAnimActive = false;
    const ghosts = fx.unitGhosts || [];
    const active = [];
    for (const unit of level.units) {
      const p = hitImpulseAt(unit.hitAnimAt);
      if (p > 0) active.push({ unit, p });
    }
    for (const ghost of ghosts) {
      const p = hitImpulseAt(ghost.hitAnimAt);
      if (p > 0) active.push({ unit: ghost, p });
    }
    if (active.length === 0) return;
    hitAnimActive = true;

    const cols = Jumper.utils.colsCount();
    const gap = hitGapPx();
    const offsetRows = (world.blockRows ?? world.fieldRows) - world.fieldRows;
    const cells = new Map();
    for (const entry of active) {
      const u = entry.unit;
      const shift = BLOCK_HIT_SHIFT_GAPS * gap * entry.p;
      const row = u.row + u.size + offsetRows;
      for (let c = u.col; c < u.col + u.size; c++) {
        if (c < 0 || c >= cols) continue;
        cells.set(row * cols + c, shift);
      }
    }
    if (cells.size === 0) return;
    hitPushedCells = cells;

    // Составной юнит прямо под ударенным сдвигается как его «блок»:
    // клетки такого юнита рисуются вместе с ним, а не в drawBlocks.
    const pushedUnits = new Map();
    const markUnit = (u) => {
      let best = 0;
      for (let c = u.col; c < u.col + u.size; c++) {
        if (c < 0 || c >= cols) continue;
        const shift = cells.get((u.row + offsetRows) * cols + c);
        if (shift > best) best = shift;
      }
      if (best > 0) pushedUnits.set(u, best);
    };
    for (const unit of level.units) markUnit(unit);
    for (const ghost of ghosts) markUnit(ghost);
    if (pushedUnits.size > 0) hitPushedUnits = pushedUnits;
  }

  // Сдвиг обычного блока под активным юнитом; 0 — блок не под ним.
  function blockPushShift(b, cell, topY, cols) {
    if (!hitPushedCells) return 0;
    const c = Math.round(b.x / cell);
    const r = Math.round((b.y - topY) / cell);
    const shift = hitPushedCells.get(r * cols + c);
    return shift || 0;
  }

  // --- Хвост шарика: лента-плазма ---
  // Палитра ленты — из конфига, с запасным набором (старый кэш).
  // Цветов на один больше, чем отрезков: это ступени затухания.
  // Оба конца прозрачные: лента гаснет и у шарика, и на конце следа.
  // У шарика гаснет долго: переход занимает пять отрезков из восьми.
  // Вся лента втрое прозрачнее: пик 0.15, конец следа — в нить.
  const TRAIL_PALETTE = (Jumper.config.TRAIL_SEGMENT_COLORS || []).length >= 4
    ? Jumper.config.TRAIL_SEGMENT_COLORS
    : [
      'rgba(64, 52, 255, 0)',
      'rgba(74, 54, 255, 0.01)',
      'rgba(88, 58, 255, 0.04)',
      'rgba(106, 62, 255, 0.15)',
      'rgba(128, 68, 253, 0.13)',
      'rgba(156, 76, 251, 0.10)',
      'rgba(188, 86, 248, 0.05)',
      'rgba(222, 104, 246, 0.02)',
      'rgba(255, 196, 246, 0)',
    ];
  // Половина ширины ленты у шарика — доля радиуса шарика.
  const TRAIL_WIDTH_RATIO = Jumper.config.TRAIL_WIDTH_RATIO || 0.72;
  // Тонкое ядро хвоста: тот же след, но втрое уже. Рисуется поверх
  // широкого призрачного шлейфа — получается нить внутри ореола.
  // У ядра своя палитра прозрачности (TRAIL_CORE_PALETTE): нить выходит
  // из шара заметно ближе, чем растушёвка широкого шлейфа.
  const TRAIL_CORE_WIDTH_RATIO = Jumper.config.TRAIL_CORE_WIDTH_RATIO || 0.24;
  // Средняя полоса хвоста — **ореол**: между тонким ядром (0.24) и широким
  // шлейфом (0.72). Рисуется **поверх** шлейфа, под ядром. Включается, когда
  // сила струи перевалит порог TRAIL_HALO_MIN_STRENGTH — то есть **позже по
  // времени падения**, и появляется сразу с половинной прозрачностью.
  // Это доля радиуса шарика в **самом широком месте** ореола (у вершины).
  const TRAIL_MID_WIDTH_RATIO = Jumper.config.TRAIL_MID_WIDTH_RATIO || 0.64;
  // Бока ореола остаются узкими (прежние 0.48): шире боков — только короткий
  // «горб» у вершины, радиусом TRAIL_MID_HEAD_RADIUS.
  const TRAIL_MID_FLANK_RATIO = Jumper.config.TRAIL_MID_FLANK_RATIO || 0.48;
  const TRAIL_MID_HEAD_RADIUS = Jumper.config.TRAIL_MID_HEAD_RADIUS || 0.8;
  // Длина ореола — доля длины следа: ореол занимает **ближнюю половину**
  // следа, а не весь след.
  const TRAIL_MID_LENGTH_RATIO = Jumper.config.TRAIL_MID_LENGTH_RATIO || 0.5;
  // Насколько круто лента сужается к хвосту.
  const TRAIL_TAPER_POWER = Jumper.config.TRAIL_TAPER_POWER || 1.2;

  // RGB-цвет ступени палитры ленты: 'rgba(64, 52, 255, 0)' → 'rgb(64, 52, 255)'.
  // Через неё цвета взрывов и струи берутся из палитры хвоста: так они
  // всегда с ним совпадают и не расходятся при правке хвоста.
  function trailRgb(index) {
    return rgbOf(TRAIL_PALETTE, index);
  }

  // RGB-цвет ступени **произвольной** палитры: 'rgba(64, 52, 255, 0)' →
  // 'rgb(64, 52, 255)'. Нужна, чтобы тонировки брались из той же палитры,
  // что и сам хвост (в том числе жёлтой).
  function rgbOf(palette, index) {
    const m = String((palette || [])[index] || '').match(
      /rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/);
    return m ? `rgb(${m[1]}, ${m[2]}, ${m[3]})` : '#ffffff';
  }

  // Палитра **колец** области взрыва: самое большое кольцо — белое
  // (как было), среднее розовое (цвет у шарика), маленькое фиолетовое.
  const BLAST_COLORS = (() => {
    const cfg = Jumper.config.BLAST_RING_COLORS || Jumper.config.BLAST_COLORS;
    if (Array.isArray(cfg) && cfg.length >= 1) return cfg;
    return ['#ffffff', trailRgb(8), trailRgb(3)];
  })();

  // Тонировка струи воздуха за шариком — **как у хвоста**: конец струи
  // (дальше от шара) — сине-фиолетовый, у шара — розовый.
  const BACK_BURN_TINT = (() => {
    const cfg = Jumper.config.BACK_BURN_TINT_COLORS;
    if (Array.isArray(cfg) && cfg.length >= 2) return cfg;
    return [trailRgb(0), trailRgb(8)];
  })();

  // Тонировка струи **в жёлтом** — по жёлтой палитре хвоста: конец струи
  // (дальше от шара) — насыщенное золото, у шара — светлое золото. Без неё
  // (старый кэш config.js) струя остаётся сине-фиолетовой.
  const BACK_BURN_FALL_TINT = (() => {
    const cfg = Jumper.config.BACK_BURN_FALL_TINT_COLORS;
    if (Array.isArray(cfg) && cfg.length >= 2) return cfg;
    const fall = Jumper.config.TRAIL_FALL_COLORS;
    if (Array.isArray(fall) && fall.length >= 4) {
      return [rgbOf(fall, 0), rgbOf(fall, 6)];
    }
    return null;
  })();

  // Плотность жёлтой струи: число проходов спрайта при запекании тонировки.
  // В базовой версии пламя полупрозрачное (30–46 %), и на тёмном небе даже
  // чистый золотой цвет читался тусклым оранжевым — лишние проходы режимом
  // 'lighter' делают жёлтое пламя плотнее. Читается с запасом (старый кэш).
  const BACK_BURN_FALL_DENSITY = Jumper.config.BACK_BURN_FALL_DENSITY || 1;

  // Градиенты затухания ленты — по одному на стык ступеней. Создаются
  // один раз при загрузке: на каждом кадре новый градиент создавать
  // нельзя, Chrome на каждый новый градиент строит новый шейдер, и хвост
  // от этого стоил в разы дороже остальных штрихов. Кэшированный градиент
  // вместе с трансформом отрезка даёт то же плавное затухание почти без
  // цены (замер: 8 заливок — 0.06 мс против 0.04 мс у плоской заливки).
  function makeTrailGradients(palette) {
    const grads = [];
    for (let s = 0; s + 1 < palette.length; s++) {
      const g = ctx.createLinearGradient(0, 0, 1, 0);
      g.addColorStop(0, palette[s]);
      g.addColorStop(1, palette[s + 1]);
      grads.push(g);
    }
    return grads;
  }

  const TRAIL_GRADIENTS = makeTrailGradients(TRAIL_PALETTE);

  // Палитра тонкого ядра: своя, чтобы прозрачность у шарика гасла раньше,
  // чем у широкого шлейфа. Из старого кэша config.js её может не быть —
  // тогда ядро рисуется палитрой шлейфа, как раньше.
  const TRAIL_CORE_PALETTE = (Jumper.config.TRAIL_CORE_COLORS || []).length >= 4
    ? Jumper.config.TRAIL_CORE_COLORS
    : TRAIL_PALETTE;

  // Градиенты ядра — такие же кэшированные, как у шлейфа.
  const TRAIL_CORE_GRADIENTS = makeTrailGradients(TRAIL_CORE_PALETTE);

  // Палитра средней полосы: те же ступени, что у шлейфа, но сама полоса
  // ярче — иначе ореол не читается. Из старого кэша config.js её может не
  // быть — тогда полоса рисуется палитрой шлейфа (и почти не отличается от
  // него).
  const TRAIL_MID_PALETTE = (Jumper.config.TRAIL_MID_COLORS || []).length >= 4
    ? Jumper.config.TRAIL_MID_COLORS
    : TRAIL_PALETTE;

  // Общий множитель прозрачности ореола: меньше 1 — вся полоса бледнее
  // (не только палитра). Читается с запасом: из старого кэша config.js его
  // может не быть — тогда ореол рисуется как раньше.
  const TRAIL_MID_ALPHA = Jumper.config.TRAIL_MID_ALPHA || 1;

  // --- Перекраска хвоста в жёлтый при падении ---
  // Когда шар начинает падать, **весь хвост** (широкий шлейф, ореол и тонкое
  // ядро) меняет палитру с сине-фиолетовой на жёлтую: будто плазма в шаре
  // раскаляется. Палитры читаются с запасом: из старого кэша config.js их
  // может не быть — тогда хвост остаётся сине-фиолетовым, как раньше.
  // Палитра должна быть **той же длины**, что и базовая: иначе ступени
  // затухания разъедутся и на стыках отрезков появятся полосы.
  function fallPalette(name, base) {
    const arr = Jumper.config[name];
    if (Array.isArray(arr) && arr.length >= 4 && arr.length === base.length) return arr;
    return null;
  }
  const TRAIL_FALL_PALETTE = fallPalette('TRAIL_FALL_COLORS', TRAIL_PALETTE);
  // Жёлтая перекраска работает целиком: нет базовой палитры — нет и жёлтой.
  const TRAIL_FALL_ENABLED = TRAIL_FALL_PALETTE !== null;
  const TRAIL_FALL_CORE_PALETTE = TRAIL_FALL_ENABLED
    ? (fallPalette('TRAIL_FALL_CORE_COLORS', TRAIL_CORE_PALETTE) || TRAIL_FALL_PALETTE)
    : null;
  const TRAIL_FALL_MID_PALETTE = TRAIL_FALL_ENABLED
    ? (fallPalette('TRAIL_FALL_MID_COLORS', TRAIL_MID_PALETTE) || TRAIL_FALL_PALETTE)
    : null;

  // Градиенты жёлтых палитр — кэшированные, как и базовые: на кадре новых
  // градиентов создавать нельзя (Chrome строит на каждый новый шейдер).
  const TRAIL_FALL_GRADIENTS = TRAIL_FALL_ENABLED
    ? makeTrailGradients(TRAIL_FALL_PALETTE) : null;
  const TRAIL_FALL_CORE_GRADIENTS = TRAIL_FALL_ENABLED
    ? makeTrailGradients(TRAIL_FALL_CORE_PALETTE) : null;

  // Длительность перекраски: за это время хвост полностью переходит на
  // жёлтую палитру (и так же возвращается к сине-фиолетовой, когда шар снова
  // летит вверх). Быстро, но не мгновенно — иначе цвет менялся бы скачком.
  const TRAIL_FALL_TRANSITION_MS = Jumper.config.TRAIL_FALL_TRANSITION_MS != null
    ? Jumper.config.TRAIL_FALL_TRANSITION_MS : 240;

  // Доля жёлтой палитры хвоста: 0 — хвост сине-фиолетовый, 1 — жёлтый.
  let trailFallMix = 0;
  // Метка прошлого кадра — по ней считается шаг перекраски.
  let trailFallAt = 0;

  // Буферы оси хвоста: память под них выделяется один раз, каждый кадр
  // только перезаписывается — в куче не копится мусор.
  // Точек в оси на одну больше, чем в следе: головная точка — текущее
  // положение шарика (лента примыкает к шару вплотную).
  const TRAIL_BUF = ui.trail.length + 2;
  const trailX = new Float32Array(TRAIL_BUF);
  const trailY = new Float32Array(TRAIL_BUF);
  const trailNX = new Float32Array(TRAIL_BUF);
  const trailNY = new Float32Array(TRAIL_BUF);
  const trailW = new Float32Array(TRAIL_BUF);
  // Расстояние от шара назад по следу (в мировых пикселях): нужно ореолу,
  // который начинается не у шара, а за концом заднего спрайта.
  const trailDist = new Float32Array(TRAIL_BUF);
  // Флаг излома пути: в такой точке лента смыкается.
  const trailCusp = new Uint8Array(TRAIL_BUF);

  // Рисует фон. Фон заливает весь экран, поэтому в экранных координатах.
  function drawBackground() {
    ctx.fillStyle = COLOR_BG;
    ctx.fillRect(0, 0, world.screenW, world.screenH);
  }

  // Цветные полосы неба за горизонтом для режима Liquid Glass: полосы
  // прижаты к горизонту и занимают большую часть высоты над ним, а выше
  // остаётся тёмная подложка со звёздами. Полос 12: переход равномерный
  // по восприятию от тёмного индиго через насыщенный фиолетовый и розовый
  // к яркому коралловому; синих и голубых оттенков нет, нижние полосы
  // держат розово-коралловый тон. Цвета взяты равным шагом из прежней
  // OKLab-палитры, поэтому переход без выбивающихся оттенков и скачков.
  // Высота подстраивается под параллакс: нижний край самой нижней полосы
  // всегда совпадает с верхним краем верхней полосы земли.
  const SKY_COLORS = [
    '#080418', '#180835', '#340f65', '#491386', '#641ca0', '#8124bc',
    '#af39db', '#cf4aea', '#e863e2', '#f879cc', '#ff7f8d', '#ff7f50',
  ];
  // Цветные полосы неба прижаты к горизонту и сжаты вдвое: занимают 2/5
  // высоты над горизонтом (сжатие 1.25 → 2.5 делает каждую полосу вдвое
  // тоньше). Тёмная подложка со звёздами при этом по-прежнему лежит во
  // весь рост над горизонтом.
  const SKY_HEIGHT_SQUEEZE = 2.5;

  // Тёмное небо за верхними полосами: чёрный прямоугольник, лежащий под
  // полосами градиента. Когда шарик поднимается, полосы становятся
  // прозрачнее, и сквозь них проступает тёмное небо — так читается
  // приближение шарика к нему.
  const COLOR_SKY_DARK = '#000000';
  // Сколько полос неба открываются навстречу шарику: все, кроме самой
  // нижней (у горизонта) — та остаётся непрозрачной, горизонт не гаснет.
  const SKY_DARK_BANDS = SKY_COLORS.length - 1;
  // Прозрачность самой верхней полосы на пике прыжка: совсем прозрачная,
  // видно только тёмное небо.
  const SKY_DARK_TOP_ALPHA = 0;
  // Прозрачность полосы над самой нижней на пике прыжка: полоса у горизонта
  // теряет яркость, но не гаснет — горизонт остаётся читаемым.
  const SKY_DARK_LOW_ALPHA = 0.85;
  // Высота полосы неба: доля высоты области неба (область — доля
  // SKY_HEIGHT_SQUEEZE от высоты над горизонтом). Полосы тонкие — это
  // линии, а не широкие ленты.
  const SKY_BAND_SHARE = 0.0126;
  // Промежуток между соседними полосами неба: доля высоты области неба,
  // приходящаяся на один зазор. В зазор проступает тёмная подложка, и полосы
  // читаются отдельными лентами. Это базовый зазор — тот, что стоит над самой
  // нижней полосой; выше зазоры растут (см. SKY_BAND_GAP_TOP_MULT).
  const SKY_BAND_GAP_SHARE = 0.0257;
  // Во сколько раз самый верхний зазор (между самой верхней полосой и
  // предпоследней) больше базового: над нижней полосой зазор базовый, у
  // верхней — в SKY_BAND_GAP_TOP_MULT раз больше, а между ними — линейно:
  // каждый зазор ровно на одну ступень больше предыдущего. Из-за роста
  // зазоров общая высота стопки больше, чем при одинаковых зазорах.
  const SKY_BAND_GAP_TOP_MULT = 2;
  // Нелинейность по высоте полосы: доля прозрачности = (высота от низа)^p.
  // Показатель невысокий, поэтому прозрачность распределена по многим
  // полосам сразу: кроме верхних гаснут и следующие за ними, а не только
  // самая верхняя.
  const SKY_DARK_FADE_POWER = 1.4;
  // Нелинейность по подъёму шарика: прозрачность раскрывается как rise^p.
  // На низком прыжке небо реагирует слабее, а чем выше шарик, тем сильнее.
  const SKY_DARK_RISE_POWER = 1.2;
  // Сжатие стопки полос неба с высотой шарика: чем выше шарик, тем сильнее
  // сжимается вся стопка — и сами полосы, и промежутки между ними
  // уменьшаются синхронно (одним и тем же коэффициентом), поэтому полосы
  // не слипаются и не расходятся, а просто становятся тоньше.
  const SKY_BAND_COMPRESS_RISE = 0.55;

  // На сколько (в мировых пикселях) линия горизонта идёт вверх за шариком
  // на пике прыжка. Сдвиг небольшой: горизонт лишь слегка идёт за шариком.
  const SKY_HORIZON_RISE_SHIFT = 40;

  // Звёзды на тёмном небе: четырёхконечные «искры», разбросанные по тёмной
  // части неба. Чем выше шарик, тем ярче звёзды, а у самой земли они видны,
  // но еле заметно.
  const SKY_STAR_COUNT = 70;
  // Радиус луча «искры» в экранных пикселях: звёзды мелкие, у горизонта
  // — почти пыль, наверху — заметные искры.
  const SKY_STAR_SIZE_MIN = 1.2;
  const SKY_STAR_SIZE_MAX = 2.6;
  // Во сколько раз мельче самые нижние звёзды поля: у горизонта звёзды
  // должны быть почти пылью. Размер растёт к верху поля, поэтому
  // верхние звёзды — самые крупные.
  const SKY_STAR_SIZE_BOTTOM_FACTOR = 0.45;
  // Яркость звёзд у земли и на пике прыжка.
  const SKY_STAR_ALPHA_MIN = 0.35;
  const SKY_STAR_ALPHA_MAX = 1;
  // Какая доля высоты экрана занята звёздами: только тёмная верхняя
  // часть неба, а не всё поле до горизонта.
  const SKY_STAR_FIELD_RATIO = 0.55;
  // Во сколько раз нижние звёзды слабее верхних: небо темнеет к верху,
  // там им и место.
  const SKY_STAR_BOTTOM_FACTOR = 0.25;
  // Насколько силуэт «искры» состоит из двух частей — горизонтальной и
  // вертикальной: толщина каждой части (доля от размера звезды).
  // Части — ромбы с острыми концами, поэтому звезда читается как крест из
  // двух тонких лучей.
  const SKY_STAR_ARM_RATIO = 0.34;
  // Небольшое растяжение каждой части вдоль своей оси: горизонтальная
  // тянется по горизонтали, вертикальная — по вертикали. Толщина при
  // растяжении не меняется — луч становится только длиннее.
  const SKY_STAR_ARM_STRETCH = 1.3;
  // Насколько сильно лучи звезды тянутся с высотой шарика: чем выше шарик,
  // тем длиннее и горизонтальный, и вертикальный луч. Множитель считается
  // от высоты всей цепочки прыжков (POWER_REF_HEIGHT): на пике одного прыжка
  // лучи вытягиваются примерно в 1,6 раза, на пике цепочки — втрое.
  const SKY_STAR_STRETCH = 2;
  // Насколько сильно середина звезды сужается с высотой шарика: лучи
  // становятся тоньше, и звезда читается как четыре острых луча.
  const SKY_STAR_NARROW = 0.55;
  // Какая доля звёздного поля (от его верхнего края) реагирует на высоту
  // шарика: растягиваются и сужаются только самые верхние звёзды, а
  // остальные остаются одинаковыми. Внутри зоны отклик плавно гаснет к
  // её нижнему краю, поэтому переход мягкий.
  const SKY_STAR_STRETCH_ZONE = 0.35;

  // Звёзды неба: позиции заданы один раз случайно и больше не меняются,
  // поэтому звёзды не мерцают от кадра к кадру и не ездят за камерой.
  // Координаты — доли экрана, поэтому при смене размера окна они остаются
  // на своих местах.
  const skyStars = (() => {
    const stars = [];
    let seed = 0x5eed1a;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < SKY_STAR_COUNT; i++) {
      stars.push({
        x: rnd(),
        y: rnd() * SKY_STAR_FIELD_RATIO,
        size: SKY_STAR_SIZE_MIN + rnd() * (SKY_STAR_SIZE_MAX - SKY_STAR_SIZE_MIN),
        alpha: 0.5 + rnd() * 0.5,
      });
    }
    return stars;
  })();

  // Земля в режиме Liquid Glass: фиолетовая заливка под горизонтом.
  const COLOR_GROUND_LIQUID = '#7e2ea8';
  // Чёрная подложка земли: лежит под заливкой и проступает сквозь неё,
  // когда заливка становится прозрачнее.
  const COLOR_GROUND_DARK = '#000000';
  // Насколько земля темнеет с высотой шарика: на пике прыжка от заливки
  // остаётся треть, видно чёрную подложку.
  const GROUND_DARKEN_RATIO = 0.7;
  // Прозрачность земли: у горизонта плотная, у низа экрана почти
  // прозрачная. Градиента нет — земля заливается плоскими горизонтальными
  // полосами со своей прозрачностью, как свечение и полосы шкалы.
  const GROUND_LIQUID_ALPHA_TOP = 0.5;
  const GROUND_LIQUID_ALPHA_BOTTOM = 0.12;
  const GROUND_LIQUID_BANDS = 10;

  // Горизонтальные фиолетовые полосы на земле: они идут по всей ширине
  // кадра и читаются как пол. Расстояние между ними растёт к нижнему краю
  // экрана (перспектива: у горизонта полосы идут чаще), а прозрачность и
  // толщина растут к зрителю: у горизонта полосы бледные и тонкие, у нижнего
  // края экрана — плотные и толстые.
  const GROUND_STRIPE_COLOR = '#d9a8ff';
  const GROUND_STRIPE_COUNT = 11;
  // Во сколько раз каждая следующая полоса дальше от зрителя: чем больше
  // шаг, тем сильнее полосы разбегаются к низу экрана.
  const GROUND_STRIPE_STEP = 1.25;
  // Прозрачность полосы у зрителя (низ экрана): самая плотная.
  const GROUND_STRIPE_ALPHA = 0.85;
  // Доля прозрачности у самой дальней полосы (у горизонта): там полосы идут
  // часто, и без этого они сливались бы в сплошную полосу.
  const GROUND_STRIPE_FADE_TOP = 0.2;
  // Толщина полосы у зрителя (низ экрана).
  const GROUND_STRIPE_WIDTH = 2;
  // Доля толщины у самой дальней полосы (у горизонта): дальние полосы тоньше
  // ближних — перспектива.
  const GROUND_STRIPE_WIDTH_TOP = 0.35;

  // Свечение от горизонта: свет, который горизонт отдаёт на землю, — это
  // **мелкая лестница ступенек** под линией горизонта, а её **зеркальная
  // копия** поднимается в небо (отражение относительно горизонта). Ступеньки
  // идут от горизонта вниз: самая яркая — у горизонта, ниже свет рассеивается
  // **монотонно** (без чередования «яркая — тусклая»: иначе свет читался как
  // отдельные полосы), и зеркальная копия в небе гаснет так же, поднимаясь
  // вверх. У земли свет занимает **небольшую полосу под горизонтом**; с
  // подъёмом шарика он собирается в ещё более узкую полосу у горизонта.
  const GROUND_GLOW_COLOR = '#ff958d';
  // Полный размах света под горизонтом (мировые пиксели): у земли —
  // небольшая полоса (GROUND_GLOW_REST_SPAN), с подъёмом шарика свет
  // собирается и на пике прыжка занимает узкую полосу (GROUND_GLOW_PEAK_SPAN).
  // На пике полоса **остаётся узкой, но не гаснет**: раньше она сжималась
  // до 8 px и тускнела вместе с землёй — свет на пике прыжка почти пропадал.
  const GROUND_GLOW_REST_SPAN = 44;
  const GROUND_GLOW_PEAK_SPAN = 16;
  // Насколько свечение тускнеет вместе с землёй: полностью гаснуть ему
  // не надо — это свет самого горизонта, и на пике прыжка он должен читаться
  // как яркая узкая полоса.
  const GROUND_GLOW_DARK_FLOOR = 0.85;
  // Прозрачность света: у самого горизонта самая яркая ступенька (opacity
  // 70 %), у нижнего края — самая бледная (opacity 5 %). Градиента нет:
  // каждая ступенька — плоская заливка со своей прозрачностью.
  const GROUND_GLOW_ALPHA_TOP = 0.7;
  const GROUND_GLOW_ALPHA_BOTTOM = 0.05;
  // Сколько **полос** света на земле (и столько же зеркал в небе): полос
  // немного и они широкие. Высота полосы не задана: она считается от
  // размаха света так, чтобы в свет влезало ровно столько полос, сколько
  // нужно, и края полос ложились на целые device-пиксели (у земли — по
  // 6 device-px, на пике прыжка — по 2).
  const GROUND_GLOW_STRIPES = 7;

  // Высота шкалы высоты в мировых пикселях: в обычном режиме она растёт
  // вместе со стеной, в Liquid Glass — задана долей экрана.
  function stripeScaleHeight() {
    if (typeof Jumper.config.stripeScaleHeightFor === 'function') {
      return Jumper.config.stripeScaleHeightFor(world.fieldRows);
    }
    return Jumper.config.STRIPE_SCALE_HEIGHT_PX || 0;
  }

  // Верхний край самой верхней полосы земли (в мировых координатах).
  function horizonWorldY(cam) {
    const layout = Jumper.config.STRIPE_LAYOUT || [];
    const stripeCam = cam * STRIPE_PARALLAX;
    const base = world.canvasH;
    let groundTopWorldY = base - stripeScaleHeight();
    if (layout.length > 0) {
      const band = layout[layout.length - 1];
      const parallax = typeof band.parallax === 'number' ? band.parallax : 1;
      const bottom = base - band.offset + stripeCam * parallax;
      groundTopWorldY = bottom - band.height;
    }
    // Горизонт идёт вверх за шариком: небо, земля, полосы шкалы, сетка и
    // тень острова берут одну и ту же точку, иначе слои разъедутся.
    return groundTopWorldY - horizonRiseShift();
  }

  // Сдвиг горизонта за шариком (в мировых пикселях): чем выше шарик, тем
  // выше линия горизонта. Сдвиг маленький — горизонт лишь слегка идёт за
  // шариком.
  function horizonRiseShift() {
    return skyRiseFactor() * SKY_HORIZON_RISE_SHIFT;
  }

  // Насколько земля темнеет с высотой шарика: заливка и полосы становятся
  // прозрачнее, сквозь них видно чёрную подложку. Доля потемнения у полос
  // меньше — иначе они гаснут совсем и шкала высоты перестаёт читаться.
  function groundDarkenFactor(ratio) {
    const r = typeof ratio === 'number' ? ratio : GROUND_DARKEN_RATIO;
    return Math.max(0, 1 - skyRiseFactor() * r);
  }

  // Насколько шарик поднялся над землёй: доля полной цепочки прыжков.
  function skyRiseRatio() {
    if (!world.groundTopY) return 0;
    const rise = Math.max(0, (world.groundTopY - ball.radius) - ball.y);
    const ref = Jumper.config.POWER_REF_HEIGHT || 1174;
    if (!(ref > 0)) return 0;
    return rise / ref;
  }

  // Насколько шарик поднялся над землёй — с запасом прыжка.
  // По ней небо темнеет и сжимается: чем выше шарик, тем прозрачнее верхние
  // полосы, тем ярче звёзды на тёмном небе. Каждый прыжок даёт свой
  // случайный запас (ball.skyJumpBoost), поэтому реакция неба сильнее и
  // каждый раз немного разная.
  function skyRiseFactor() {
    const boost = typeof ball.skyJumpBoost === 'number' && ball.skyJumpBoost > 0
      ? ball.skyJumpBoost
      : 1;
    return skyRiseRatio() * boost;
  }

  // Рисует звёзды на тёмном небе. Яркость — по высоте шарика: чем выше
  // шарик, тем ярче звёзды, а у земли они видны, но еле заметны. Верхние
  // звёзды ярче нижних: небо темнеет к верху, там им и место.
  // Позиции звёзд — доли экрана: они стоят на своих местах и не ездят
  // ни за камерой, ни за горизонтом (двигаются яркость, длина лучей и
  // толщина середины звезды — но только у самых верхних звёзд).
  function drawSkyStars(x, y, w, h, bright) {
    const alpha = SKY_STAR_ALPHA_MIN + (SKY_STAR_ALPHA_MAX - SKY_STAR_ALPHA_MIN) * bright;
    if (alpha <= 0) return;
    const screenH = world.canvasH;
    // Реакция звёзд на высоту шарика: лучи тянутся вдоль своих осей, а
    // середина звезды сужается. Множитель считается по чистой высоте
    // шарика (без случайного запаса прыжка), иначе длина лучей прыгала бы
    // от прыжка к прыжку.
    const rise = Math.min(1, skyRiseRatio());
    // Реагируют только самые верхние звёзды: верхняя зона поля, её высота —
    // доля поля звёзд. Внутри зоны отклик гаснет к её нижнему краю.
    const zoneH = SKY_STAR_STRETCH_ZONE * SKY_STAR_FIELD_RATIO;
    ctx.fillStyle = '#ffffff';
    for (let i = 0; i < skyStars.length; i++) {
      const s = skyStars[i];
      const px = x + s.x * w;
      const py = y + s.y * screenH;
      // Ниже горизонта звёзд нет: там земля.
      if (py > h) continue;
      // Верхние звёзды — самые яркие, нижние гаснут.
      const vertical = 1 - s.y * (1 - SKY_STAR_BOTTOM_FACTOR);
      // Размер звезды: у нижних звёзд он меньше — у горизонта только пыль.
      // Отклик квадратичный, поэтому мельче становятся именно нижние
      // звёзды, а верхние остаются заметными.
      const sizeT = s.y / SKY_STAR_FIELD_RATIO;
      const sizeMul = 1 - (1 - SKY_STAR_SIZE_BOTTOM_FACTOR) * sizeT * sizeT;
      // Насколько звезда реагирует на высоту шарика: 1 у самого верха,
      // 0 у нижнего края зоны и ниже — остальные звёзды не меняются.
      const zoneT = Math.min(1, s.y / zoneH);
      const react = 1 - zoneT * zoneT;
      const stretch = 1 + SKY_STAR_STRETCH * rise * react;
      const thin = Math.max(0.25, 1 - SKY_STAR_NARROW * rise * react);
      ctx.globalAlpha = Math.min(1, alpha * vertical * s.alpha);
      drawSpark(px, py, s.size * sizeMul, stretch, thin);
    }
    ctx.globalAlpha = 1;
  }

  // Звезда неба — крест из двух частей: горизонтальной и вертикальной.
  // Каждая часть — ромб с острыми концами, слегка вытянутый вдоль своей
  // оси (`SKY_STAR_ARM_STRETCH`): горизонтальная — по горизонтали,
  // вертикальная — по вертикали. У самых верхних звёзд лучи тянутся ещё
  // сильнее (`stretch`), а середина сужается (`thin`): толщина части задана
  // размером звезды (`SKY_STAR_ARM_RATIO`) и тоньше не становится.
  function drawSpark(cx, cy, r, stretch, thin) {
    const rv = r * SKY_STAR_ARM_STRETCH * stretch;
    const rh = r * SKY_STAR_ARM_STRETCH * stretch;
    const tv = r * SKY_STAR_ARM_RATIO * thin;
    const th = r * SKY_STAR_ARM_RATIO * thin;
    ctx.beginPath();
    // Горизонтальная часть: ромб с острыми концами по горизонтали.
    ctx.moveTo(cx - rh, cy);
    ctx.lineTo(cx, cy - th);
    ctx.lineTo(cx + rh, cy);
    ctx.lineTo(cx, cy + th);
    ctx.closePath();
    // Вертикальная часть: такой же ромб, но повёрнутый на 90°.
    ctx.moveTo(cx, cy - rv);
    ctx.lineTo(cx + tv, cy);
    ctx.lineTo(cx, cy + rv);
    ctx.lineTo(cx - tv, cy);
    ctx.closePath();
    ctx.fill();
  }

  function drawHorizonSky(cam) {
    if (ui.visualMode !== 'liquid') return;
    const groundTopWorldY = horizonWorldY(cam);

    // Переводим в экранные пиксели: вертикальный сдвиг камеры тут не нужен.
    const bottomY = groundTopWorldY * world.viewScale;
    if (bottomY <= 0) return;

    // Область неба: общая высота зафиксирована и не зависит от числа и
    // высоты полос — это доля (1/SKY_HEIGHT_SQUEEZE) высоты над горизонтом.
    const squeeze = SKY_HEIGHT_SQUEEZE > 0 ? SKY_HEIGHT_SQUEEZE : 1;
    const skyH = bottomY / squeeze;

    const n = SKY_COLORS.length;

    // Насколько шарик поднялся над землёй: по этому числу небо и стопка
    // полос реагируют — полосы становятся прозрачнее, а сама стопка
    // сжимается к горизонту.
    const rise = skyRiseFactor();

    // Сжатие стопки с высотой шарика: чем выше шарик, тем сильнее сжата
    // стопка — и сами полосы, и промежутки между ними уменьшаются
    // синхронно, одним коэффициентом, поэтому пропорции стопки не меняются
    // и полосы не слипаются. Стопка прижата к горизонту: сжимается она
    // вверх, и над ней остаётся больше тёмного неба со звёздами.
    // Зависимость нелинейная (rise в квадрате): на низком прыжке сжатие
    // едва заметно, на высоком — сильное.
    const riseSq = Math.max(0, rise) * Math.max(0, rise);
    const compress = 1 / (1 + SKY_BAND_COMPRESS_RISE * riseSq);

    // Полоска неба — стопка тонких линий, прижатая к горизонту: каждая
    // линия SKY_BAND_SHARE от высоты области неба, промежуток между
    // соседними — SKY_BAND_GAP_SHARE. Нижняя линия упирается в линию
    // горизонта (верх земли), а над стопкой остаётся тёмное небо со звёздами.
    const gapUnit = skyH * SKY_BAND_GAP_SHARE * compress;
    const bandH = skyH * SKY_BAND_SHARE * compress;
    // Зазоры между полосами растут снизу вверх: над самой нижней полосой —
    // базовый зазор, над самой верхней (между верхней полосой и
    // предпоследней) — в SKY_BAND_GAP_TOP_MULT раз больше, а между ними
    // линейно: каждый зазор ровно на одну ступень больше предыдущего.
    // Поэтому стопка кверху становится чуть разреженнее, а её общая высота
    // растёт. Раскладка считается снизу вверх: так зазоры проще разложить.
    const gapStep = n > 2 ? (SKY_BAND_GAP_TOP_MULT - 1) / (n - 2) : 0;
    const starts = new Array(n);
    let bandY = bottomY;
    for (let i = n - 1; i >= 0; i--) {
      bandY -= bandH;
      starts[i] = bandY;
      // Зазор над полосой i: чем выше полоса, тем больше зазор под ней.
      bandY -= gapUnit * (1 + (n - 1 - i) * gapStep);
    }

    // Тёмная подложка — постоянный фон всего неба над горизонтом: чёрный
    // прямоугольник лежит под полосами градиента и звёздами всегда, а не
    // только при подъёме шарика. Когда шарик поднимается, полосы становятся
    // прозрачнее, и сквозь них проступает тёмное небо; пока шарик у земли,
    // полосы непрозрачные и подложку не видно. Постоянная отрисовка убирает
    // мигание фона при отскоке.
    ctx.fillStyle = COLOR_SKY_DARK;
    ctx.fillRect(0, 0, world.screenW, bottomY);

    for (let i = 0; i < n; i++) {
      const y0 = starts[i];
      const y1 = y0 + bandH;
      // Прозрачность полос растёт с высотой шарика нелинейно (rise^p) и
      // нелинейно по высоте полосы: чем выше полоса, тем сильнее
      // прибавляется прозрачность. Верхняя на пике прыжка прозрачная совсем,
      // нижние у горизонта тускнеют, но не гаснут. Самая нижняя полоса
      // (у горизонта) не меняется — горизонт не гаснет.
      let alpha = 1;
      if (i < SKY_DARK_BANDS) {
        // Высота полосы от низа: 0 у горизонта, 1 у верха. Степень > 1
        // даёт выпуклую прозрачность — чем выше, тем сильнее шаг.
        const t = i / (SKY_DARK_BANDS - 1);
        const height = 1 - t;
        const fade = Math.pow(height, SKY_DARK_FADE_POWER);
        const target = SKY_DARK_LOW_ALPHA +
          (SKY_DARK_TOP_ALPHA - SKY_DARK_LOW_ALPHA) * fade;
        // Подъём шарика тоже нелинейный: чем выше, тем сильнее раскрывается
        // небо. Со случайным запасом rise может быть больше 1 — прозрачность
        // упирается в 0 и не уходит в минус.
        const reveal = Math.pow(Math.max(0, rise), SKY_DARK_RISE_POWER);
        alpha = Math.max(0, 1 - reveal * (1 - target));
      }
      ctx.globalAlpha = alpha;
      ctx.fillStyle = SKY_COLORS[i];
      // Полосы одинаковой высоты; зазор между соседними одинаковый и
      // задан долей SKY_BAND_GAP_SHARE от высоты области неба.
      ctx.fillRect(0, y0, world.screenW, bandH);
    }

    // Звёзды — поверх полос градиента: их видно всегда, и у самой земли
    // тоже, где тёмное небо ещё не проступило. Яркость зависит от высоты
    // шарика, а верхние звёзды всегда ярче нижних. Позиции звёзд — доли
    // экрана: они неподвижны, двигается только яркость. Ниже горизонта
    // звёзд нет — там земля.
    if (bottomY > 0) {
      drawSkyStars(0, 0, world.screenW, bottomY, rise);
    }
    ctx.globalAlpha = 1;
  }

  // Земля в режиме Liquid Glass: полупрозрачная заливка под горизонтом —
  // от линии горизонта до низа экрана. Прозрачность идёт по градиенту: у
  // горизонта земля плотная, у низа экрана почти прозрачная.
  // Под заливкой лежит чёрная подложка: чем выше шарик, тем прозрачнее
  // заливка, и сквозь неё проступает чёрное — земля темнеет.
  // Поверх земли идут горизонтальные полосы шкалы высоты, а тень от острова
  // лежит между землёй и полосами.
  // Земля — плоские горизонтальные полосы без линейного градиента: у
  // горизонта самая плотная, к низу экрана прозрачность ступенями падает.
  function drawLiquidGround(cam, camX) {
    if (ui.visualMode !== 'liquid') return;
    const layout = Jumper.config.STRIPE_LAYOUT || [];
    if (!layout.length) return;
    const stripeCam = cam * STRIPE_PARALLAX;
    const viewW = world.canvasW;
    const viewH = world.canvasH;
    const base = viewH;
    // Верх земли — верх самой верхней полосы шкалы: он и есть линия
    // горизонта. Горизонт идёт вверх за шариком (см. horizonRiseShift).
    const topBand = layout[layout.length - 1];
    const topParallax = typeof topBand.parallax === 'number' ? topBand.parallax : 1;
    const groundTop = base - topBand.offset + stripeCam * topParallax - topBand.height
      - horizonRiseShift();
    if (groundTop >= viewH) return;

    // Чёрная подложка земли: под заливкой, поэтому с высотой шарика земля
    // темнеет — заливка становится прозрачнее, и видно чёрное.
    ctx.fillStyle = COLOR_GROUND_DARK;
    ctx.fillRect(camX, groundTop, viewW, viewH - groundTop);

    // Насколько земля потемнела: чем выше шарик, тем прозрачнее заливка.
    // Заливка — плоские горизонтальные полосы: у горизонта самая плотная,
    // к низу экрана прозрачность ступенями падает. Градиента нет.
    const dark = groundDarkenFactor();
    const span = viewH - groundTop;
    ctx.save();
    ctx.fillStyle = COLOR_GROUND_LIQUID;
    for (let i = 0; i < GROUND_LIQUID_BANDS; i++) {
      const y0 = Math.round(groundTop + span * i / GROUND_LIQUID_BANDS);
      const y1 = Math.round(groundTop + span * (i + 1) / GROUND_LIQUID_BANDS);
      if (y1 <= y0) continue;
      const t = (i + 0.5) / GROUND_LIQUID_BANDS;
      const alpha = (GROUND_LIQUID_ALPHA_TOP
        + (GROUND_LIQUID_ALPHA_BOTTOM - GROUND_LIQUID_ALPHA_TOP) * t) * dark;
      if (alpha <= 0.005) continue;
      ctx.globalAlpha = alpha;
      ctx.fillRect(camX, y0, viewW, y1 - y0);
    }
    ctx.restore();

    // Горизонтальные полосы на земле: они лежат поверх заливки, поэтому
    // гаснут вместе с ней (земля потемнела — значит, и полосы бледнее).
    // Ближняя полоса — по нижнему краю блоков: линия земли уезжает вниз
    // вместе с миром, когда шарик прыгает, и полосы от неё к горизонту
    // расходятся шире.
    const groundLine = world.groundY ? world.groundY + cam : viewH;
    drawGroundStripes(camX, groundTop, groundLine, viewW, viewH, dark);
  }

  // Горизонтальные фиолетовые полосы на земле (режим Liquid Glass). Они
  // идут по всей ширине кадра и читаются как пол: у горизонта полосы идут
  // чаще, у нижнего края экрана разбегаются (перспектива). Расстояние от
  // горизонта падает как 1/глубина — так же, как у линий сетки, которые
  // сходятся к горизонту.
  // Прозрачность и толщина идут снизу вверх: у зрителя (низ экрана) полосы
  // плотные и толстые, у горизонта — бледные и тонкие.
  // Ближняя полоса (глубина 1) — **нижний край блоков**, линия земли: она
  // стоит там, где стоит стена, и уезжает вниз вместе с миром, когда шарик
  // прыгает. Остальные полосы идут от неё к горизонту, поэтому при прыжке
  // расстояния между ними растут: пол растягивается.
  function drawGroundStripes(camX, groundTop, anchorY, viewW, viewH, dark) {
    const span = anchorY - groundTop;
    if (span <= 0) return;
    ctx.save();
    ctx.fillStyle = GROUND_STRIPE_COLOR;
    for (let i = 0; i < GROUND_STRIPE_COUNT; i++) {
      // Глубина полосы: чем дальше от зрителя, тем ближе к горизонту.
      const depth = Math.pow(GROUND_STRIPE_STEP, GROUND_STRIPE_COUNT - 1 - i);
      const y = groundTop + span / depth;
      if (y > viewH) continue;
      // Доля от верхней полосы (у горизонта) до нижней (у зрителя): 0 — самая
      // дальняя, 1 — самая близкая.
      const near = i / Math.max(1, GROUND_STRIPE_COUNT - 1);
      const alpha = GROUND_STRIPE_ALPHA * dark
        * (GROUND_STRIPE_FADE_TOP + (1 - GROUND_STRIPE_FADE_TOP) * near);
      if (alpha <= 0.01) continue;
      // Толщина — по той же доле: дальние полосы тоньше ближних.
      const width = GROUND_STRIPE_WIDTH
        * (GROUND_STRIPE_WIDTH_TOP + (1 - GROUND_STRIPE_WIDTH_TOP) * near);
      ctx.globalAlpha = alpha;
      ctx.fillRect(camX, y, viewW, width);
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  // Положение полос шкалы высоты на экране (в мировых координатах): верх и
  // низ каждой полосы. Считается один раз на кадр.
  function heightStripeBands(cam) {
    // Раскладка шкалы пересобирается, когда растёт стена: шкала тянется
    // вместе с ней, поэтому верх остаётся на вершине пятого прыжка.
    const layout = Jumper.config.STRIPE_LAYOUT || [];
    const viewH = world.canvasH;
    const count = layout.length;
    const bands = [];
    if (!count) return bands;

    // Обычный режим: полосы — дальний план, у каждой своя доля
    // параллакса (снизу полная, у верхней нулевая).
    const stripeCam = cam * STRIPE_PARALLAX;
    for (let i = 0; i < count; i++) {
      const band = layout[i];
      const parallax = typeof band.parallax === 'number' ? band.parallax : 1;
      const bottom = viewH - band.offset + stripeCam * parallax;
      bands.push({
        top: bottom - band.height,
        bottom,
        height: band.height,
        alpha: band.alpha,
        index: i,
      });
    }
    return bands;
  }

  // Фоновые полосы высоты: шкала от низа экрана вверх до высоты пятого
  // прыжка. Самая нижняя полоса — самая толстая, выше полосы тоньше, а
  // выше самой тонкой шкала заканчивается — там пусто.
  // В обычном режиме полосы — дальний план, поэтому у них своя камера: она
  // едет за настоящей, но медленнее (STRIPE_PARALLAX). Коэффициент
  // параллакса у каждой полосы свой, падает он по кривой
  // (STRIPE_PARALLAX_CURVE): нижняя едет полностью, верхняя стоит на
  // месте, а разрыв между полосами растёт сильнее внизу и почти не
  // меняется наверху. Поэтому шкала растягивается, когда камера идёт вверх:
  // мир уходит вниз быстрее полос, и по этому расхождению видно, как
  // меняется высота, когда на экране нет ничего, кроме шарика.
  // В Liquid Glass полос шкалы на земле **нет**: земля — ровная заливка со
  // светом от горизонта и сеткой. Горизонт при этом остаётся на месте — он
  // считается по раскладке шкалы (см. horizonWorldY), а не по нарисованным
  // полосам.
  function drawHeightStripes(cam, camX) {
    // Видимая часть мира: она совпадает с кадром.
    const viewW = world.canvasW;
    const viewH = world.canvasH;

    if (ui.visualMode === 'liquid') return;

    const bands = heightStripeBands(cam);
    const stripeColor = COLOR_STRIPE;
    for (let i = 0; i < bands.length; i++) {
      const band = bands[i];
      const bottom = band.bottom;
      const top = band.top;
      // Полоса целиком выше кадра: дальше полосы тоже нет.
      if (bottom <= 0) break;
      // Полоса целиком ниже кадра: пропускаем её.
      if (top >= viewH) continue;
      const alpha = band.alpha;
      ctx.fillStyle = stripeColor;
      ctx.globalAlpha = alpha;
      ctx.fillRect(camX, top, viewW, band.height);
    }
    ctx.globalAlpha = 1;
  }

  // Свечение от горизонта (режим Liquid Glass): под линией горизонта идут
  // **полосы** света, который горизонт отдаёт на землю, а их **зеркальная
  // копия** поднимается в небо — отражение относительно горизонта. Полосы
  // идут подряд без щелей и без наложений, высота каждой — целое число
  // device-пикселей (они отличаются не больше чем на один пиксель, размах
  // света делится между ними точно). Прозрачность падает **линейно по
  // полосам**: от самой яркой у горизонта (GROUND_GLOW_ALPHA_TOP = 70 %) до
  // самой бледной на краю (GROUND_GLOW_ALPHA_BOTTOM = 5 %). Самая яркая
  // полоса **пересекает горизонт**: её половинка на земле и её половинка в
  // небе — это одна и та же полоса, поэтому свет расходится от горизонта ровно
  // в обе стороны, а наложений нет.
  // **У земли свет занимает небольшую полосу под горизонтом**
  // (GROUND_GLOW_REST_SPAN); с подъёмом шарика он собирается в узкую полосу
  // у горизонта (GROUND_GLOW_PEAK_SPAN). Слой — поверх заливки земли и
  // тени острова, но под сеткой; копия в небе ложится поверх полос
  // градиента, но под островами и стеной.
  function drawGroundGlow(cam, camX) {
    if (ui.visualMode !== 'liquid') return;
    const horizon = horizonWorldY(cam);
    const viewW = world.canvasW;
    const viewH = world.canvasH;
    if (horizon >= viewH) return;

    // Свечение тускнеет вместе с землёй, но не гаснет совсем: это свет
    // самого горизонта, и на пике прыжка он виден даже на чёрной земле.
    const dark = groundDarkenFactor();
    const dim = GROUND_GLOW_DARK_FLOOR + (1 - GROUND_GLOW_DARK_FLOOR) * dark;
    if (dim <= 0.002) return;

    // Отладка земли: свечение можно скрыть прямо в консоли:
    // Jumper.config.GROUND_GLOW_STRIPES_HIDDEN = true
    // Настройка читается с запасом: из старого кэша config.js её может не
    // быть — тогда свечения тоже нет.
    const cfg = Jumper.config || {};
    const hideStripes = typeof cfg.GROUND_GLOW_STRIPES_HIDDEN === 'boolean'
      ? cfg.GROUND_GLOW_STRIPES_HIDDEN
      : false;
    if (hideStripes) return;

    // Сколько земли занимает свет: у земли — **небольшую полосу под
    // горизонтом** (GROUND_GLOW_REST_SPAN), с подъёмом шарика свет собирается
    // в узкую полосу у горизонта (GROUND_GLOW_PEAK_SPAN).
    const rise = skyRiseFactor();
    // Размах света ограничен полной долей: случайный запас прыжка может
    // дать rise > 1, но свет не должен схлопнуться в отрицательный размах.
    const spanRise = Math.min(1, rise);
    const span = GROUND_GLOW_REST_SPAN
      + (GROUND_GLOW_PEAK_SPAN - GROUND_GLOW_REST_SPAN) * spanRise;

    // Геометрия профиля считается в **device-пикселях**: и границы полос,
    // и их высота — целые device-пиксели. Иначе край полосы попадает на
    // дробный пиксель, браузер размывает его наполовину, и текстура
    // получается рваной. Полос немного (GROUND_GLOW_STRIPES) и они широкие.
    const dpr = world.dpr || 1;
    const viewScale = world.viewScale || 1;
    // Сколько device-пикселей в одном мировом пикселе.
    const device = dpr * viewScale;
    // Граница горизонта — целый device-пиксель: от неё считаются все
    // полосы, поэтому их края тоже попадают на пиксельную сетку.
    const horizonDevice = Math.round(horizon * device);
    const spanDevice = Math.max(1, Math.floor(span * device));
    const strips = Math.max(1, GROUND_GLOW_STRIPES);
    // Размах света делится между полосами **точно**: целая часть — поровну,
    // остаток (меньше числа полос) раскидывается по одному device-пикселю на
    // полосу, равномерно через одну. Тогда общая высота стопки меняется на
    // **один device-пиксель за шаг**, а не сразу на высоту всей полосы:
    // раньше высота считалась округлением, и при подъёме шара стопка
    // подпрыгивала ступенями — сразу на несколько пикселей.
    const base = Math.floor(spanDevice / strips);
    const rest = spanDevice - base * strips;
    // Высота каждой полосы в device-пикселях (целая): полосы идут подряд,
    // без щелей и без наложений, поэтому их сумма равна размаху света.
    const stripHeight = (i) => base
      + (Math.floor((i + 1) * rest / strips) - Math.floor(i * rest / strips));

    // Прозрачность полосы: от самой яркой у горизонта до самой бледной на
    // краю — **линейно и монотонно**, без чередования: любое чередование
    // читалось как отдельные полосы. Тускнеет свет вместе с землёй: чем
    // выше шарик, тем темнее земля и тем слабее свет на ней.
    const alphaAt = (i) => {
      const t = strips > 1 ? i / (strips - 1) : 0;
      return GROUND_GLOW_ALPHA_TOP
        + (GROUND_GLOW_ALPHA_BOTTOM - GROUND_GLOW_ALPHA_TOP) * t;
    };

    // Профиль строится в **смещениях от горизонта** (в device-пикселях):
    // вниз — на земле, вверх — её зеркало в небе. **Полосы не накладываются
    // друг на друга:** они идут подряд, без щелей и без перекрытий, а самая
    // яркая полоса **пересекает горизонт** — её нижняя половинка на земле и
    // верхняя в небе стоят вплотную и читаются как одна полоса. Поэтому от
    // горизонта свет расходится ровно в обе стороны.
    ctx.save();
    ctx.fillStyle = GROUND_GLOW_COLOR;
    const dimAlpha = Math.min(1, dim);
    // Границы полос копятся от горизонта: у полос своя высота, поэтому
    // граница между соседними — это просто сумма высот предыдущих.
    let groundTop = horizonDevice;
    let skyBottom = horizonDevice;
    for (let i = 0; i < strips; i++) {
      const hDevice = stripHeight(i);
      if (hDevice > 0) {
        const alpha = alphaAt(i) * dimAlpha;
        if (alpha > 0.002) {
          const h = hDevice / device;
          ctx.globalAlpha = alpha;
          // Полоса на земле.
          ctx.fillRect(camX, groundTop / device, viewW, h);
          // Её отражение в небе — с другой стороны горизонта.
          ctx.fillRect(camX, (skyBottom - hDevice) / device, viewW, h);
        }
      }
      groundTop += hDevice;
      skyBottom -= hDevice;
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  // Прозрачности линий сетки: считаются один раз на карту (по её ширине) и
  // дальше не меняются — линия остаётся такой же, когда камера едет вбок.
  // У середины карты — GRID_ALPHA (100 %, непрозрачная), у краёв зоны
  // профиля — ноль (полностью прозрачная), между ними по степени спада
  // GRID_ALPHA_FALLOFF: 1 — линейно, 2 — прозрачность растёт к краям вдвое
  // медленнее (в середине зоны 25 % вместо 50 %). Зона профиля — фиксированное
  // число шагов сетки (GRID_PROFILE_STEPS), а не доля от ширины карты: карта
  // растёт с уровнем (50 → 300 клеток), и при старом правиле линий у
  // горизонта на поздних уровнях было в разы больше, чем на первом. Ключ
  // кэша — ширина карты, шаг, максимальная прозрачность, ширина зоны и
  // степень спада, поэтому при смене уровня или настройки всё пересчитывается.
  const gridAlphaCache = { key: '', alphas: {} };

  function gridLineAlpha(index, mapW, cell, maxAlpha, profileHalf, falloff) {
    const key = mapW + '|' + cell + '|' + maxAlpha + '|' + profileHalf + '|' + falloff;
    if (gridAlphaCache.key !== key) {
      gridAlphaCache.key = key;
      gridAlphaCache.alphas = {};
    }
    const alphas = gridAlphaCache.alphas;
    let a = alphas[index];
    if (a === undefined) {
      // Половина зоны профиля: фиксированное число шагов сетки.
      const off = Math.min(1, Math.abs(index * cell - mapW / 2) / profileHalf);
      // Прозрачность растёт к краям зоны как off^falloff: чем больше
      // степень, тем позже линия догасает.
      a = maxAlpha * (1 - Math.pow(off, falloff));
      alphas[index] = a;
    }
    return a;
  }

  // Сетка на земле (режим Liquid Glass): только вертикальные линии, но с
  // перспективой — они идут к горизонту и сужаются к нему: у нижнего края
  // экрана линия шире, у горизонта тоньше. Сходятся они не в одну точку, а
  // в полосу вдоль горизонта (GRID_FAR_RATIO): верх линии подтягивается к
  // центру кадра не полностью, поэтому линии расходятся вдоль горизонта и
  // земля читается как перспективная сетка, а не как лучи из точки.
  // Поэтому рисуется не штрих, а треугольник-«клин» (основание — на нижнем
  // краю экрана, верхнее основание — у горизонта); так же рисуется тень
  // острова (см. drawIslandShadows). Шаг берётся из мировой текстуры, поэтому
  // узор едет вместе с миром. Прозрачность у каждой линии своя и задаётся
  // один раз (см. gridLineAlpha): у середины карты — 100 %, у краёв зоны
  // профиля — ноль, между ними линейно, и во время игры она не меняется. Зона
  // профиля — фиксированное число шагов сетки (GRID_PROFILE_STEPS), а не
  // доля от ширины карты: карта растёт с уровнем, и при старом правиле
  // линий у горизонта на поздних уровнях было в разы больше. Слой —
  // поверх земли, полос и тени, но под островами и стеной: сетка лежит
  // на земле, а не висит над блоками.
  function drawGroundGrid(cam, camX) {
    if (ui.visualMode !== 'liquid') return;

    // Все настройки читаются с запасным значением: старый рендер с новым
    // конфигом и наоборот должны работать (смешанный кэш на телефоне).
    const color = Jumper.config.GRID_COLOR || '#ff5ec4';
    const cell = typeof Jumper.config.GRID_CELL_PX === 'number' && Jumper.config.GRID_CELL_PX > 0
      ? Jumper.config.GRID_CELL_PX : 306;
    // Ширина зоны профиля — фиксированное число шагов сетки.
    const profileSteps = typeof Jumper.config.GRID_PROFILE_STEPS === 'number' && Jumper.config.GRID_PROFILE_STEPS > 0
      ? Jumper.config.GRID_PROFILE_STEPS : 25;
    // Насколько верх линий подтягивается к центру кадра: 0 — все линии
    // сходятся в одну точку у горизонта, 1 — линии параллельны. Нужен
    // промежуточный вариант: линии идут к горизонту, но не в одну точку —
    // их верх расходится вдоль горизонта.
    const farRatio = typeof Jumper.config.GRID_FAR_RATIO === 'number'
      ? Jumper.config.GRID_FAR_RATIO : 0.04;
    const lineWidth = typeof Jumper.config.GRID_LINE_WIDTH === 'number' && Jumper.config.GRID_LINE_WIDTH > 0
      ? Jumper.config.GRID_LINE_WIDTH : 1.5;
    const glowWidth = typeof Jumper.config.GRID_GLOW_WIDTH === 'number' && Jumper.config.GRID_GLOW_WIDTH > 0
      ? Jumper.config.GRID_GLOW_WIDTH : 4.5;
    const glowAlpha = typeof Jumper.config.GRID_GLOW_ALPHA === 'number'
      ? Jumper.config.GRID_GLOW_ALPHA : 0.22;
    const alphaCenter = typeof Jumper.config.GRID_ALPHA === 'number'
      ? Jumper.config.GRID_ALPHA : 1;
    // Степень спада прозрачности к краям зоны: 1 — линейно, 2 —
    // прозрачность растёт вдвое медленнее.
    const alphaFalloff = typeof Jumper.config.GRID_ALPHA_FALLOFF === 'number'
      && Jumper.config.GRID_ALPHA_FALLOFF > 0 ? Jumper.config.GRID_ALPHA_FALLOFF : 2;

    const viewW = world.canvasW;
    const viewH = world.canvasH;
    // Линия горизонта — верх земли.
    const horizon = horizonWorldY(cam);
    if (horizon >= viewH) return;

    // Точка схода — у центра кадра (в мировых координатах): камера не
    // поворачивается, поэтому схождение не уезжает вместе с миром.
    const vpX = camX + viewW / 2;

    // Ширина карты — середина зоны прозрачности (там линии самые яркие).
    const mapW = world.mapW > 0 ? world.mapW
      : (world.mapCols * world.cell) || viewW;
    const mapCenter = mapW / 2;
    // Зона профиля: фиксированное число шагов сетки вокруг середины карты.
    // За её пределами линии гаснут до нуля и не рисуются.
    const profileHalf = profileSteps * cell / 2;

    ctx.save();
    // Остров уже шага сетки. Сектор с его серединой получает большую часть ширины.
    // Проецируем и дальние сектора: их вершины видны до появления самого острова.
    ctx.fillStyle = '#51ffe0';
    ctx.globalAlpha = .12;
    ctx.beginPath();
    for (const isl of level.islands) {
      const left = Math.floor((isl.x + isl.width / 2) / cell) * cell;
      const right = left + cell;
      ctx.moveTo(left, viewH);
      ctx.lineTo(vpX + (left - vpX) * farRatio, horizon);
      ctx.lineTo(vpX + (right - vpX) * farRatio, horizon);
      ctx.lineTo(right, viewH);
      ctx.closePath();
    }
    ctx.fill();
    ctx.fillStyle = color;

    // Клин линии: трапеция от основания на нижнем краю экрана (ширина
    // width) к верхнему основанию у горизонта. Так линия сужается к
    // перспективе, но у горизонта не исчезает: там остаётся GRID_TAPER_MIN
    // от её толщины (0 — сужение до нуля, 1 — без сужения).
    const taperMin = typeof Jumper.config.GRID_TAPER_MIN === 'number'
      ? Math.max(0, Math.min(1, Jumper.config.GRID_TAPER_MIN))
      : 0.6;

    const drawGridWedge = (topX, bottomX, width, alpha) => {
      if (alpha <= 0) return;
      const half = width / 2;
      const halfTop = half * taperMin;
      // Основания перпендикулярны линии: толщина одинаковая у всех линий,
      // дальние не вырождаются в нить.
      const dx = bottomX - topX;
      const dy = viewH - horizon;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      // Верхнее основание опускается вдоль линии так, чтобы его край
      // остался на горизонте, а не вылез за него в небо.
      const topY = horizon - Math.abs(ny) * halfTop;
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.moveTo(bottomX + nx * half, viewH + ny * half);
      ctx.lineTo(topX + nx * halfTop, topY + ny * halfTop);
      ctx.lineTo(topX - nx * halfTop, topY - ny * halfTop);
      ctx.lineTo(bottomX - nx * half, viewH - ny * half);
      ctx.closePath();
      ctx.fill();
    };

    // Вертикальные линии: шаг — из мировой текстуры. Линии, чьи нижние
    // точки лежат за краями экрана, тоже считаются: они «приходят»
    // из-под горизонта у краёв кадра — зона профиля шире кадра. Набор
    // линий привязан к миру, а не к камере: при езде вбок линии не
    // появляются и не исчезают.
    const first = Math.floor((mapCenter - profileHalf) / cell) - 1;
    const last = Math.ceil((mapCenter + profileHalf) / cell) + 1;
    for (let i = first; i <= last; i++) {
      const bottomX = i * cell;
      const topX = vpX + (bottomX - vpX) * farRatio;

      // Прозрачность линии: своя у каждой и задаётся один раз — по
      // положению линии в мире. У середины карты — GRID_ALPHA (100 %),
      // у краёв зоны профиля — ноль, между ними по степени спада
      // GRID_ALPHA_FALLOFF. Камера на это не влияет: линия остаётся такой
      // же, когда мы едем вбок.
      const a = gridLineAlpha(i, mapW, cell, alphaCenter, profileHalf, alphaFalloff);
      if (a <= 0.001) continue;

      // Свечение: широкий бледный клин по той же траектории, потом узкий
      // яркий. Два fill — дёшево, а неон получается без shadowBlur
      // (он дорогой на телефоне).
      drawGridWedge(topX, bottomX, glowWidth, a * glowAlpha);
      drawGridWedge(topX, bottomX, lineWidth, a);
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  // Края карты: за ними шарик не летает. Видимая часть за краем красится
  // чуть иначе, чтобы граница карты была видна.
  // По вертикали заливка всегда идёт от края кадра до края: сдвиг камеры
  // по вертикали в ctx не входит, а мир рисуется со сдвигом вручную.
  // Если сдвигать заливку вместе с миром, её низ отрывался бы от низа
  // экрана и граница карты «скакала» по вертикали.
  function drawMapEdges(camX) {
    // За краем карты видно чуть больше, а полоса за краем должна доставать
    // до низа экрана. Полоса идёт на всю высоту кадра и перекрывает небо:
    // край карты виден и над горизонтом.
    const viewRight = camX + world.canvasW;
    const viewH = world.canvasH;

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

  // Размер HUD в CSS-пикселях: столько панель занимает на экране.
  const HUD_W = 260;
  const HUD_H = 80;

  // Перерисовывает HUD в закадровый канвас (текст с эмодзи дорого рисовать каждый кадр).
  function renderHudCache() {
    const hctx = ui.hudCtx;
    const dpr = world.dpr || 1;
    // Битмап HUD — в device-пикселях, а рисование — в CSS-пикселях:
    // так текст остаётся чётким на телефоне с плотностью 2.
    hctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    hctx.clearRect(0, 0, HUD_W, HUD_H);

    hctx.textAlign = 'left';
    hctx.textBaseline = 'top';
    hctx.font = 'bold 15px Arial, sans-serif';
    hctx.fillStyle = COLOR_HUD_MAIN;
    drawBurstIcon(hctx, 20, 20, 5, COLOR_HUD_MAIN);
    hctx.fillText(String(level.destroyedThisLevel), 33, 12);
    hctx.font = '12px Arial, sans-serif';
    hctx.fillStyle = COLOR_HUD_TOTAL;
    hctx.fillText('всего: ' + level.totalDestroyed, 12, 32);

    // Очки за уровень: обычные блоки и одинокие с множителем.
    hctx.font = 'bold 12px Arial, sans-serif';
    hctx.fillStyle = COLOR_SCORE_LABEL;
    hctx.fillText('очки: ' + level.score, 12, 48);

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
    const dpr = world.dpr || 1;
    const w = Math.max(1, Math.round(HUD_W * dpr));
    const h = Math.max(1, Math.round(HUD_H * dpr));
    if (!ui.hudCanvas) {
      ui.hudCanvas = document.createElement('canvas');
      ui.hudCtx = ui.hudCanvas.getContext('2d');
      ui.hudKey = '';
    }
    // Битмап HUD — в device-пикселях: иначе текст мылился бы на телефоне.
    if (ui.hudCanvas.width !== w || ui.hudCanvas.height !== h) {
      ui.hudCanvas.width = w;
      ui.hudCanvas.height = h;
      ui.hudKey = '';
    }

    const key = level.destroyedThisLevel + '|' + level.totalDestroyed + '|' + fx.lives + '|' + level.number + '|' + level.score;
    if (key !== ui.hudKey) {
      ui.hudKey = key;
      renderHudCache();
    }

    // Размер задаём в CSS-пикселях: базовый трансформ сам переведёт его
    // в device-пиксели, и битмап ляжет в экран один к одному.
    ctx.drawImage(ui.hudCanvas, 0, 0, HUD_W, HUD_H);
  }

  // Тень от острова: треугольник от основания острова к точке схода у
  // горизонта — той же, к которой сходятся вертикальные линии сетки (центр
  // кадра). Раньше тень сводилась к верхним вершинам невидимой дальней
  // копии острова (она ехала с параллаксом и была втрое уже острова) —
  // копия удалена, тень уходит прямо в точку схода.
  //
  // Тень — самый дальний план: она за стеной, поэтому блоки её не перекрывают
  // визуально, а видна она в зазорах вокруг острова и там, где стена уже
  // разрушена. И она под полосами шкалы высоты («землёй»): полосы ложатся
  // поверх тени, поэтому тень просвечивает сквозь них. Рисуется только в
  // Liquid Glass: там есть линия горизонта, к которой тень привязана.
  function drawIslandShadows(camX, cam) {
    if (ui.visualMode !== 'liquid') return;
    const alpha = typeof Jumper.config.ISLAND_SHADOW_ALPHA === 'number'
      ? Jumper.config.ISLAND_SHADOW_ALPHA
      : 0.167;
    if (alpha <= 0) return;
    const color = Jumper.config.COLOR_ISLAND_SHADOW || '#0a0512';

    // Линия горизонта: верх земли. Если она за экраном, тени не на чем
    // держаться — она закрыла бы весь кадр.
    const horizon = horizonWorldY(cam);
    if (horizon < 0) return;

    const viewW = world.canvasW;
    // Центр кадра — то, к чему линии сетки тянутся у горизонта: камера не
    // поворачивается, поэтому точка не уезжает вместе с миром.
    const vpX = camX + viewW / 2;
    // Верх линий сетки не сходится в одну точку, а расходится вдоль
    // горизонта (GRID_FAR_RATIO). Вершина тени считается по тому же
    // правилу — иначе тень указывает туда, где линий нет.
    const farRatio = typeof Jumper.config.GRID_FAR_RATIO === 'number'
      ? Jumper.config.GRID_FAR_RATIO : 0.04;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    for (const isl of level.islands) {
      // Остров за кадром — рисовать нечего.
      const islandLeft = isl.x - camX;
      if (islandLeft + isl.width < 0) continue;
      if (islandLeft > viewW) continue;

      // Тень: треугольник от основания острова к горизонту. Кадр уже
      // сдвинут камерой мира, поэтому рисуем в мире: экранная точка схода
      // плюс сдвиг камеры.
      const baseY = isl.y + isl.height + cam;
      const apexX = vpX + ((isl.x + isl.width / 2) - vpX) * farRatio;
      ctx.beginPath();
      ctx.moveTo(isl.x, baseY);
      ctx.lineTo(isl.x + isl.width, baseY);
      ctx.lineTo(apexX, horizon);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  // Монолит рисуем один раз, чтобы металл и блики исчезали одним слоем.
  const islandSprites = new WeakMap();
  function makeIslandSprite(isl) {
    const w = isl.width, h = isl.height, cell = world.cell;
    const image = document.createElement('canvas');
    image.width = Math.ceil(w);
    image.height = Math.ceil(h);
    const g = image.getContext('2d');
    g.scale(image.width / w, image.height / h);
    const r = Math.min(stripCornerRadius(), w / 2, h / 2);
    g.beginPath();
    addRadiiRectOn(g, 0, 0, w, h, r, r, r, r);
    g.clip();
    g.fillStyle = COLOR_ISLAND;
    g.fillRect(0, 0, w, h);

    // Боковые грани и сплошной верх отличают монолит от разбиваемой стены.
    const edge = cell * .62;
    g.fillStyle = '#f7d637';
    g.fillRect(0, 0, edge, h);
    g.fillStyle = '#b68b12';
    g.fillRect(w - edge, 0, edge, h);
    g.fillStyle = '#ffe449';
    g.fillRect(0, 0, w, cell);
    g.fillStyle = COLOR_ISLAND_EDGE;
    g.fillRect(0, 0, w, cell * .28);
    g.fillRect(0, 0, cell * .12, h);
    g.fillStyle = '#795611';
    g.fillRect(w - cell * .14, cell * .28, cell * .14, h);
    g.fillRect(0, h - cell * .14, w, cell * .14);

    // Косой блик на металле и тонкая светлая линия на кромке.
    g.fillStyle = '#fffac436';
    g.beginPath();
    g.moveTo(0, w * .55);
    g.lineTo(w * .55, 0);
    g.lineTo(w, 0);
    g.lineTo(0, w);
    g.fill();
    g.fillStyle = '#fffcd2';
    g.fillRect(0, 0, w, cell * .11);

    // Утопленная метка на металле.
    g.translate(w / 2, h / 2);
    g.rotate(Math.PI / 4);
    const a = cell * 1.12;
    g.strokeStyle = '#98700b';
    g.lineWidth = cell * .12;
    g.strokeRect(-a, -a, 2 * a, 2 * a);
    g.fillStyle = '#604612';
    g.fillRect(-a * .43, -a * .43, a * .86, a * .86);
    islandSprites.set(isl, image);
    return image;
  }

  function drawIslands(cam, camX, scale) {
    for (const isl of level.islands) {
      const x = isl.x, y = isl.y + cam, w = isl.width, h = isl.height;
      if (x + w < camX || x > camX + world.canvasW || y + h < 0 || y > world.canvasH) continue;
      const image = islandSprites.get(isl) || makeIslandSprite(isl);
      drawShadedSprite(isl, image, w, h, isl.widthCells, cam, camX, scale);
    }
  }

  // Видимость привязана к объекту и сохраняется при смене значка или запуске фитиля.
  const spriteFades = new WeakMap();
  function drawShadedSprite(object, image, w, h, cols, cam, camX, scale) {
    const x = object.x, y = object.y + cam;
    let sprite = spriteFades.get(object);
    if (!sprite) {
      sprite = { alpha: new Float64Array(cols), time: ui.nowMs - 360 };
      spriteFades.set(object, sprite);
    }
    const alpha = sprite.alpha;
    const limit = Math.max(0, ui.nowMs - sprite.time) / 360;
    sprite.time = ui.nowMs;
    const cell = w / alpha.length;
    const cy = object.y + h / 2;
    for (let i = 0; i < alpha.length; i++) {
      const target = visibilityAt(x + (i + .5) * cell, cy);
      alpha[i] += Math.max(-limit, Math.min(limit, target - alpha[i]));
    }

    // Общие границы полос округляем до пикселя экрана, чтобы не было щелей.
    ctx.save();
    let start = 0;
    for (let i = 1; i <= alpha.length; i++) {
      if (alpha[i] === alpha[start]) continue;
      if (alpha[start] > 0) {
        const left = Math.round((x - camX + start * cell) * scale) / scale + camX;
        const right = Math.round((x - camX + i * cell) * scale) / scale + camX;
        const step = image.width / alpha.length;
        ctx.globalAlpha = alpha[start];
        ctx.drawImage(image, start * step, 0, (i - start) * step, image.height, left, y, right - left, h);
      }
      start = i;
    }
    ctx.restore();
  }

  // Группы прочных блоков по текущей прочности: массивы переиспользуются,
  // чтобы не создавать их каждый кадр.
  const durableGroups = [];
  for (let i = 0; i < DURABLE_HP_MAX - 1; i++) durableGroups.push([]);

  // ============================================================
  // ЦВЕТ СТЕНЫ
  // ============================================================
  //
  // Стена рисуется одним бесшовным силуэтом: клетки сливаются без
  // зазоров, скруглены все углы (внешние и вогнутые). Цвет — плоские
  // клетки по глубине (расстояние до ближайшей пустой клетки, считает
  // utils.js), без градиентов: у края светлый синий тон, в толще — почти
  // чёрный тёмно-синий. Открытые грани отмечены голубым кантом.
  //
  // Настройки читаются с запасом: из старого кэша config.js их может не
  // быть (смешанный кэш — см. AGENTS.md).
  const WALL_BASE_COLOR = typeof Jumper.config.WALL_BASE_COLOR === 'string'
    ? Jumper.config.WALL_BASE_COLOR
    : '#00baff';
  // Открытый край стены: клетка, у которой сбоку или снизу пусто.
  const WALL_EDGE_COLOR = typeof Jumper.config.WALL_EDGE_COLOR === 'string'
    ? Jumper.config.WALL_EDGE_COLOR
    : '#a3e7ff';
  // Верхний ряд стены: светлый голубой чуть темнее бокового края, чтобы
  // верх читался мягче боковых граней.
  const WALL_TOP_ROW_COLOR = typeof Jumper.config.WALL_TOP_ROW_COLOR === 'string'
    ? Jumper.config.WALL_TOP_ROW_COLOR
    : '#8ad9ff';
  // Верхняя половина самой верхней клетки каждой колонки стены: яркая
  // коралловая подсветка — тёплый кант света на верху стены.
  const WALL_TOP_HIGHLIGHT_COLOR = typeof Jumper.config.WALL_TOP_HIGHLIGHT_COLOR === 'string'
    ? Jumper.config.WALL_TOP_HIGHLIGHT_COLOR
    : '#ffbfae';
  // Минимальная прозрачность стены: столько остаётся от блока в глубине
  // кладки, где пустой клетки рядом нет. Толща не растворяется совсем —
  // самые глубокие блоки остаются заметными.
  const WALL_MIN_ALPHA = typeof Jumper.config.WALL_MIN_ALPHA === 'number'
    ? Jumper.config.WALL_MIN_ALPHA
    : 0.8;
  // Сколько клеток вглубь кладки прозрачность падает от полной до
  // минимальной: на такой глубине и глубже она уже не меняется. Шаг
  // по клетке манхэттенский: сбоку или сверху — 1, наискосок — 2.
  const WALL_ALPHA_FADE_CELLS = typeof Jumper.config.WALL_ALPHA_FADE_CELLS === 'number'
    ? Jumper.config.WALL_ALPHA_FADE_CELLS
    : 3;
  // Насколько темнеют блоки в толще кладки: доля от своего тона. У края
  // стены (глубина 1) цвет не меняется, а чем дальше пустая клетка, тем
  // темнее блок: толща читается как тёмная глубина, а не как бледная
  // плёнка. Шаг тот же, что и у прозрачности.
  const WALL_DEEP_DARKEN = typeof Jumper.config.WALL_DEEP_DARKEN === 'number'
    ? Jumper.config.WALL_DEEP_DARKEN
    : 0.2;
  // Глубокий тон толщи стены: почти чёрный тёмно-синий. Смешивается с
  // тоном клетки по глубине: у края кладки своя гамма, в толще — этот.
  const WALL_DEEP_COLOR = typeof Jumper.config.WALL_DEEP_COLOR === 'string'
    ? Jumper.config.WALL_DEEP_COLOR
    : '#0a1428';
  // Прозрачность клетки по её глубине: depth — расстояние до ближайшей
  // пустой клетки (1 — пустая клетка рядом). У края кладки блок
  // непрозрачный, чем дальше пустая клетка, тем прозрачнее, а глубже
  // WALL_ALPHA_FADE_CELLS клеток прозрачность уже не меняется.
  function wallAlpha(depth) {
    const d = Math.max(1, Number(depth) || 1);
    const t = (d - 1) / WALL_ALPHA_FADE_CELLS;
    if (t >= 1) return WALL_MIN_ALPHA;
    return 1 - (1 - WALL_MIN_ALPHA) * t;
  }

  // Одинокие блоки — оторванные от стены кусочки. Их обводят золотом:
  // игрок видит, что осталось дочистить, и целится в них сам.
  const lonelyBlocks = [];

  // Потемнение тона клетки по глубине: множитель цвета — доля от своего
  // тона. Шаг тот же, что и у прозрачности, поэтому толща стены темнеет
  // и густеет одновременно. У края кладки (глубина 1) тон не меняется.
  function wallDepthShade(depth) {
    const d = Math.max(1, Number(depth) || 1);
    const t = Math.min(1, (d - 1) / WALL_ALPHA_FADE_CELLS);
    return 1 - (1 - WALL_DEEP_DARKEN) * t;
  }

  // Доля глубины клетки: 0 у края кладки, 1 — в толще (глубже не меняется).
  function wallDepthRatio(depth) {
    const d = Math.max(1, Number(depth) || 1);
    return Math.min(1, (d - 1) / WALL_ALPHA_FADE_CELLS);
  }

  // Разбор цвета в каналы RGB: принимает hex (#rgb, #rrggbb) и rgb().
  function colorChannels(color) {
    const s = String(color).trim();
    if (s[0] === '#') {
      const raw = s.slice(1);
      const num = raw.length === 3
        ? parseInt(raw[0] + raw[0] + raw[1] + raw[1] + raw[2] + raw[2], 16)
        : parseInt(raw, 16);
      if (!Number.isFinite(num)) return null;
      return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
    }
    const m = s.match(/rgba?\(([^)]+)\)/);
    if (m) {
      const parts = m[1].split(',').map((v) => parseFloat(v));
      if (parts.length >= 3 && parts.every((v) => Number.isFinite(v))) {
        return [parts[0], parts[1], parts[2]];
      }
    }
    return null;
  }

  // Смешивание двух цветов: k — доля второго цвета (0 — первый, 1 — второй).
  function mixColor(a, b, k) {
    const ca = colorChannels(a);
    const cb = colorChannels(b);
    if (!ca || !cb) return a;
    const t = Math.max(0, Math.min(1, Number(k) || 0));
    const r = Math.round(ca[0] + (cb[0] - ca[0]) * t);
    const g = Math.round(ca[1] + (cb[1] - ca[1]) * t);
    const bl = Math.round(ca[2] + (cb[2] - ca[2]) * t);
    return 'rgb(' + r + ',' + g + ',' + bl + ')';
  }

  // Тон клетки с учётом глубины: тон темнеет, а к толще уходит в
  // почти чёрный тёмно-синий цвет. Из старого кэша config.js может не
  // быть shadeColor — тогда блок остаётся своего тона.
  function wallShadeColor(color, depth) {
    const f = wallDepthShade(depth);
    if (f >= 1) return color;
    const shaded = typeof Jumper.config.shadeColor === 'function'
      ? Jumper.config.shadeColor(color, f)
      : color;
    return mixColor(shaded, WALL_DEEP_COLOR, wallDepthRatio(depth));
  }

  // --- Бесшовная стена ------------------------------------------------
  // Стена рисуется одним силуэтом, как земля в Worms: клетки сливаются
  // без зазоров и швов, скруглены только внешние углы силуэта. Цвет —
  // плоские слои по глубине клетки: край светлый, толща тёмная. Слои не
  // пересекаются (у каждого тона свой путь), а их стыки скруглены дугой,
  // поэтому в толще не остаётся прямых углов.

  // Занятость клеток стены. Если utils.js из старого кэша без wallDepth —
  // карта собирается локально по блокам.
  const fallbackOcc = { version: -1, cols: 0, rows: 0, data: null };

  function wallOccupancy(depth, cols, rows, cell, topY) {
    if (depth) return depth;
    if (fallbackOcc.version !== level.blocksVersion
      || fallbackOcc.cols !== cols
      || fallbackOcc.rows !== rows) {
      const data = new Uint8Array(cols * rows);
      for (const b of level.blocks) {
        const c = Math.round(b.x / cell);
        const r = Math.round((b.y - topY) / cell);
        if (c < 0 || c >= cols || r < 0 || r >= rows) continue;
        data[r * cols + c] = 1;
      }
      fallbackOcc.data = data;
      fallbackOcc.cols = cols;
      fallbackOcc.rows = rows;
      fallbackOcc.version = level.blocksVersion;
    }
    return fallbackOcc.data;
  }

  // --- Цвет стены по классам -------------------------------------------
  // У каждой клетки стены свой класс цвета: полоса глубины (1..4). Классы
  // не пересекаются: стена рисуется отдельным путём на каждый тон, поэтому
  // цвета не смешиваются, а прозрачность у каждого тона своя.
  //
  // Верхняя клетка колонки (над ней пусто) получает свой класс — светлый
  // голубой чуть темнее бокового края; клетка под ней остаётся своего
  // тёмного тона глубины. Верхняя половина верхней клетки каждой колонки
  // заливается отдельным путём поверх тона.

  // Плоская стена — запасной вариант, когда из старого кэша utils.js нет
  // карты глубин: весь силуэт одного тона, без слоёв.
  const WALL_CLASS_FLAT = 5;
  // Класс верхней клетки колонки (свой светлый голубой тон).
  const WALL_CLASS_TOP_ROW = 13;
  const WALL_CLASS_COUNT = 13;
  // Слот пути подсветки контура стены: идёт после классов тона, чтобы
  // заливаться поверх стены.
  const WALL_REFLECTION_SLOT = WALL_CLASS_COUNT + 1;
  const WALL_RIM_SLOT = WALL_REFLECTION_SLOT + 1;
  const WALL_GLOSS_SLOT = WALL_RIM_SLOT + 1;
  const WALL_LOWER_SLOT = WALL_GLOSS_SLOT + 1;
  // Радиус скругления стыка между тонами: доля от стороны клетки. Стык —
  // место, где цвет соседних клеток разный: одиночный «язык» другого тона
  // срезается дугой, а соседний слой заполняет срез. Прямого угла в толще
  // не остаётся.
  const WALL_SEAM_RADIUS_RATIO = typeof Jumper.config.WALL_SEAM_RADIUS_RATIO === 'number'
    ? Jumper.config.WALL_SEAM_RADIUS_RATIO
    : 0.3;

  // Палитра стены по глубине: цвет и прозрачность зависят только от
  // глубины. Строится один раз, чтобы на каждом разрушении не собирать
  // палитру заново.
  const wallPalette = {
    built: false, maxDepth: 0,
    r: null, g: null, b: null, a: null,
  };

  function ensureWallPalette() {
    const p = wallPalette;
    if (p.built) return p;
    const maxDepth = Math.max(1, Math.floor(WALL_ALPHA_FADE_CELLS) + 1);
    p.maxDepth = maxDepth;
    p.r = new Uint8Array(maxDepth + 1);
    p.g = new Uint8Array(maxDepth + 1);
    p.b = new Uint8Array(maxDepth + 1);
    p.a = new Uint8Array(maxDepth + 1);
    for (let d = 1; d <= maxDepth; d++) {
      const color = d <= 1 ? WALL_EDGE_COLOR : wallShadeColor(WALL_BASE_COLOR, d);
      const ch = colorChannels(color) || [0, 186, 255];
      p.r[d] = ch[0];
      p.g[d] = ch[1];
      p.b[d] = ch[2];
      p.a[d] = Math.round(wallAlpha(d) * 255);
    }
    p.built = true;
    return p;
  }

  // Стили цветовых классов стены: свой цвет и своя прозрачность у каждого
  // тона. Классы не пересекаются, поэтому тона не смешиваются.
  const wallClassStylesCache = { styles: null };

  function wallClassStyles() {
    if (wallClassStylesCache.styles) return wallClassStylesCache.styles;
    const palette = ensureWallPalette();
    const base = colorChannels(WALL_BASE_COLOR) || [0, 186, 255];
    const topRow = colorChannels(WALL_TOP_ROW_COLOR) || [138, 217, 255];
    const styles = [];
    for (let cls = 1; cls <= WALL_CLASS_COUNT; cls++) {
      let band = cls;
      if (band > palette.maxDepth) band = palette.maxDepth;
      let rgb;
      if (cls === WALL_CLASS_TOP_ROW) rgb = topRow;
      else if (cls === WALL_CLASS_FLAT) rgb = base;
      else rgb = [palette.r[band], palette.g[band], palette.b[band]];
      styles[cls] = {
        color: 'rgb(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ')',
        alpha: (cls === WALL_CLASS_FLAT || cls === WALL_CLASS_TOP_ROW)
          ? 1
          : palette.a[band] / 255,
      };
    }
    styles[WALL_REFLECTION_SLOT] = { color: '#989aff', alpha: .095 };
    styles[WALL_RIM_SLOT] = { color: WALL_TOP_HIGHLIGHT_COLOR, alpha: 1 };
    styles[WALL_GLOSS_SLOT] = { color: '#e8ffff', alpha: 1 };
    styles[WALL_LOWER_SLOT] = { color: '#ff2789', alpha: 1 };
    wallClassStylesCache.styles = styles;
    return styles;
  }

  // Карта классов цвета стены: пересчитывается при изменении стены.
  const wallClassCache = { version: -1, cols: 0, rows: 0, data: null };
  // Карта текущего кадра: нужна призраку разрушенного юнита, клеток
  // которого в стене уже нет.
  let wallClassMapNow = null;

  function wallClassMap(depth, cols, rows, cell, topY) {
    const cache = wallClassCache;
    if (cache.data
      && cache.version === level.blocksVersion
      && cache.cols === cols && cache.rows === rows) {
      wallClassMapNow = cache.data;
      return cache.data;
    }
    const data = new Uint8Array(cols * rows);
    const occ = wallOccupancy(depth, cols, rows, cell, topY);
    const maxBand = Math.max(1, Math.floor(WALL_ALPHA_FADE_CELLS) + 1);
    for (let i = 0; i < data.length; i++) {
      if (!(occ[i] > 0)) continue;
      if (!depth) {
        data[i] = WALL_CLASS_FLAT;
        continue;
      }
      let d = depth[i] || 1;
      if (d > maxBand) d = maxBand;
      else if (d < 1) d = 1;
      data[i] = d;
    }
    // Верхняя клетка колонки (над ней пусто) — свой светлый голубой тон
    // чуть темнее бокового края. Клетка под ней остаётся своего тёмного
    // тона глубины. В запасном плоском режиме без карты глубин верх
    // остаётся того же плоского тона.
    if (depth) {
      for (let r = 0; r < rows; r++) {
        const base = r * cols;
        for (let c = 0; c < cols; c++) {
          const i = base + c;
          if (!(occ[i] > 0)) continue;
          const upOcc = r > 0 && occ[i - cols] > 0;
          if (upOcc) continue;
          data[i] = WALL_CLASS_TOP_ROW;
        }
      }
    }
    buildWallCurves(occ, cols, rows);
    cache.data = data;
    cache.version = level.blocksVersion;
    cache.cols = cols;
    cache.rows = rows;
    wallClassMapNow = data;
    return data;
  }

  // Тон стены под призраком разрушенного юнита: берётся у клетки под
  // юнитом — его собственные клетки из карты стены уже исчезли.
  function wallUnitStyle(unit) {
    const styles = wallClassStyles();
    let cls = 0;
    const map = wallClassMapNow;
    if (map) {
      const cell = world.cell;
      const cols = Jumper.utils.colsCount();
      const rows = world.blockRows ?? world.fieldRows;
      const topY = world.blockTopY ?? world.groundTopY;
      const col = Math.round(unit.x / cell);
      const row = Math.round((unit.y - topY) / cell) + unit.size;
      if (col >= 0 && col < cols && row >= 0 && row < rows) {
        cls = map[row * cols + col] || 0;
      }
    }
    return styles[cls] || styles[1];
  }

  // Буферы сборки путей стены: состояние клеток, маска скруглённых углов и
  // сдвиги клеток от импульса удара.
  const wallBuildScratch = {
    state: null, stateSize: 0,
    bits: null, bitsSize: 0,
    shift: null, shiftSize: 0,
  };

  function wallStateBuffer(size) {
    const s = wallBuildScratch;
    if (!s.state || s.stateSize !== size) {
      s.state = new Int16Array(size);
      s.stateSize = size;
    }
    return s.state;
  }

  function wallBitsBuffer(size) {
    const s = wallBuildScratch;
    if (!s.bits || s.bitsSize !== size) {
      s.bits = new Uint8Array(size);
      s.bitsSize = size;
    }
    return s.bits;
  }

  function wallShiftBuffer(size) {
    const s = wallBuildScratch;
    if (!s.shift || s.shiftSize !== size) {
      s.shift = new Float32Array(size);
      s.shiftSize = size;
    }
    return s.shift;
  }

  // Заплатка в углу клетки: кусок между прямым углом и дугой скругления.
  // Её получает соседний тон — так стык между слоями цвета становится дугой
  // вместо прямого угла. corner: 0 — левый верхний, 1 — правый верхний,
  // 2 — правый нижний, 3 — левый нижний угол клетки.
  function addCornerPieceOn(g, corner, x, y, cell, r) {
    if (!(r > 0)) return;
    if (corner === 0) {
      g.moveTo(x, y);
      g.lineTo(x + r, y);
      g.arc(x + r, y + r, r, Math.PI * 1.5, Math.PI, true);
      g.lineTo(x, y);
    } else if (corner === 1) {
      const vx = x + cell;
      g.moveTo(vx, y);
      g.lineTo(vx, y + r);
      g.arc(vx - r, y + r, r, 0, Math.PI * 1.5, true);
      g.lineTo(vx, y);
    } else if (corner === 2) {
      const vx = x + cell;
      const vy = y + cell;
      g.moveTo(vx, vy);
      g.lineTo(vx - r, vy);
      g.arc(vx - r, vy - r, r, Math.PI * 0.5, 0, true);
      g.lineTo(vx, vy);
    } else {
      const vy = y + cell;
      g.moveTo(x, vy);
      g.lineTo(x, vy - r);
      g.arc(x + r, vy - r, r, Math.PI, Math.PI * 0.5, true);
      g.lineTo(x, vy);
    }
  }

  // Тон заплатки вогнутого угла силуэта: клетки, образующие угол, отдают
  // заплатке свой тон, если он у них общий; иначе берётся клетка, с которой
  // заплатка делит общую сторону.
  function wallFilletClass(a, b, edge, fallback) {
    if (a > 0 && b > 0 && a === b) return a;
    if (edge > 0) return edge;
    return fallback > 0 ? fallback : 0;
  }

  // === Рельеф. В каждой половине байта — тип стыка с соседней колонкой.
  // 1 и 2 — спуск и подъём на клетку, 3 и 4 — верх и низ отвесной грани.
  // 5 и 6 — крутой склон на две клетки. На стыке общие высота и касательная.
  let wallCurves = new Uint8Array(0);
  function buildWallCurves(occ, cols, rows) {
    const size = cols * rows;
    if (wallCurves.length !== size) wallCurves = new Uint8Array(size);
    else wallCurves.fill(0);
    for (let i = 0; i < size; i++) {
      if (!occ[i] || occ[i - cols]) continue;
      const c = i % cols;
      for (let dir = -1; dir <= 1; dir += 2) {
        if (dir < 0 ? !c : c === cols - 1) continue;
        const j = i + dir;
        let side = 0;
        if (!occ[j]) {
          if (occ[i + cols] && occ[j + cols]) side = 1;
          else if (occ[i + cols] && occ[i + 2 * cols] && occ[j + 2 * cols] &&
                   !occ[j - cols]) side = 5;
          else side = 3;
        } else if (occ[j - cols]) {
          if (!occ[j - 2 * cols]) side = 2;
          else if (!occ[j - 3 * cols] && !occ[i - 2 * cols] && !occ[i - 3 * cols]) side = 6;
          else side = 4;
        }
        if (!side) continue;
        const shift = dir < 0 ? 0 : 4;
        wallCurves[i] |= side << shift;
        // Повторяем склон на трёх внутренних границах, только пока обе
        // колонки непрерывны. Через пустоты и навесы цвет не переносится.
        if (side === 3 || side === 4) continue;
        const offset = dir + (side === 1 ? 1 : side === 2 ? -1 : side === 5 ? 2 : -2) * cols;
        for (let k = i + cols; k <= i + 3 * cols; k += cols) {
          // Оставляем ровную опору над пустотой и квадратными ящиками.
          if (!occ[k] || !occ[k + offset] ||
              !occ[k + cols] || !occ[k + offset + cols]) break;
          wallCurves[k] |= side << shift;
        }
      }
    }
  }

  // Высоты концов и управляющих точек в долях клетки. У обрыва касательная
  // вертикальна, на пологом участке две половины склона переходят друг в друга.
  const reliefEnd = [0, .5, -.5, .5, -.5, 1, -1];
  const reliefControl = [0, .13, -.13, -.12, .12, .26, -.26];
  function reliefEdge(g, x, y, cell, code, reverse, move) {
    const a = reverse ? code >> 4 : code & 15;
    const b = reverse ? code & 15 : code >> 4;
    const start = reverse ? x + cell : x;
    const end = reverse ? x : x + cell;
    const dx = (end - start) * .37;
    const first = y + reliefEnd[a] * cell;
    if (move) g.moveTo(start, first);
    else g.lineTo(start, first);
    if (!code) g.lineTo(end, y);
    else g.bezierCurveTo(
      start + (a === 3 || a === 4 ? 0 : dx), y + reliefControl[a] * cell,
      end - (b === 3 || b === 4 ? 0 : dx), y + reliefControl[b] * cell,
      end, y + reliefEnd[b] * cell
    );
  }

  function reliefBand(g, x, y, cell, top, bottom, height) {
    reliefEdge(g, x, y, cell, top, false, true);
    reliefEdge(g, x, y + height, cell, bottom, true, false);
    g.closePath();
  }

  // Собирает пути цветовых классов стены.
  // groups — пути по видимости и классу цвета, state — состояние клеток
  // (0 — пусто, -1 — занято, но в кадр не попало, >0 — класс цвета),
  // occ — карта занятости, yBase — базовый Y, shiftOf — сдвиг клетки.
  function buildWallClassPaths(groups, state, occ, cols, rows, cell, yBase, radius, seamR, col0, col1, shiftOf) {
    for (let r = 0; r < rows; r++) {
      const base = r * cols;
      for (let c = col0; c < col1; c++) {
        const i = base + c;
        const cls = state[i];
        if (cls <= 0) continue;
        const step = wallShadows.length ? wallVisibility[i] : 0;
        const paths = groups[step] || (groups[step] = []);
        const path = wallTonePath(paths, cls);
        const x = c * cell;
        const y = yBase + r * cell + (shiftOf ? shiftOf(c, r) : 0);

        // Соседи по сторонам и диагонали: по ним видно, где клетка входит
        // в угол другого тона.
        const up = r > 0 ? state[i - cols] : -1;
        const down = r < rows - 1 ? state[i + cols] : -1;
        const left = c > 0 ? state[i - 1] : -1;
        const right = c < cols - 1 ? state[i + 1] : -1;
        const upLeft = r > 0 && c > 0 ? state[i - cols - 1] : -1;
        const upRight = r > 0 && c < cols - 1 ? state[i - cols + 1] : -1;
        const downLeft = r < rows - 1 && c > 0 ? state[i + cols - 1] : -1;
        const downRight = r < rows - 1 && c < cols - 1 ? state[i + cols + 1] : -1;

        // Скругление стыков: угол клетки, у которого оба соседа по стороне
        // другого тона, срезается дугой, а этот тон заполняет срез — прямого
        // угла на стыке слоёв не остаётся. Диагональ того же тона — это
        // «перехват» двух полос, его не трогаем.
        // Закрытые карманы в карте глубин считаются толщей. В самом рисунке
        // пустой слот ящика должен остаться квадратным с обеих сторон.
        const crest = up <= 0 && r && occ[i - cols] ? 0 : wallCurves[i];
        const foot = down > 0 ? wallCurves[i + cols] : 0;
        // Сплошные полосы глубины не требуют отдельных контуров каждой клетки.
        if (!shiftOf && cls === 4 && !crest && !foot && left === cls &&
            right === cls && up === cls && down === cls) {
          let end = c + 1;
          while (end + 1 < col1) {
            const j = base + end;
            if (state[j + 1] !== cls || state[j - cols] !== cls || state[j + cols] !== cls ||
                wallCurves[j] || wallCurves[j + cols] ||
                (wallShadows.length && wallVisibility[j] !== step)) break;
            end++;
          }
          path.rect(x, y, (end - c) * cell, cell);
          c = end - 1;
          continue;
        }
        let bits = 0;
        if (!crest && !foot && up > 0 && left > 0 && up === left && up !== cls && upLeft !== cls) {
          bits |= 1;
          addCornerPieceOn(wallTonePath(paths, up), 0, x, y, cell, seamR);
        }
        if (!crest && !foot && up > 0 && right > 0 && up === right && up !== cls && upRight !== cls) {
          bits |= 2;
          addCornerPieceOn(wallTonePath(paths, up), 1, x, y, cell, seamR);
        }
        if (!crest && !foot && down > 0 && right > 0 && down === right && down !== cls && downRight !== cls) {
          bits |= 4;
          addCornerPieceOn(wallTonePath(paths, down), 2, x, y, cell, seamR);
        }
        if (!crest && !foot && down > 0 && left > 0 && down === left && down !== cls && downLeft !== cls) {
          bits |= 8;
          addCornerPieceOn(wallTonePath(paths, down), 3, x, y, cell, seamR);
        }

        const leftOcc = c <= 0 ? true : occ[i - 1] > 0;
        const rightOcc = c >= cols - 1 ? true : occ[i + 1] > 0;
        const upOcc = r <= 0 ? false : occ[i - cols] > 0;
        const downOcc = r >= rows - 1 ? false : occ[i + cols] > 0;
        const tl = (bits & 1) ? seamR : ((!upOcc && !leftOcc) ? radius : 0);
        const tr = (bits & 2) ? seamR : ((!upOcc && !rightOcc) ? radius : 0);
        const br = (bits & 4) ? seamR : ((!downOcc && !rightOcc) ? radius : 0);
        const bl = (bits & 8) ? seamR : ((!downOcc && !leftOcc) ? radius : 0);
        if (crest || foot) reliefBand(path, x, y, cell, crest, foot, cell);
        else addRadiiRectOn(path, x, y, cell, cell, tl, tr, br, bl);
        // Общая диагональная грань пересекает сразу несколько рядов стопки.
        const band = (c + r) % 17;
        if (band < 4 && (cls <= 3 || cls === WALL_CLASS_TOP_ROW)) {
          const shine = wallTonePath(paths, WALL_REFLECTION_SLOT);
          if (band === 0 || band === 3) {
            shine.moveTo(x + cell, y);
            if (band === 0) shine.lineTo(x + cell, y + cell);
            shine.lineTo(x, y + cell);
            if (band === 3) shine.lineTo(x, y);
            shine.closePath();
          } else shine.rect(x, y, cell, cell);
        }
        // Тонкая световая кромка собирается только по открытому контуру.
        if (!upOcc || !leftOcc || !rightOcc || !downOcc) {
          const rim = wallTonePath(paths, WALL_RIM_SLOT);
          const gloss = wallTonePath(paths, WALL_GLOSS_SLOT);
          const lower = wallTonePath(paths, WALL_LOWER_SLOT);
          const line = cell * .14;
          if (!upOcc) {
            if (crest) {
              reliefBand(rim, x, y, cell, crest, crest, line * 2);
              reliefBand(gloss, x, y, cell, crest, crest, line * .9);
            } else {
              rim.rect(x, y, cell, line * 2);
              gloss.rect(x, y, cell, line * .9);
            }
          }
          // На спуске в две клетки вертикальный край уже закрывает дуга.
          const above = upOcc ? wallCurves[i - cols] : 0;
          if (!leftOcc && (upOcc ? (above & 15) !== 5 : (crest & 15) === 3)) {
            rim.rect(x, y, line, cell);
          }
          if (!rightOcc && (upOcc ? (above >> 4) !== 5 : (crest >> 4) === 3)) {
            lower.rect(x + cell - line, y, line, cell);
          }
          if (!downOcc) lower.rect(x, y + cell - line, cell, line);
        }
        // Вогнутые углы силуэта: заплатка в пустой диагональной клетке. Тон
        // заплатки — у клеток, которые образуют этот угол: если они одного
        // тона, берётся он, иначе — тот, с которым заплатка делит общую
        // сторону (иначе у выреза появляется чужой клиныш).
        if (downOcc && rightOcc && c < cols - 1 && !(occ[i + cols + 1] > 0)) {
          const p = wallTonePath(paths, wallFilletClass(down, right, right, cls));
          if (p) addConcaveFilletOn(p, 2, x, y, cell, radius);
        }
        if (downOcc && leftOcc && c > 0 && !(occ[i + cols - 1] > 0)) {
          const p = wallTonePath(paths, wallFilletClass(down, left, down, cls));
          if (p) addConcaveFilletOn(p, 3, x, y, cell, radius);
        }
      }
    }
  }

  // Под тенью у каждой ступени видимости свой набор фактически занятых тонов.
  function wallTonePath(paths, cls) {
    if (!paths[cls]) paths[cls] = typeof Path2D === 'function' ? new Path2D() : wallPathSink();
    return paths[cls];
  }

  // Запасной сборщик пути для старых браузеров без Path2D: команды копятся
  // и повторяются в текущем контексте при заливке.
  function wallPathSink() {
    const cmds = [];
    return {
      moveTo: function (x, y) { cmds.push(['M', x, y]); },
      lineTo: function (x, y) { cmds.push(['L', x, y]); },
      bezierCurveTo: function (...args) { cmds.push(['C', ...args]); },
      arcTo: function (x, y, a, b, r) { cmds.push(['T', x, y, a, b, r]); },
      arc: function (cx, cy, r, a0, a1, ccw) {
        cmds.push(['A', cx, cy, r, a0, a1, !!ccw]);
      },
      rect: function (x, y, w, h) { cmds.push(['R', x, y, w, h]); },
      closePath: function () { cmds.push(['Z']); },
      replay: function (g) {
        for (let i = 0; i < cmds.length; i++) {
          const cmd = cmds[i];
          if (cmd[0] === 'M') g.moveTo(cmd[1], cmd[2]);
          else if (cmd[0] === 'L') g.lineTo(cmd[1], cmd[2]);
          else if (cmd[0] === 'C') g.bezierCurveTo(cmd[1], cmd[2], cmd[3], cmd[4], cmd[5], cmd[6]);
          else if (cmd[0] === 'T') g.arcTo(cmd[1], cmd[2], cmd[3], cmd[4], cmd[5]);
          else if (cmd[0] === 'A') g.arc(cmd[1], cmd[2], cmd[3], cmd[4], cmd[5], cmd[6]);
          else if (cmd[0] === 'R') g.rect(cmd[1], cmd[2], cmd[3], cmd[4]);
          else g.closePath();
        }
      },
    };
  }

  // Заливает стену путями цветовых классов: каждый тон — своей плоской
  // заливкой и своей прозрачностью. Последним рисуется голубой кант.
  function paintWallClassPaths(groups, styles) {
    for (let step = 0; step < groups.length; step++) {
      const paths = groups[step];
      if (!paths) continue;
      const alpha = shadowVisibility(step);
      if (!alpha) continue;
      for (let cls = 1; cls < paths.length; cls++) {
        const path = paths[cls];
        const style = styles[cls];
        if (!path || !style) continue;
        ctx.globalAlpha = style.alpha * alpha;
        ctx.fillStyle = style.color;
        if (typeof Path2D === 'function') ctx.fill(path);
        else {
          ctx.beginPath();
          path.replay(ctx);
          ctx.fill();
        }
      }
    }
    ctx.globalAlpha = 1;
  }

  // Полоса колонок, которую рисует стена: видимая часть с запасом, чтобы
  // кэш путей не пересобирался на каждом шаге камеры.
  function wallVisibleWindow(cell, cols) {
    const viewL = world.cameraX - cell;
    const viewR = world.cameraX + world.canvasW + cell;
    const margin = WALL_PATH_MARGIN_COLS * cell;
    return {
      c0: Math.max(0, Math.floor((viewL - margin) / cell)),
      c1: Math.min(cols, Math.ceil((viewR + margin) / cell)),
    };
  }

  // Кэш путей цветовых классов статичной стены (в локальных координатах
  // стены: верх на y = 0). Пересобирается при изменении стены или выезде
  // камеры за полосу колонок.
  const wallClassPathCache = {
    paths: null, version: -1, cols: 0, rows: 0, cell: 0, radius: 0,
    col0: 0, col1: 0, nextAppearAt: Infinity,
  };

  function wallClassPathsFor(now, cell, cols, rows, topY, radius, classMap, occ, win) {
    const cache = wallClassPathCache;
    if (cache.paths && cache.shadowKey === shadowKey
      && cache.version === level.blocksVersion
      && cache.cols === cols && cache.rows === rows
      && cache.cell === cell && cache.radius === radius
      && win.c0 >= cache.col0 && win.c1 <= cache.col1
      && now < cache.nextAppearAt) {
      return cache.paths;
    }
    const paths = [];
    const state = wallStateBuffer(cols * rows);
    state.fill(-1);
    let nextAppearAt = Infinity;
    for (const b of level.blocks) {
      const c = Math.round(b.x / cell);
      const r = Math.round((b.y - topY) / cell);
      if (c < win.c0 || c >= win.c1 || r < 0 || r >= rows) continue;
      const appearAt = b.unit
        ? (b.unit.appearAt || 0)
        : (b.appearAt || 0);
      if (appearAt > now) {
        if (appearAt < nextAppearAt) nextAppearAt = appearAt;
        continue;
      }
      const i = r * cols + c;
      const cls = classMap[i];
      if (cls > 0) state[i] = cls;
      if (wallShadows.length) wallVisibility[i] = shadowBands(b.x + cell / 2, b.y + cell / 2);
    }
    const seamR = Math.min(cell * WALL_SEAM_RADIUS_RATIO, cell * 0.45);
    buildWallClassPaths(
      paths, state, occ, cols, rows, cell, 0, radius, seamR,
      win.c0, win.c1, null
    );
    cache.shadowKey = shadowKey;
    cache.paths = paths;
    cache.version = level.blocksVersion;
    cache.cols = cols;
    cache.rows = rows;
    cache.cell = cell;
    cache.radius = radius;
    cache.col0 = win.c0;
    cache.col1 = win.c1;
    cache.nextAppearAt = nextAppearAt;
    return paths;
  }

  // Пути цветовых классов для кадра с импульсом удара: клетки сдвинуты,
  // поэтому пути собираются заново в мировых координатах.
  function wallClassPathsDynamic(cell, cols, rows, topY, cam, radius, classMap, occ) {
    const paths = [];
    const state = wallStateBuffer(cols * rows);
    const shifts = wallShiftBuffer(cols * rows);
    state.fill(-1);
    for (let i = 0; i < wallCellCols.length; i++) {
      const c = wallCellCols[i];
      const r = wallCellRows[i];
      const idx = r * cols + c;
      const cls = classMap[idx];
      if (cls > 0) state[idx] = cls;
      shifts[idx] = wallCellShifts[i];
    }
    const seamR = Math.min(cell * WALL_SEAM_RADIUS_RATIO, cell * 0.45);
    const shiftOf = function (c, r) {
      return shifts[r * cols + c];
    };
    buildWallClassPaths(
      paths, state, occ, cols, rows, cell, topY + cam, radius, seamR,
      0, cols, shiftOf
    );
    return paths;
  }

  // Добавляет клетку стены в текущий путь. Скругляются все углы, которые
  // выходят на пустоту: выпуклые — дугой самой клетки, вогнутые — заплаткой
  // в пустой диагональной клетке у вершины. Соседние клетки сливаются в
  // единый силуэт без внутренних швов. Бока карты краем не считаются —
  // стена за ними мысленно продолжается.
  function addWallCellToPathOn(g, c, r, shift, cell, cols, rows, topY, cam, radius, occ) {
    const x = c * cell;
    const y = topY + r * cell + cam + shift;
    const base = r * cols;
    const leftOcc = c <= 0 ? true : occ[base + c - 1] > 0;
    const rightOcc = c >= cols - 1 ? true : occ[base + c + 1] > 0;
    const upOcc = r <= 0 ? false : occ[base - cols + c] > 0;
    const downOcc = r >= rows - 1 ? false : occ[base + cols + c] > 0;
    const crest = !upOcc && wallCurves[base + c];
    if (crest) reliefBand(g, x, y, cell, crest, 0, cell);
    else addRadiiRectOn(
      g, x, y, cell, cell,
      (!upOcc && !leftOcc) ? radius : 0,
      (!upOcc && !rightOcc) ? radius : 0,
      (!downOcc && !rightOcc) ? radius : 0,
      (!downOcc && !leftOcc) ? radius : 0
    );
    // Вогнутые углы: две соседние по стороне клетки заняты, а диагональная
    // между ними пуста. Индексы диагонали проверяются только внутри поля.
    if (downOcc && rightOcc && c < cols - 1 && !(occ[base + cols + c + 1] > 0)) {
      addConcaveFilletOn(g, 2, x, y, cell, radius);
    }
    if (downOcc && leftOcc && c > 0 && !(occ[base + cols + c - 1] > 0)) {
      addConcaveFilletOn(g, 3, x, y, cell, radius);
    }
  }

  function addWallCellToPath(c, r, shift, cell, cols, rows, topY, cam, radius, occ) {
    addWallCellToPathOn(ctx, c, r, shift, cell, cols, rows, topY, cam, radius, occ);
  }

  // Текущий сдвиг юнита от удара (импульс самого юнита плюс сдвиг, если
  // под удар попал юнит над ним). Нужен и отрисовке юнита, и силуэту
  // стены, чтобы клетки юнита двигались вместе с ним.
  function unitHitShiftNow(unit) {
    let own = 0;
    const hitAt = typeof unit.hitAnimAt === 'number' ? unit.hitAnimAt : -1;
    if (hitAt >= 0) {
      const age = ui.nowMs - hitAt;
      if (age >= 0 && age < UNIT_HIT_ANIM_MS) {
        own = unitHitShift(age / UNIT_HIT_ANIM_MS);
      }
    }
    const pushed = hitPushedUnits ? (hitPushedUnits.get(unit) || 0) : 0;
    return Math.max(own, pushed);
  }

  // Рисует один юнит: рамка, сетка клеток и число жизней поверх общего
  // бесшовного силуэта стены. У «призрака» (standalone) заливки в общем
  // силуэте уже нет — её рисуем здесь тем же плавным полем цвета.
  // На границе вертикальной тени объединяем соседние колонки одной видимости.
  function drawUnit(unit, cam, standalone) {
    if (!wallShadows.length) return paintUnit(unit, cam, standalone, 1);
    const cell = world.cell;
    const cy = unit.y + unit.height / 2;
    let start = 0;
    let alpha = visibilityAt(unit.x + cell / 2, cy);
    for (let i = 1; i <= unit.size; i++) {
      const next = i === unit.size ? -1 : visibilityAt(unit.x + (i + .5) * cell, cy);
      if (next === alpha) continue;
      if (alpha > 0) {
        if (!start && i === unit.size) return paintUnit(unit, cam, standalone, alpha);
        ctx.save();
        ctx.beginPath();
        ctx.rect(unit.x + start * cell, unit.y + cam - cell, (i - start) * cell, unit.height + 2 * cell);
        ctx.clip();
        paintUnit(unit, cam, standalone, alpha);
        ctx.restore();
      }
      start = i;
      alpha = next;
    }
  }

  function paintUnit(unit, cam, standalone, alpha) {
    // Юнита неизвестного размера нет в таблице юнитов — рисовать нечего.
    const tier = UNIT_BY_SIZE.get(unit.size);
    if (!tier) return;
    // Дети разрушенного юнита появляются после того, как отыграет импульс
    // родителя. Из старого utils.js поля нет — рисуем сразу.
    if (unit.appearAt && ui.nowMs < unit.appearAt) return;
    const cell = world.cell;
    const radius = unitCornerRadius(unit);

    // Импульс от удара: юнит сдвигается вниз целиком и возвращается, а
    // счётчик жизней держит прежнее значение и обновляется только после
    // возврата. Если импульса нет (в том числе старый utils.js из кэша),
    // счётчик показывает текущие жизни сразу.
    let shownLives = unit.lives;
    const hitAt = typeof unit.hitAnimAt === 'number' ? unit.hitAnimAt : -1;
    if (hitAt >= 0) {
      const age = ui.nowMs - hitAt;
      if (age >= 0 && age < UNIT_HIT_ANIM_MS) {
        if (typeof unit.shownLives === 'number') shownLives = unit.shownLives;
      } else if (age >= UNIT_HIT_ANIM_MS) {
        // Импульс закончился: юнит вернулся на место, обновляем счётчик.
        unit.shownLives = unit.lives;
        unit.hitAnimAt = -1;
        shownLives = unit.lives;
      } else {
        unit.shownLives = unit.lives;
        shownLives = unit.lives;
      }
    } else {
      unit.shownLives = unit.lives;
      shownLives = unit.lives;
    }

    // Сдвиг от удара: сам юнит опускается на два промежутка, а если под
    // ним ударили соседа сверху — на один (как блок под ним). Высота при
    // этом не меняется: юнит сдвигается целиком, без сжатия.
    const hitShift = unitHitShiftNow(unit);
    const height = unit.height;
    const y = unit.y + cam + hitShift;

    ctx.globalAlpha = alpha;
    // Контур плиты совпадает с границами юнита.
    ctx.save();
    ctx.beginPath();
    addBlockRect(unit.x, y, unit.width, height, radius);
    ctx.clip();
    if (standalone) {
      const style = wallUnitStyle(unit);
      ctx.globalAlpha = alpha * style.alpha;
      ctx.fillStyle = style.color;
      ctx.fillRect(unit.x, y, unit.width, height);
    }
    ctx.globalAlpha = alpha;

    // Рамка есть только у составных юнитов: одиночный блок выглядит
    // так же, как в основной игре. Толщина одна для всех размеров.
    if (unit.size > 1) {
      // Через цвет размера видны глубина стены и светлый край.
      ctx.globalAlpha = alpha * 0.46;
      ctx.fillStyle = tier.fill;
      ctx.fillRect(unit.x, y, unit.width, height);
      ctx.globalAlpha = alpha;
      const inset = UNIT_EDGE_WIDTH / 2;
      ctx.beginPath();
      addBlockRect(
        unit.x + inset,
        y + inset,
        unit.width - UNIT_EDGE_WIDTH,
        height - UNIT_EDGE_WIDTH,
        Math.max(0, radius - inset)
      );
      ctx.lineWidth = UNIT_EDGE_WIDTH;
      ctx.strokeStyle = tier.edge;
      ctx.stroke();
      const l = unit.x, w = unit.width;
      ctx.fillStyle = tier.grid;
      ctx.beginPath();
      ctx.moveTo(l,y+height*.48);
      ctx.lineTo(l+w*.53,y);
      ctx.lineTo(l+w*.8,y);
      ctx.lineTo(l,y+height*.66);
      ctx.fill();
      ctx.fillStyle = '#ffffffcf';
      ctx.fillRect(l+w*.16,y+.35,w*.32,1);
    }

    // Сетка клеток внутри юнита: видно, из чего он собран.
    if (unit.size > 1) {
      ctx.strokeStyle = tier.grid;
      ctx.lineWidth = UNIT_EDGE_WIDTH;
      ctx.beginPath();
      for (let k = 1; k < unit.size; k++) {
        ctx.moveTo(unit.x + k * cell, y);
        ctx.lineTo(unit.x + k * cell, y + height);
        ctx.moveTo(unit.x, y + k * cell);
        ctx.lineTo(unit.x + unit.width, y + k * cell);
      }
      ctx.stroke();
    }
    ctx.restore();

    // Вспышка после удара.
    if (unit.flashUntil > ui.nowMs) {
      ctx.beginPath();
      addBlockRect(unit.x, y, unit.width, height, radius);
      ctx.fillStyle = UNIT_FLASH_COLOR;
      ctx.fill();
    }

    // Вспышка жёлтым после взрыва: юнит пережил удар и подсвечивается.
    // Подсветка гаснет сама. Она поверх заливки, но под числом жизней —
    // цифра остаётся читаемой.
    if (unit.flashYellowUntil > ui.nowMs) {
      const t = (unit.flashYellowUntil - ui.nowMs) / FLASH_LIFE_MS;
      ctx.globalAlpha = alpha * FLASH_YELLOW_ALPHA * Math.max(0, Math.min(1, t));
      ctx.beginPath();
      addBlockRect(unit.x, y, unit.width, height, radius);
      ctx.fillStyle = FLASH_YELLOW_COLOR;
      ctx.fill();
      ctx.globalAlpha = alpha;
    }

    // Число жизней: у одиночного блока его нет. Пока идёт импульс от
    // удара, показываем прежнее значение — счётчик обновится после возврата.
    if (unit.size <= 1) { ctx.globalAlpha = 1; return; }
    const label = String(shownLives);
    const font = (size) => 'bold ' + size + 'px ' + UNIT_TEXT_FONT;
    let fontSize = Math.max(
      UNIT_TEXT_MIN_PX,
      Math.min(UNIT_TEXT_MAX_PX, Math.round(unit.width * UNIT_TEXT_RATIO))
    );
    // Выравнивание задаём ДО замера: замер чернил цифры зависит от него.
    // Иначе цифра измеряется по чужой привязке и уезжает в угол блока.
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.font = font(fontSize);
    // Двузначное число не должно вылезать за юнит: если текст шире
    // отведённой доли, шрифт уменьшается.
    const maxTextWidth = unit.width * UNIT_TEXT_MAX_WIDTH_RATIO;
    let metrics = ctx.measureText(label);
    if (metrics.width > maxTextWidth && metrics.width > 0) {
      fontSize = Math.max(
        UNIT_TEXT_MIN_PX,
        Math.floor(fontSize * maxTextWidth / metrics.width)
      );
      ctx.font = font(fontSize);
      metrics = ctx.measureText(label);
    }

    const cx = unit.x + unit.width / 2;
    const cy = y + height / 2;
    // Точное центрирование: цифра встаёт по центру блока, а не по
    // базовой линии шрифта. Замер берём у самой надписи — по её чернилам.
    const ascent = metrics.actualBoundingBoxAscent || fontSize * 0.72;
    const descent = metrics.actualBoundingBoxDescent || 0;
    const boxLeft = metrics.actualBoundingBoxLeft || 0;
    const boxRight = metrics.actualBoundingBoxRight || metrics.width;
    const tx = cx + (boxLeft - boxRight) / 2;
    const ty = cy + (ascent - descent) / 2;

    // Контур рисуется первым тёмным, поверх — белая цифра: стиль
    // одинаковый для всех размеров юнитов. Толщина контура фиксированная,
    // иначе у крупных блоков цифра обводилась бы жирнее.
    ctx.lineJoin = 'round';
    ctx.lineWidth = UNIT_TEXT_HALO_WIDTH;
    ctx.strokeStyle = UNIT_TEXT_HALO;
    ctx.strokeText(label, tx, ty);

    ctx.fillStyle = UNIT_TEXT_COLOR || "#fff";
    ctx.fillText(label, tx, ty);
    ctx.globalAlpha = 1;
  }

  // Рисует составные юниты стены.
  function drawUnits(cam) {
    const cell = Jumper.utils.cellSize();
    const viewL = world.cameraX - cell;
    const viewR = world.cameraX + world.canvasW + cell;
    for (const unit of level.units) {
      if (unit.x + unit.width < viewL || unit.x > viewR) continue;
      drawUnit(unit, cam, false);
    }
  }

  // «Призрак» юнита, разрушенного добивающим ударом: механика распада уже
  // сработала, а на экране старый юнит ещё проигрывает импульс со старым
  // счётчиком. После возврата призрак исчезает и появляются его дети.
  // Список создаёт utils.js; из старого кэша его может не быть.
  function drawUnitGhosts(cam) {
    const list = fx.unitGhosts;
    if (!list || list.length === 0) return;
    const cell = Jumper.utils.cellSize();
    const viewL = world.cameraX - cell;
    const viewR = world.cameraX + world.canvasW + cell;
    for (let i = list.length - 1; i >= 0; i--) {
      const ghost = list[i];
      const age = ui.nowMs - ghost.hitAnimAt;
      if (age < 0 || age >= UNIT_HIT_ANIM_MS) {
        list.splice(i, 1);
        continue;
      }
      if (ghost.x + ghost.width < viewL || ghost.x > viewR) continue;
      drawUnit(ghost, cam, true);
    }
  }

  // Кэш неподвижного пути силуэта стены (Path2D). Статичная стена — это
  // самый дорогой JS-кусок кадра (сборка сотен клеток с дугами каждый кадр),
  // поэтому путь строится один раз на полосу колонок с запасом и
  // пересобирается только при изменении стены/размера или выезде камеры за
  // полосу. Во время импульсов удара (клетки сдвигаются) путь собирается
  // динамически, как раньше.
  const WALL_PATH_MARGIN_COLS = 8;
  const wallPathCache = {
    path: null, version: -1, cols: 0, rows: 0, cell: 0, radius: 0,
    col0: 0, col1: 0, occ: null, nextAppearAt: Infinity,
  };

  function wallPathFor(now, cell, cols, rows, topY, radius, occ) {
    if (typeof Path2D !== 'function') return null;
    const viewL = world.cameraX - cell;
    const viewR = world.cameraX + world.canvasW + cell;
    const margin = WALL_PATH_MARGIN_COLS * cell;
    const c0 = Math.max(0, Math.floor((viewL - margin) / cell));
    const c1 = Math.min(cols, Math.ceil((viewR + margin) / cell));
    const cache = wallPathCache;
    if (cache.path
      && cache.version === level.blocksVersion
      && cache.cols === cols && cache.rows === rows
      && cache.cell === cell && cache.radius === radius
      && cache.occ === occ
      && c0 >= cache.col0 && c1 <= cache.col1
      && now < cache.nextAppearAt) {
      return cache.path;
    }
    const path = new Path2D();
    let nextAppearAt = Infinity;
    for (const b of level.blocks) {
      if (b.unit) {
        // Дети разрушенного юнита появляются после импульса родителя.
        if (b.unit.appearAt && now < b.unit.appearAt) {
          if (b.unit.appearAt < nextAppearAt) nextAppearAt = b.unit.appearAt;
          continue;
        }
      } else if (b.appearAt && now < b.appearAt) {
        if (b.appearAt < nextAppearAt) nextAppearAt = b.appearAt;
        continue;
      }
      const c = Math.round(b.x / cell);
      if (c < c0 || c >= c1) continue;
      const r = Math.round((b.y - topY) / cell);
      if (r < 0 || r >= rows) continue;
      // Путь — в локальных координатах стены: верх стены на y = 0, без
      // cam и без сдвигов удара; сдвиг cam накладывается при отрисовке.
      addWallCellToPathOn(path, c, r, 0, cell, cols, rows, 0, 0, radius, occ);
    }
    cache.path = path;
    cache.version = level.blocksVersion;
    cache.cols = cols;
    cache.rows = rows;
    cache.cell = cell;
    cache.radius = radius;
    cache.occ = occ;
    cache.col0 = c0;
    cache.col1 = c1;
    cache.nextAppearAt = nextAppearAt;
    return path;
  }

  // Переиспользуемый набор заражённых блоков: не создаём новый Set на кадр.
  const infectedSetScratch = new Set();

  // Рисует стену одним бесшовным силуэтом: все видимые клетки (обычные
  // блоки, юниты, прочные и заражённые) собираются в один путь со
  // скруглёнными внешними и вогнутыми углами, затем заливаются плавным
  // полем цвета по глубине. Поверх — цвет прочных и заражения, а одинокие
  // блоки обведены золотом.
  const wallShadows = [];
  let shadowKey = '';
  let wallVisibility = new Uint8Array(0);

  function blockVisibility(block) {
    if (!wallShadows.length) return 1;
    return visibilityAt(block.x + world.cell / 2, block.y + world.cell / 2);
  }

  // У каждого из трёх облаков пять зон. Код 0…124 помещается в байт.
  // Кэш путей зависит от зон, а силу тени учитываем только при заливке.
  function shadowBands(x, y) {
    let code = 0;
    for (const shape of wallShadows) {
      const visibility = Jumper.enemies.darkener.blockAlpha(shape, x, y);
      code = code * 5 + (1 - visibility) * 4;
    }
    return code;
  }

  function shadowVisibility(code) {
    let opacity = 0;
    for (let i = wallShadows.length - 1; i >= 0 && code; i--) {
      opacity = Math.max(opacity, (code % 5) * .25 * wallShadows[i].strength);
      code = Math.floor(code / 5);
    }
    return 1 - opacity;
  }

  function visibilityAt(x, y) {
    return shadowVisibility(shadowBands(x, y));
  }

  // Противники и эффекты состоят из нескольких слоёв. Во время перехода возвращаем
  // под ними часть фона одним проходом, без повторной отрисовки объектов.
  let shadowBuffer = null;
  const fadingShadows = [];
  function saveShadowBackground(cam, camX, scale) {
    fadingShadows.length = 0;
    let left = world.canvasW, right = 0, top = world.canvasH, bottom = 0;
    for (const s of wallShadows) {
      if (s.strength >= 1 || s.topY + cam >= world.canvasH || s.bottomY + cam <= 0) continue;
      for (const run of s.runs) {
        if (run.right <= camX || run.left >= camX + world.canvasW) continue;
        left = Math.min(left, run.left - camX);
        right = Math.max(right, run.right - camX);
        top = Math.min(top, s.topY + cam);
        bottom = Math.max(bottom, s.bottomY + cam);
        if (fadingShadows[fadingShadows.length - 1] !== s) fadingShadows.push(s);
      }
    }
    if (!fadingShadows.length) return;
    const x = Math.max(0, Math.floor(left * scale));
    const y = Math.max(0, Math.floor(top * scale));
    const w = Math.min(ctx.canvas.width, Math.ceil(right * scale)) - x;
    const h = Math.min(ctx.canvas.height, Math.ceil(bottom * scale)) - y;
    if (w <= 0 || h <= 0) { fadingShadows.length = 0; return; }
    if (!shadowBuffer) shadowBuffer = document.createElement('canvas');
    if (shadowBuffer.width < w) shadowBuffer.width = Math.ceil(w / 128) * 128;
    if (shadowBuffer.height < h) shadowBuffer.height = Math.ceil(h / 128) * 128;
    const g = shadowBuffer.getContext('2d');
    g.globalCompositeOperation = 'copy';
    g.drawImage(ctx.canvas, x, y, w, h, 0, 0, w, h);
    fadingShadows.sort((a, b) => b.strength - a.strength);
    return { x, y, w, h };
  }

  function blendShadowBackground(region, cam) {
    if (!region) return;
    const { x, y, w, h } = region;
    ctx.save();
    for (const s of fadingShadows) {
      ctx.beginPath();
      for (const run of s.runs) {
        ctx.rect(run.left, s.topY + cam, run.right - run.left, s.bottomY - s.topY);
      }
      ctx.save();
      ctx.clip();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = s.strength;
      ctx.drawImage(shadowBuffer, 0, 0, w, h, x, y, w, h);
      ctx.restore();
      // В пересечениях уже применена самая сильная тень.
      ctx.rect(world.cameraX - 2, -2, world.canvasW + 4, world.canvasH + 4);
      ctx.clip('evenodd');
    }
    ctx.restore();
  }

  function drawBlocks(cam) {
    const infected = fx.infection ? fx.infection.infected : [];
    const infectedSet = infectedSetScratch;
    infectedSet.clear();
    if (infected.length > 0) {
      for (const e of infected) infectedSet.add(e.block);
    }

    // Карта может быть втрое шире экрана: блоки за кадром не рисуем.
    const cell = Jumper.utils.cellSize();
    const viewL = world.cameraX - cell;
    const viewR = world.cameraX + world.canvasW + cell;
    const cols = Jumper.utils.colsCount();
    const rows = world.blockRows ?? world.fieldRows;
    const topY = world.blockTopY ?? world.groundTopY;
    const radius = stripCornerRadius();
    const now = ui.nowMs;

    // Карта глубин: по ней цвет и прозрачность поля. Из старого кэша
    // utils.js её может не быть — тогда стена однотонная и непрозрачная.
    const depth = typeof Jumper.utils.wallDepth === 'function'
      ? Jumper.utils.wallDepth()
      : null;
    // Карта одиноких блоков: вокруг них пусто, за них дают награду.
    const lonely = Jumper.utils.lonelyMap();

    // Карта классов цвета стены (полоса глубины, верх слит с клеткой под
    // ним) и карта занятости клеток: по ней скругляются углы силуэта.
    const classMap = wallClassMap(depth, cols, rows, cell, topY);
    const styles = wallClassStyles();
    if (wallShadows.length && wallVisibility.length < rows * cols) {
      wallVisibility = new Uint8Array(rows * cols);
    }
    const occ = wallOccupancy(depth, cols, rows, cell, topY);

    // Полоса колонок, которую рисует стена: видимая часть с запасом.
    const win = wallVisibleWindow(cell, cols);

    // Статичный силуэт берётся из кэша пути; во время импульсов удара
    // клетки сдвигаются, поэтому путь собирается заново.
    const cachedPath = hitAnimActive
      ? null
      : wallPathFor(now, cell, cols, rows, topY, radius, occ);

    for (let i = 0; i < durableGroups.length; i++) durableGroups[i].length = 0;
    lonelyBlocks.length = 0;
    wallCellCols.length = 0;
    wallCellRows.length = 0;
    wallCellShifts.length = 0;

    // Видимые клетки силуэта со сдвигом от импульса удара (только когда
    // кэш пути не используется). Прочные и одинокие блоки собираются в
    // списки для своих слоёв в любом случае.
    for (const b of level.blocks) {
      if (b.x + b.width < viewL || b.x > viewR) continue;
      if (b.unit) {
        // Дети разрушенного юнита появляются после импульса родителя.
        if (b.unit.appearAt && now < b.unit.appearAt) continue;
      } else if (b.appearAt && now < b.appearAt) {
        continue;
      }
      const c = Math.round(b.x / cell);
      const r = Math.round((b.y - topY) / cell);
      if (c < 0 || c >= cols || r < 0 || r >= rows) continue;
      if (!cachedPath) {
        // Сдвиг от импульса: юнит опускается целиком, обычный блок под
        // ударенным юнитом — на один промежуток.
        const shift = b.unit
          ? unitHitShiftNow(b.unit)
          : blockPushShift(b, cell, topY, cols);
        wallCellCols.push(c);
        wallCellRows.push(r);
        wallCellShifts.push(shift);
      }

      if (wallShadows.length && !cachedPath) {
        wallVisibility[r * cols + c] = shadowBands(b.x + cell / 2, b.y + cell / 2);
      }

      if (!b.unit && !(infectedSet.size > 0 && infectedSet.has(b))) {
        const hp = b.hp === undefined ? 1 : b.hp;
        if (hp > 1) {
          // Группа по текущей прочности: цвет блока показывает прочность.
          durableGroups[Math.min(durableGroups.length - 1, hp - 2)].push(b);
        } else if (lonely[r * cols + c] === 1) {
          lonelyBlocks.push(b);
        }
      }
    }

    // Особые блоки под тенью рисуем отдельно с той же видимостью, что у стены.
    function addVisibleCell(b, stroke) {
      const alpha = blockVisibility(b);
      if (!alpha) return;
      if (alpha < 1) {
        if (stroke) ctx.stroke();
        else ctx.fill();
        ctx.beginPath();
        ctx.globalAlpha *= alpha;
      }
      addBlockCellPath(b, cam, cell, cols, rows, topY, radius, occ);
      if (alpha < 1) {
        if (stroke) ctx.stroke();
        else ctx.fill();
        ctx.globalAlpha = 1;
        ctx.beginPath();
      }
    }

    // Золотая кайма одиноких блоков: обводка по контуру группы, её
    // наружная половина остаётся видна снаружи силуэта, а внутреннюю
    // потом закрывает сама стена. Группа — цельный кусок стены.
    if (lonelyBlocks.length > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.lineWidth = LONELY_EDGE_WIDTH * 2;
      ctx.strokeStyle = COLOR_LONELY_EDGE;
      for (const b of lonelyBlocks) addVisibleCell(b, true);
      ctx.stroke();
      ctx.restore();
    }

    // Стена заливается тонами по классам цвета: каждый слой — своей
    // плоской заливкой под клипом по силуэту, стыки между слоями
    // скруглены дугой, а открытые грани подсвечены.
    if (cachedPath) {
      const paths = wallClassPathsFor(
        now, cell, cols, rows, topY, radius, classMap, occ, win
      );
      ctx.save();
      // Путь кэша локальный (верх стены на y = 0), поэтому сдвигаем его к
      // верху стены с учётом камеры и рисуем тона в тех же координатах.
      ctx.translate(0, topY + cam);
      ctx.clip(cachedPath);
      paintWallClassPaths(paths, styles);
      ctx.restore();
    } else if (wallCellCols.length > 0) {
      const paths = wallClassPathsDynamic(
        cell, cols, rows, topY, cam, radius, classMap, occ
      );
      ctx.beginPath();
      for (let i = 0; i < wallCellCols.length; i++) {
        addWallCellToPath(
          wallCellCols[i], wallCellRows[i], wallCellShifts[i],
          cell, cols, rows, topY, cam, radius, occ
        );
      }
      ctx.save();
      ctx.clip();
      paintWallClassPaths(paths, styles);
      ctx.restore();
    }

    // Прочные блоки: поверх силуэта своим цветом по текущей прочности.
    for (let i = 0; i < durableGroups.length; i++) {
      const list = durableGroups[i];
      if (list.length === 0) continue;
      ctx.beginPath();
      ctx.fillStyle = durableColor(i + 2);
      for (const b of list) addVisibleCell(b, false);
      ctx.fill();
    }

    // Заражённые блоки: поверх силуэта своим цветом.
    if (infected.length > 0) {
      ctx.beginPath();
      ctx.fillStyle = COLOR_INFECTED;
      let count = 0;
      for (const e of infected) {
        const b = e.block;
        if (!b || b.unit) continue;
        if (b.appearAt && now < b.appearAt) continue;
        if (b.x + b.width < viewL || b.x > viewR) continue;
        addVisibleCell(b, false);
        count += 1;
      }
      if (count > 0) ctx.fill();
    }

    // Вспышка жёлтым — поверх всех блоков: блоки, что остались вокруг
    // разрушенных, и те, что выдержали удар, коротко светятся и гаснут.
    drawYellowFlash(cam);
  }

  // Координаты клеток силуэта на кадр: переиспользуются между кадрами.
  const wallCellCols = [];
  const wallCellRows = [];
  const wallCellShifts = [];

  // Добавляет клетку обычного блока в текущий путь силуэта с учётом
  // импульса удара (блок под ударенным юнитом сдвигается вниз).
  function addBlockCellPath(b, cam, cell, cols, rows, topY, radius, occ) {
    addWallCellToPath(
      Math.round(b.x / cell),
      Math.round((b.y - topY) / cell),
      blockPushShift(b, cell, topY, cols),
      cell, cols, rows, topY, cam, radius, occ
    );
  }

  // Число ступеней прозрачности вспышки: остаток жизни делится на четыре
  // шага, иначе у каждого блока своя прозрачность и лишние переключения
  // globalAlpha каждый кадр.
  const FLASH_STEPS = 4;
  const flashBuckets = [[], [], [], []];

  // Рисует жёлтую вспышку на обычных блоках. Клетки составных юнитов
  // пропускаются: их подсвечивает сам юнит (см. drawUnit).
  function drawYellowFlash(cam) {
    const now = ui.nowMs;
    for (let i = 0; i < FLASH_STEPS; i++) flashBuckets[i].length = 0;

    const cell = Jumper.utils.cellSize();
    const viewL = world.cameraX - cell;
    const viewR = world.cameraX + world.canvasW + cell;
    const radius = stripCornerRadius();
    const cols = Jumper.utils.colsCount();
    const rows = world.blockRows ?? world.fieldRows;
    const topY = world.blockTopY ?? world.groundTopY;
    const depth = typeof Jumper.utils.wallDepth === 'function'
      ? Jumper.utils.wallDepth()
      : null;
    const occ = wallOccupancy(depth, cols, rows, cell, topY);

    for (const b of level.blocks) {
      if (b.unit) continue;
      if (b.appearAt && now < b.appearAt) continue;
      if (!(b.flashYellowUntil > now)) continue;
      if (b.x + b.width < viewL || b.x > viewR) continue;
      const t = (b.flashYellowUntil - now) / FLASH_LIFE_MS;
      const step = Math.min(FLASH_STEPS - 1, Math.max(0, Math.floor(t * FLASH_STEPS)));
      const alpha = blockVisibility(b);
      if (!alpha) continue;
      flashBuckets[Math.ceil((step + 1) * alpha) - 1].push(b);
    }

    ctx.fillStyle = FLASH_YELLOW_COLOR;
    for (let i = 0; i < FLASH_STEPS; i++) {
      const list = flashBuckets[i];
      if (list.length === 0) continue;
      ctx.globalAlpha = FLASH_YELLOW_ALPHA * (i + 1) / FLASH_STEPS;
      ctx.beginPath();
      for (const b of list) {
        addBlockCellPath(b, cam, cell, cols, rows, topY, radius, occ);
      }
      ctx.fill();
    }
    ctx.globalAlpha = 1;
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

  // === Ящики: символ виден и во время предупреждения о смене типа.
  function drawBoxTile(g,id,x,y,w,alpha) {
    if (Jumper.tiles && Jumper.tiles.catalog[id]) {
      g.drawImage(Jumper.tiles.sprite(id),x,y,w,w);
    } else {
      g.fillStyle = Jumper.boxes.types[id]?.color || BOX_COLOR_ACCENT;
      g.fillRect(x,y,w,w);
    }
    if (alpha < 1) {
      g.fillStyle = 'rgba(10,12,32,' + (1-alpha) + ')';
      g.fillRect(x,y,w,w);
    }
  }

  // Один переиспользуемый буфер для мигания и полоски фитиля.
  let boxBuffer;
  function drawBoxes(cam, camX, scale) {
    const cols = Jumper.config.BOX_CELLS;
    const w = cols * world.cell;
    for (const box of level.boxes) {
      if (box.x + w < camX || box.x > camX + world.canvasW ||
          box.y + cam + w < 0 || box.y + cam > world.canvasH) continue;
      const armed = fx.bomb && fx.bomb.box === box;
      const left = Jumper.boxes.timeToChange(box);
      let image = Jumper.tiles.sprite(box.type);
      if (armed || (left !== null && left <= BOX_COLOR_WARN_MS)) {
        if (!boxBuffer) {
          boxBuffer = document.createElement('canvas');
          boxBuffer.width = boxBuffer.height = image.width;
        }
        const g = boxBuffer.getContext('2d');
        if (armed) {
          Jumper.boxes.bomb.drawBomb(cam, g);
        } else {
          const phase = ((box.blinkPhase || 0) + (box.blinkOffset || 0)) % 1;
          drawBoxTile(g, box.type, 0, 0, boxBuffer.width, phase < .5 ? BOX_BLINK_FACTOR : BOX_DIM_FACTOR);
        }
        image = boxBuffer;
      }
      drawShadedSprite(box, image, w, w, cols, cam, camX, scale);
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

  // Рисует области взрыва: по ним видно, какой радиус был у взрыва.
  // Взрыв идёт волнами: сначала появляется самый большой круг, потом
  // средний, в конце — маленький. Чем круг больше, тем он ярче и тем дольше
  // держится. Каждый круг — кольцо: яркий край и тусклая середина.
  function drawBlasts(cam) {
    const list = fx.blasts;
    if (!list || list.length === 0) return;

    for (const b of list) {
      // Общее время взрыва: 0 — только появился, 1 — всё исчезло.
      const total = (ui.nowMs - b.born) / b.life;
      if (total >= 1) continue;

      const count = Math.max(1, Math.trunc(BLAST_CIRCLE_COUNT) || 1);
      for (let i = 0; i < count; i++) {
        // Своё время у каждой волны: когда появляется и сколько живёт.
        const start = BLAST_CIRCLE_START[i] || 0;
        const life = BLAST_CIRCLE_LIFE[i] || 0.3;
        const local = (total - start) / life;
        // Волна ещё не началась или уже закончилась — её не рисуем.
        if (local < 0 || local >= 1) continue;

        // Радиус круга: от своего размера к меньшему. Чем круг меньше,
        // тем сильнее он сжимается.
        const share = count === 1
          ? 1
          : 1 - (1 - BLAST_CIRCLE_INNER_RATIO) * (i / (count - 1));
        const keep = BLAST_CIRCLE_KEEP[i];
        const end = keep === undefined ? 0.5 : keep;
        const radius = b.rx * share * (1 - (1 - end) * local);

        // Круг появляется быстро и гаснет к концу своей жизни. Яркость
        // волны — по размеру круга: чем круг больше, тем он ярче.
        const fadeIn = Math.min(1, local / BLAST_FADE_IN_SHARE);
        const density = BLAST_CIRCLE_ALPHA[i];
        const wave = fadeIn * (1 - local) * (density === undefined ? 1 : density);
        if (wave <= 0.002) continue;

        // Цвет волны — **из палитры хвоста**: большое кольцо белое,
        // среднее розовое (цвет у шарика), маленькое фиолетовое.
        // Раньше все круги были белыми.
        ctx.fillStyle = BLAST_COLORS[i] || COLOR_BLAST;

        const x = b.x;
        const y = b.y + cam;

        // Самое большое кольцо — вдвое прозрачнее: и середина, и край.
        // Оно и так держится толщиной, яркость ему не нужна.
        const big = i === 0;

        // Середина круга: тусклая заливка — центр мягкий, не «дыра».
        ctx.globalAlpha = (big ? BLAST_BIG_FILL_ALPHA : BLAST_FILL_ALPHA) * wave;
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fill();

        // Яркий край: кольцо по краю круга (заливкой, без обводки).
        // Толщина — в пикселях, а не доля радиуса: за время жизни кольца
        // она постоянна, меняется только радиус. У каждого круга своя
        // толщина: большое кольцо тоньше, среднее и маленькое — толще.
        let inner;
        if (BLAST_RING_WIDTH_PX) {
          const width = Array.isArray(BLAST_RING_WIDTH_PX)
            ? BLAST_RING_WIDTH_PX[i]
            : BLAST_RING_WIDTH_PX;
          inner = Math.max(0, radius - (width || 0));
        } else {
          // Старый кэш config.js: толщина была долей радиуса.
          const ringShare = Array.isArray(BLAST_RING_SHARE)
            ? BLAST_RING_SHARE[i]
            : BLAST_RING_SHARE;
          inner = Math.max(0, radius * (1 - (ringShare || 0.16)));
        }
        ctx.globalAlpha = (big ? BLAST_BIG_RING_ALPHA : BLAST_RING_ALPHA) * wave;
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.moveTo(x + inner, y);
        ctx.arc(x, y, inner, 0, Math.PI * 2, true);
        ctx.fill('evenodd');
      }
    }
    ctx.globalAlpha = 1;
  }

  // Рисует всплывающие надписи за одинокие блоки: «ЧИСТО! +30».
  // Надпись поднимается вверх и гаснет.
  function drawLabels(cam) {
    if (fx.labels.length === 0) return;

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold ' + LABEL_FONT_SIZE + 'px Arial, sans-serif';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3;
    ctx.strokeStyle = COLOR_SCORE_LABEL_SHADOW;
    for (const label of fx.labels) {
      const t = Math.max(0, Math.min(1, (ui.nowMs - label.born) / label.life));
      ctx.globalAlpha = 1 - t;
      const y = label.y + cam - LABEL_RISE_PX * t;
      ctx.strokeText(label.text, label.x, y);
      ctx.fillStyle = COLOR_SCORE_LABEL;
      ctx.fillText(label.text, label.x, y);
    }
    ctx.globalAlpha = 1;
  }

  // Готовит ось хвоста: точки следа, нормали к ним и полуширину ленты.
  // Возвращает число точек оси.
  // Головная точка — текущий центр шарика: лента примыкает к шару
  // вплотную, без ровного обрыва.
  function buildTrailSpine() {
    const len = ui.trail.length;
    const head = ui.trailHead;
    const count = ui.trailCount;

    for (let i = 0; i < count; i++) {
      const p = ui.trail[(head + i) % len];
      trailX[i] = p.x;
      trailY[i] = p.y;
    }
    let n = count;

    const dx = ball.x - trailX[n - 1];
    const dy = ball.y - trailY[n - 1];
    if (dx * dx + dy * dy > 1) {
      trailX[n] = ball.x;
      trailY[n] = ball.y;
      n++;
    }

    // Нормали к пути. Касательная в точке — средняя по двум соседним
    // кускам пути, поэтому лента плавно поворачивает на поворотах.
    // Разворот пути (отскок от края карты) — излом: там берём направление
    // вперёд, а лента смыкается в точку (см. ширину ниже), иначе она
    // перекручивается.
    for (let i = 0; i < n; i++) {
      let fx = 0;
      let fy = 0;
      let fl = 0;
      let bx = 0;
      let by = 0;
      let bl = 0;
      if (i < n - 1) {
        fx = trailX[i + 1] - trailX[i];
        fy = trailY[i + 1] - trailY[i];
        fl = Math.sqrt(fx * fx + fy * fy);
      }
      if (i > 0) {
        bx = trailX[i] - trailX[i - 1];
        by = trailY[i] - trailY[i - 1];
        bl = Math.sqrt(bx * bx + by * by);
      }

      let tx = 0;
      let ty = 0;
      let cusp = false;
      if (fl > 0.01 && bl > 0.01) {
        const dot = (fx * bx + fy * by) / (fl * bl);
        if (dot < -0.5) {
          // Разворот пути: излом.
          cusp = true;
          tx = fx / fl;
          ty = fy / fl;
        } else {
          tx = fx / fl + bx / bl;
          ty = fy / fl + by / bl;
          const l = Math.sqrt(tx * tx + ty * ty);
          if (l > 0.01) {
            tx /= l;
            ty /= l;
          } else {
            tx = fx / fl;
            ty = fy / fl;
          }
        }
      } else if (fl > 0.01) {
        tx = fx / fl;
        ty = fy / fl;
      } else if (bl > 0.01) {
        tx = bx / bl;
        ty = by / bl;
      }

      trailNX[i] = -ty;
      trailNY[i] = tx;
      trailCusp[i] = cusp;
    }

    // Расстояние от шара назад по следу: головная точка (шар) — ноль,
    // дальше — длина пройденного пути.
    let acc = 0;
    trailDist[n - 1] = 0;
    for (let i = n - 2; i >= 0; i--) {
      const sx = trailX[i + 1] - trailX[i];
      const sy = trailY[i + 1] - trailY[i];
      acc += Math.sqrt(sx * sx + sy * sy);
      trailDist[i] = acc;
    }

    // Полуширина ленты: у шарика — доля радиуса, к хвосту сужается.
    const maxHalf = ball.radius * TRAIL_WIDTH_RATIO;
    for (let i = 0; i < n; i++) {
      const u = n > 1 ? i / (n - 1) : 1;
      trailW[i] = maxHalf * Math.pow(u, TRAIL_TAPER_POWER);
    }
    // На изломе лента смыкается в точку: так она не перекручивается.
    for (let i = 0; i < n; i++) {
      if (!trailCusp[i]) continue;
      trailW[i] = 0;
      const near = maxHalf * 0.55;
      if (i > 0 && trailW[i - 1] > near) trailW[i - 1] = near;
      if (i + 1 < n && trailW[i + 1] > near) trailW[i + 1] = near;
    }

    return n;
  }

  // Рисует хвост шарика: лента, которая плавно сужается от шарика к
  // концу следа. Каждый из восьми отрезков — залитый полигон (лента
  // строится по точкам следа и нормалям к ним), а не штрих: силуэт
  // получается ровным, без «ступенек» на стыках.
  // Затухание плавное: отрезок заливается кэшированным градиентом, и на
  // стыке отрезков цвет совпадает — полос не видно.
  // Хвост — три ленты по одному следу: самая широкая средняя (ореол)
  // лежит под шлейфом, а тонкое ядро втрое уже шлейфа — поверх.
  function drawTrail(cam) {
    if (ui.trailCount < 2) return;

    const n = buildTrailSpine();
    if (n < 2) return;

    // Перекраска: доля жёлтой палитры (0 — сине-фиолетовый хвост, 1 — жёлтый).
    // Обе палитры рисуются **одной формой**: базовая гаснет, жёлтая
    // проявляется, поэтому цвет меняется плавно, а без новых градиентов
    // на кадре.
    const mix = TRAIL_FALL_ENABLED ? trailFallMix : 0;
    const fallOn = mix > 0.001;
    const baseAlpha = fallOn ? 1 - mix : 1;

    // Шлейф — самая широкая часть хвоста: рисуется первой.
    drawTrailRibbon(cam, 0, n - 1, 1, TRAIL_GRADIENTS, baseAlpha);
    if (fallOn) {
      drawTrailRibbon(cam, 0, n - 1, 1, TRAIL_FALL_GRADIENTS, mix);
    }

    // Ореол — **средняя** полоса: шире тонкого ядра, но уже шлейфа, поэтому
    // рисуется **поверх** шлейфа — иначе он прятался бы под ним и не был
    // виден. Включается **позже по времени падения**: когда сила струи
    // перевалит порог, появляется сразу с половинной прозрачностью, за
    // TRAIL_HALO_DELAY_MS набирает текущую, и дальше **не гаснет вместе со
    // спрайтом**: сила запоминается и держится, пока жив след.
    const midAlpha = backBurn.img ? trailHalo : 0;
    if (TRAIL_MID_WIDTH_RATIO > 0 && midAlpha > 0.01) {
      drawTrailHalo(cam, n, midAlpha, mix);
    }
    // Ядро: тот же след, но втрое уже. Прозрачность у шарика гаснет раньше
    // (своя палитра), поэтому нить выходит из шара ближе.
    const coreScale = TRAIL_CORE_WIDTH_RATIO / TRAIL_WIDTH_RATIO;
    if (coreScale > 0.02 && coreScale < 0.98) {
      drawTrailRibbon(cam, 0, n - 1, coreScale, TRAIL_CORE_GRADIENTS, baseAlpha);
      if (fallOn) {
        drawTrailRibbon(cam, 0, n - 1, coreScale, TRAIL_FALL_CORE_GRADIENTS, mix);
      }
    }
  }

  // Полуширина ореола в точке следа. Профиль задан **физическими**
  // расстояниями от центра шара: p.d — длина дуги следа от шара до точки,
  // peakDist — расстояние до вершины (самой широкой точки), nearDist —
  // расстояние до нижней точки ореола (у шара), farDist — расстояние до
  // хвоста ореола.
  // Ореол — **вогнутый**: от вершины ширина падает по кривой (1 − t)^q,
  // где t — доля расстояния от вершины на своей стороне. Степень q < 1
  // (`TRAIL_MID_CONCAVE_POWER`): график лежит **выше хорды**, поэтому бока
  // ореола **вогнутые** — полоса держит ширину и схлопывается у самых
  // концов. При q > 1 бока выпуклые и ореол выходит «яйцом». Вершина —
  // гребень: сход боков в одной точке.
  // Ширина: **бока остаются узкими** (TRAIL_MID_FLANK_RATIO), а самый
  // широкий «горб» у вершины (TRAIL_MID_WIDTH_RATIO) — на треть шире прежнего
  // пика. Горб короткий: TRAIL_MID_HEAD_RADIUS — радиус (в радиусах шара),
  // где ореол ещё шире боков.
  function trailMidWidth(p, peakDist, nearDist, farDist) {
    const peak = ball.radius * TRAIL_MID_WIDTH_RATIO;
    const flank = ball.radius * TRAIL_MID_FLANK_RATIO;
    const q = TRAIL_MID_CONCAVE_POWER;
    const dist = p.d;
    // Ниже нижней точки ореола нет: он начинается не у самого шара,
    // а ближе к вершине — так ореол читается компактной «лупой».
    if (dist < nearDist) return 0;
    // Сторона от вершины: ближняя к шару или дальняя.
    let t;
    if (dist <= peakDist) {
      const span = peakDist - nearDist;
      t = span > 0.01 ? (peakDist - dist) / span : 0;
    } else {
      const span = farDist - peakDist;
      t = span > 0.01 ? (dist - peakDist) / span : 0;
    }
    if (t >= 1 || t < 0) return 0;
    // Бока — вогнутый профиль, как раньше, но по узкой ширине.
    const base = flank * Math.pow(1 - t, q);
    // «Головка» — короткий горб у вершины: только тут полоса шире боков.
    const bump = ball.radius * TRAIL_MID_HEAD_RADIUS;
    if (bump <= 0 || peak <= flank) return base;
    const k = 1 - Math.abs(dist - peakDist) / bump;
    if (k <= 0) return base;
    return base + (peak - flank) * k * k;
  }

  // Ореол — широкая средняя полоса хвоста. Рисуется **одним** путём с
  // **одним** градиентом: и ширина, и яркость заданы расстоянием от шара,
  // поэтому широкая часть стоит у шара, а не уезжает по длинному следу.
  // Ось ореола — от шара до половины следа: хвост ореола не доходит до
  // конца следа. Градиент идёт от хвоста к шару, ступени палитры
  // (TRAIL_MID_PALETTE) расставлены по расстоянию: ярче всего — у вершины.
  // mix — доля жёлтой палитры: ореол перекрашивается тем же кросс-фейдом,
  // что и шлейф с ядром (базовая палитра гаснет, жёлтая проявляется).
  function drawTrailHalo(cam, n, alpha, mix) {
    // Хвост ореола — половина следа.
    const farMax = trailDist[0] * TRAIL_MID_LENGTH_RATIO;
    let far = 0;
    while (far < n - 1 && trailDist[far] > farMax) far++;
    const farDist = trailDist[far];
    // Вершина (самое широкое и самое яркое место) — фиксированное
    // расстояние от центра шара. След короче вершины — ореола нет.
    const peakDist = ball.radius * TRAIL_MID_PEAK_DIST;
    // Нижняя точка ореола — тоже у шара, но не в нём: ореол начинается
    // чуть выше, чтобы его низ стоял ближе к самой широкой точке.
    const nearDist = ball.radius * TRAIL_MID_NEAR_DIST;
    if (far >= n - 1 || peakDist >= farDist - 2) return;
    if (peakDist <= nearDist + 2) return;

    // Точки оси ореола — с дроблением: точек следа мало, а ширина меняется
    // быстро, и без дробления силуэт ореола выходит угловатым (ромб).
    const list = ribbonSegmentPoints(far, n - 1, far, n - 1 - far, 6);
    if (list.length < 2) return;

    // Градиент яркости — вдоль оси ореола, от хвоста к шару. Ступени
    // палитры расставлены по расстоянию от шара: вершина (самая яркая
    // ступень) — на расстоянии peakDist, хвост — прозрачный.
    const g = haloGradient(TRAIL_MID_PALETTE, far, farDist, peakDist, nearDist, n, cam);
    // Жёлтый градиент — та же ось, та же расстановка ступеней.
    const fallOn = mix > 0.001;
    const gFall = fallOn
      ? haloGradient(TRAIL_FALL_MID_PALETTE, far, farDist, peakDist, nearDist, n, cam)
      : null;

    ctx.save();
    ctx.beginPath();
    // Левая сторона — от хвоста к шару.
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      const w = trailCusp[p.idx] ? 0 : trailMidWidth(p, peakDist, nearDist, farDist);
      ctx.lineTo(p.x + w * p.nx, p.y + w * p.ny + cam);
    }
    // Правая сторона — обратно, до хвоста.
    for (let i = list.length - 1; i >= 0; i--) {
      const p = list[i];
      const w = trailCusp[p.idx] ? 0 : trailMidWidth(p, peakDist, nearDist, farDist);
      ctx.lineTo(p.x - w * p.nx, p.y - w * p.ny + cam);
    }
    ctx.closePath();
    // Две заливки одной формы: базовая палитра гаснет, жёлтая проявляется.
    // Путь после fill() не сбрасывается — поэтому вторая заливка идёт по той
    // же форме.
    ctx.fillStyle = g;
    ctx.globalAlpha = alpha * TRAIL_MID_ALPHA * (fallOn ? 1 - mix : 1);
    ctx.fill();
    if (fallOn) {
      ctx.fillStyle = gFall;
      ctx.globalAlpha = alpha * TRAIL_MID_ALPHA * mix;
      ctx.fill();
    }
    ctx.restore();
  }

  // Градиент яркости ореола: вдоль его оси, от хвоста к шару. Ступени
  // палитры расставлены по расстоянию от шара: вершина (самая яркая ступень)
  // — на расстоянии peakDist, хвост — прозрачный.
  function haloGradient(pal, far, farDist, peakDist, nearDist, n, cam) {
    const last = pal.length - 1;
    const g = ctx.createLinearGradient(
      trailX[far], trailY[far] + cam,
      trailX[n - 1], trailY[n - 1] + cam);
    const peakStep = last - 1 > 0 ? last - 1 : last;
    for (let i = 0; i <= peakStep; i++) {
      const d = farDist + (peakDist - farDist) * (i / peakStep);
      let pos = (farDist - d) / farDist;
      if (pos < 0) pos = 0;
      if (pos > 1) pos = 1;
      g.addColorStop(pos, pal[Math.min(i, last)]);
    }
    // У нижней точки ореол гаснет: последняя ступень палитры прозрачная.
    let posNear = (farDist - nearDist) / farDist;
    if (posNear < 0) posNear = 0;
    if (posNear > 1) posNear = 1;
    g.addColorStop(posNear, pal[last]);
    g.addColorStop(1, pal[last]);
    return g;
  }

  // Полуширина ленты в точке следа. Лента берёт общий конус (trailW) и
  // масштаб. На изломе пути лента смыкается в точку — иначе она
  // перекручивается.
  function ribbonWidth(p, widthScale) {
    if (trailCusp[p.idx]) return 0;
    return trailW[p.idx] * widthScale;
  }

  // Точки отрезка ленты. У обычной ленты это сами точки следа, а у ореола
  // отрезок делится на кусочки: точек следа мало, а ширина меняется
  // быстро, и без дробления силуэт ореола выходит угловатым (ромб).
  // uBase/uSpan — нормализация положения точки на оси ленты: 0 — начало
  // оси, 1 — конец. У ореола ось укороченная, поэтому своя.
  // steps — на сколько кусочков делить каждый отрезок следа: у ореола
  // шесть (ширина меняется быстро), у обычных лент — один.
  // d — расстояние от шара до точки вдоль следа (длина дуги): по нему
  // ореол строит профиль ширины в физических координатах.
  function ribbonSegmentPoints(from, to, uBase, uSpan, steps) {
    const n = steps > 1 ? steps : 1;
    const uAt = (i) => (uSpan > 0 ? (i - uBase) / uSpan : 1);
    const dAt = (i, t) => {
      const a = trailDist[i];
      const b = trailDist[i + 1];
      return a + (b - a) * t;
    };
    const list = [];
    for (let i = from; i <= to; i++) {
      if (i === to) {
        list.push({
          x: trailX[i], y: trailY[i], nx: trailNX[i], ny: trailNY[i],
          idx: i, u: uAt(i), d: trailDist[i],
        });
        break;
      }
      const ax = trailX[i];
      const ay = trailY[i];
      const bx = trailX[i + 1];
      const by = trailY[i + 1];
      const anx = trailNX[i];
      const any = trailNY[i];
      const bnx = trailNX[i + 1];
      const bny = trailNY[i + 1];
      for (let s = 0; s < n; s++) {
        const t = s / n;
        let nx = anx + (bnx - anx) * t;
        let ny = any + (bny - any) * t;
        const l = Math.sqrt(nx * nx + ny * ny);
        if (l > 0.01) {
          nx /= l;
          ny /= l;
        }
        list.push({
          x: ax + (bx - ax) * t, y: ay + (by - ay) * t,
          nx, ny, idx: i, u: uAt(i + t), d: dAt(i, t),
        });
      }
    }
    return list;
  }

  // Рисует одну ленту хвоста по готовой оси. from0/to0 — индексы точек
  // следа, по которым идёт лента.
  // widthScale — доля от полной ширины (1 — шлейф, 1/3 — тонкое ядро),
  // grads — свои градиенты затухания (у ядра прозрачность гаснет раньше).
  // alphaMul — множитель прозрачности всей ленты: он же управляет
  // перекраской (базовая палитра гаснет, жёлтая проявляется).
  function drawTrailRibbon(cam, from0, to0, widthScale, grads, alphaMul) {
    const span = to0 - from0;
    if (span <= 0) return;
    const segs = Math.min(TRAIL_SEGMENTS, span);
    const alpha = alphaMul == null ? 1 : alphaMul;
    if (alpha <= 0.001) return;

    for (let s = 0; s < segs; s++) {
      const from = from0 + Math.floor((s * span) / segs);
      const to = from0 + Math.min(span, Math.floor(((s + 1) * span) / segs));
      if (to <= from) continue;

      // Рамка отрезка: его начало и конец — точки следа.
      const ax = trailX[from];
      const ay = trailY[from];
      const dx = trailX[to] - ax;
      const dy = trailY[to] - ay;
      const len = Math.sqrt(dx * dx + dy * dy);
      // Вырожденный отрезок (след почти на месте) — рисовать нечего.
      if (len < 0.01) continue;

      // Ось отрезка: вдоль и поперёк.
      const ux = dx / len;
      const uy = dy / len;
      const vx = -uy;
      const vy = ux;

      // Рисуем отрезок в его собственной системе координат: ось X — вдоль
      // отрезка (нормирована на 1), ось Y — поперёк. В этой системе
      // градиент затухания идёт от нуля к единице.
      ctx.save();
      ctx.translate(ax, ay + cam);
      ctx.rotate(Math.atan2(uy, ux));
      ctx.scale(len, 1);
      ctx.globalAlpha = alpha;

      ctx.beginPath();
      // Точки отрезка: слева — от хвоста к шарику.
      const list = ribbonSegmentPoints(from, to, from0, span, 1);
      for (let k = 0; k < list.length; k++) {
        const p = list[k];
        const px = p.x - ax;
        const py = p.y - ay;
        const w = ribbonWidth(p, widthScale);
        ctx.lineTo(
          (px * ux + py * uy + w * (p.nx * ux + p.ny * uy)) / len,
          px * vx + py * vy + w * (p.nx * vx + p.ny * vy),
        );
      }
      // Правая сторона — обратно, до хвоста.
      for (let k = list.length - 1; k >= 0; k--) {
        const p = list[k];
        const px = p.x - ax;
        const py = p.y - ay;
        const w = ribbonWidth(p, widthScale);
        ctx.lineTo(
          (px * ux + py * uy - w * (p.nx * ux + p.ny * uy)) / len,
          px * vx + py * vy - w * (p.nx * vx + p.ny * vy),
        );
      }
      ctx.closePath();
      // Градиент отрезка — по его номеру: на стыке отрезков цвета
      // совпадают (конец одного — начало следующего), поэтому полос
      // не видно. У шарика — самая яркая ступень, даже когда отрезков
      // меньше восьми.
      const gIndex = segs === 1
        ? grads.length - 1
        : Math.round((s * (grads.length - 1)) / (segs - 1));
      ctx.fillStyle = grads[Math.min(gIndex, grads.length - 1)];
      ctx.fill();
      ctx.restore();
    }
  }

  // Новый шарик — вектор из src/models/ball.svg (кадр 0: шар у земли) и
  // спрайта кадров src/models/ball_frames.svg (кадры 1..N). Чем выше шар,
  // тем ниже уходит светлая «стальная» зона, сверху прорастает отражение
  // чёрного неба, а корпус сжимается.
  // Загрузка двухступенчатая:
  // 1) обычный <img> — работает и по http, и по file:// (там fetch() запрещён
  //    политикой CORS), но только если сервер отдаёт .svg как image/svg+xml;
  // 2) если <img> не справился (сервер отдаёт .svg как application/octet-stream)
  //    — читаем файл через fetch и отдаём Image как Blob с правильным типом.
  // Если не загрузился ни так, ни так — остаётся стальная основа.
  const ballSvg = { img: null, loading: false, failed: false };
  const ballFrames = { img: null, loading: false, failed: false };

  // Запасной путь: fetch → текст → Blob(image/svg+xml) → Image.
  function loadSvgViaFetch(state, url, tint) {
    if (typeof fetch !== 'function' || typeof Blob !== 'function'
      || typeof URL === 'undefined') {
      state.failed = true;
      state.loading = false;
      return;
    }
    fetch(url, { cache: 'no-store' })
      .then((res) => (res.ok ? res.text() : Promise.reject(new Error('http ' + res.status))))
      .then((text) => new Promise((resolve, reject) => {
        const blobUrl = URL.createObjectURL(new Blob([text], { type: 'image/svg+xml' }));
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => {
          URL.revokeObjectURL(blobUrl);
          reject(new Error('svg'));
        };
        img.src = blobUrl;
      }))
      .then((img) => { state.img = tint ? (tint(img) || img) : img; })
      .catch(() => { state.failed = true; })
      .then(() => { state.loading = false; });
  }

  // Загрузка одного SVG-изображения: спрайта кадров или одиночного шара.
  // tint — необязательная тонировка (см. tintSprite): картинка меняет цвет
  // один раз при загрузке, а не каждый кадр.
  function loadSvgImage(state, url, tint) {
    if (state.img || state.loading || state.failed) return;
    if (typeof Image === 'undefined') {
      state.failed = true;
      return;
    }
    state.loading = true;
    const img = new Image();
    img.onload = () => {
      state.img = tint ? (tint(img) || img) : img;
      state.loading = false;
    };
    img.onerror = () => { loadSvgViaFetch(state, url, tint); };
    img.src = url;
  }

  function loadBallSvg() {
    loadSvgImage(ballSvg, Jumper.config.BALL_SVG_URL || 'src/models/ball.svg');
    // Спрайт кадров лежит по новому пути — у него своя запись в кэше.
    // Если файла нет (старый кэш или кадры ещё не нарисованы), шар
    // остаётся на кадре 0 и рисуется на любой высоте.
    const framesUrl = Jumper.config.BALL_FRAMES_SVG_URL;
    if (framesUrl) loadSvgImage(ballFrames, framesUrl);
  }

  loadBallSvg();

  // Прямоугольник содержимого SVG-картинки: у файла из редактора шар занимает
  // малую часть полотна 800×600, поэтому ищем непрозрачные пиксели и обрезаем
  // по ним. Нужен для ассетов не в игровом формате. По file:// canvas с
  // SVG-картинкой недоступен (taint) — там остаётся весь холст.
  function svgContentRect(img) {
    if (img._rect !== undefined) return img._rect;
    img._rect = null;
    const maxSide = 256;
    const s = Math.min(1, maxSide / Math.max(img.width, img.height));
    const w = Math.max(1, Math.round(img.width * s));
    const h = Math.max(1, Math.round(img.height * s));
    try {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const g = c.getContext('2d');
      g.drawImage(img, 0, 0, w, h);
      const d = g.getImageData(0, 0, w, h).data;
      let minX = w, minY = h, maxX = -1, maxY = -1;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          if (d[(y * w + x) * 4 + 3] > 16) {
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
      }
      if (maxX >= minX && maxY >= minY) {
        img._rect = {
          x: minX / s, y: minY / s,
          w: (maxX - minX + 1) / s, h: (maxY - minY + 1) / s
        };
      }
    } catch (e) {
      img._rect = null;
    }
    return img._rect;
  }

  // Рисует SVG-картинку в квадрат шара, сохраняя пропорции. Формат файла
  // шара — квадрат 272×272 с кругом по центру, так что обычно это просто
  // drawImage во весь квадрат; если файл другой (старый кэш, чужой ассет),
  // картинка вписывается в квадрат и не растягивается, а если содержимое
  // занимает малую часть полотна — обрезается по нему.
  function drawBallImage(img, x, y, size) {
    let sx = 0, sy = 0, sw = img.width, sh = img.height;
    const rect = svgContentRect(img);
    if (rect && (rect.w < img.width * 0.95 || rect.h < img.height * 0.95)) {
      sx = rect.x; sy = rect.y; sw = rect.w; sh = rect.h;
    }
    if (!sw || !sh) return false;
    const ar = sw / sh;
    let dw = size;
    let dh = size;
    if (ar > 1) dh = size / ar;
    else if (ar < 1) dw = size * ar;
    ctx.drawImage(img, sx, sy, sw, sh, x + (size - dw) / 2, y + (size - dh) / 2, dw, dh);
    return true;
  }

  // Сетка спрайта кадров: клетки квадратные. Колонки — из конфига, размер
  // клетки — из ширины картинки, ряды — из высоты. Старый спрайт из кэша
  // мог быть уже (одна полоса клеток) — тогда колонок меньше, и клетка
  // ищется по эталонному размеру.
  function spriteGrid(img, refCell, cols) {
    const ref = refCell || 272;
    let count = Math.max(1, cols || 1);
    let cell = img.width / count;
    if (cell < ref * 0.9) {
      for (let c = count - 1; c >= 1; c--) {
        const s = img.width / c;
        if (Math.abs(s - ref) <= ref * 0.1) {
          count = c;
          cell = s;
          break;
        }
      }
    }
    const rows = Math.max(1, Math.round(img.height / cell));
    return { cols: count, rows: rows, cell: cell };
  }

  function ballSpriteGrid(img) {
    return spriteGrid(img, Jumper.config.BALL_FRAME_CELL || 272,
      Jumper.config.BALL_FRAME_COLS || 5);
  }

  // Сетка спрайта струи воздуха.
  function backBurnGrid(img) {
    return spriteGrid(img, Jumper.config.BACK_BURN_FRAME_CELL || 272,
      Jumper.config.BACK_BURN_FRAME_COLS || 4);
  }

  // Сколько у шара кадров. Со спрайтом число кадров считается по его
  // клеткам (плюс отдельный кадр 0), без спрайта — берётся из конфига.
  function ballFrameCount() {
    if (ballFrames.img) {
      const grid = ballSpriteGrid(ballFrames.img);
      const total = grid.cols * grid.rows;
      if (total > 0) return total + 1;
    }
    return Math.max(2, Jumper.config.BALL_FRAME_COUNT || 11);
  }

  // Кадр шара по высоте над землёй. Высота та же, что у шкалы силы: от
  // места покоя (верх стены) до POWER_REF_HEIGHT — высоты всей цепочки
  // прыжков. Кадр 0 — шар у земли, последний — на вершине прыжка.
  function ballFrameIndex() {
    const count = ballFrameCount();
    if (count < 2 || !world.groundTopY) return 0;
    const rise = Math.max(0, (world.groundTopY - ball.radius) - ball.y);
    const ref = Jumper.config.POWER_REF_HEIGHT || 1174;
    const t = Math.min(1, rise / ref);
    return Math.round(t * (count - 1));
  }

  // Номер клетки спрайта по логическому кадру. При смешанном кэше спрайт
  // может оказаться старым — тогда клеток в нём другое количество. Логический
  // кадр переносится на реальное число клеток, чтобы шар наверху не остался
  // пустым и кадры не вышли за границу картинки.
  function ballSpriteCell(idx, cols, rows) {
    const total = cols * rows;
    if (total <= 1) return 0;
    const count = ballFrameCount();
    const step = (idx - 1) / Math.max(1, count - 2);
    return Math.max(0, Math.min(total - 1, Math.round(step * (total - 1))));
  }

  // Рисует основной шарик.
  function drawBall(cam) {
    // На первом кадре до загрузки SVG остаётся стальная основа.
    const r = ball.radius;
    const x = ball.x - r;
    const y = ball.y + cam - r;
    const idx = ballFrameIndex();
    // Кадр 0 лежит отдельным файлом, остальные — клетки спрайта.
    if (idx > 0 && ballFrames.img) {
      const grid = ballSpriteGrid(ballFrames.img);
      const cell = grid.cell;
      const i = ballSpriteCell(idx, grid.cols, grid.rows);
      ctx.drawImage(ballFrames.img,
        (i % grid.cols) * cell, Math.floor(i / grid.cols) * cell, cell, cell,
        x, y, r * 2, r * 2);
      return;
    }
    if (ballSvg.img) {
      drawBallImage(ballSvg.img, x, y, r * 2);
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

  // Струя воздуха за шариком: спрайт src/models/back_burn.svg.
  // imgFall — та же картинка, но тонированная в жёлтый: при падении струя
  // перекрашивается кросс-фейдом из базовой версии в жёлтую.
  const backBurn = { img: null, imgFall: null, loading: false, failed: false, strength: 0 };
  // Маленькая фигура струи — отдельный спрайт: она появляется быстрее
  // большой, поэтому у неё свой кадр и своя сила.
  const backBurnSmall = { img: null, imgFall: null, loading: false, failed: false, strength: 0 };
  // Ореол хвоста (средняя полоса): включается **позже по времени падения** —
  // когда сила большой фигуры струи перевалит порог TRAIL_HALO_MIN_STRENGTH.
  // Появляется сразу с половинной прозрачностью и за TRAIL_HALO_DELAY_MS
  // набирает текущую. Дальше **не гаснет вместе со спрайтами** — держит
  // набранную силу и постепенно затухает сам. Обнуляется, когда след кончился.
  let trailHalo = 0;
  let trailHaloAt = 0;
  // Сколько миллисекунд ореол уже разгоняется от половины к полной силе.
  let trailHaloRamp = 0;
  let trailHaloActive = false;
  // Затухание ореола: доля силы через секунду после исчезновения спрайтов.
  const TRAIL_HALO_FADE = Jumper.config.TRAIL_HALO_FADE || 0.03;
  // Порог по силе струи: ниже него ореол не включается вовсе — так он
  // появляется позже по времени падения. Сила ореола считается от порога:
  // 0 на пороге, 1 при полной струе.
  const TRAIL_HALO_MIN_STRENGTH = Jumper.config.TRAIL_HALO_MIN_STRENGTH || 0.45;
  // Разгон ореола (мс): за столько ореол набирает текущую прозрачность от
  // половинной. Читается с запасом: из старого кэша config.js его может не быть.
  const TRAIL_HALO_DELAY_MS = Jumper.config.TRAIL_HALO_DELAY_MS != null
    ? Jumper.config.TRAIL_HALO_DELAY_MS
    : 50;
  // Стартовая доля прозрачности ореола при появлении (1/2). Тоже с запасом.
  const TRAIL_HALO_START_FACTOR = Jumper.config.TRAIL_HALO_START_FACTOR != null
    ? Jumper.config.TRAIL_HALO_START_FACTOR
    : 0.5;
  // Где у ореола самая широкая точка: **абсолютное расстояние от центра
  // шара** (в радиусах шара), а не доля пути по следу — иначе на длинном
  // реальном следе вершина уезжала далеко от шара. Там же самый яркий
  // участок палитры, поэтому ореол — вытянутая линза: широко у шара,
  // узко к концу следа.
  const TRAIL_MID_PEAK_DIST = Jumper.config.TRAIL_MID_PEAK_DIST || 3.0;
  // Где у ореола **нижняя точка** (у шара) — расстояние от центра шара в
  // радиусах шара: ореол не тянется от шара, а начинается чуть выше, так
  // что его низ стоит ближе к самой широкой точке.
  const TRAIL_MID_NEAR_DIST = Jumper.config.TRAIL_MID_NEAR_DIST || 1.5;
  // Вогнутость боков ореола: степень профиля (1 − t)^q. Меньше 1 — бока
  // вогнутые (график выше хорды), больше 1 — выпуклые, «яйцо».
  const TRAIL_MID_CONCAVE_POWER = Jumper.config.TRAIL_MID_CONCAVE_POWER || 0.6;

  // Сила струи (0…1). Струя появляется не рывком: она нарастает вместе
  // со скоростью падения и гаснет у земли, а потом ещё и сглаживается
  // по кадрам — иначе на пороге скорости и при ударе о землю она
  // щёлкала бы.
  function backBurnStrength(minSpeed, fullSpeed) {
    const minFall = minSpeed || (Jumper.config.BACK_BURN_MIN_FALL_SPEED || 8);
    const fullFall = fullSpeed || (Jumper.config.BACK_BURN_FULL_FALL_SPEED || 16);
    if (ball.vy < minFall) return 0;
    let t = (ball.vy - minFall) / (fullFall - minFall);
    if (t > 1) t = 1;
    // Плавный разгон (smoothstep): линейный набор щёлкал бы на пороге.
    t = t * t * (3 - 2 * t);
    // У земли струя гаснет заранее — иначе исчезала бы рывком.
    const fade = Jumper.config.BACK_BURN_GROUND_FADE_PX || 140;
    const dist = world.groundTopY - (ball.y + ball.radius);
    if (fade > 0 && dist >= 0 && dist < fade) t *= dist / fade;
    return t;
  }

  // Тонирует спрайт струи под палитру хвоста: конец струи (дальше от
  // шара) — сине-фиолетовый, у шара — розовый. Цвет ложится поверх
  // белого спрайта через source-atop, поэтому собственная прозрачность
  // каждого кадра (30–46 %) сохраняется. Тонировка делается один раз
  // при загрузке файла — на кадре ничего лишнего не создаётся.
  // density — число проходов спрайта: каждый лишний проход кладётся
  // режимом 'lighter' и делает полупрозрачное пламя плотнее и ярче.
  // Так жёлтая струя горит, а базовая остаётся полупрозрачной.
  function tintSprite(img, colors, density) {
    if (!img || !colors || colors.length < 2) return null;
    const w = img.width;
    const h = img.height;
    if (!w || !h) return null;
    try {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const g = c.getContext('2d');
      g.drawImage(img, 0, 0, w, h);
      // Плотность: лишние проходы спрайта режимом 'lighter' — пламя
      // становится плотнее (белое поверх белого копит непрозрачность).
      // Дробная часть даёт неполный проход: так плотность можно задавать
      // точно (3.4 → три полных прохода и ещё 0.4).
      const dens = Math.max(1, density || 1);
      const full = Math.floor(dens);
      const frac = dens - full;
      if (full > 1 || frac > 0.001) {
        g.globalCompositeOperation = 'lighter';
        for (let p = 1; p < full; p++) {
          g.drawImage(img, 0, 0, w, h);
        }
        if (frac > 0.001) {
          g.globalAlpha = frac;
          g.drawImage(img, 0, 0, w, h);
          g.globalAlpha = 1;
        }
        g.globalCompositeOperation = 'source-over';
      }
      g.globalCompositeOperation = 'source-atop';
      // Градиент по клетке: в каждой строке спрайта своя полоса, поэтому
      // цвет идёт от конца струи к шару одинаково в любой клетке.
      const cols = Jumper.config.BACK_BURN_FRAME_COLS || 4;
      const cell = w / cols;
      const rows = Math.max(1, Math.round(h / cell));
      // Градиент идёт от конца струи к шару, как у хвоста: фиолетовый —
      // на конце, розовый — у шара (там струя прячется под шаром).
      const ballTop = Math.max(0.02, Math.min(1,
        ((Jumper.config.BACK_BURN_BALL_CY || 182)
          - (Jumper.config.BACK_BURN_BALL_R || 90)) / cell));
      for (let r = 0; r < rows; r++) {
        const y0 = r * cell;
        const y1 = Math.min(h, y0 + cell);
        const grad = g.createLinearGradient(0, y0, 0, y1);
        grad.addColorStop(0, colors[0]);
        grad.addColorStop(ballTop, colors[1]);
        grad.addColorStop(1, colors[1]);
        g.fillStyle = grad;
        g.fillRect(0, y0, w, y1 - y0);
      }
      g.globalCompositeOperation = 'source-over';
      return c;
    } catch (e) {
      // Не удалось — остаётся исходный спрайт (белый), игра работает.
      return null;
    }
  }

  // Тонировка спрайта струи: палитра хвоста (конфиг или палитра ленты).
  // Спрайт тонируется **дважды**: базовой палитрой (img) и жёлтой (imgFall) —
  // на кадре обе версии смешиваются кросс-фейдом, поэтому перекраска струи
  // идёт так же, как перекраска хвоста. Без жёлтой палитры (старый кэш
  // config.js) imgFall остаётся пустым — струя просто не перекрашивается.
  function backBurnTintFor(state) {
    return (img) => {
      state.imgFall = BACK_BURN_FALL_TINT
        ? tintSprite(img, BACK_BURN_FALL_TINT, BACK_BURN_FALL_DENSITY)
        : null;
      return tintSprite(img, BACK_BURN_TINT);
    };
  }

  // Загружает спрайт струи. Файла может не быть (старый кэш) — тогда струи
  // просто нет, игра работает как раньше.
  function loadBackBurnSvg() {
    const url = Jumper.config.BACK_BURN_SVG_URL;
    if (!url) return;
    loadSvgImage(backBurn, url, backBurnTintFor(backBurn));
  }

  // Загружает спрайт маленькой фигуры струи. Файла может не быть (старый
  // кэш) — тогда рисуется только большая фигура.
  function loadBackBurnSmallSvg() {
    const url = Jumper.config.BACK_BURN_SMALL_SVG_URL;
    if (!url) return;
    loadSvgImage(backBurnSmall, url, backBurnTintFor(backBurnSmall));
  }

  // Угол красного хвоста: направление, в котором шар шёл последним.
  // Хвост — ломаная из точек следа, и её последний отрезок у шара и есть
  // направление движения.
  function tailAngle() {
    const len = ui.trail.length;
    if (ui.trailCount >= 2) {
      const head = ui.trailHead;
      const newest = ui.trail[(head + ui.trailCount - 1) % len];
      const prev = ui.trail[(head + ui.trailCount - 2) % len];
      const dx = newest.x - prev.x;
      const dy = newest.y - prev.y;
      if (dx * dx + dy * dy > 0.5) return Math.atan2(dy, dx);
    }
    // След ещё не набрался — направление берём по скорости шара.
    if (ball.vx * ball.vx + ball.vy * ball.vy < 1) return null;
    return Math.atan2(ball.vy, ball.vx);
  }

  // Перекраска хвоста: доля жёлтой палитры (0 — сине-фиолетовая, 1 — жёлтая).
  // Шар начал падать (ball.falling) — хвост за TRAIL_FALL_TRANSITION_MS
  // переходит на жёлтую палитру; шар снова летит вверх — хвост так же
  // возвращается к сине-фиолетовой. Переход линейный по времени, поэтому
  // цвет меняется одинаково на любой частоте кадров.
  function updateTrailFallMix() {
    if (!TRAIL_FALL_ENABLED) {
      trailFallMix = 0;
      return;
    }
    const now = ui.nowMs;
    // Первый кадр — шага ещё нет: иначе перекраска скакнула бы сразу.
    let dt = 0;
    if (trailFallAt > 0) dt = Math.max(0, Math.min(100, now - trailFallAt));
    trailFallAt = now;
    const target = ball.falling ? 1 : 0;
    const dur = TRAIL_FALL_TRANSITION_MS > 0 ? TRAIL_FALL_TRANSITION_MS : 1;
    const step = dt / dur;
    if (target > trailFallMix) {
      trailFallMix = Math.min(target, trailFallMix + step);
    } else if (target < trailFallMix) {
      trailFallMix = Math.max(target, trailFallMix - step);
    }
  }

  // Силы фигур струи — считаются один раз за кадр, до хвоста и до самой
  // струи: средняя полоса хвоста включается, когда за шариком появился
  // первый спрайт струи, поэтому обе части смотрят одно состояние.
  function updateBackBurnStrengths() {
    // Сила струи: цель — по скорости падения и близости земли, а сама
    // сила догоняет цель по кадрам, поэтому струя мягко разгорается и
    // так же мягко гаснет.
    const target = backBurnStrength();
    backBurn.strength += (target - backBurn.strength) * 0.3;
    // Маленькая фигура появляется заметно раньше большой: у неё свой
    // порог появления (ниже), своя скорость полной силы и более
    // резкое сглаживание — разница в начале падения видна сразу.
    const smallTarget = backBurnStrength(
      Jumper.config.BACK_BURN_SMALL_MIN_FALL_SPEED || 4,
      Jumper.config.BACK_BURN_SMALL_FULL_FALL_SPEED || 10);
    backBurnSmall.strength += (smallTarget - backBurnSmall.strength) * 0.6;
    // Ореол хвоста: включается **позже по времени падения** — когда сила
    // большой фигуры струи перевалит порог. Ниже порога ореола нет вовсе,
    // поэтому он не мигает в начале падения. Сила ореола считается от
    // порога (0 на пороге, 1 при полной струе) и **появляется без
    // задержки** — сразу с половинной прозрачностью, а за
    // TRAIL_HALO_DELAY_MS набирает текущую. После исчезновения спрайтов —
    // постепенное затухание по времени, а не пропадание разом.
    // След кончился — ореол сбрасывается, и в следующем падении включится
    // заново.
    const now = ui.nowMs;
    const dt = Math.max(0, Math.min(100, now - trailHaloAt));
    trailHaloAt = now;
    if (ui.trailCount === 0) {
      trailHalo = 0;
      trailHaloRamp = 0;
      trailHaloActive = false;
    } else {
      // Сырая сила ореола: по силе струи, от порога.
      let rawTarget = 0;
      if (backBurn.strength >= TRAIL_HALO_MIN_STRENGTH) {
        rawTarget = (backBurn.strength - TRAIL_HALO_MIN_STRENGTH)
          / (1 - TRAIL_HALO_MIN_STRENGTH);
        if (rawTarget > 1) rawTarget = 1;
      }
      if (rawTarget > 0) {
        // Разгон начинается с первого кадра появления ореола (в нём ещё 0):
        // стартовая доля — половина, к TRAIL_HALO_DELAY_MS — полная.
        if (!trailHaloActive) {
          trailHaloActive = true;
          trailHaloRamp = 0;
        } else {
          trailHaloRamp += dt;
        }
        const ramp = TRAIL_HALO_DELAY_MS > 0
          ? Math.min(1, trailHaloRamp / TRAIL_HALO_DELAY_MS)
          : 1;
        const factor = TRAIL_HALO_START_FACTOR
          + (1 - TRAIL_HALO_START_FACTOR) * ramp;
        const target = rawTarget * factor;
        if (target >= trailHalo) trailHalo = target;
        else trailHalo *= Math.pow(TRAIL_HALO_FADE, dt / 1000);
      } else {
        // Струя пропала — разгон сбрасывается, ореол плавно гаснет.
        trailHaloRamp = 0;
        trailHaloActive = false;
        trailHalo *= Math.pow(TRAIL_HALO_FADE, dt / 1000);
      }
    }
  }

  // Струя воздуха за шариком. Рисуется под шариком: полукруг шара в спрайте
  // совпадает с шаром игры и полностью прячется под ним, а сама струя
  // торчит сзади — в ту сторону, откуда шар пришёл (угол красного хвоста).
  function drawBackBurn(cam) {
    loadBackBurnSvg();
    loadBackBurnSmallSvg();
    if (!backBurn.img && !backBurnSmall.img) return;
    if (backBurn.strength <= 0.01 && backBurnSmall.strength <= 0.01) {
      backBurn.strength = 0;
      backBurnSmall.strength = 0;
      return;
    }
    const angle = tailAngle();
    if (angle === null) return;

    // Масштаб клетки: шар в спрайте должен совпасть с шаром игры.
    const k = ball.radius / (Jumper.config.BACK_BURN_BALL_R || 90);
    // Положение спрайта: полусфера шара уходит под шар игры.
    const dx = -(Jumper.config.BACK_BURN_BALL_CX || 135) * k;
    const dy = -(Jumper.config.BACK_BURN_BALL_CY || 182) * k;
    ctx.save();
    ctx.translate(ball.x, ball.y + cam);
    // Струя в спрайте смотрит вверх, а хвост показывает направление
    // движения: чтобы струя торчала сзади, поворачиваем на угол хвоста
    // минус 90°.
    ctx.rotate(angle - Math.PI / 2);

    // Доля жёлтой палитры струи — та же, что у хвоста: при падении струя
    // перекрашивается в жёлтый так же, как хвост. Если жёлтой палитры нет
    // (старый кэш config.js), trailFallMix всегда 0 — струя не перекрашивается.
    const mix = trailFallMix;

    // Большая фигура: прозрачность своя у каждой фигуры спрайта, здесь —
    // общий множитель и сила струи (она нарастает и гаснет плавно).
    if (backBurn.img && backBurn.strength > 0.01) {
      const grid = backBurnGrid(backBurn.img);
      const count = grid.cols * grid.rows;
      const fps = Jumper.config.BACK_BURN_FRAME_FPS || 14;
      const frame = Math.floor((ui.nowMs / 1000) * fps) % count;
      const cell = grid.cell;
      const alpha = Jumper.config.BACK_BURN_ALPHA != null
        ? Jumper.config.BACK_BURN_ALPHA : 1;
      drawBurnFrame(backBurn.img, backBurn.imgFall, grid, frame, cell,
        dx, dy, k, alpha * backBurn.strength, mix);
    }

    // Маленькая фигура: свой спрайт и свой кадр — она появляется быстрее
    // большой и обновляется вдвое чаще.
    if (backBurnSmall.img && backBurnSmall.strength > 0.01) {
      const grid = backBurnGrid(backBurnSmall.img);
      const count = grid.cols * grid.rows;
      const fps = Jumper.config.BACK_BURN_SMALL_FRAME_FPS || 28;
      const frame = Math.floor((ui.nowMs / 1000) * fps) % count;
      const cell = grid.cell;
      const alpha = Jumper.config.BACK_BURN_SMALL_ALPHA != null
        ? Jumper.config.BACK_BURN_SMALL_ALPHA : 1;
      drawBurnFrame(backBurnSmall.img, backBurnSmall.imgFall, grid, frame, cell,
        dx, dy, k, alpha * backBurnSmall.strength, mix);
    }
    ctx.restore();
  }

  // Рисует кадр струи: базовая (сине-фиолетовая) версия и **жёлтая** —
  // кросс-фейдом по доле mix. Жёлтая версия запечена в картинку при загрузке
  // (см. backBurnTintFor), поэтому на кадре только два вызова drawImage.
  // Если жёлтой версии нет (старый кэш) — струя рисуется как обычно.
  function drawBurnFrame(img, imgFall, grid, frame, cell, dx, dy, k, alpha, mix) {
    const m = imgFall ? mix : 0;
    const sx = (frame % grid.cols) * cell;
    const sy = Math.floor(frame / grid.cols) * cell;
    const w = cell * k;
    if (m < 0.999) {
      ctx.globalAlpha = alpha * (1 - m);
      ctx.drawImage(img, sx, sy, cell, cell, dx, dy, w, w);
    }
    if (m > 0.001 && imgFall) {
      ctx.globalAlpha = alpha * m;
      ctx.drawImage(imgFall, sx, sy, cell, cell, dx, dy, w, w);
    }
  }

  // Рисует шарик молнии: маленький шар с молнией внутри.
  function drawLightningBall(x, y, r, fill, stroke) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = stroke;
    ctx.stroke();

    // Молния внутри шарика: маленький зигзаг.
    ctx.beginPath();
    ctx.moveTo(x + r * 0.25, y - r * 0.65);
    ctx.lineTo(x - r * 0.15, y + r * 0.05);
    ctx.lineTo(x + r * 0.12, y + r * 0.05);
    ctx.lineTo(x - r * 0.2, y + r * 0.68);
    ctx.strokeStyle = COLOR_ABILITY_MARK_BOLT;
    ctx.lineWidth = Math.max(1.5, r * 0.28);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.lineCap = 'butt';
  }

  // Рисует метку: маленький шарик с молнией внутри.
  function drawAbilityMarks(cam) {
    for (const m of fx.ability.marks) {
      if (!m.alive) continue;
      const x = m.x;
      const y = m.y + cam;
      const r = m.radius;

      // Метка мигает в конце действия шариков — как техно-ящик перед
      // сменой: тёмная половина цикла — тёмный шар, светлая — обычный.
      let fill = COLOR_ABILITY_MARK;
      let stroke = COLOR_ABILITY_MARK_STROKE;
      if (fx.ability.started && fx.ability.timeLeft <= ABILITY_MARK_WARN_MS) {
        const phase = ((m.blinkPhase || 0) + (m.blinkOffset || 0)) % 1;
        if (phase < 0.5) {
          fill = blinkColor(COLOR_ABILITY_MARK, BOX_BLINK_FACTOR);
          stroke = blinkColor(COLOR_ABILITY_MARK_STROKE, BOX_BLINK_FACTOR);
        }
      }

      drawLightningBall(x, y, r, fill, stroke);
    }
  }

  // Рисует шарики молнии, которые ещё не поставлены: они висят над
  // шариком и исчезают по одному после каждого удара.
  function drawAbilityPending(cam) {
    const a = fx.ability;
    if (!a.active || a.started || a.pending <= 0) return;
    const r = ball.radius * ABILITY_MARK_RADIUS_RATIO;
    const gap = r * 2.6;
    const bob = Math.sin(ui.nowMs / 240) * r * 0.25;
    // Шарики висят над красным шариком. Кольцевая шкала прыжков теперь
    // стоит справа, поэтому областей для наложения больше нет.
    const y = ball.y + cam - ball.radius - r * 1.4 + bob;
    const n = a.pending;
    for (let i = 0; i < n; i++) {
      const x = ball.x + (i - (n - 1) / 2) * gap;
      drawLightningBall(x, y, r, COLOR_ABILITY_MARK, COLOR_ABILITY_MARK_STROKE);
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
  //
  // Разряд — ломаная с острыми углами: скруглённые соединения и толстое
  // свечение превращали его в ползущую змею.
  function drawAbilityLightning(cam) {
    const L = fx.ability.lightning;
    if (!L) return;
    const pts = lightningHead(L.path, L.segLen, L.head);
    if (pts.length < 4) return;

    // Молния дрожит: промежуточные точки слегка смещаются каждый кадр.
    for (let i = 2; i < pts.length - 2; i += 2) {
      pts[i] += (Math.random() * 2 - 1) * 1.2;
      pts[i + 1] += (Math.random() * 2 - 1) * 1.2;
    }

    // Разряд мигает: яркость скачет от кадра к кадру.
    const flicker = 0.75 + 0.25 * Math.abs(Math.sin(ui.nowMs / 40));
    ctx.globalAlpha = flicker;
    ctx.lineJoin = 'miter';
    ctx.lineCap = 'butt';

    // Свечение вокруг разряда.
    ctx.strokeStyle = COLOR_ABILITY_LIGHTNING_GLOW;
    ctx.lineWidth = 7;
    strokePath(pts, cam);

    // Яркая сердцевина.
    ctx.strokeStyle = COLOR_ABILITY_LIGHTNING;
    ctx.lineWidth = 2;
    strokePath(pts, cam);

    ctx.globalAlpha = 1;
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

  // === Обод шара. Кэш по числу зарядов, анимированная линза остаётся под ним.
  const jumpGaugeSprites = [];
  const gaugeRadius = 52;
  function makeJumpGauge(active) {
    const sprite = document.createElement('canvas');
    sprite.width = sprite.height = 128;
    const g = sprite.getContext('2d');
    g.translate(sprite.width / 2, sprite.height / 2);
    g.scale(gaugeRadius, gaugeRadius);
    const tau = Math.PI * 2;
    function band(inner, outer, color, from = 0, to = tau) {
      g.beginPath();
      g.arc(0, 0, outer, from, to);
      g.arc(0, 0, inner, to, from, true);
      g.closePath();
      g.fillStyle = color;
      g.fill();
    }

    // Яркость короны зависит от запаса прыжков. Радиус столкновений прежний.
    const charge = active / MAX_JUMPS;
    for (let i = 0; i < JUMP_GAUGE_GLOW_WIDTHS.length; i++) {
      g.globalAlpha = JUMP_GAUGE_GLOW_ALPHAS[i] * (0.24 + 0.76 * charge);
      band(0.99, 1 + JUMP_GAUGE_GLOW_WIDTHS[i], COLOR_JUMP_LAMP_GLOW);
    }
    g.globalAlpha = 1;
    const outer = JUMP_GAUGE_RADIUS_RATIO;
    const width = JUMP_GAUGE_WIDTH_RATIO;
    const inner = outer - width;
    const bevel = width * JUMP_GAUGE_BEZEL_RATIO;
    band(0.555, 1, COLOR_JUMP_LAMP_BEZEL);
    band(0.969, 1.012, active ? '#ffe65a' : '#a67547');
    band(0.979, 1.009, '#fffad0', 3.55, 5.47);
    band(0.91, 0.938, '#ffffff99', 3.66, 5.57);
    band(0.905, 0.943, '#ffffff', 3.97, 4.34);

    // Хромированная кромка и цветные отражения на стекле.
    band(0.548, 0.59, '#96a8be');
    band(0.555, 0.59, '#f7fcff', 3.43, 5.18);
    band(0.522, 0.554, '#28dfff', 2.67, 3.73);
    band(0.522, 0.554, '#ff379c', -0.48, 0.67);

    const step = tau / MAX_JUMPS;
    const gap = JUMP_GAUGE_SECTOR_GAP_DEG * Math.PI / 360;
    const inset = width * JUMP_GAUGE_CORE_INSET_RATIO;
    for (let i = 0; i < MAX_JUMPS; i++) {
      const start = Math.PI / 2 + step * i;
      const a = start + gap;
      const b = start + step - gap;
      const lit = i < active;
      band(inner, outer, lit ? COLOR_JUMP_LAMP_ON : COLOR_JUMP_LAMP_OFF, a, b);
      if (lit) {
        band(inner, inner + bevel, '#a72c0099', a, b);
        band(outer - bevel, outer, '#ffdf42', a, b);
      }
      band(inner + inset, outer - inset,
        lit ? COLOR_JUMP_LAMP_ON_CORE : COLOR_JUMP_LAMP_OFF_CORE, a + 0.05, b - 0.05);
      if (lit) {
        const edge = outer - inset;
        band(edge - width * JUMP_GAUGE_GLINT_RATIO, edge + bevel,
          COLOR_JUMP_LAMP_GLINT, a + 0.22, a + 0.59);
      }
    }
    return sprite;
  }

  function drawJumpGauge(cam) {
    const active = Math.max(0, Math.min(MAX_JUMPS, ball.jumpsLeft));
    if (!jumpGaugeSprites[active]) jumpGaugeSprites[active] = makeJumpGauge(active);
    const sprite = jumpGaugeSprites[active];
    const half = ball.radius * sprite.width / (2 * gaugeRadius);
    ctx.drawImage(sprite, ball.x - half, ball.y + cam - half, half * 2, half * 2);
  }

  // Рисует радиус разрушения вокруг шарика. Круг рисуется **под шариком**,
  // поэтому видна только та его часть, что выходит за радиус шарика: пока
  // радиус удара меньше шарика, круг не виден вовсе.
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

    // Подпись панели прокачки и очки за уровень.
    g.textAlign = 'left';
    g.font = 'bold 13px Arial, sans-serif';
    g.fillStyle = COLOR_SCORE_LABEL;
    const scoreText = 'очки: ' + level.score;
    g.fillText(scoreText, layout.x + layout.pad, layout.subtitleY);
    const scoreW = g.measureText(scoreText).width;
    g.font = '12px Arial, sans-serif';
    g.fillStyle = COLOR_HINT;
    g.fillText('всего очков: ' + level.totalScore, layout.x + layout.pad + scoreW + 12, layout.subtitleY);
    g.textAlign = 'right';
    g.fillText('Уровни ящиков (тест)', layout.x + layout.w - layout.pad, layout.subtitleY);
    g.textAlign = 'left';

    // Строки: тип ящика, его уровень и кнопки «−»/«+».
    const buttons = [];
    for (let i = 0; i < types.length; i++) {
      const item = types[i];
      const rowY = layout.rowsTop + i * layout.rowH;
      const cy = rowY + layout.rowH / 2;

      drawBoxTile(g,item.id,layout.x + layout.pad,cy - 9,18,1);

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
    // Размеры панели в CSS-пикселях: битмап больше в dpr раз.
    cssWidth: 0,
    cssHeight: 0,
  };

  // Ключ панели: размеры окна, номер уровня, процент и уровни ящиков.
  function levelPanelKey() {
    return [
      world.screenW,
      world.screenH,
      world.dpr || 1,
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
    // Битмап панели — в device-пикселях, рисование — в CSS-пикселях.
    const dpr = world.dpr || 1;
    const bw = Math.max(1, Math.round(width * dpr));
    const bh = Math.max(1, Math.round(height * dpr));
    if (levelPanelCache.canvas.width !== bw) levelPanelCache.canvas.width = bw;
    if (levelPanelCache.canvas.height !== bh) levelPanelCache.canvas.height = bh;

    const g = levelPanelCache.ctx;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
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
    levelPanelCache.cssWidth = width;
    levelPanelCache.cssHeight = height;
    return levelPanelCache;
  }

  // Рисует экран завершения уровня: процент и панель прокачки ящиков.
  function drawLevelComplete() {
    ctx.fillStyle = COLOR_OVERLAY;
    ctx.fillRect(0, 0, world.screenW, world.screenH);

    const cache = ensureLevelPanel();
    // Размер в CSS-пикселях: базовый трансформ переведёт его в device-пиксели.
    ctx.drawImage(cache.canvas, cache.offsetX, cache.offsetY, cache.cssWidth, cache.cssHeight);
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
        (item.isToggle ? layout.incX : layout.decX) - layout.pad - 14,
        hintY2
      );

      const btnY = rowY + layout.rowH / 2 - layout.btnSize / 2;

      if (item.isToggle) {
        const toggleW = 62;
        const toggleH = 30;
        const toggleX = layout.incX + layout.btnSize - toggleW;
        const toggleY = rowY + layout.rowH / 2 - toggleH / 2;
        const isOn = !!item.value;
        g.fillStyle = isOn ? COLOR_INDICATOR : COLOR_BUTTON_BG;
        g.beginPath();
        const r = toggleH / 2;
        g.arc(toggleX + r, toggleY + r, r, Math.PI / 2, Math.PI * 1.5);
        g.arc(toggleX + toggleW - r, toggleY + r, r, Math.PI * 1.5, Math.PI / 2);
        g.closePath();
        g.fill();
        g.strokeStyle = COLOR_BUTTON_BORDER;
        g.lineWidth = 1;
        g.stroke();
        const knobX = isOn ? toggleX + toggleW - r : toggleX + r;
        g.fillStyle = '#ffffff';
        g.beginPath();
        g.arc(knobX, toggleY + r, r - 4, 0, Math.PI * 2);
        g.fill();
        buttons.push({ id: item.id, action: 'toggle', x: toggleX, y: toggleY, w: toggleW, h: toggleH });
      } else {
        drawPanelButton(g, layout.decX, btnY, layout.btnSize, layout.btnSize, '−');
        drawPanelButton(g, layout.incX, btnY, layout.btnSize, layout.btnSize, '+');
        buttons.push({ id: item.id, delta: -1, x: layout.decX, y: btnY, w: layout.btnSize, h: layout.btnSize });
        buttons.push({ id: item.id, delta: 1, x: layout.incX, y: btnY, w: layout.btnSize, h: layout.btnSize });

        g.textAlign = 'center';
        g.font = 'bold 15px Arial, sans-serif';
        g.fillStyle = item.level >= UPGRADE_LEVEL_MAX ? COLOR_INDICATOR : COLOR_TEXT;
        g.fillText(
          item.level + '/' + UPGRADE_LEVEL_MAX,
          (layout.decX + layout.btnSize + layout.incX) / 2,
          rowY + layout.rowH / 2
        );
      }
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

    // Базовый множитель плотности: буфер canvas — в device-пикселях, а
    // координаты игры остаются в CSS-пикселях. Поэтому весь рисунок
    // умножается на dpr, и картинка ложится в экран один к одному.
    // Без этого браузер растянул бы готовый кадр (на телефоне — вдвое)
    // и всё стало бы мыльным.
    const dpr = world.dpr || 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    drawBackground();

    // Режим пустого фона: только заливка, без мира. Нужен для сравнения
    // стоимости самой игры и стоимости браузера (см. ?blank).
    if (world.blankMode) return;

    // Небо за горизонтом: рисуем в экранных координатах, до масштаба мира.
    drawHorizonSky(cam);

    // Мир сдвинут по горизонтали: карта шире экрана.
    // Масштаб кадра: мир всегда в эталонных пикселях, экран показывает его
    // целиком — крупнее (десктоп) или мельче (телефон). Во время разряда
    // молнии камера ещё и отъезжает: мир виден мельче, зато в кадр
    // влезают все метки сразу.
    // Сдвиг камеры задаётся после масштаба, поэтому в мировых пикселях.
    ctx.save();
    ctx.scale(world.viewScale, world.viewScale);
    ctx.translate(-camX, 0);

    // Земля в Liquid Glass — фиолетовая заливка под горизонтом: самый дальний
    // план.
    drawLiquidGround(cam, camX);
    // Тень от острова — на земле: она затемняет фиолетовую землю. Тень за
    // стеной: блоки её не затеняют, а видна она в зазорах вокруг острова и
    // там, где стена уже разрушена.
    drawIslandShadows(camX, cam);
    // Полосы шкалы высоты (в обычном режиме) и края карты — тоже дальний план.
    drawHeightStripes(cam, camX);
    // Свечение от горизонта по земле — поверх земли и тени, но под сеткой.
    drawGroundGlow(cam, camX);
    // Перспективная сетка на земле: поверх заливки, свечения и тени, но под
    // островами и стеной.
    drawGroundGrid(cam, camX);
    drawMapEdges(camX);
    const shadows = Jumper.enemies?.hasActiveShadows?.();
    const darkener = Jumper.enemies?.darkener;
    wallShadows.length = 0;
    shadowKey = '';
    if (shadows && darkener.blockAlpha) {
      for (const e of level.enemies) {
        if (e.type === 'darkener' && darkener.isShadowActive(e)) {
          const shape = darkener.shadowShape(e);
          wallShadows.push(shape);
          shadowKey += [e.id, shape.revision, shape.cx, shape.topY, shape.bottomY].join(',') + '|';
        }
      }
    }
    prepareHitAnim();
    // Стена — единый силуэт с полем цвета; юниты и их призраки рисуются
    // поверх (рамка, сетка, число жизней).
    drawBlocks(cam);
    drawUnits(cam);
    drawUnitGhosts(cam);
    drawIslands(cam, camX, dpr * world.viewScale);
    drawBoxes(cam, camX, dpr * world.viewScale);
    const region = shadows && saveShadowBackground(cam, camX, dpr * world.viewScale);
    ctx.save();
    if (shadows) Jumper.enemies.clipOutsideShadows(cam);
    // Противники — поверх стены и ящиков, но под шарами и их хвостом.
    if (Jumper.enemies && Jumper.enemies.drawEnemies) {
      Jumper.enemies.drawEnemies(cam);
    }
    drawParticles(cam);
    // Круги взрыва — поверх стены: по ним видно радиус поражения.
    drawBlasts(cam);
    drawLabels(cam);
    Jumper.boxes.glow.drawBoxGlow();
    Jumper.boxes.black.drawPlatforms(cam);
    // Всё, что прячет тень затемнителя, рисуется до неё. Шарик, хвост и
    // интерфейс идут после теней и остаются видимыми.
    drawMiniBalls(cam);
    drawArcadeBalls(cam);
    Jumper.boxes.bomb.drawCircles(cam);
    Jumper.boxes.bomb.drawShards(cam);
    Jumper.boxes.last.drawBombs(cam);
    drawBonuses(cam);
    ctx.restore();
    if (region) blendShadowBackground(region, cam);
    if (Jumper.enemies && Jumper.enemies.drawShadows) {
      Jumper.enemies.drawShadows(cam);
    }
    // Силы фигур струи — до хвоста: средняя полоса хвоста включается, когда
    // за шариком появился первый спрайт струи.
    updateBackBurnStrengths();
    // Перекраска хвоста — до хвоста: доля жёлтой палитры должна быть
    // посчитана до отрисовки лент.
    updateTrailFallMix();
    drawTrail(cam);
    drawAbilityMarks(cam);
    drawAbilityPending(cam);
    // Струя воздуха — под шариком, но над хвостом: воздух выталкивает шар.
    drawBackBurn(cam);
    // Радиус удара — под шариком: видна только часть круга, вышедшая за
    // радиус шарика.
    drawPowerIndicator(cam);
    drawBall(cam);
    drawAbilityLightning(cam);
    drawJumpGauge(cam);
    drawPurpleIndicator(cam);
    Jumper.boxes.bomb.drawStun(cam);
    Jumper.boxes.white.drawWhiteDot(cam);
    Jumper.boxes.white.drawDrill(cam);

    ctx.restore();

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

  Jumper.render = { draw, drawBoxTile };
})();
