window.Jumper = window.Jumper || {};

(() => {
  const { POWER_REF_HEIGHT, BONUS_ZONE_TOP_CELLS, BONUS_ZONE_BOTTOM_CELLS, BONUS_MIN_DIST_TO_BLOCKS, BONUS_MAX_ACTIVE, BONUS_SLOT_COUNT, BONUS_MIN_DIST_PX, BONUS_SPAWN_MIN_MS, BONUS_SPAWN_MAX_MS, BONUS_MULTIPLIERS, BONUS_MULTIPLIER_HEIGHT_SPREAD, BONUS_MULTIPLIER_HEIGHT_BASE, BONUS_MULTIPLIER_HEIGHT_RANGE, BONUS_SPAWN_POOL } = Jumper.config;
  const { world, level, ball, bonuses } = Jumper.state;

  // Общие объекты: переиспользуются, чтобы не мусорить в куче каждый кадр.
  const multipliers = { rxMult: 1, ryMult: 1 };
  const effective = { effW: 0, effH: 0 };

  // Возвращает множители бонуса по осям.
  function getBonusMultipliers() {
    const b = bonuses.on;
    if (!b) {
      multipliers.rxMult = 1;
      multipliers.ryMult = 1;
      return multipliers;
    }
    if (b.type === 'both') {
      multipliers.rxMult = b.mult;
      multipliers.ryMult = b.mult;
      return multipliers;
    }
    if (b.type === 'width') {
      multipliers.rxMult = b.mult;
      multipliers.ryMult = 1;
      return multipliers;
    }
    multipliers.rxMult = 1;
    multipliers.ryMult = b.mult;
    return multipliers;
  }

  // Переводит силу удара с учётом бонуса.
  function effectivePower(power) {
    const m = getBonusMultipliers();
    effective.effW = Math.round(power * m.rxMult);
    effective.effH = Math.round(power * m.ryMult);
    return effective;
  }

  // Бонус не должен попасть внутрь острова: туда шарик не достанет.
  function isBlockedByIsland(x, y) {
    const radius = Jumper.utils.bonusRadius();
    for (const isl of level.islands) {
      if (y + radius <= isl.y) continue;
      if (x + radius <= isl.x || x - radius >= isl.x + isl.width) continue;
      return true;
    }
    return false;
  }

  // Убирает усилители, ушедшие за край экрана: иначе они копятся вне поля
  // зрения, а новые всё равно не появляются.
  function pruneOffscreen() {
    const radius = Jumper.utils.bonusRadius();
    const left = world.cameraX - radius;
    const right = world.cameraX + world.canvasW + radius;
    for (let i = bonuses.active.length - 1; i >= 0; i--) {
      const b = bonuses.active[i];
      if (b.x < left || b.x > right || b.x < 0 || b.x > world.mapW) {
        bonuses.active.splice(i, 1);
      }
    }
  }

  // Множитель выбирается по высоте появления: у каждого множителя своя
  // «своя» высота в зоне, поэтому сильный множитель чаще появляется выше,
  // а слабый — ниже. Индекс 0 — самый слабый множитель.
  function pickMultiplierIndex(y, minY, maxY) {
    const count = BONUS_MULTIPLIERS.length;
    if (count <= 1) return 0;
    const span = maxY - minY;
    // 0 — низ зоны, 1 — верх.
    const t = span > 0 ? Math.min(1, Math.max(0, (maxY - y) / span)) : 0;

    // Центры предпочтений: слабый множитель тянется к низу зоны, сильный —
    // к верху. В мире `y` растёт вниз, поэтому верх зоны — это `t` ближе к 1.
    const inner = 1 - BONUS_MULTIPLIER_HEIGHT_RANGE;
    const weights = [];
    let total = 0;
    for (let i = 0; i < count; i++) {
      const center = inner / 2 + i / (count - 1) * BONUS_MULTIPLIER_HEIGHT_RANGE;
      const d = (t - center) / BONUS_MULTIPLIER_HEIGHT_SPREAD;
      const weight = BONUS_MULTIPLIER_HEIGHT_BASE + Math.exp(-d * d);
      weights.push(weight);
      total += weight;
    }
    let roll = Math.random() * total;
    for (let i = 0; i < count; i++) {
      roll -= weights[i];
      if (roll <= 0) return i;
    }
    return count - 1;
  }

  // Спавнит бонус в доступной верхней зоне.
  function spawnBonus() {
    pruneOffscreen();
    if (bonuses.active.length >= BONUS_MAX_ACTIVE || bonuses.on) return;

    const radius = Jumper.utils.bonusRadius();

    let topBlockY = Infinity;
    for (const b of level.blocks) {
      if (b.y < topBlockY) topBlockY = b.y;
    }

    // Зона появления — фиксированная полоса над стеной блоков (в клетках):
    // на любом устройстве бонус появляется на одной и той же высоте.
    const cell = Jumper.utils.cellSize();
    const viewTop = -world.cameraY;
    const viewBottom = viewTop + world.canvasH;

    let zoneTop = world.groundTopY - BONUS_ZONE_TOP_CELLS * cell;
    let zoneBottom = world.groundTopY - BONUS_ZONE_BOTTOM_CELLS * cell;

    // Полоса должна попадать в кадр: если она ушла выше, бонус появляется
    // у верхнего края кадра.
    if (zoneBottom < viewTop) {
      zoneTop = viewTop;
      zoneBottom = viewTop + BONUS_ZONE_BOTTOM_CELLS * cell;
    }

    const maxReachY = (ball.y - ball.radius) - POWER_REF_HEIGHT;

    const minY = Math.max(zoneTop + radius, viewTop + radius, maxReachY);
    const maxY = Math.min(
      zoneBottom - radius,
      viewBottom - radius,
      topBlockY - BONUS_MIN_DIST_TO_BLOCKS - radius,
      world.groundTopY - radius
    );
    if (maxY < minY) return;

    // По горизонтали бонус появляется только на карте: за её краем шарику
    // добраться нельзя. Видимая часть карты режется на слоты, чтобы
    // усилители не появлялись друг в друге и шли равномерно.
    const viewLeft = Math.max(world.cameraX, 0);
    const viewRight = Math.min(world.cameraX + world.canvasW, world.mapW);
    if (viewRight - viewLeft < radius * 2) return;

    const slots = [];
    const slotWidth = (viewRight - viewLeft) / BONUS_SLOT_COUNT;
    for (let i = 0; i < BONUS_SLOT_COUNT; i++) {
      const left = viewLeft + slotWidth * i + radius;
      const right = viewLeft + slotWidth * (i + 1) - radius;
      if (right < left) continue;
      slots.push({ left, right });
    }
    if (slots.length === 0) return;

    // Сначала пробуем слоты, где ещё нет усилителя.
    const freeSlots = slots.filter((slot) =>
      !bonuses.active.some((b) => b.x >= slot.left && b.x <= slot.right)
    );
    const pool = freeSlots.length > 0 ? freeSlots : slots;

    for (let attempt = 0; attempt < 12; attempt++) {
      const slot = pool[Math.floor(Math.random() * pool.length)];
      const x = slot.left + Math.random() * Math.max(0, slot.right - slot.left);
      const y = minY + Math.random() * (maxY - minY);
      if (isBlockedByIsland(x, y)) continue;

      // Усилители не слипаются: между ними держится минимальная дистанция.
      let tooClose = false;
      for (const b of bonuses.active) {
        const dx = b.x - x;
        const dy = b.y - y;
        if (dx * dx + dy * dy < BONUS_MIN_DIST_PX * BONUS_MIN_DIST_PX) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;

      const typeId = BONUS_SPAWN_POOL[Math.floor(Math.random() * BONUS_SPAWN_POOL.length)];
      const multIndex = pickMultiplierIndex(y, minY, maxY);
      const mult = BONUS_MULTIPLIERS[multIndex];
      bonuses.active.push({ x, y, type: typeId, mult, multIndex });
      return;
    }
  }

  // Подбирает бонус касанием шарика.
  function pickBonus(b) {
    const idx = bonuses.active.indexOf(b);
    if (idx !== -1) bonuses.active.splice(idx, 1);
    bonuses.on = { type: b.type, mult: b.mult, multIndex: b.multIndex };
  }

  // Назначает новую задержку появления бонуса.
  function resetBonusTimer() {
    bonuses.spawnTimer =
      BONUS_SPAWN_MIN_MS + Math.random() * (BONUS_SPAWN_MAX_MS - BONUS_SPAWN_MIN_MS);
  }

  Jumper.bonuses = { getBonusMultipliers, effectivePower, spawnBonus, pickBonus, resetBonusTimer, pruneOffscreen };
})();
