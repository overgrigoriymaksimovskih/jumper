window.Jumper = window.Jumper || {};

(() => {
  const { JUMP_VELOCITY, MAX_JUMPS, BOUNCE_COUNT, POWER_MIN, TRAIL_DURATION } = Jumper.config;
  const { level, fx, ui, ball } = Jumper.state;

  // Небольшой случайный запас реакции неба на каждый прыжок: множитель к
  // подъёму неба, поэтому небо сильнее сжимается и тускнеет в среднем на
  // пятую часть, а величина запаса каждый раз своя.
  const SKY_JUMP_BOOST_MIN = 1.08;
  const SKY_JUMP_BOOST_MAX = 1.28;

  // Ищет кнопку панели прокачки под точкой касания.
  function findBoxLevelButton(x, y) {
    for (const b of ui.boxLevelButtons) {
      if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return b;
    }
    return null;
  }

  // Ищет кнопку меню улучшений под точкой касания.
  function findUpgradeButton(x, y) {
    for (const b of ui.upgradeButtons) {
      if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return b;
    }
    return null;
  }

  // Попадает ли точка в прямоугольник.
  function pointInRect(rect, x, y) {
    if (!rect) return false;
    return x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h;
  }

  // Обрабатывает тап: прыжок, полёт или следующий уровень.
  function handlePointerDown(pointerId, x, y) {
    if (ui.gameState === 'achievements') {
      if (pointInRect(ui.achievementClose, x, y)) {
        ui.gameState = ui.gameStateBeforeMenu;
        ui.achievementClose = null;
      }
      return;
    }
    if (ui.gameState === 'playing' && pointInRect(ui.achievementButton, x, y)) {
      Jumper.achievements.open();
      return;
    }
    // Кнопка меню улучшений.
    if (ui.gameState !== 'menu' && pointInRect(ui.menuButton, x, y)) {
      ui.gameStateBeforeMenu = ui.gameState;
      ui.gameState = 'menu';
      return;
    }

    // Меню улучшений: кнопки уровней и закрытие.
    if (ui.gameState === 'menu') {
      const upgradeButton = findUpgradeButton(x, y);
      if (upgradeButton) {
        if (upgradeButton.action === 'close') {
          ui.gameState = ui.gameStateBeforeMenu || 'playing';
        } else if (upgradeButton.id === 'visualMode') {
          const newMode = ui.visualMode === 'liquid' ? 'default' : 'liquid';
          ui.visualMode = newMode;
          try { localStorage.setItem('jumper.visualMode', newMode); } catch (e) {}
          if (Jumper.level && typeof Jumper.level.refreshStripeLayout === 'function') {
            Jumper.level.refreshStripeLayout();
          }
        } else {
          Jumper.upgrades.changeLevel(upgradeButton.id, upgradeButton.delta);
        }
        return;
      }
      // Тап вне панели закрывает меню.
      ui.gameState = ui.gameStateBeforeMenu || 'playing';
      return;
    }

    if (ui.gameState === 'levelComplete') {
      const m = level.mission;
      const button = findBoxLevelButton(x, y);
      if (!button) return;
      ui.boxLevelButtons = [];
      switch (button.action) {
        case 'retry': Jumper.level.rebuildLevel(); break;
        case 'continue': Jumper.level.startNewLevel(); break;
        case 'achievements': Jumper.achievements.open(); break;
        case 'skills':
          ui.gameStateBeforeMenu = 'levelComplete';
          ui.gameState = 'menu';
          break;
        case 'levels': case 'boxes': case 'result':
          m.panel = button.action;
          break;
        case 'prevPage': m.page--; break;
        case 'nextPage': m.page++; break;
        case 'select': Jumper.level.setLevel(button.number); break;
        default: Jumper.boxes.changeBoxLevel(button.type, button.delta);
      }
      return;
    }

    // Во время дождя «Последнего удара» шарик уже улетел: управление не нужно.
    if (Jumper.boxes.last.isRaining()) return;

    // Оглушённый шарик не взлетает и не прыгает: все прыжки отняты осколком.
    // Но он продолжает рулить в сторону касания.
    if (fx.ballStunned) {
      if (ui.activePointerId === null) {
        ui.activePointerId = pointerId;
        ui.activeTapX = x;
      }
      return;
    }

    if (!ball.airborne) {
      ball.airborne = true;
      ball.jumpsLeft = MAX_JUMPS;
      ball.bouncesLeft = BOUNCE_COUNT;
      ball.touchedGround = false;
      // Новый прыжок: следующая посадка будет новым ударом.
      ball.landed = false;
      ball.power = POWER_MIN;
      ball.falling = false;
      ball.vx = 0;
      ball.vy = 0;
      ui.trailLife = TRAIL_DURATION;
    }

    if (ui.activePointerId === null) {
      ui.activePointerId = pointerId;
      ui.activeTapX = x;
      if (ball.jumpsLeft > 0 && !fx.purpleActive && !fx.whiteImpact) {
        if (ball.falling) {
          ball.power = POWER_MIN;
          ball.falling = false;
        }

        const usedJumps = MAX_JUMPS - ball.jumpsLeft;
        const strength = 1 - (0.2 * usedJumps) / (MAX_JUMPS - 1);
        ball.vy = JUMP_VELOCITY * strength;
        ball.jumpsLeft -= 1;
        ball.bouncesLeft = BOUNCE_COUNT;
        // Каждый прыжок по-своему усиливает реакцию неба: новый случайный
        // запас, а не один и тот же на всю игру.
        ball.skyJumpBoost = SKY_JUMP_BOOST_MIN
          + Math.random() * (SKY_JUMP_BOOST_MAX - SKY_JUMP_BOOST_MIN);
        // Прыжок в воздухе или во время отскока: посадка после него —
        // новый удар, даже если шарик уже стоял на опоре.
        ball.landed = false;

        if (fx.miniBallsLeft > 0) {
          Jumper.boxes.miniballs.spawnMiniBalls();
          fx.miniBallsLeft -= 1;
        }
      }
    }
  }

  // Обновляет сторону полёта по текущей позиции указателя.
  function handlePointerMove(pointerId, x, y) {
    if (ui.activePointerId !== pointerId) return;
    ui.activeTapX = x;
  }

  // Завершает удержание указателя.
  function handlePointerUp() {
    ui.activePointerId = null;
    ui.activeTapX = 0;
  }

  Jumper.input = { handlePointerDown, handlePointerMove, handlePointerUp };
})();
