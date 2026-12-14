window.Jumper = window.Jumper || {};

(() => {
  const { COLOR_PURPLE, COLOR_BROWN, COLOR_WHITE, COLOR_BLACK, COLOR_BOMB, COLOR_LAST_BOX, COLOR_LIGHTNING_BOX, BOX_GLOW_HITS, BOX_COLOR_ACCENT, BOX_COLOR_CHANGE_MS, BOX_COLOR_CHANGE_RANDOM_MS, BOX_COLOR_WARN_MS, BOX_COLOR_CHANGE_POOL, BOX_LEVEL_MIN, BOX_LEVEL_MAX, boxLevelPower, blinkRate, PARTICLE_LIFE_MS, PARTICLE_COLORS, MINI_BALLS_ACTIVATIONS } = Jumper.config;
  const { level, fx, ui, world } = Jumper.state;

  Jumper.boxes = Jumper.boxes || {};

  const BOX_TYPES = {
    miniballs: {
      color: '#ff9f1c',
      label: 'Мини-шары',
      onOpen(box) {
        fx.miniBallsLeft = Math.round(MINI_BALLS_ACTIVATIONS * boxLevelPower(box.level));
        fx.miniBallLevel = box.level;
      },
    },
    glow: {
      color: '#ff4646',
      label: 'Подсветка',
      onOpen(box) {
        ui.boxGlowHits = Math.round(BOX_GLOW_HITS * boxLevelPower(box.level));
        ui.boxGlowMaxHits = ui.boxGlowHits;
        ui.boxGlowDirty = true;
        ui.boxGlowFillStyleHits = -1;
      },
    },
    teleport: {
      color: '#b388ff',
      label: 'Телепорт',
      onOpen(box) {
        Jumper.boxes.teleport.teleportBlocks(box);
      },
    },
    infection: {
      color: '#2ecc40',
      label: 'Заражение',
      onOpen(box) {
        Jumper.boxes.infection.startInfection(box, box.level);
      },
    },
    purple: {
      color: COLOR_PURPLE,
      label: 'Фиолетовый',
      onOpen(box) {
        Jumper.boxes.purple.activatePurpleMode(box.level);
      },
    },
    brown: {
      color: COLOR_BROWN,
      label: 'Арканоид',
      onOpen(box) {
        Jumper.boxes.arcade.activateArcadeMode(box.level);
      },
    },
    white: {
      color: COLOR_WHITE,
      label: 'Белый',
      onOpen(box) {
        Jumper.boxes.white.activateWhiteMode(box.level);
      },
    },
    black: {
      color: COLOR_BLACK,
      label: 'Жизнь',
      onOpen(box) {
        Jumper.boxes.black.activateLife(box.level);
      },
    },
    bomb: {
      color: COLOR_BOMB,
      label: 'Бомба',
      staysOnMap: true,
      onOpen(box) {
        Jumper.boxes.bomb.startBomb(box, box.level);
      },
    },
    lightning: {
      color: COLOR_LIGHTNING_BOX,
      label: 'Молния',
      onOpen(box) {
        Jumper.boxes.lightning.activateLightning(box.level);
      },
    },
    last: {
      color: COLOR_LAST_BOX,
      label: 'Последний удар',
      onOpen(box) {
        Jumper.boxes.last.activateLastStrike(box.level);
      },
    },
  };
  const ALL_BOX_SPAWN_POOL = ['miniballs', 'glow', 'teleport', 'infection', 'purple', 'brown', 'white', 'black', 'bomb', 'lightning', 'last'];
  const BOX_TYPE_IDS = new Set(ALL_BOX_SPAWN_POOL);
  // Телепорт не прокачивается: у него нет уровня.
  const UPGRADABLE_BOX_TYPES = ALL_BOX_SPAWN_POOL.filter((type) => type !== 'teleport');
  const enabledBoxTypes = new Set();
  const openedBoxStats = { total: 0, byType: Object.create(null) };
  // Текущий уровень прокачки каждого типа ящика.
  const boxLevels = Object.create(null);
  // Счётчик изменений настроек ящиков: по нему панель на экране завершения
  // уровня понимает, что её нужно перерисовать.
  let boxStateVersion = 0;

  // Уровень прокачки типа ящика: 1..10.
  function getBoxLevel(type) {
    const value = boxLevels[type];
    if (typeof value !== 'number' || !Number.isFinite(value)) return BOX_LEVEL_MIN;
    return Math.min(BOX_LEVEL_MAX, Math.max(BOX_LEVEL_MIN, Math.trunc(value)));
  }

  // Ставит уровень прокачки типа ящика.
  function setBoxLevel(type, value) {
    if (!UPGRADABLE_BOX_TYPES.includes(type)) return getBoxLevel(type);
    const parsed = Math.trunc(Number(value));
    const lv = Math.min(
      BOX_LEVEL_MAX,
      Math.max(BOX_LEVEL_MIN, Number.isFinite(parsed) ? parsed : BOX_LEVEL_MIN)
    );
    boxLevels[type] = lv;
    boxStateVersion += 1;
    // Ящики этого типа, которые ещё лежат на карте, сразу получают новый
    // уровень: так настройка видна сразу, без перезапуска уровня.
    for (const box of level.boxes) {
      if (box.type === type) box.level = lv;
    }
    return lv;
  }

  // Повышает или понижает уровень прокачки типа ящика.
  function changeBoxLevel(type, delta) {
    const step = Math.trunc(Number(delta)) || 0;
    return setBoxLevel(type, getBoxLevel(type) + step);
  }

  // Возвращает номер изменения настроек ящиков.
  function getBoxStateVersion() {
    return boxStateVersion;
  }

  // Список всех типов ящиков с их уровнями — для панели настройки.
  function getBoxTypeList() {
    return ALL_BOX_SPAWN_POOL.map((type) => {
      const def = BOX_TYPES[type];
      return {
        id: type,
        label: def ? def.label : type,
        color: def ? def.color : BOX_COLOR_ACCENT,
        upgradable: UPGRADABLE_BOX_TYPES.includes(type),
        level: getBoxLevel(type),
      };
    });
  }

  // Нормализует список типов: all — все типы, none — ни одного.
  function normalizeBoxTypes(types) {
    if (types === 'all') return ALL_BOX_SPAWN_POOL.slice();
    if (types === 'none' || types === null || types === undefined) return [];

    const list = Array.isArray(types) ? types : String(types).split(',');
    const normalized = [];
    for (const rawType of list) {
      const type = String(rawType).trim().toLowerCase();
      if (BOX_TYPE_IDS.has(type) && !normalized.includes(type)) normalized.push(type);
    }
    return normalized;
  }

  // Обновляет пул генерации ящиков.
  function applyEnabledBoxTypes(types) {
    enabledBoxTypes.clear();
    for (const type of normalizeBoxTypes(types)) enabledBoxTypes.add(type);
    Jumper.boxes.spawnPool = ALL_BOX_SPAWN_POOL.filter((type) => enabledBoxTypes.has(type));
    return Jumper.boxes.spawnPool.slice();
  }

  // Переключает набор типов и сразу пересобирает текущий уровень.
  function setEnabledBoxTypes(types) {
    const pool = applyEnabledBoxTypes(types);
    if (Jumper.level && typeof Jumper.level.rebuildLevel === 'function') {
      Jumper.level.rebuildLevel();
    }
    return pool;
  }

  // Возвращает текущий набор включённых типов.
  function getEnabledBoxTypes() {
    return ALL_BOX_SPAWN_POOL.filter((type) => enabledBoxTypes.has(type));
  }

  // Сбрасывает счётчики открытых ящиков перед новым уровнем.
  function resetOpenedStats() {
    openedBoxStats.total = 0;
    openedBoxStats.byType = Object.create(null);
  }

  // Возвращает состояние ящиков и активных эффектов для диагностики.
  function getDebugState() {
    return {
      enabled: getEnabledBoxTypes(),
      level: {
        number: level.number,
        mapCols: world.mapCols,
        mapWidth: Math.round(world.mapW),
        islands: level.islands.length,
        boxes: level.boxes.length,
        types: level.boxes.map((box) => box.type),
        blocks: level.blocks.length,
        // Прочные блоки и поставленные паттерны — для диагностики.
        durable: level.blocks.filter((b) => (b.maxHp === undefined ? 1 : b.maxHp) > 1).length,
        patterns: level.patterns.map((p) => p.name + '@' + p.col + ',' + p.row),
        // Паттерны, назначенные этому уровню вручную.
        assigned: level.patterns.filter((p) => p.explicit).map((p) => p.name),
      },
      opened: {
        total: openedBoxStats.total,
        byType: { ...openedBoxStats.byType },
      },
      levels: getBoxTypeList().reduce((acc, item) => {
        acc[item.id] = item.level;
        return acc;
      }, {}),
      active: {
        glowHits: ui.boxGlowHits,
        miniBalls: fx.miniBalls.length,
        miniBallsLeft: fx.miniBallsLeft,
        infection: !!fx.infection,
        purple: fx.purpleActive,
        arcadeBalls: fx.arcadeBalls.length,
        white: fx.whiteActive || !!fx.whiteImpact,
        lives: fx.lives,
        bomb: !!fx.bomb,
        bombCircles: fx.bombCircles.length,
        bombShards: fx.bombShards.length,
        lightning: Jumper.ability.isEnabled(),
        lightningTimeLeft: Math.round(Jumper.ability.timeLeft()),
        lastStrike: fx.lastStrike ? fx.lastStrike.phase : null,
      },
    };
  }

  // По умолчанию ящики есть на каждом уровне. Ограничить набор можно
  // параметром ?boxes=purple или ?boxes=purple,white, отключить — ?boxes=none.
  const requestedBoxTypes = new URLSearchParams(window.location.search).get('boxes');
  applyEnabledBoxTypes(requestedBoxTypes === null ? 'all' : requestedBoxTypes);

  // Есть ли вообще куда ящику поменяться: текущий тип не повторяется.
  function hasChangeTarget(box) {
    for (const type of BOX_COLOR_CHANGE_POOL) {
      if (type !== box.type) return true;
    }
    return false;
  }

  // Типы, в которые ящик может превратиться: текущий тип не повторяется.
  // Сначала берём только разрешённые (?boxes=...), но если среди них не
  // осталось ни одного варианта, берём любой: ящик обязан менять цвет,
  // иначе игрок не понимает, что он стареет.
  function changePool(box) {
    const pool = [];
    for (const type of BOX_COLOR_CHANGE_POOL) {
      if (type === box.type) continue;
      if (enabledBoxTypes.has(type)) pool.push(type);
    }
    if (pool.length > 0) return pool;
    for (const type of BOX_COLOR_CHANGE_POOL) {
      if (type !== box.type) pool.push(type);
    }
    return pool;
  }

  // Сколько живёт ящик до смены типа: базовое время плюс случайная
  // добавка. У каждого ящика своё время, поэтому ящики стареют не
  // одновременно и мигают вразнобой.
  function rollLifetime() {
    return BOX_COLOR_CHANGE_MS + Math.random() * BOX_COLOR_CHANGE_RANDOM_MS;
  }

  // Ящик не стареет, если он уже взведён: у бомбы горит фитиль.
  // Также не стареет ящик, которому некуда меняться.
  // Без корректного времени рождения отсчёт бессмысленен: такой ящик
  // менялся бы каждый кадр, поэтому считаем его только что родившимся.
  function isAging(box) {
    if (box.armed) return false;
    if (typeof box.born !== 'number' || !Number.isFinite(box.born)) {
      box.born = ui.nowMs;
      return false;
    }
    if (typeof box.lifetime !== 'number' || !Number.isFinite(box.lifetime)) {
      box.lifetime = rollLifetime();
    }
    if (typeof box.blinkPhase !== 'number') box.blinkPhase = 0;
    if (typeof box.blinkOffset !== 'number') box.blinkOffset = Math.random();
    return hasChangeTarget(box);
  }

  // Сколько миллисекунд осталось до смены цвета ящика.
  // null — ящик не меняет цвет.
  function timeToChange(box) {
    if (!isAging(box)) return null;
    return Math.max(0, box.lifetime - (ui.nowMs - box.born));
  }

  // Меняет цвет и тип ящиков, которые вовремя не взяли.
  // dt — шаг физики: по нему копится фаза мигания.
  function updateBoxes(dt) {
    const now = ui.nowMs;
    for (const box of level.boxes) {
      if (!isAging(box)) continue;
      const left = Math.max(0, box.lifetime - (now - box.born));

      // Мигание: фаза копится по текущему темпу, поэтому строб идёт
      // ровно с той частотой, которую задаёт закон, и не сбивается
      // на быстрых фазах, как было бы при пересчёте по общему времени.
      if (left <= BOX_COLOR_WARN_MS) {
        const rate = blinkRate(BOX_COLOR_WARN_MS - left, BOX_COLOR_WARN_MS);
        box.blinkPhase = (box.blinkPhase + (dt / 1000) * rate) % 1;
      }
      if (left > 0) continue;

      // Новый тип всегда отличается от текущего.
      const pool = changePool(box);
      if (pool.length === 0) {
        box.born = now;
        box.lifetime = rollLifetime();
        continue;
      }
      const oldType = BOX_TYPES[box.type];
      const oldColor = oldType ? oldType.color : null;
      box.type = pool[Math.floor(Math.random() * pool.length)];
      // У нового типа своя прокачка: ящик получает текущий уровень этого типа.
      box.level = getBoxLevel(box.type);
      // Отсчёт начинается заново: ящик может менять цвет несколько раз.
      // Новое время жизни и новая фаза мигания — чтобы ящики не
      // синхронизировались между собой.
      box.born = now;
      box.lifetime = rollLifetime();
      box.blinkPhase = 0;
      box.blinkOffset = Math.random();

      // Небольшая вспышка в старом цвете показывает, что ящик сменился.
      const cx = box.x + box.width / 2;
      const cy = box.y + box.height / 2;
      for (let i = 0; i < 10; i++) {
        const angle = Math.random() * Math.PI * 2;
        const speed = 40 + Math.random() * 120;
        fx.particles.push({
          x: cx,
          y: cy,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 30,
          life: PARTICLE_LIFE_MS,
          born: now,
          size: 2 + Math.random() * 2,
          color: oldColor || PARTICLE_COLORS[0],
        });
      }
    }
  }

  // Удаляет ящик с карты и активирует его эффект.
  function openBox(box) {
    // Взорванная бомба повторно не запускается.
    if (box.armed) return;

    openedBoxStats.total += 1;
    openedBoxStats.byType[box.type] = (openedBoxStats.byType[box.type] || 0) + 1;

    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    const count = 22;
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 60 + Math.random() * 160;
      fx.particles.push({
        x: cx,
        y: cy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 40,
        life: PARTICLE_LIFE_MS,
        born: ui.nowMs,
        size: 2 + Math.random() * 3,
        color: PARTICLE_COLORS[Math.floor(Math.random() * PARTICLE_COLORS.length)],
      });
    }
    const type = BOX_TYPES[box.type];
    // Бомба остаётся на карте до взрыва.
    if (!type || !type.staysOnMap) {
      const idx = level.boxes.indexOf(box);
      if (idx !== -1) level.boxes.splice(idx, 1);
    }

    if (type && type.onOpen) type.onOpen(box);
  }

  Jumper.boxes.types = BOX_TYPES;
  Jumper.boxes.setEnabledBoxTypes = setEnabledBoxTypes;
  Jumper.boxes.getEnabledBoxTypes = getEnabledBoxTypes;
  Jumper.boxes.resetOpenedStats = resetOpenedStats;
  Jumper.boxes.getDebugState = getDebugState;
  Jumper.boxes.openBox = openBox;
  Jumper.boxes.updateBoxes = updateBoxes;
  Jumper.boxes.timeToChange = timeToChange;
  Jumper.boxes.getBoxLevel = getBoxLevel;
  Jumper.boxes.setBoxLevel = setBoxLevel;
  Jumper.boxes.changeBoxLevel = changeBoxLevel;
  Jumper.boxes.getBoxTypeList = getBoxTypeList;
  Jumper.boxes.getBoxStateVersion = getBoxStateVersion;
})();
