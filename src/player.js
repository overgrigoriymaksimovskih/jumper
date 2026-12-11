window.Jumper = window.Jumper || {};

(() => {
  const { GRAVITY, MAX_FALL_SPEED, MAX_AIR_SPEED, AIR_CONTROL, AIR_DAMPING, MAX_JUMPS, BOUNCE_COUNT, BOUNCE_RESTITUTION, BOUNCE_MIN_SPEED, POWER_MIN, POWER_MAX, POWER_REF_HEIGHT, ABILITY_CAMERA_BOTTOM_RATIO, ABILITY_CAMERA_EDGE_MARGIN, CAMERA_LERP, CAMERA_SOFT_FOLLOW, CAMERA_X_LERP, CAMERA_X_EDGE_MARGIN, BLACK_BOUNCE_VELOCITY, PARTICLE_GRAVITY, PARTICLE_TIME_SCALE, TRAIL_DURATION, TRAIL_FADE_ON_LAND, INDICATOR_SMOOTHING, LEVEL_SCREEN_SMOOTHING, FIXED_STEP_MS } = Jumper.config;
  const { world, level, fx, ui, ball, bonuses } = Jumper.state;

  // Плавно доводит процент на экране завершения.
  function updateLevelComplete() {
    ui.levelPercent += (ui.levelPercentTarget - ui.levelPercent) * LEVEL_SCREEN_SMOOTHING;
    if (Math.abs(ui.levelPercentTarget - ui.levelPercent) < 0.5) ui.levelPercent = ui.levelPercentTarget;
  }

  // Готовит шарик к отскоку от опоры.
  function prepareImpact() {
    if (!ball.touchedGround) {
      ball.touchedGround = true;
      ball.falling = false;
      ball.bouncesLeft = BOUNCE_COUNT;
    }
    // Оглушённый шарик не восстанавливает прыжки при касании опоры.
    if (!fx.ballStunned) ball.jumpsLeft = MAX_JUMPS;
  }
  // Завершает падение без отскока.
  function landAfterImpact() {
    ball.vy = 0;
    ball.airborne = false;
    ball.vx = 0;
    ui.activePointerId = null;
    ui.activeTapX = 0;
    ui.trailLife = TRAIL_DURATION / TRAIL_FADE_ON_LAND;
  }

  // Применяет готовую скорость отскока.
  function applyBounce(upwardSpeed) {
    if (ball.bouncesLeft > 0) {
      ball.vy = -Math.max(upwardSpeed, BOUNCE_MIN_SPEED);
      ball.bouncesLeft -= 1;
    } else {
      landAfterImpact();
    }
  }

  // Выполняет обычный вертикальный отскок или посадку.
  function bounceAfterImpact() {
    if (ball.vy > 0) {
      applyBounce(Math.max(ball.vy * BOUNCE_RESTITUTION, BOUNCE_MIN_SPEED));
    } else {
      landAfterImpact();
    }
  }

  // Взрывает блок в точке проникновения и отправляет шарик в отскок.
  function applyWhiteImpact(explosion) {
    prepareImpact();

    if (ui.boxGlowHits > 0) ui.boxGlowHits -= 1;
    Jumper.combat.destroyCrater(
      explosion.cx,
      explosion.cy,
      explosion.power,
      explosion.rxIndex,
      explosion.ryIndex,
      explosion.radiusMultiplier
    );
    Jumper.boxes.arcade.spawnArcadeBall(explosion.cx, explosion.cy);

    bonuses.on = null;
    ball.power = POWER_MIN;
    ball.bouncesLeft = BOUNCE_COUNT;

    if (explosion.bounceY !== null) ball.y = explosion.bounceY;
    ball.vx = explosion.entryVx;

    const normalBounceSpeed = Math.max(
      explosion.bounceSpeed * BOUNCE_RESTITUTION,
      BOUNCE_MIN_SPEED
    );
    const bounceSpeed = Math.sqrt(
      normalBounceSpeed * normalBounceSpeed +
      2 * GRAVITY * explosion.penetrationHeight
    );
    applyBounce(bounceSpeed);
  }

  // Не даёт шарику выйти за боковые границы карты.
  function clampBallX() {
    if (ball.x - ball.radius < 0) {
      ball.x = ball.radius;
      ball.vx = 0;
    }
    if (ball.x + ball.radius > world.mapW) {
      ball.x = world.mapW - ball.radius;
      ball.vx = 0;
    }
  }

  // Неразрушаемые острова отталкивают шарика сбоку: сквозь стену он не проходит.
  function resolveIslandSides(prevX) {
    if (level.islands.length === 0) return;
    const top = ball.y - ball.radius;
    const bottom = ball.y + ball.radius;

    for (const isl of level.islands) {
      if (bottom <= isl.y + 1) continue;
      if (top >= isl.y + isl.height) continue;
      if (ball.x + ball.radius <= isl.x || ball.x - ball.radius >= isl.x + isl.width) continue;

      // Шарик заходит в остров: выталкиваем его обратно, с той стороны,
      // откуда он пришёл.
      if (prevX + ball.radius <= isl.x) {
        ball.x = isl.x - ball.radius;
        ball.vx = -Math.abs(ball.vx);
      } else {
        ball.x = isl.x + isl.width + ball.radius;
        ball.vx = Math.abs(ball.vx);
      }
    }
  }

  // Черновик поиска опоры: переиспользуется, чтобы не создавать замыкания в кадре.
  const support = { block: null, kind: null, prevBottom: 0, bottom: 0 };

  // Ищет самый верхний блок под шариком среди кандидатов.
  function findSupport(list, kind) {
    for (const b of list) {
      const horiz = ball.x + ball.radius > b.x && ball.x - ball.radius < b.x + b.width;
      const vert = support.prevBottom <= b.y + b.height && support.bottom >= b.y;
      if (horiz && vert && (!support.block || b.y < support.block.y)) {
        support.block = b;
        support.kind = kind;
      }
    }
  }

  // Обновляет полёт, силу, хвост и столкновения шарика.
  function updateBall() {
    // Оглушённый шарик не прыгает, но летает и рулит как обычно.
    if (fx.ballStunned) ball.jumpsLeft = 0;

    const prevX = ball.x;
    if (!fx.whiteImpact) {
      if (ui.activePointerId !== null) {
        const dir = Jumper.utils.flightDirection();
        const targetVx = dir * MAX_AIR_SPEED;
        ball.vx += (targetVx - ball.vx) * AIR_CONTROL;
      } else {
        ball.vx *= AIR_DAMPING;
      }

      ball.x += ball.vx;
      // Острова не пропускают шарик сквозь себя.
      resolveIslandSides(prevX);
    }

    // --- Накопленная сила ---
    const rise = Math.max(0, (world.groundTopY - ball.radius * 2) - (ball.y - ball.radius));
    const powerByHeight = Math.round(
      POWER_MIN + (POWER_MAX - POWER_MIN) * Math.min(1, rise / POWER_REF_HEIGHT)
    );

    if (ball.vy < 0) {
      ball.power = powerByHeight;
      ball.falling = false;
    } else if (!ball.falling && !fx.whiteImpact) {
      ball.falling = true;
      ball.power = powerByHeight;
      if (fx.purpleEnding) {
        Jumper.boxes.purple.deactivatePurpleMode();
      }
    }
    // --- /Накопленная сила ---

    const last = Jumper.utils.lastTrailPoint();
    if (!last ||
        Math.abs(ball.x - last.x) > 3 ||
        Math.abs(ball.y - last.y) > 3) {
      Jumper.utils.pushTrailPoint(ball.x, ball.y, ui.nowMs);
    }
    Jumper.utils.trimTrail(ui.nowMs, ui.trailLife);

    clampBallX();

    if (!fx.purpleActive) {
      for (let i = bonuses.active.length - 1; i >= 0; i--) {
        const b = bonuses.active[i];
        const dx = ball.x - b.x;
        const dy = ball.y - b.y;
        const rr = ball.radius + Jumper.utils.bonusRadius();
        if (dx * dx + dy * dy <= rr * rr) {
          Jumper.bonuses.pickBonus(b);
        }
      }
    }

    const prevBottom = ball.y + ball.radius;

    ball.vy += GRAVITY;
    if (ball.vy > MAX_FALL_SPEED) {
      ball.vy = MAX_FALL_SPEED;
    }

    if (fx.whiteImpact) {
      const whiteExplosion = Jumper.boxes.white.updateImpact();
      if (whiteExplosion) applyWhiteImpact(whiteExplosion);
      clampBallX();
      return;
    }

    ball.y += ball.vy;
    const bottom = ball.y + ball.radius;

    if (ball.vy >= 0 && !fx.purpleActive) {
      support.block = null;
      support.kind = null;
      support.prevBottom = prevBottom;
      support.bottom = bottom;
      findSupport(level.blocks, 'block');
      findSupport(level.boxes, 'box');
      findSupport(level.platforms, 'platform');
      findSupport(level.islands, 'island');
      const topBlock = support.block;
      const topKind = support.kind;

      if (topBlock) {
        const hitPower = ball.power;

        if (topKind === 'platform') {
          ball.y = topBlock.y - ball.radius;
          prepareImpact();
          bonuses.on = null;
          ball.power = POWER_MIN;
          bounceAfterImpact();
          return;
        }

        if (topKind === 'island') {
          ball.y = topBlock.y - ball.radius;
          prepareImpact();

          // Остров не разрушается, но кратер вокруг него выбивает блоки.
          if (hitPower >= 1) {
            if (ui.boxGlowHits > 0) ui.boxGlowHits -= 1;
            const cx = topBlock.x + topBlock.width / 2;
            const cy = topBlock.y;
            const m = Jumper.bonuses.getBonusAxes();
            Jumper.combat.destroyCrater(cx, cy, hitPower, m.rxIndex, m.ryIndex);
            Jumper.boxes.arcade.spawnArcadeBall(cx, cy);
          }
          bonuses.on = null;
          ball.power = POWER_MIN;
          bounceAfterImpact();
          return;
        }

        if (topKind === 'block' && fx.whiteActive && hitPower >= 1) {
          const whiteExplosion = Jumper.boxes.white.beginImpact(topBlock, hitPower);
          if (!whiteExplosion) {
            prepareImpact();
            return;
          }
          applyWhiteImpact(whiteExplosion);
          return;
        }

        ball.y = topBlock.y - ball.radius;
        prepareImpact();

        if (topKind === 'box') {
          // Ящик открывается при любой силе удара: даже минимальный удар
          // его разбивает.
          Jumper.boxes.openBox(topBlock);
        } else if (hitPower >= 1) {
          if (ui.boxGlowHits > 0) ui.boxGlowHits -= 1;
          const cx = topBlock.x + topBlock.width / 2;
          const cy = topBlock.y;
          const m = Jumper.bonuses.getBonusAxes();
          Jumper.combat.destroyCrater(cx, cy, hitPower, m.rxIndex, m.ryIndex);
          Jumper.boxes.arcade.spawnArcadeBall(cx, cy);
        }
        bonuses.on = null;

        ball.power = POWER_MIN;

        bounceAfterImpact();
      } else if (bottom >= world.canvasH) {
        const platform = Jumper.boxes.black.useLife(ball.x);
        if (platform) {
          ball.y = world.canvasH - ball.radius;
          prepareImpact();
          ball.vy = BLACK_BOUNCE_VELOCITY;
          ball.power = POWER_MIN;
        } else if (!Jumper.boxes.last.handleBallFall()) {
          Jumper.level.showLevelComplete();
        }
      }
    } else if (ball.vy >= 0 && fx.purpleActive && bottom >= world.canvasH) {
      ball.y = world.canvasH - ball.radius;
      // Прыжок от дна в фиолетовом режиме: чем выше прокачка ящика,
      // тем ниже прыжок.
      ball.vy = Jumper.boxes.purple.bounceVelocity();
    }
  }

  // Обновляет движение и жизнь частиц.
  function updateParticles(dt) {
    for (let i = fx.particles.length - 1; i >= 0; i--) {
      const p = fx.particles[i];
      p.vy += PARTICLE_GRAVITY;
      p.x += p.vx * (dt * PARTICLE_TIME_SCALE);
      p.y += p.vy * (dt * PARTICLE_TIME_SCALE);
      if (ui.nowMs - p.born > p.life) {
        fx.particles.splice(i, 1);
      }
    }
  }

  // Запускает появление бонуса по таймеру.
  function updateBonusSpawning(dt) {
    bonuses.spawnTimer -= dt;
    if (bonuses.spawnTimer <= 0) {
      Jumper.bonuses.spawnBonus();
      Jumper.bonuses.resetBonusTimer();
    }
    // Усилители, которые провисели своё время, исчезают.
    Jumper.bonuses.updateBonuses(dt);
  }

  // Плавно обновляет радиус индикатора силы.
  function updateIndicator() {
    const m = Jumper.bonuses.getBonusAxes();
    const radii = Jumper.upgrades.craterRadii(
      ball.power,
      m.rxIndex,
      m.ryIndex,
      Jumper.utils.cellSize()
    );
    const targetRadius = Math.max(radii.rx, radii.ry);
    ui.indicatorRadius += (targetRadius - ui.indicatorRadius) * INDICATOR_SMOOTHING;
    if (Math.abs(targetRadius - ui.indicatorRadius) < 0.5) ui.indicatorRadius = targetRadius;
  }

  // Горизонтальная камера: карта шире экрана, камера едет за шариком.
  // followX — точка, за которой едет камера; по умолчанию сам шарик.
  function updateCameraX(followX) {
    const x = followX === undefined ? ball.x : followX;
    const bounds = Jumper.utils.cameraXBounds();
    if (bounds.max <= bounds.min) {
      // Карта уже помещается в экран: она стоит по центру.
      world.cameraX = bounds.min;
      return;
    }

    const margin = CAMERA_X_EDGE_MARGIN;
    const left = world.cameraX + margin;
    const right = world.cameraX + world.canvasW - margin;

    // Шарик у края экрана: камера переезжает мгновенно, чтобы он не пропал.
    if (x < left || x > right) {
      const wanted = x < left
        ? x - margin
        : x - world.canvasW + margin;
      world.cameraX = Math.max(bounds.min, Math.min(bounds.max, wanted));
      return;
    }

    // Иначе камера мягко догоняет шарик и держит его ближе к центру.
    const target = Math.max(bounds.min, Math.min(bounds.max, x - world.canvasW / 2));
    world.cameraX += (target - world.cameraX) * CAMERA_X_LERP;
  }

  // Кадр прицела: камера показывает дугу полёта целиком, если она влезает
  // в экран. Если дуга длиннее экрана (квадрат стоит высоко, а стена внизу),
  // камера показывает конец дуги — место, куда придётся снаряд.
  function abilityAimFrame() {
    const a = fx.ability;
    const bounds = a.aiming && a.aim.power > 0
      ? Jumper.ability.trajectoryBounds()
      : null;
    if (!bounds) {
      // Замаха нет: квадрат стоит на своём месте, сверху место для замаха.
      return {
        x: ball.x,
        y: world.canvasH * ABILITY_CAMERA_BOTTOM_RATIO - ball.y,
        snap: true,
      };
    }
    const margin = ABILITY_CAMERA_EDGE_MARGIN;
    // Камера, при которой верх дуги у верхней кромки экрана...
    const top = -bounds.minY + margin;
    // ...и камера, при которой низ дуги у нижней кромки.
    const bottom = world.canvasH - bounds.maxY - margin;
    let y;
    if (top <= bottom) {
      // Дуга влезает в кадр: держим квадрат на его месте.
      const preferred = world.canvasH * ABILITY_CAMERA_BOTTOM_RATIO - ball.y;
      y = Math.max(top, Math.min(preferred, bottom));
    } else {
      // Дуга выше экрана: показываем место удара.
      y = bottom;
    }
    return { x: bounds.maxX, y, snap: false };
  }

  // Камера в режиме снайпера: пока снаряд летит — едет за ним, при замахе —
  // показывает дугу, а между выстрелами стоит на месте взрыва.
  function updateCameraAbility() {
    const projectile = fx.ability.projectile;

    if (projectile) {
      const top = projectile.y - projectile.radius;
      const groundTop = world.groundTopY - ball.radius * 2;
      const rise = Math.max(0, groundTop - top);
      const softTarget = rise * CAMERA_SOFT_FOLLOW;
      const hardTarget = Math.max(0, rise - Jumper.utils.cameraHeadroom());
      const camTarget = Math.max(softTarget, hardTarget);
      if (world.cameraY < camTarget) {
        world.cameraY = camTarget;
      } else {
        world.cameraY += (camTarget - world.cameraY) * CAMERA_LERP;
      }
      updateCameraX(projectile.x);
      return;
    }

    if (fx.ability.holdMs > 0) {
      // Камера стоит на месте взрыва: игрок смотрит на результат выстрела.
      return;
    }

    const frame = abilityAimFrame();
    if (frame.snap && world.cameraY < frame.y) {
      // Вверх камера прыгает сразу, вниз едет плавно.
      world.cameraY = frame.y;
    } else {
      world.cameraY += (frame.y - world.cameraY) * CAMERA_LERP;
    }
    updateCameraX(frame.x);
  }

  // Плавно перемещает камеру за шариком.
  function updateCamera() {
    // В режиме снайпера камера ведёт себя по-своему.
    if (Jumper.ability.isActive()) {
      updateCameraAbility();
      return;
    }

    const ballTop = ball.y - ball.radius;
    const groundTop = world.groundTopY - ball.radius * 2;
    const rise = Math.max(0, groundTop - ballTop);

    // Камера едет за шариком мягко. Коэффициент один для всех экранов:
    // поведение камеры задано в клетках, поэтому одинаково на любом
    // устройстве (различается только масштаб кадра).
    const follow = CAMERA_SOFT_FOLLOW;
    const softTarget = rise * follow;
    // Жёсткое ведение отсчитывается от земли, а не от нуля мира: ноль мира
    // стоит на разной высоте над полем в зависимости от высоты экрана.
    // Благодаря этому прокрутка камеры одинакова на всех устройствах и
    // нижние блоки уходят с экрана на одном и том же прыжке.
    const hardTarget = Math.max(0, rise - Jumper.utils.cameraHeadroom());

    const camTarget = Math.max(softTarget, hardTarget);

    if (world.cameraY < camTarget) {
      world.cameraY = camTarget;
    } else {
      world.cameraY += (camTarget - world.cameraY) * CAMERA_LERP;
    }

    updateCameraX(ball.x);
  }

  // Обновляет все активные подсистемы игры.
  function update(stepMs) {
    if (ui.gameState === 'levelComplete') {
      updateLevelComplete();
      return;
    }

    // Меню улучшений: игра стоит на месте, пока открыто меню.
    if (ui.gameState === 'menu') return;

    if (ball.airborne && !Jumper.ability.isActive()) {
      updateBall();
    }

    Jumper.boxes.miniballs.updateMiniBalls();

    Jumper.boxes.arcade.updateArcadeBalls();

    const dt = stepMs === undefined ? FIXED_STEP_MS : stepMs;
    updateParticles(dt);
    Jumper.boxes.miniballs.updateMiniBallQueue(dt);
    Jumper.boxes.infection.updateInfection(dt);
    Jumper.boxes.purple.updatePurpleMode(dt);
    Jumper.boxes.bomb.updateBomb(dt);
    Jumper.boxes.last.updateLastStrike(dt);
    // Ящики, которые вовремя не взяли, меняют цвет и тип.
    Jumper.boxes.updateBoxes(dt);
    updateBonusSpawning(dt);
    // Абилка «снайпер»: круг-портал, попадание в него и полёт снаряда.
    Jumper.ability.updateAbility(dt);

    updateIndicator();
    // Во время дождя «Последнего удара» камера стоит на месте.
    if (!Jumper.boxes.last.isRaining()) updateCamera();
  }

  Jumper.player = { updateLevelComplete, updateBall, updateParticles, updateIndicator, updateCamera, update };
})();
