window.Jumper = window.Jumper || {};

(() => {
  const {
    LAST_STRIKE_START_DELAY_MS,
    DAMAGE_INSTANT,
    LAST_STRIKE_SECTOR_CELLS,
    LAST_STRIKE_COVERAGE,
    LAST_STRIKE_PAN_MS,
    LAST_STRIKE_CELLS_PER_STACK,
    LAST_STRIKE_BOMBS_PER_STACK,
    LAST_STRIKE_STACK_STEP_MIN_MS,
    LAST_STRIKE_STACK_STEP_MAX_MS,
    LAST_STRIKE_STACK_SPREAD_MAX_MS,
    LAST_STRIKE_STACK_MERGE,
    LAST_STRIKE_BOMB_SPEED_MIN,
    LAST_STRIKE_BOMB_SPEED_MAX,
    LAST_STRIKE_BOMB_RADIUS,
    LAST_STRIKE_STACK_HALF_WIDTH_MIN,
    LAST_STRIKE_STACK_HALF_WIDTH_MAX,
    LAST_STRIKE_EDGE_JITTER,
    LAST_STRIKE_FUSE_MIN_MS,
    LAST_STRIKE_FUSE_MAX_MS,
    LAST_STRIKE_BLAST_LIFE_MS,
    COLOR_LAST_BOMB,
    COLOR_BOMB_CIRCLE,
    COLOR_BG,
    PARTICLE_LIFE_MS,
    FIXED_STEP_MS,
    boxLevelPower,
    boxLevelSizeScale,
  } = Jumper.config;
  const { world, level, fx, ui, ball } = Jumper.state;
  const { ctx } = Jumper;

  Jumper.boxes = Jumper.boxes || {};

  // Фазы режима: ждём падения шарика → идёт дождь бомб.
  const PHASE_ARMED = 'armed';
  const PHASE_RAIN = 'rain';

  // Нижняя граница поля: ниже неё блоков уже нет.
  function fieldFloorY() {
    return world.groundY;
  }

  // Идёт ли сейчас дождь бомб.
  function isRaining() {
    return !!fx.lastStrike && fx.lastStrike.phase === PHASE_RAIN;
  }

  // Включает режим «Последний удар»: ящик ждёт падения шарика вниз.
  // level — уровень прокачки ящика: дождь съедает больше поля.
  function activateLastStrike(level) {
    if (fx.lastStrike && fx.lastStrike.phase === PHASE_RAIN) return;
    const power = boxLevelPower(level);
    const size = boxLevelSizeScale(level);
    fx.lastStrike = {
      phase: PHASE_ARMED,
      elapsed: 0,
      bombCount: 0,
      spawned: 0,
      bombs: [],
      blasts: [],
      stacks: [],
      level,
      coverage: Math.min(0.92, LAST_STRIKE_COVERAGE * size),
      bombsPerStack: Math.max(1, Math.round(LAST_STRIKE_BOMBS_PER_STACK * power)),
    };
  }

  // Обрабатывает падение шарика за нижний край экрана.
  // Возвращает true, если падение занял дождь бомб, иначе — false.
  function handleBallFall() {
    const strike = fx.lastStrike;
    if (!strike) return false;

    // Блоков не осталось: дождь не нужен, уровень просто завершается.
    if (level.blocks.length === 0) {
      fx.lastStrike = null;
      return false;
    }

    // Дождь уже идёт — второй раз не запускаем.
    if (strike.phase === PHASE_RAIN) return true;

    strike.phase = PHASE_RAIN;
    strike.elapsed = 0;
    strike.bombs = [];
    strike.blasts = [];
    strike.spawned = 0;
    planStacks(strike);

    // Шарик улетел за экран: во время дождя его физика не нужна.
    ball.airborne = false;

    // Камера фиксируется по вертикали, а по горизонтали едет вдоль карты:
    // дождь идёт сразу по всем секторам широкой карты.
    // Если карта помещается в окно целиком, прокручивать нечего — камера
    // стоит на месте, карта и так видна вся.
    world.cameraY = 0;
    const bounds = Jumper.utils.cameraXBounds();
    strike.panFrom = world.cameraX;
    strike.panTo = bounds.max > bounds.min
      ? (world.cameraX < (bounds.min + bounds.max) / 2 ? bounds.max : bounds.min)
      : world.cameraX;
    return true;
  }

  // Камера едет вдоль карты, показывая все секторы дождя.
  function updateRainCamera(strike) {
    const bounds = Jumper.utils.cameraXBounds();
    if (bounds.max <= bounds.min) {
      // Карта помещается в окно целиком: она стоит по центру, камера не едет.
      world.cameraX = bounds.min;
      return;
    }
    const t = Math.min(1, strike.elapsed / LAST_STRIKE_PAN_MS);
    const eased = t * t * (3 - 2 * t);
    world.cameraX = strike.panFrom + (strike.panTo - strike.panFrom) * eased;
  }

  // Планирует сектора: в каждом секторе несколько слипшихся стеков, и вместе
  // они выедают широкую полосу поля сверху донизу. Секторов несколько,
  // и каждый стоит в своём месте поля.
  function planStacks(strike) {
    const cell = Jumper.utils.cellSize();
    const cols = Jumper.utils.colsCount();
    const topY = world.groundTopY;
    const floorY = fieldFloorY();
    const rows = Math.max(1, Math.round((floorY - topY) / cell));
    // Секторов на карте больше: их число растёт вместе с шириной карты.
    const sectorCount = Math.max(1, Math.round(cols / LAST_STRIKE_SECTOR_CELLS));
    // Все секторы вместе съедают примерно половину ширины карты.
    const coverage = strike.coverage === undefined ? LAST_STRIKE_COVERAGE : strike.coverage;
    const sectorWidthFraction = coverage / sectorCount;
    // Бомб в стеке может быть больше, чем рядов: лишние взрывы дублируют ряд.
    const perStack = Math.max(
      1,
      strike.bombsPerStack === undefined
        ? LAST_STRIKE_BOMBS_PER_STACK
        : strike.bombsPerStack
    );
    const fieldW = cols * cell;

    // Размеры сектора задаются долей ширины поля: на любом разрешении
    // секторы занимают одну и ту же часть карты.
    const sectorCells = Math.max(
      4,
      Math.round(cols * sectorWidthFraction)
    );
    // Столбов бомб в секторе столько, чтобы колонны шли по всей его ширине.
    const stacksPerSector = Math.max(
      2,
      Math.min(6, Math.round(sectorCells / LAST_STRIKE_CELLS_PER_STACK))
    );
    // Половина ширины стека подбирается так, чтобы слипшиеся стеки дали
    // сектор нужной ширины.
    const halfWCells = Math.min(
      LAST_STRIKE_STACK_HALF_WIDTH_MAX,
      Math.max(
        LAST_STRIKE_STACK_HALF_WIDTH_MIN,
        sectorCells / (2 + 1.8 * (stacksPerSector - 1))
      )
    );

    // Собираем стеки: в каждом секторе несколько слипшихся колонн бомб.
    const sectors = [];
    for (let s = 0; s < sectorCount; s++) {
      const stacks = [];
      for (let j = 0; j < stacksPerSector; j++) {
        // Половина ширины стека: стека выедает широкую полосу блоков.
        const halfW = halfWCells * cell;

        // Бомбы стеки падают с одной скоростью: колонка держит форму.
        const speed =
          LAST_STRIKE_BOMB_SPEED_MIN +
          Math.random() *
            (LAST_STRIKE_BOMB_SPEED_MAX - LAST_STRIKE_BOMB_SPEED_MIN);

        const bombs = [];
        for (let k = 0; k < perStack; k++) {
          // Слои нарезаются по рядам блоков: каждый взрыв накрывает свой ряд
          // целиком, поэтому верхний ряд поля тоже выбивается.
          const r0 = Math.floor((k * rows) / perStack);
          const r1 = Math.min(
            rows - 1,
            Math.max(r0, Math.ceil(((k + 1) * rows) / perStack) - 1)
          );
          const rowCount = r1 - r0 + 1;
          const y = topY + (r0 + rowCount / 2) * cell;

          bombs.push({
            y,
            // Какие ряды блоков выбивает этот взрыв.
            r0,
            r1,
            // Бомба смещена: столб бомб получается неровным.
            x: (Math.random() * 2 - 1) * cell * 0.5,
            rx: halfW * (0.85 + Math.random() * 0.3),
            // По вертикали запас на полклетки: соседние слои перекрываются,
            // поэтому верхний ряд поля тоже выбивается.
            ry: (rowCount * cell) / 2 + cell * 0.6,
          });
        }

        stacks.push({
          bombs,
          index: 0,
          speed,
          halfW,
          centerX: 0,
          // Границы полосы по рядам: слева и справа (неровные края).
          edgeL: [],
          edgeR: [],
          nextAt:
            LAST_STRIKE_START_DELAY_MS +
            Math.random() * LAST_STRIKE_STACK_SPREAD_MAX_MS,
        });
      }
      sectors.push(stacks);
    }

    // Ширина сектора: слипшиеся стеки стоят впритык.
    const sectorWidth = (stacks) => {
      let edge = 0;
      let last = 0;
      for (let j = 0; j < stacks.length; j++) {
        if (j > 0) {
          edge +=
            (stacks[j - 1].halfW + stacks[j].halfW) * LAST_STRIKE_STACK_MERGE;
        }
        last = edge + stacks[j].halfW;
      }
      return last;
    };

    // Между секторами должен остаться зазор, иначе они слипнутся в один шрам.
    const minGap = cell * 2;
    let totalW = 0;
    for (const sector of sectors) totalW += sectorWidth(sector);

    const limit = fieldW - minGap * (sectorCount - 1);
    if (totalW > limit) {
      // Сектора не влезают: полосы стеков ужимаются пропорционально.
      const k = Math.max(0.3, limit / totalW);
      for (const sector of sectors) {
        for (const stack of sector) stack.halfW *= k;
      }
      totalW = 0;
      for (const sector of sectors) totalW += sectorWidth(sector);
    }

    // Свободное место делится между зазорами: два промежутка между секторами
    // и поля по краям. Промежутки получаются разными, сектора не стоят в ряд.
    // По краям поля остаётся запас под рваные края шрама, иначе часть
    // полосы уходит за границу и в урон не попадает.
    const pad = LAST_STRIKE_EDGE_JITTER * cell * 1.6;
    let extra = Math.max(0, fieldW - totalW - pad * 2);
    const innerGaps = [];
    for (let i = 0; i < sectorCount - 1; i++) {
      const share = extra * (0.4 + Math.random() * 0.35);
      innerGaps.push(minGap + share);
      extra -= share;
    }
    const leftShare = extra * Math.random();
    const leftMargin = pad + leftShare;
    const rightMargin = pad + (extra - leftShare);

    // Расставляем сектора по полю.
    let x = leftMargin;
    for (let s = 0; s < sectors.length; s++) {
      const sector = sectors[s];
      let edge = x;
      for (let j = 0; j < sector.length; j++) {
        if (j > 0) {
          edge +=
            (sector[j - 1].halfW + sector[j].halfW) * LAST_STRIKE_STACK_MERGE;
        }
        sector[j].centerX = edge + sector[j].halfW;
      }
      x += sectorWidth(sector) + (innerGaps[s] || 0);
    }

    strike.stacks = [];
    strike.bombCount = 0;

    // Неровные края полос: граница идёт случайным блужданием по рядам,
    // поэтому шрам выеден не ровным прямоугольником.
    const step = LAST_STRIKE_EDGE_JITTER * cell;
    for (const sector of sectors) {
      for (const stack of sector) {
        const baseL = stack.centerX - stack.halfW;
        const baseR = stack.centerX + stack.halfW;
        let left = baseL;
        let right = baseR;
        for (let r = 0; r < rows; r++) {
          left += (Math.random() * 2 - 1) * step * 0.6;
          right += (Math.random() * 2 - 1) * step * 0.6;
          // Края не уезжают далеко от своей полосы.
          left = Math.max(baseL - step * 1.5, Math.min(baseL + step * 1.5, left));
          right = Math.max(baseR - step * 1.5, Math.min(baseR + step * 1.5, right));
          stack.edgeL[r] = left;
          stack.edgeR[r] = right;
        }
      }

      // Соседние полосы стеков внутри сектора должны перекрываться: иначе
      // между ними остаются целые блоки. Стык подравнивается по рядам.
      const overlap = cell * 0.6;
      for (let r = 0; r < rows; r++) {
        for (let i = 0; i < sector.length - 1; i++) {
          const a = sector[i];
          const b = sector[i + 1];
          if (a.edgeR[r] < b.edgeL[r] + overlap) {
            // Стык сдвигается к середине зазора: полосы перекрываются.
            const mid = (a.edgeR[r] + b.edgeL[r]) / 2;
            a.edgeR[r] = mid + overlap / 2;
            b.edgeL[r] = mid - overlap / 2;
          }
        }
      }
    }

    for (const sector of sectors) {
      for (const stack of sector) {
        for (const bomb of stack.bombs) {
          bomb.x += stack.centerX;
        }
        strike.stacks.push(stack);
        strike.bombCount += stack.bombs.length;
      }
    }
  }

  // Создаёт падающую бомбу стеки. Бомба летит в свой слой и подрывается сама.
  function spawnBomb(strike, stack, plan) {
    const speed = stack.speed;
    const startY = -LAST_STRIKE_BOMB_RADIUS - Math.random() * 30;
    const fallPx = Math.max(1, plan.y - startY);
    // Скорость задана в пикселях за кадр, а фитиль нужен в миллисекундах.
    const pxPerMs = speed / FIXED_STEP_MS;
    // Фитиль округляется по кадрам: бомба взрывается в своём слое, а не выше.
    const frames = Math.max(1, Math.round(fallPx / pxPerMs / FIXED_STEP_MS));
    const fuse = Math.min(
      LAST_STRIKE_FUSE_MAX_MS,
      Math.max(LAST_STRIKE_FUSE_MIN_MS, frames * FIXED_STEP_MS)
    );

    strike.bombs.push({
      x: plan.x,
      y: startY,
      vy: speed,
      radius: LAST_STRIKE_BOMB_RADIUS,
      rx: plan.rx,
      ry: plan.ry,
      // Полоса и ряды, которые выбивает взрыв.
      stack,
      r0: plan.r0,
      r1: plan.r1,
      fuse,
      age: 0,
    });
  }

  // Взрыв бомбы: выбивает всю ширину своей полосы в слое.
  // Края полосы заранее неровные, поэтому шрам получается рваным,
  // а внутри полосы не остаётся ни одного целого блока.
  function explodeBomb(strike, bomb) {
    const cx = bomb.x;
    const cy = bomb.y;
    const rx = bomb.rx;
    const ry = bomb.ry;
    const cell = Jumper.utils.cellSize();
    const topY = world.groundTopY;
    const stack = bomb.stack;
    Jumper.enemies?.hitPlants?.(cx, cy, rx, ry);

    Jumper.utils.removeBlocks((b) => {
      // Ряд блока определяется по его верхней кромке.
      const row = Math.round((b.y - topY) / cell);
      if (row < bomb.r0 || row > bomb.r1) return false;
      const left = stack.edgeL[row];
      const right = stack.edgeR[row];
      if (left === undefined || right === undefined) return false;
      const blockCx = b.x + b.width / 2;
      return blockCx >= left && blockCx <= right;
    }, false, DAMAGE_INSTANT);

    // Короткая вспышка подрыва: следов на поле не остаётся.
    strike.blasts.push({
      x: cx,
      y: cy,
      radius: 0,
      maxRadius: Math.min(rx, ry) * 0.85,
      age: 0,
      life: LAST_STRIKE_BLAST_LIFE_MS,
    });

    for (let i = 0; i < 10; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 30 + Math.random() * 90;
      fx.particles.push({
        x: cx,
        y: cy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: PARTICLE_LIFE_MS,
        born: ui.nowMs,
        size: 1.5 + Math.random() * 2.5,
        color: COLOR_LAST_BOMB,
      });
    }
  }

  // Обновляет падающие бомбы: каждая подрывается сама, по своему фитилю.
  function updateBombs(strike, dt) {
    const scale = dt / FIXED_STEP_MS;
    const floorY = fieldFloorY();

    for (let i = strike.bombs.length - 1; i >= 0; i--) {
      const bomb = strike.bombs[i];
      bomb.age += dt;
      bomb.y += bomb.vy * scale;

      // Фитиль сгорел — бомба взрывается сама, не касаясь блоков.
      if (bomb.age >= bomb.fuse) {
        explodeBomb(strike, bomb);
        strike.bombs.splice(i, 1);
        continue;
      }

      // Страховка: бомба улетела ниже поля.
      if (bomb.y > floorY + 40) {
        explodeBomb(strike, bomb);
        strike.bombs.splice(i, 1);
        continue;
      }
    }
  }

  // Расширяет и гасит вспышки взрывов.
  function updateBlasts(strike, dt) {
    for (let i = strike.blasts.length - 1; i >= 0; i--) {
      const blast = strike.blasts[i];
      blast.age += dt;
      const t = Math.min(1, blast.age / blast.life);
      blast.radius = blast.maxRadius * (1 - (1 - t) * (1 - t));
      if (t >= 1) strike.blasts.splice(i, 1);
    }
  }

  // Обновляет дождь бомб и завершает уровень после его конца.
  function updateLastStrike(dt) {
    const strike = fx.lastStrike;
    if (!strike || strike.phase !== PHASE_RAIN) return;

    strike.elapsed += dt;

    // Камера медленно проезжает карту, чтобы были видны все секторы дождя.
    updateRainCamera(strike);

    // Каждая стека сбрасывает свои бомбы одна за другой.
    for (const stack of strike.stacks) {
      while (
        stack.index < stack.bombs.length &&
        strike.elapsed >= stack.nextAt
      ) {
        spawnBomb(strike, stack, stack.bombs[stack.index]);
        stack.index += 1;
        strike.spawned += 1;
        stack.nextAt +=
          LAST_STRIKE_STACK_STEP_MIN_MS +
          Math.random() *
            (LAST_STRIKE_STACK_STEP_MAX_MS - LAST_STRIKE_STACK_STEP_MIN_MS);
      }
    }

    updateBombs(strike, dt);
    updateBlasts(strike, dt);

    // Экран завершения появляется, только когда дождь закончился.
    if (
      strike.spawned >= strike.bombCount &&
      strike.bombs.length === 0 &&
      strike.blasts.length === 0
    ) {
      fx.lastStrike = null;
      Jumper.level.showLevelComplete();
    }
  }

  // Рисует падающие бомбы и короткие вспышки их подрыва.
  function drawBombs(cam, visibilityAt) {
    const strike = fx.lastStrike;
    if (!strike || strike.phase !== PHASE_RAIN) return;

    for (const bomb of strike.bombs) {
      const x = bomb.x;
      const y = bomb.y + cam;

      // Светящийся след над падающей бомбой.
      const alpha = visibilityAt ? visibilityAt(x, bomb.y) : 1;
      ctx.globalAlpha = 0.35 * alpha;
      ctx.strokeStyle = COLOR_LAST_BOMB;
      ctx.lineWidth = bomb.radius * 0.8;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x, y - bomb.radius * 1.2);
      ctx.lineTo(x, y - bomb.radius * 3.2);
      ctx.stroke();
      ctx.lineCap = 'butt';
      ctx.globalAlpha = alpha;

      // Корпус бомбы: бирюзовый круг с тёмным сердцевиной.
      ctx.fillStyle = COLOR_LAST_BOMB;
      ctx.beginPath();
      ctx.arc(x, y, bomb.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = COLOR_BG;
      ctx.beginPath();
      ctx.arc(x, y, bomb.radius * 0.45, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = COLOR_BOMB_CIRCLE;
      ctx.beginPath();
      ctx.arc(x, y, bomb.radius, 0, Math.PI * 2);
      ctx.stroke();
    }

    for (const blast of strike.blasts) {
      const t = Math.min(1, blast.age / blast.life);

      // Подрыв — короткая яркая вспышка, а не круг на поле.
      const fade = (1 - t) * (visibilityAt ? visibilityAt(blast.x, blast.y) : 1);
      ctx.globalAlpha = fade * 0.85;
      ctx.fillStyle = COLOR_LAST_BOMB;
      ctx.beginPath();
      ctx.arc(blast.x, blast.y + cam, blast.radius, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalAlpha = fade;
      ctx.fillStyle = COLOR_BOMB_CIRCLE;
      ctx.beginPath();
      ctx.arc(blast.x, blast.y + cam, blast.radius * 0.45, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalAlpha = fade * 0.9;
      ctx.lineWidth = Math.max(2, 5 * (1 - t));
      ctx.strokeStyle = COLOR_BOMB_CIRCLE;
      ctx.beginPath();
      ctx.arc(blast.x, blast.y + cam, blast.radius, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.globalAlpha = 1;
  }

  Jumper.boxes.last = {
    isRaining,
    activateLastStrike,
    handleBallFall,
    updateLastStrike,
    drawBombs,
  };
})();
