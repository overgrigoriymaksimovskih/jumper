window.Jumper = window.Jumper || {};

(() => {
  const { JUMP_VELOCITY, MAX_JUMPS, BOUNCE_COUNT, POWER_MIN, TRAIL_DURATION } = Jumper.config;
  const { level, fx, ui, ball } = Jumper.state;

  // Ищет кнопку панели прокачки под точкой касания.
  function findBoxLevelButton(x, y) {
    for (const b of ui.boxLevelButtons) {
      if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return b;
    }
    return null;
  }

  // Обрабатывает тап: прыжок, полёт или следующий уровень.
  function handlePointerDown(pointerId, x, y) {
    if (ui.gameState === 'levelComplete') {
      // Кнопки «+»/«−» меняют уровень прокачки ящика.
      const button = findBoxLevelButton(x, y);
      if (button) {
        if (button.action === 'continue') {
          Jumper.level.startNewLevel();
        } else {
          Jumper.boxes.changeBoxLevel(button.type, button.delta);
        }
        return;
      }
      // Вне панели — переход к следующему уровню.
      const panel = ui.boxLevelPanel;
      const insidePanel = !!panel
        && x >= panel.x && x <= panel.x + panel.w
        && y >= panel.y && y <= panel.y + panel.h;
      if (!insidePanel) Jumper.level.startNewLevel();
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

        if (fx.miniBallsLeft > 0) {
          Jumper.boxes.miniballs.spawnMiniBalls();
          fx.miniBallsLeft -= 1;
        }
      }
    }
  }

  // Обновляет сторону полёта по текущей позиции указателя.
  function handlePointerMove(pointerId, x) {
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
