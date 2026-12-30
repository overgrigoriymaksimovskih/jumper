window.Jumper = window.Jumper || {};

(() => {
  const { PURPLE_DURATION_MS, DAMAGE_CRATER, boxLevelSizeScale, purpleBounceVelocity, purpleRadiusFor } = Jumper.config;
  const { fx, ball } = Jumper.state;

  Jumper.boxes = Jumper.boxes || {};

  // Включает сквозной режим.
  // level — уровень прокачки ящика: шире бьёт и ниже прыгает от дна.
  const hitRoots = new Set();
  function activatePurpleMode(level) {
    hitRoots.clear();
    const size = boxLevelSizeScale(level);
    // Время действия всегда одинаковое: прокачка не продлевает режим.
    fx.purpleDurationMs = PURPLE_DURATION_MS;
    fx.purpleRadiusPx = purpleRadiusFor(Jumper.utils.cellSize()) * size;
    fx.purpleLevel = level;
    fx.purpleActive = true;
    fx.purpleTimeLeft = fx.purpleDurationMs;
    fx.purpleEnding = false;
  }

  // Скорость прыжка от нижней границы: чем выше прокачка, тем ниже прыжок.
  // На десятом уровне высота прыжка вдвое меньше, чем на первом.
  function bounceVelocity() {
    return purpleBounceVelocity(fx.purpleLevel);
  }

  // Выключает сквозной режим.
  function deactivatePurpleMode() {
    fx.purpleActive = false;
    fx.purpleTimeLeft = 0;
    fx.purpleEnding = false;
  }

  // Уменьшает таймер и уничтожает блоки вокруг шарика.
  function updatePurpleMode(dt) {
    if (!fx.purpleActive) return;

    Jumper.enemies?.hitPlants?.(ball.x, ball.y, fx.purpleRadiusPx, fx.purpleRadiusPx, hitRoots);
    Jumper.utils.removeBlocks((b) => {
      const bx = b.x + b.width / 2;
      const by = b.y + b.height / 2;
      const dx = bx - ball.x;
      const dy = by - ball.y;
      return dx * dx + dy * dy <= fx.purpleRadiusPx * fx.purpleRadiusPx;
    }, false, DAMAGE_CRATER, Jumper.combat.spawnDamageSparks);

    if (fx.purpleEnding) return;

    fx.purpleTimeLeft -= dt;
    if (fx.purpleTimeLeft <= 0) {
      fx.purpleTimeLeft = 0;
      fx.purpleEnding = true;
    }
  }

  Jumper.boxes.purple = { activatePurpleMode, deactivatePurpleMode, updatePurpleMode, bounceVelocity };
})();
