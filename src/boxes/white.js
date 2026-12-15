window.Jumper = window.Jumper || {};

(() => {
  const {
    WHITE_MODE_CHARGES,
    WHITE_RADIUS_MULTIPLIER,
    WHITE_PENETRATION_RATIO,
    WHITE_PENETRATION_EASING,
    WHITE_PENETRATION_STOP_DISTANCE,
    WHITE_DOT_RADIUS,
    WHITE_DRILL_LEAD,
    WHITE_DRILL_HALF_WIDTH,
    WHITE_DRILL_MAX_STEP,
    WHITE_DRILL_SPARKS,
    WHITE_DRILL_SPARK_SPEED,
    WHITE_DRILL_SPARK_LIFE,
    WHITE_DRILL_GLOW_RADIUS,
    DAMAGE_DRILL,
    fallHeightPx,
    boxLevelPower,
    boxLevelSizeScale,
    COLOR_WHITE,
  } = Jumper.config;
  const { level, fx, ui, ball, world } = Jumper.state;
  const { ctx } = Jumper;

  Jumper.boxes = Jumper.boxes || {};

  // ===
  // Включает белый режим. level — уровень прокачки ящика: срабатываний
  // больше, радиус взрыва шире.
  function activateWhiteMode(level) {
    const power = boxLevelPower(level);
    const size = boxLevelSizeScale(level);
    fx.whiteActive = true;
    fx.whiteCharges = Math.max(1, Math.round(WHITE_MODE_CHARGES * power));
    fx.whiteRadiusMultiplier = WHITE_RADIUS_MULTIPLIER * size;
    fx.whiteImpact = null;
  }

  // Выключает белый режим.
  function deactivateWhiteMode() {
    fx.whiteActive = false;
    fx.whiteCharges = 0;
    fx.whiteImpact = null;
  }

  // Возвращает увеличенный радиус текущего кратера с учётом бонуса.
  function damageRadius(power, rxIndex, ryIndex) {
    const cell = Jumper.utils.cellSize();
    const radii = Jumper.upgrades.craterRadii(power, rxIndex, ryIndex, cell);
    return Math.max(radii.rx, radii.ry) * fx.whiteRadiusMultiplier;
  }

  // Проверяет, есть ли под указанной высотой опора для отскока.
  function hasSupportBelow(y) {
    const minX = ball.x - ball.radius;
    const maxX = ball.x + ball.radius;

    for (const b of level.blocks) {
      if (b.y <= y) continue;
      if (b.x + b.width <= minX || b.x >= maxX) continue;
      return true;
    }

    for (const b of level.boxes) {
      if (b.y <= y) continue;
      if (b.x + b.width <= minX || b.x >= maxX) continue;
      return true;
    }

    // Платформы чёрного ящика тоже держат шарика.
    for (const p of level.platforms) {
      if (p.y <= y) continue;
      if (p.x + p.width <= minX || p.x >= maxX) continue;
      return true;
    }

    // Острова держат шарика не хуже блоков.
    for (const isl of level.islands) {
      if (isl.y <= y) continue;
      if (isl.x + isl.width <= minX || isl.x >= maxX) continue;
      return true;
    }

    return false;
  }

  // Возвращает верх острова, если точка оказалась внутри него, иначе null.
  function islandTopAt(x, y) {
    for (const isl of level.islands) {
      if (y <= isl.y) continue;
      if (y >= isl.y + isl.height) continue;
      if (x + WHITE_DRILL_HALF_WIDTH <= isl.x) continue;
      if (x - WHITE_DRILL_HALF_WIDTH >= isl.x + isl.width) continue;
      return isl.y;
    }
    return null;
  }

  // Выпускает белые искры из бура.
  function spawnDrillSparks(tipY, count) {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = WHITE_DRILL_SPARK_SPEED * (0.4 + Math.random() * 0.8);
      fx.particles.push({
        x: ball.x + (Math.random() - 0.5) * 8,
        y: tipY,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 40,
        life: WHITE_DRILL_SPARK_LIFE,
        born: ui.nowMs,
        size: 1.5 + Math.random() * 2.5,
        color: COLOR_WHITE,
      });
    }
  }

  // Уничтожает блоки, которых касается бур, и выдаёт искры.
  function drillBlocks(impact) {
    const tipY = ball.y + ball.radius + WHITE_DRILL_LEAD;
    const cell = Jumper.utils.cellSize();
    const topY = world.groundTopY;
    const entryRow = Math.floor((impact.block.y - topY) / cell);
    const row = Math.floor((tipY - topY) / cell);
    const col = Math.round(ball.x / cell);

    // Сканируем блоки только когда бур входит в новую строку или уходит в соседнюю колонку.
    const colChanged = col !== impact.drillCol;
    impact.drillCol = col;

    let destroyed = 0;
    if (!impact.drillStarted || colChanged || row > impact.drillRow) {
      let fromRow;
      if (!impact.drillStarted) {
        // Первый шаг: бур входит в ряд, с которого начался вход.
        fromRow = entryRow;
      } else if (colChanged) {
        // Ушли в соседнюю колонку — проверяем текущий ряд заново.
        fromRow = row;
      } else {
        fromRow = impact.drillRow + 1;
      }
      impact.drillStarted = true;
      impact.drillRow = Math.max(impact.drillRow, row);
      const minX = ball.x - WHITE_DRILL_HALF_WIDTH;
      const maxX = ball.x + WHITE_DRILL_HALF_WIDTH;
      const fromY = topY + fromRow * cell;

      destroyed = Jumper.utils.removeBlocks((b) => {
        if (b.y < fromY) return false; // выше пройденных строк
        if (b.y > tipY) return false;  // ниже бура
        return b.x < maxX && b.x + b.width > minX;
      }, false, DAMAGE_DRILL, null, {
        fallHeight: fallHeightPx(impact.entrySpeed),
      }).destroyed;
    }

    spawnDrillSparks(tipY, WHITE_DRILL_SPARKS + (destroyed > 0 ? WHITE_DRILL_SPARKS : 0));
    return tipY;
  }

  // Завершает текущий удар и расходует одно срабатывание.
  function triggerImpact(cx, cy, bounceY, bounceSpeed) {
    const impact = fx.whiteImpact;
    if (!impact) return null;

    const speed = bounceSpeed === undefined
      ? (impact.entrySpeed !== undefined ? impact.entrySpeed : Math.max(ball.vy, 0))
      : bounceSpeed;

    fx.whiteImpact = null;
    fx.whiteCharges = Math.max(0, fx.whiteCharges - 1);
    if (fx.whiteCharges === 0) fx.whiteActive = false;

    return {
      cx,
      cy,
      power: impact.power,
      rxIndex: impact.rxIndex,
      ryIndex: impact.ryIndex,
      bounceY,
      bounceSpeed: speed,
      // Высота падения шарика: по ней считается множитель за одинокие блоки.
      fallHeight: fallHeightPx(impact.entrySpeed),
      penetrationHeight: Math.max(0, ball.y - impact.surfaceY),
      entryVx: impact.entryVx,
      radiusMultiplier: impact.radiusMultiplier,
    };
  }

  // ===
  // Начинает проникновение шарика в блок.
  function beginImpact(target, hitPower) {
    if (fx.whiteImpact) return updateImpact();

    const m = Jumper.bonuses.getBonusAxes();
    const radius = damageRadius(hitPower, m.rxIndex, m.ryIndex);
    const surfaceY = target.y - ball.radius;
    const targetY = target.y + radius * WHITE_PENETRATION_RATIO;
    fx.whiteImpact = {
      block: target,
      power: hitPower,
      rxIndex: m.rxIndex,
      ryIndex: m.ryIndex,
      radius,
      radiusMultiplier: fx.whiteRadiusMultiplier,
      surfaceY,
      targetY,
      remaining: Math.max(0, targetY - surfaceY),
      entrySpeed: Math.max(ball.vy, 0),
      entryVx: ball.vx,
      drillRow: -1,
      drillCol: -1,
      drillStarted: false,
    };

    // Вход начинается строго с поверхности блока без управления.
    ball.y = surfaceY;
    ball.vy = 0;

    // На последнем блоке взрыв сразу возвращает шарику на опору.
    if (!hasSupportBelow(target.y)) {
      return triggerImpact(
        target.x + target.width / 2,
        target.y,
        surfaceY
      );
    }

    return null;
  }

  // Проверяет глубину проникновения, бурит блоки и взрывает блок при достижении цели.
  function updateImpact() {
    const impact = fx.whiteImpact;
    if (!impact) return null;

    const target = impact.block;

    const remainingBefore = impact.remaining;
    // Бур замедляется плавно и не перепрыгивает целые ряды блоков за шаг.
    const movement = Math.min(
      remainingBefore - remainingBefore * WHITE_PENETRATION_EASING,
      WHITE_DRILL_MAX_STEP
    );
    impact.remaining = remainingBefore - movement;

    const rawHorizontal = impact.entrySpeed > 0
      ? impact.entryVx * (movement / impact.entrySpeed)
      : impact.entryVx;
    const horizontalSpeed = Math.max(
      -WHITE_DRILL_MAX_STEP,
      Math.min(WHITE_DRILL_MAX_STEP, rawHorizontal)
    );

    ball.vx = horizontalSpeed;
    ball.x += horizontalSpeed;
    ball.y = impact.targetY - impact.remaining;
    ball.vy = movement;

    // Бур уничтожает блоки, через которые проходит шарик.
    const tipY = drillBlocks(impact);

    // Бур не проходит сквозь неразрушаемый остров.
    const islandTop = islandTopAt(ball.x, tipY);
    if (islandTop !== null) {
      ball.y = islandTop - ball.radius;
      return triggerImpact(
        target.x + target.width / 2,
        islandTop,
        islandTop - ball.radius
      );
    }

    // Под точкой бурения больше нет опоры — взрыв на текущей глубине.
    if (!hasSupportBelow(tipY)) {
      return triggerImpact(
        target.x + target.width / 2,
        ball.y,
        target.y - ball.radius
      );
    }

    if (impact.remaining <= WHITE_PENETRATION_STOP_DISTANCE) {
      ball.y = impact.targetY;
      ball.vy = 0;
      return triggerImpact(
        target.x + target.width / 2,
        impact.targetY,
        null
      );
    }

    return null;
  }

  // Рисует белую точку в центре шарика.
  function drawWhiteDot(cam) {
    if (!fx.whiteActive) return;

    ctx.beginPath();
    ctx.arc(ball.x, ball.y + cam, WHITE_DOT_RADIUS, 0, Math.PI * 2);
    ctx.fillStyle = COLOR_WHITE;
    ctx.fill();
  }

  // Рисует свечение бура на конце шарика.
  function drawDrill(cam) {
    if (!fx.whiteImpact) return;

    const tipY = ball.y + ball.radius + WHITE_DRILL_LEAD + cam;

    ctx.globalAlpha = 0.22;
    ctx.fillStyle = COLOR_WHITE;
    ctx.beginPath();
    ctx.arc(ball.x, tipY, WHITE_DRILL_GLOW_RADIUS, 0, Math.PI * 2);
    ctx.fill();

    ctx.globalAlpha = 0.95;
    ctx.beginPath();
    ctx.arc(ball.x, tipY, 3, 0, Math.PI * 2);
    ctx.fill();

    ctx.globalAlpha = 1;
  }

  Jumper.boxes.white = {
    activateWhiteMode,
    deactivateWhiteMode,
    damageRadius,
    beginImpact,
    updateImpact,
    drawWhiteDot,
    drawDrill,
  };
})();
