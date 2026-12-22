window.Jumper = window.Jumper || {};

(() => {
  const { level, ui, world, fx, bonuses } = Jumper.state;
  const { canvas } = Jumper;
  const { FIXED_STEP_MS, MAX_STEPS_PER_FRAME } = Jumper.config;
  // Пороги авто-спада плотности пикселей (см. config.js). Значения читаются
  // с запасом: из старого кэша config.js их может не быть.
  const RENDER_DPR_MIN = Jumper.config.RENDER_DPR_MIN || 1;
  const RENDER_DPR_SLOW_FRAME_MS = Jumper.config.RENDER_DPR_SLOW_FRAME_MS || 22;
  const RENDER_DPR_SLOW_FRAMES = Jumper.config.RENDER_DPR_SLOW_FRAMES || 90;

  const PERF_ENABLED = new URLSearchParams(window.location.search).has('perf');
  // Режим пустого фона (?blank): игра рисует только заливку. Нужен, чтобы
  // отделить стоимость игры от стоимости браузера и видеокарты.
  const BLANK_ENABLED = new URLSearchParams(window.location.search).has('blank');
  world.blankMode = BLANK_ENABLED;
  // Замеры идут, пока включена диагностика: параметр ?perf в адресе или
  // клавиша P. По умолчанию игра ничего не измеряет.
  let perfEnabled = PERF_ENABLED;
  // Панель диагностики видна по ?perf и переключается клавишей P.
  let perfPanelVisible = PERF_ENABLED;
  const PERF_WINDOW = 300;
  const perfSamples = [];

  // Размер кучи в мегабайтах: браузер умеет отдавать не всегда.
  function heapMb() {
    if (!performance.memory) return -1;
    return Math.round(performance.memory.usedJSHeapSize / 1048576 * 100) / 100;
  }

  // Сохраняет измерения последних кадров для сравнения режимов.
  function recordPerfSample(frameMs, updateMs, drawMs) {
    perfSamples.push({ frameMs, updateMs, drawMs });
    if (perfSamples.length > PERF_WINDOW) perfSamples.shift();
  }

  // Возвращает среднее, p95 и максимум для набора измерений.
  function summarizePerf(values) {
    if (values.length === 0) return { avgMs: 0, p95Ms: 0, maxMs: 0 };
    const sorted = values.slice().sort((a, b) => a - b);
    const total = values.reduce((sum, value) => sum + value, 0);
    const p95Index = Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * 0.95));
    return {
      avgMs: total / values.length,
      p95Ms: sorted[p95Index],
      maxMs: sorted[sorted.length - 1],
    };
  }

  // Собирает текущий снимок производительности игрового цикла.
  function getPerfSnapshot() {
    const samples = perfSamples.slice();
    const frame = summarizePerf(samples.map((sample) => sample.frameMs));
    const update = summarizePerf(samples.map((sample) => sample.updateMs));
    const draw = summarizePerf(samples.map((sample) => sample.drawMs));
    return {
      enabled: perfEnabled,
      frames: samples.length,
      fps: frame.avgMs > 0 ? 1000 / frame.avgMs : 0,
      frame,
      update,
      draw,
      workAvgMs: update.avgMs + draw.avgMs,
      heapMb: heapMb(),
      level: {
        number: level.number,
        mapCols: world.mapCols,
        blocks: level.blocks.length,
      },
      canvas: {
        width: world.screenW,
        height: world.screenH,
        dpr: Math.round((window.devicePixelRatio || 1) * 100) / 100,
        // Буфер canvas в device-пикселях и плотность, по которой он считается.
        bufferWidth: canvas.width,
        bufferHeight: canvas.height,
        renderDpr: Math.round((world.dpr || 1) * 100) / 100,
      },
      world: {
        width: Math.round(world.canvasW),
        height: Math.round(world.canvasH),
      },
      scale: {
        cell: world.cell,
        viewScale: Math.round(world.viewScale * 1000) / 1000,
        portrait: world.portrait,
        follow: Jumper.config.CAMERA_SOFT_FOLLOW,
      },
      blank: world.blankMode,
      objects: {
        particles: fx.particles.length,
        miniBalls: fx.miniBalls.length,
        arcadeBalls: fx.arcadeBalls.length,
        bombCircles: fx.bombCircles.length,
        bombShards: fx.bombShards.length,
        infected: fx.infection ? fx.infection.infected.length : 0,
        bonuses: bonuses.active.length,
        lastStrike: fx.lastStrike ? fx.lastStrike.phase : null,
      },
    };
  }

  // Оверлей диагностики: обычный элемент страницы, а не рисунок на canvas.
  // На canvas панель перерисовывалась только в момент обновления, поэтому
  // между обновлениями исчезала и мигала.
  let perfPanel = null;
  let perfPanelAt = 0;

  // Строка отчёта: подпись слева, значение с 20-го символа.
  function perfRow(label, value) {
    return label + ' '.repeat(Math.max(1, 20 - label.length)) + value;
  }

  // Собирает читаемый отчёт по снимку показателей.
  function formatPerfReport(snap) {
    const o = snap.objects;
    // Время кадра минус работа игры: столько кадр ждал браузер и видеокарта.
    const wait = Math.max(0, snap.frame.avgMs - snap.workAvgMs);
    return [
      'Jumper · диагностика',
      '',
      perfRow('FPS', Math.round(snap.fps)),
      perfRow('кадр', snap.frame.avgMs.toFixed(1) + ' мс'
        + '   (95% ' + snap.frame.p95Ms.toFixed(1) + ' · пик ' + snap.frame.maxMs.toFixed(1) + ')'),
      perfRow('физика (шаг)', snap.update.avgMs.toFixed(2) + ' мс'),
      perfRow('отрисовка (canvas)', snap.draw.avgMs.toFixed(2) + ' мс'),
      perfRow('ожидание (браузер)', wait.toFixed(1) + ' мс'),
      perfRow('куча', snap.heapMb >= 0 ? snap.heapMb + ' МБ' : 'нет данных'),
      perfRow('замеров', snap.frames + ' кадров'),
      '',
      perfRow('уровень', snap.level.number
        + '  (колонок ' + snap.level.mapCols + ', блоков ' + snap.level.blocks + ')'),
      perfRow('объекты', 'частиц ' + o.particles
        + ' · мини ' + o.miniBalls
        + ' · арка ' + o.arcadeBalls
        + ' · бомб ' + (o.bombCircles + o.bombShards)
        + ' · зараж. ' + o.infected
        + ' · бонусов ' + o.bonuses),
      perfRow('экран', snap.canvas.width + '×' + snap.canvas.height
        + '  (буфер ' + snap.canvas.bufferWidth + '×' + snap.canvas.bufferHeight
        + ', DPR ' + snap.canvas.dpr + ' → ' + snap.canvas.renderDpr + ')'
        + (snap.blank ? '  · пустой фон' : '')),
      perfRow('мир', snap.world.width + '×' + snap.world.height
        + '  (клетка ' + snap.scale.cell + ' px)'),
      perfRow('масштаб', snap.scale.viewScale + '×'
        + '  (' + (snap.scale.portrait ? 'портрет' : 'альбом')
        + ', камера ' + snap.scale.follow + ')'),
      '',
      'P — панель · C — отчёт в консоль',
    ].join('\n');
  }

  // Готовит элемент панели.
  function ensurePerfPanel() {
    if (perfPanel) return perfPanel;
    perfPanel = document.createElement('pre');
    perfPanel.id = 'perf-panel';
    document.body.appendChild(perfPanel);
    return perfPanel;
  }

  // Обновляет панель диагностики. Данные меняются медленно, поэтому панель
  // обновляется два раза в секунду: цифры не мельтешат.
  function updatePerfOverlay() {
    if (!perfPanelVisible) return;
    const now = performance.now();
    if (now - perfPanelAt < 500) return;
    perfPanelAt = now;
    ensurePerfPanel().textContent = formatPerfReport(getPerfSnapshot());
  }

  // Показывает или прячет панель диагностики.
  function togglePerfPanel() {
    perfPanelVisible = !perfPanelVisible;
    // Показатели нужны только ради панели: без неё замеры не идут.
    perfEnabled = perfPanelVisible;
    if (perfPanel) perfPanel.style.display = perfPanelVisible ? '' : 'none';
    if (perfPanelVisible) {
      // Окно замеров сбрасываем, чтобы числа были свежими.
      perfSamples.length = 0;
      perfPanelAt = 0;
    }
  }

  // Печатает отчёт в консоль: оттуда его удобно скопировать.
  function printPerfReport() {
    if (!perfEnabled) {
      console.log('Jumper: замеры выключены. Открой игру с ?perf или нажми P.');
      return;
    }
    console.log(formatPerfReport(getPerfSnapshot()));
  }

  // Сбрасывает окно измерений перед новым сравнительным замером.
  function resetPerf() {
    perfSamples.length = 0;
  }

  // Счётчик кадров подряд «тяжёлых»: сколько именно — см.
  // RENDER_DPR_SLOW_FRAMES.
  let slowFrameRun = 0;
  // Самый быстрый кадр, который удалось поймать: это потолок экрана.
  // Если даже он длиннее порога, то дело не в игре (экран 30 Гц, телефон
  // в фоне) и снижать плотность бессмысленно.
  let fastestFrameMs = 0;

  // Следит за скоростью кадров и при устойчивой просадке снижает плотность
  // пикселей до 1 (CSS-пиксели): на слабом телефоне плавность важнее
  // резкости картинки. Обратно плотность не поднимается — иначе игра
  // дёргалась бы между 1 и 2.
  function trackFramePace(rawDelta) {
    // Большая пауза — это не просадка, а переключение вкладки или сверка
    // экрана: такие кадры в счёт не идут.
    if (rawDelta > 250) {
      slowFrameRun = 0;
      return;
    }
    if (fastestFrameMs === 0 || rawDelta < fastestFrameMs) {
      fastestFrameMs = rawDelta;
    }
    // Экран сам по себе медленный — игра тут ни при чём.
    if (fastestFrameMs > RENDER_DPR_SLOW_FRAME_MS) return;
    if (rawDelta > RENDER_DPR_SLOW_FRAME_MS) {
      slowFrameRun += 1;
    } else {
      slowFrameRun = 0;
    }
    if (slowFrameRun < RENDER_DPR_SLOW_FRAMES) return;
    slowFrameRun = 0;
    if (world.dprCap <= RENDER_DPR_MIN) return;
    world.dprCap = RENDER_DPR_MIN;
    if (Jumper.level && Jumper.level.resize) Jumper.level.resize();
  }

  // Выполняет игровой цикл и планирует следующий кадр.
  function loop() {
    ui.nowMs = performance.now();

    Jumper.utils.trimTrail(ui.nowMs, ui.trailLife);

    // Физика идёт фиксированными шагами: скорость игры не зависит от FPS.
    const rawDelta = ui.nowMs - ui.lastFrameMs;
    let delta = rawDelta;
    ui.lastFrameMs = ui.nowMs;
    if (delta > 250) delta = 250;
    ui.accumulator += delta;

    let steps = 0;
    let updateMs = 0;
    while (ui.accumulator >= FIXED_STEP_MS && steps < MAX_STEPS_PER_FRAME) {
      ui.accumulator -= FIXED_STEP_MS;
      steps += 1;
      const updateStarted = perfEnabled ? performance.now() : 0;
      try {
        Jumper.player.update(FIXED_STEP_MS);
      } catch (err) {
        console.error('Ошибка в обновлении:', err);
      }
      if (perfEnabled) updateMs += performance.now() - updateStarted;
    }

    // Догонять пропущенные шаги нельзя, иначе после паузы игра ускорится.
    if (steps >= MAX_STEPS_PER_FRAME) ui.accumulator = 0;

    // Рисуем только когда физика реально продвинулась. Состояние меняется
    // 60 раз в секунду, поэтому на экранах 120/144 Гц лишние кадры — это
    // чистая нагрузка без изменения картинки.
    let drawMs = 0;
    if (steps > 0) {
      const drawStarted = perfEnabled ? performance.now() : 0;
      try {
        Jumper.render.draw();
      } catch (err) {
        console.error('Ошибка в отрисовке:', err);
      }
      if (perfEnabled) drawMs = performance.now() - drawStarted;
    }

    updatePerfOverlay();

    if (perfEnabled) recordPerfSample(rawDelta, updateMs, drawMs);

    // Следим за темпом кадров: при устойчивой просадке плотность пикселей
    // снижается до CSS-пикселей (см. trackFramePace).
    trackFramePace(rawDelta);

    requestAnimationFrame(loop);
  }

  const activePointers = new Set();

  // Страницы без игрового canvas (например, редактор) игру не запускают.
  if (!canvas) {
    console.warn('Jumper: на странице нет canvas — игровой цикл не запущен.');
    return;
  }

  // Координаты указателя в системе координат canvas.
  function pointerPos(e) {
    const rect = canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch (err) {
    }

    activePointers.add(e.pointerId);
    const pos = pointerPos(e);
    Jumper.input.handlePointerDown(e.pointerId, pos.x, pos.y);
  });

  canvas.addEventListener('pointermove', (e) => {
    if (activePointers.has(e.pointerId)) {
      const pos = pointerPos(e);
      Jumper.input.handlePointerMove(e.pointerId, pos.x, pos.y);
    }
  });

  function finishPointer(e) {
    activePointers.delete(e.pointerId);
    if (activePointers.size === 0) {
      Jumper.input.handlePointerUp();
    }
  }

  canvas.addEventListener('pointerup', finishPointer);
  canvas.addEventListener('pointercancel', finishPointer);

  window.addEventListener('mouseup', () => {
    Jumper.input.handlePointerUp();
  });
  window.addEventListener('blur', () => {
    Jumper.input.handlePointerUp();
  });

  // Клавиши диагностики: P — панель показателей, C — отчёт в консоль.
  window.addEventListener('keydown', (event) => {
    const key = typeof event.key === 'string' ? event.key.toLowerCase() : '';
    if (key === 'p') {
      togglePerfPanel();
      if (perfPanelVisible) {
        ensurePerfPanel().style.display = '';
        perfPanelAt = 0;
      }
      return;
    }
    if (key === 'c' && !event.ctrlKey && !event.metaKey) {
      printPerfReport();
    }
  });

  // Время нужно до сборки уровня: от него считается старение ящиков.
  ui.nowMs = performance.now();
  if (Jumper.level) {
    Jumper.level.resize();
    window.addEventListener('resize', Jumper.level.resize);
  }
  loop();

  Jumper.main = { loop };
  Jumper.performance = { getSnapshot: getPerfSnapshot, reset: resetPerf };
})();
