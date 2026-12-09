window.Jumper = window.Jumper || {};

(() => {
  const {
    BLACK_PLATFORM_BLOCKS_MIN,
    BLACK_PLATFORM_BLOCKS_MAX,
    GROUND_EMPTY_ROWS,
    COLOR_PLATFORM,
    COLOR_PLATFORM_COLUMN,
    boxLevelProgress,
  } = Jumper.config;
  const { world, level, fx, ui } = Jumper.state;
  const { ctx } = Jumper;

  Jumper.boxes = Jumper.boxes || {};

  // Добавляет дополнительную жизнь: в HUD появляется сердечко.
  // Чёрный ящик срабатывает только один раз на любом уровне прокачки:
  // растёт только ширина платформы, которая появляется при падении.
  function activateLife(level) {
    const lv = Math.min(10, Math.max(1, Math.trunc(Number(level)) || 1));
    fx.lives += 1;
    fx.blackPlatformBlocks = Math.max(
      1,
      Math.round(
        BLACK_PLATFORM_BLOCKS_MIN +
        (BLACK_PLATFORM_BLOCKS_MAX - BLACK_PLATFORM_BLOCKS_MIN) * boxLevelProgress(lv)
      )
    );
  }

  // Создаёт неразрушаемую платформу из блоков в точке удара о дно.
  function spawnPlatform(impactX) {
    const cell = Jumper.utils.cellSize();
    const cols = Jumper.utils.colsCount();
    const count = Math.min(fx.blackPlatformBlocks, cols);
    const startCol = Math.max(0, Math.min(cols - count, Math.round(impactX / cell - count / 2)));

    // Платформа занимает первую свободную строку под блоками.
    const topY = world.groundTopY;
    const rows = Math.ceil((world.canvasH - topY) / cell) - GROUND_EMPTY_ROWS;
    const platform = {
      x: startCol * cell,
      y: topY + rows * cell,
      width: count * cell,
      height: Jumper.utils.blockSize(),
      count,
    };
    level.platforms.push(platform);
    return platform;
  }

  // Тратит дополнительную жизнь: возвращает платформу или null.
  function useLife(impactX) {
    if (fx.lives <= 0) return null;
    if (level.blocks.length <= 0) return null;
    fx.lives -= 1;
    return spawnPlatform(impactX);
  }

  // Рисует неразрушаемые платформы с белым свечением.
  function drawPlatforms(cam) {
    const cell = Jumper.utils.cellSize();
    const pulse = 0.5 + 0.5 * Math.sin(ui.nowMs / 260);

    for (const p of level.platforms) {
      // Белая полоса на всю высоту экрана по ширине платформы.
      ctx.fillStyle = COLOR_PLATFORM_COLUMN;
      ctx.fillRect(p.x, 0, p.width, world.canvasH);

      // Мягкий ореол вокруг платформы.
      ctx.save();
      ctx.globalAlpha = 0.12 + 0.1 * pulse;
      ctx.fillStyle = COLOR_PLATFORM;
      ctx.fillRect(p.x - 3, p.y + cam - 3, p.width + 6, p.height + 6);
      ctx.restore();

      // shadowBlur на каждом блоке слишком сильно снижает FPS.
      const block = Jumper.utils.blockSize();
      for (let i = 0; i < p.count; i++) {
        const x = p.x + i * cell;
        ctx.fillStyle = COLOR_PLATFORM;
        ctx.fillRect(x, p.y + cam, block, block);
      }
    }
  }

  Jumper.boxes.black = { activateLife, spawnPlatform, useLife, drawPlatforms };
})();
