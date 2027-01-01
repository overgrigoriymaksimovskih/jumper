window.Jumper = window.Jumper || {};

(() => {
  const {
    JUMP_CHAIN_HEIGHT,
    BONUS_ZONE_BOTTOM_CELLS,
    BONUS_MIN_DIST_TO_BLOCKS,
    BONUS_MAX_ACTIVE,
    BONUS_SLOT_COUNT,
    BONUS_MIN_DIST_PX,
    BONUS_SPAWN_MIN_MS,
    BONUS_SPAWN_MAX_MS,
    BONUS_MULTIPLIERS,
    BONUS_MULTIPLIER_JUMPS,
    BONUS_HEIGHT_PEAK_PROB,
    BONUS_MULTIPLIER_WEIGHTS,
    BONUS_LIFETIME_MS,
    BONUS_EXPIRE_WARN_MS,
    BONUS_REACH_SAFETY,
    MAX_JUMPS,
    GRAVITY,
    blinkRate,
    BONUS_SPAWN_POOL,
  } = Jumper.config;
  const { world, level, ball, bonuses, ui } = Jumper.state;

  // Общие объекты: переиспользуются, чтобы не мусорить в куче каждый кадр.
  const axes = { rxIndex: 0, ryIndex: 0 };

  // Возвращает индексы усилителя по осям: 0 — без усилителя, дальше по
  // порядку BONUS_MULTIPLIERS (x2, x3, x4). Индекс задаёт строку таблицы
  // радиуса кратера.
  function getBonusAxes() {
    const b = bonuses.on;
    if (!b) {
      axes.rxIndex = 0;
      axes.ryIndex = 0;
      return axes;
    }
    const index = (b.multIndex || 0) + 1;
    if (b.type === 'both') {
      axes.rxIndex = index;
      axes.ryIndex = index;
      return axes;
    }
    if (b.type === 'width') {
      axes.rxIndex = index;
      axes.ryIndex = 0;
      return axes;
    }
    axes.rxIndex = 0;
    axes.ryIndex = index;
    return axes;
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

  // Убирает усилители, которые провисели своё время: если их не взяли,
  // они исчезают, а перед исчезновением мигают.
  // dt — шаг физики: по нему копится фаза мигания.
  function updateBonuses(dt) {
    const now = ui.nowMs;
    for (let i = bonuses.active.length - 1; i >= 0; i--) {
      const b = bonuses.active[i];
      const left = BONUS_LIFETIME_MS - (now - b.born);
      if (left <= 0) {
        bonuses.active.splice(i, 1);
        continue;
      }
      // Мигание перед исчезновением: фаза копится по темпу, поэтому
      // строб идёт ровно с заданной частотой.
      if (left <= BONUS_EXPIRE_WARN_MS) {
        const rate = blinkRate(BONUS_EXPIRE_WARN_MS - left, BONUS_EXPIRE_WARN_MS);
        b.blinkPhase = (b.blinkPhase + (dt / 1000) * rate) % 1;
        b.blinking = true;
      }
    }
  }

  // Самая высокая точка, до которой шарик может долететь от текущего места:
  // текущий подъём плюс прыжки, которые ещё остались. С запасом: игрок
  // редко жмёт в самых вершинах, поэтому усилитель должен быть достижим
  // не впритык.
  function reachableTopY() {
    const used = Math.max(0, Math.min(MAX_JUMPS, MAX_JUMPS - ball.jumpsLeft));
    const riseLeft = JUMP_CHAIN_HEIGHT[MAX_JUMPS - 1]
      - (used > 0 ? JUMP_CHAIN_HEIGHT[used - 1] : 0);
    let topY = ball.y - ball.radius;
    if (ball.vy < 0) {
      const apex = ball.y - ball.radius - (ball.vy * ball.vy) / (2 * GRAVITY);
      topY = Math.min(topY, apex);
    }
    return topY - riseLeft * BONUS_REACH_SAFETY;
  }

  // Масштаб целей появления: если шарик не допрыгнет до самой верхней цели
  // (x4), все цели опускаются пропорционально. Так они остаются на разных
  // высотах, и каждый усилитель остаётся достижимым.
  function heightScale() {
    const topHeight = JUMP_CHAIN_HEIGHT[JUMP_CHAIN_HEIGHT.length - 1];
    const reachHeight = world.groundTopY - reachableTopY();
    if (reachHeight >= topHeight) return 1;
    return Math.max(0.3, reachHeight / topHeight);
  }

  // Высота, на которой появляется усилитель с данным множителем: чем
  // больше коэффициент, тем выше. Задана цепочкой прыжков: x2 — второй
  // прыжок, x3 — третий, x4 — четвёртый. Цели опускаются, если шарик не
  // допрыгнет до них.
  function targetHeight(multIndex, scale) {
    const jumps = Math.max(1, Math.min(
      JUMP_CHAIN_HEIGHT.length,
      BONUS_MULTIPLIER_JUMPS[multIndex] || JUMP_CHAIN_HEIGHT.length
    ));
    return world.groundTopY - JUMP_CHAIN_HEIGHT[jumps - 1] * scale;
  }

  // Высота самого сильного усилителя (x4): верх полосы появления.
  function topHeight() {
    return targetHeight(BONUS_MULTIPLIER_JUMPS.length - 1, heightScale());
  }

  // Нижняя граница полосы появления множителя: для самого слабого это низ
  // зоны над стеной, для остальных — высота предыдущего, более слабого
  // прыжка. Полосы не пересекаются, поэтому сильный множитель всегда
  // выше слабого.
  function bandBottom(multIndex, scale) {
    if (multIndex <= 0) {
      return world.groundTopY - BONUS_ZONE_BOTTOM_CELLS * Jumper.utils.cellSize();
    }
    return targetHeight(multIndex - 1, scale);
  }

  // Высота появления: в BONUS_HEIGHT_PEAK_PROB случаев усилитель стоит
  // ровно на высоте своего прыжка, остальное время — ниже, в своей полосе.
  // Полоса подрезается по разрешённой зоне: выше достижимого предела
  // усилитель не ставится, но и остальные множители не слипаются на
  // одной высоте.
  function pickHeight(multIndex, minY, maxY, scale) {
    let top = targetHeight(multIndex, scale);
    let bottom = bandBottom(multIndex, scale);
    if (top < minY) top = minY;
    if (bottom < minY) bottom = minY;
    if (top > maxY) top = maxY;
    if (bottom > maxY) bottom = maxY;
    if (bottom > top) bottom = top;

    let y = top;
    if (Math.random() >= BONUS_HEIGHT_PEAK_PROB) {
      y = bottom + Math.random() * (top - bottom);
    }
    return y;
  }

  // Множитель выбирается по весам: сильный выпадает реже слабого.
  function pickMultiplierIndex() {
    const weights = BONUS_MULTIPLIER_WEIGHTS;
    let total = 0;
    for (let i = 0; i < weights.length; i++) total += weights[i];
    let roll = Math.random() * total;
    for (let i = 0; i < weights.length; i++) {
      roll -= weights[i];
      if (roll <= 0) return i;
    }
    return weights.length - 1;
  }

  // Спавнит бонус в доступной верхней зоне.
  function spawnBonus() {
    pruneOffscreen();
    if (bonuses.active.length >= BONUS_MAX_ACTIVE || bonuses.on) return;

    const radius = Jumper.utils.bonusRadius();
    const cell = Jumper.utils.cellSize();

    let topBlockY = Infinity;
    for (const b of level.blocks) {
      if (b.y < topBlockY) topBlockY = b.y;
    }

    // Полоса появления: сверху — высота цепочки прыжков, снизу — низ зоны
    // над стеной. Если шарик не допрыгнет до верхней цели, все цели
    // опускаются пропорционально.
    const scale = heightScale();
    const zoneTop = world.groundTopY
      - JUMP_CHAIN_HEIGHT[JUMP_CHAIN_HEIGHT.length - 1] * scale;
    const zoneBottom = world.groundTopY - BONUS_ZONE_BOTTOM_CELLS * cell;

    // Усилитель не должен висеть выше того, до чего шарик дотянется:
    // иначе он был бы недостижим и висел бы впустую.
    const minY = Math.max(zoneTop, reachableTopY());
    const maxY = Math.min(
      zoneBottom - radius,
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

    // Множитель выбирается заранее: от него зависит высота появления.
    const multIndex = pickMultiplierIndex();
    const mult = BONUS_MULTIPLIERS[multIndex];

    for (let attempt = 0; attempt < 12; attempt++) {
      const slot = pool[Math.floor(Math.random() * pool.length)];
      const x = slot.left + Math.random() * Math.max(0, slot.right - slot.left);
      const y = pickHeight(multIndex, minY, maxY, scale);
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
      bonuses.active.push({
        x,
        y,
        type: typeId,
        mult,
        multIndex,
        // Отсчёт жизни: если усилитель не взяли, он исчезнет.
        born: ui.nowMs,
        // Фаза мигания перед исчезновением: своя у каждого усилителя.
        blinkPhase: 0,
        blinkOffset: Math.random(),
        blinking: false,
      });
      return;
    }
  }

  // Подбирает бонус касанием шарика.
  function pickBonus(b) {
    if (Jumper.state.level.achievements) Jumper.state.level.achievements.stats.bonuses++;
    const idx = bonuses.active.indexOf(b);
    if (idx !== -1) bonuses.active.splice(idx, 1);
    bonuses.on = { type: b.type, mult: b.mult, multIndex: b.multIndex };
  }

  // Назначает новую задержку появления бонуса.
  function resetBonusTimer() {
    bonuses.spawnTimer =
      BONUS_SPAWN_MIN_MS + Math.random() * (BONUS_SPAWN_MAX_MS - BONUS_SPAWN_MIN_MS);
  }

  Jumper.bonuses = {
    getBonusAxes,
    spawnBonus,
    pickBonus,
    resetBonusTimer,
    pruneOffscreen,
    updateBonuses,
    topHeight,
  };
})();
