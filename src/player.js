window.Jumper = window.Jumper || {};

(() => {
  const { GRAVITY, MAX_FALL_SPEED, MAX_AIR_SPEED, AIR_CONTROL, AIR_DAMPING, MAX_JUMPS, BOUNCE_COUNT, BOUNCE_RESTITUTION, BOUNCE_MIN_SPEED, POWER_MIN, POWER_MAX, POWER_REF_HEIGHT, ABILITY_CAMERA_BOTTOM_RATIO, ABILITY_AIM_ZOOM_MIN, ABILITY_CAMERA_EDGE_MARGIN, CAMERA_LERP, CAMERA_SOFT_FOLLOW, CAMERA_X_LERP, CAMERA_X_EDGE_MARGIN, BLACK_BOUNCE_VELOCITY, PARTICLE_GRAVITY, PARTICLE_TIME_SCALE, TRAIL_DURATION, TRAIL_FADE_ON_LAND, INDICATOR_SMOOTHING, LEVEL_SCREEN_SMOOTHING, FIXED_STEP_MS } = Jumper.config;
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

  // Насколько камера должна отъехать, чтобы в кадр влезли дуга полёта и
  // квадрат одновременно. Дуга длинная (квадрат стоит высоко над стеной),
  // поэтому камера отъезжает: мир видно мельче, зато прицел не прыгает
  // и игрок видит, куда придётся снаряд.
  function abilityAimZoom(bounds, focusX, focusY) {
    const scale = world.viewScale;
    const margin = ABILITY_CAMERA_EDGE_MARGIN;
    // Сколько экрана есть над квадратом, под ним и по бокам от него.
    const roomUp = Math.max(0, world.aimFocusScreenY - margin);
    const roomDown = Math.max(0, world.screenH - world.aimFocusScreenY - margin);
    const roomLeft = Math.max(0, world.aimFocusScreenX - margin);
    const roomRight = Math.max(0, world.screenW - world.aimFocusScreenX - margin);
    // Насколько дуга выходит за квадрат: вверх, вниз и по бокам.
    const up = Math.max(0, focusY - bounds.minY);
    const down = Math.max(0, bounds.maxY - focusY);
    const left = Math.max(0, focusX - bounds.minX);
    const right = Math.max(0, bounds.maxX - focusX);
    let zoom = 1;
    if (up > 0) zoom = Math.min(zoom, roomUp / (up * scale));
    if (down > 0) zoom = Math.min(zoom, roomDown / (down * scale));
    if (left > 0) zoom = Math.min(zoom, roomLeft / (left * scale));
    if (right > 0) zoom = Math.min(zoom, roomRight / (right * scale));
    return Math.max(ABILITY_AIM_ZOOM_MIN, Math.min(1, zoom));
  }

  // Ставит камеру по фокусу: точка мира aimFocus должна оказаться в
  // aimFocusScreen на экране.
  function applyAimCamera() {
    const scale = world.viewScale * world.aimZoom;
    world.cameraX = world.aimFocusX - world.aimFocusScreenX / scale;
    world.cameraY = world.aimFocusScreenY / scale - world.aimFocusY;
  }

  // Камера в режиме снайпера: кадр строится вокруг точки, за которой мы
  // следим, — снаряда или квадрата. Во время замаха камера отъезжает так,
  // чтобы дуга и квадрат поместились в кадр вместе.
  function updateCameraAbility() {
    const a = fx.ability;
    const projectile = a.projectile;

    // Масштаб кадра. Во время замаха он считается по дуге, чтобы дуга
    // влезла в кадр вместе с квадратом; пока летит снаряд, масштаб не
    // меняется, а после выстрела камера возвращается к обычному виду.
    let zoomTarget = 1;
    if (a.aiming) {
      const b = Jumper.ability.trajectoryBounds();
      zoomTarget = b ? abilityAimZoom(b, ball.x, ball.y) : 1;
    } else if (projectile || a.holdMs > 0) {
      zoomTarget = world.aimZoom;
    }
    world.aimZoom += (zoomTarget - world.aimZoom) * CAMERA_LERP;

    if (a.aiming) {
      // Квадрат стоит под пальцем: он не двигается, поэтому и мир не
      // уезжает из-под пальца — меняется только масштаб.
      world.aimFocusX = ball.x;
      world.aimFocusY = ball.y;
    } else if (projectile) {
      // Камера едет за снарядом.
      world.aimFocusX += (projectile.x - world.aimFocusX) * CAMERA_LERP;
      world.aimFocusY += (projectile.y - world.aimFocusY) * CAMERA_LERP;
    } else if (a.holdMs <= 0) {
      // Между выстрелами камера возвращается к квадрату.
      world.aimFocusX += (ball.x - world.aimFocusX) * CAMERA_LERP;
      world.aimFocusY += (ball.y - world.aimFocusY) * CAMERA_LERP;
    }

    // Экранное место фокуса. Во время замаха оно неподвижно: квадрат
    // остаётся под пальцем. В остальное время фокус переезжает — сначала
    // в середину кадра (снаряд), потом на место квадрата.
    if (!a.aiming) {
      const targetX = world.screenW / 2;
      const targetY = projectile
        ? world.screenH / 2
        : world.screenH * ABILITY_CAMERA_BOTTOM_RATIO;
      world.aimFocusScreenX += (targetX - world.aimFocusScreenX) * CAMERA_LERP;
      world.aimFocusScreenY += (targetY - world.aimFocusScreenY) * CAMERA_LERP;
    }

    applyAimCamera();
  }

  // Возвращает камеру к обычному виду: режим снайпера закончился.
  function resetAbilityCamera() {
    world.aimZoom = 1;
    const scale = world.viewScale;
    world.cameraX = world.aimFocusX - world.aimFocusScreenX / scale;
    world.cameraY = world.aimFocusScreenY / scale - world.aimFocusY;
  }

  // Начало замаха: квадрат должен оказаться под пальцем. Если после
  // выстрела камера стояла на месте взрыва и квадрат уехал за край экрана,
  // возвращаем его в кадр — иначе целиться нечем. Если квадрат виден,
  // он остаётся ровно там, где был: под пальцем ничего не едет.
  function beginAim() {
    const scale = world.viewScale * world.aimZoom;
    const sx = (ball.x - world.cameraX) * scale;
    const sy = (ball.y + world.cameraY) * scale;
    const margin = ABILITY_CAMERA_EDGE_MARGIN;
    const inside = sx >= margin && sx <= world.screenW - margin &&
      sy >= margin && sy <= world.screenH - margin;
    world.aimFocusX = ball.x;
    world.aimFocusY = ball.y;
    if (inside) {
      world.aimFocusScreenX = sx;
      world.aimFocusScreenY = sy;
    } else {
      world.aimFocusScreenX = world.screenW / 2;
      world.aimFocusScreenY = world.screenH * ABILITY_CAMERA_BOTTOM_RATIO;
    }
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

  Jumper.player = { updateLevelComplete, updateBall, updateParticles, updateIndicator, updateCamera, beginAim, resetAbilityCamera, update };
})();
