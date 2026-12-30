window.Jumper = window.Jumper || {};
(() => {
  const { world, ball } = Jumper.state;
  const { ctx } = Jumper;
  const reach = Jumper.config.DARKENER_SIDE_CELLS || 10;
  const growMs = Jumper.config.DARKENER_GROW_MS || 200;
  const restoreMs = Jumper.config.DARKENER_RESTORE_MS || 6000;
  const hexHeight = Math.sqrt(3) / 2;
  let nextId = 1;

  function create(col, row, random = Math.random) {
    const cell = Jumper.utils.cellSize();
    // Плоский верх: соседний столбец смещён на ¾ ширины и ½ высоты.
    const h = cell * hexHeight;
    const pitch = cell * .75;
    const steps = Math.floor(reach * cell / pitch);
    const cells = [];
    const wings = [[], []];
    function add(offset, shift) {
      const x = (col + .5) * cell + offset * pitch;
      const slot = {
        x, dy: shift * h, rank: Math.abs(offset), active: !offset,
        damaged: false, cooldown: 0
      };
      cells.push(slot);
      if (offset) wings[offset < 0 ? 0 : 1].push(slot);
      return slot;
    }
    const core = add(0, 0);
    for (let i = 1; i <= steps; i++) {
      for (let side = -1; side <= 1; side += 2) {
        const shift = i % 2 ? (random() < .5 ? -.5 : .5) : 0;
        add(i * side, shift);
        if (shift && random() < .62) add(i * side, -shift);
      }
    }
    // Порядок сот по X нужен для объединения теней, в крыльях — для роста.
    cells.sort((a, b) => a.x - b.x);
    const enemy = {
      type: 'darkener', id: nextId++, col, row, hp: 3,
      x: col * cell, y: world.groundTopY + row * cell, width: cell, height: cell,
      cells, core, wings, random, count: 0, timer: growMs,
      shape: { runs: [], revision: 0, cell }
    };
    rebuildRuns(enemy);
    return enemy;
  }

  // У сдвоенных сот общая проекция. Просвет появляется после удаления обеих.
  function rebuildRuns(enemy) {
    const { runs, cell } = enemy.shape;
    runs.length = 0;
    let run;
    for (const slot of enemy.cells) {
      if (!slot.active) continue;
      const left = slot.x - cell / 2, right = slot.x + cell / 2;
      if (!run || left > run.right) {
        run = { left, right };
        runs.push(run);
      } else {
        run.right = right;
      }
    }
    enemy.shape.revision++;
  }

  function hit(enemy) {
    if (!enemy.hp || --enemy.hp > 0) return false;
    enemy.core.active = false;
    rebuildRuns(enemy);
    return true;
  }

  // Проверяем весь отрезок перемещения, даже если за шаг шар пересёк ряд насквозь.
  function touches(enemy, slot, x0, y0) {
    const cy = enemy.y + enemy.height / 2 + slot.dy;
    const dx = ball.x - x0, dy = ball.y - y0;
    const len2 = dx * dx + dy * dy;
    const t = len2 ? Math.max(0, Math.min(1, ((slot.x - x0) * dx + (cy - y0) * dy) / len2)) : 0;
    const x = x0 + t * dx - slot.x, y = y0 + t * dy - cy;
    const radius = ball.radius + enemy.width / 2;
    return x * x + y * y <= radius * radius;
  }

  function passThrough(enemy, x0, y0) {
    const cy = enemy.y + enemy.height / 2;
    const range = ball.radius + enemy.height;
    if (!enemy.count || Math.min(y0, ball.y) > cy + range || Math.max(y0, ball.y) < cy - range) return;
    let changed = false;
    for (const slot of enemy.cells) {
      if (slot === enemy.core || !slot.active || !touches(enemy, slot, x0, y0)) continue;
      slot.active = false;
      slot.damaged = true;
      slot.cooldown = restoreMs;
      enemy.count--;
      changed = true;
    }
    if (changed) rebuildRuns(enemy);
  }

  function nextSlot(enemy, wing) {
    for (const slot of wing) {
      if (slot.active) continue;
      // За пробоиной не растим отдельные островки.
      if (slot.cooldown > 0 || touches(enemy, slot, ball.x, ball.y)) return null;
      return slot;
    }
    return null;
  }

  function chooseSlot(enemy) {
    const left = nextSlot(enemy, enemy.wings[0]);
    const right = nextSlot(enemy, enemy.wings[1]);
    if (!left || !right) return left || right;
    if (left.damaged !== right.damaged) return left.damaged ? left : right;
    if (left.rank !== right.rank) return left.rank < right.rank ? left : right;
    return enemy.random() < .5 ? left : right;
  }

  function update(enemy, dt) {
    if (!enemy.hp || enemy.count === enemy.cells.length - 1) return;
    for (const slot of enemy.cells) {
      if (slot.cooldown > 0) slot.cooldown = Math.max(0, slot.cooldown - dt);
    }
    enemy.timer -= dt;
    if (enemy.timer > .00001) return;
    enemy.timer = growMs + Math.min(0, enemy.timer % growMs);
    const slot = chooseSlot(enemy);
    if (!slot) return;
    slot.active = true;
    slot.damaged = false;
    enemy.count++;
    rebuildRuns(enemy);
  }

  function shadowShape(enemy) {
    const s = enemy.shape;
    s.cx = enemy.x + enemy.width / 2;
    s.topY = enemy.y + enemy.height * (1 / 2 + hexHeight);
    s.bottomY = world.groundY;
    return s;
  }

  function isShadowActive(enemy) {
    return ball.y < enemy.y && (enemy.hp > 0 || enemy.count > 0);
  }

  const spread = .35;
  function addShadowPath(enemy, cam) {
    const s = shadowShape(enemy);
    for (const run of s.runs) {
      ctx.moveTo(run.left, s.topY + cam);
      ctx.lineTo(run.right, s.topY + cam);
      ctx.lineTo(run.right + (run.right - s.cx) * spread, s.bottomY + cam);
      ctx.lineTo(run.left + (run.left - s.cx) * spread, s.bottomY + cam);
      ctx.closePath();
    }
  }

  function blockAlpha(s, x, y) {
    if (y < s.topY || y >= s.bottomY) return 1;
    const scale = 1 + spread * (y - s.topY) / (s.bottomY - s.topY);
    const localX = (x - s.cx) / scale + s.cx;
    for (const run of s.runs) {
      if (localX < run.left) break;
      if (localX >= run.right) continue;
      // Две колонки перехода с каждого края. Одиночная сота сохраняет тёмную середину.
      const edge = Math.min(localX - run.left, run.right - localX) * scale;
      const bands = Math.max(0, Math.min(2, Math.floor((run.right - run.left) / (2 * s.cell) - .5)));
      return Math.max(0, bands - Math.floor(edge / s.cell)) / 3;
    }
    return 1;
  }

  function drawShadow(enemy, cam) {
    if (!isShadowActive(enemy)) return;
    ctx.fillStyle = 'rgba(3,2,12,0.18)';
    ctx.beginPath();
    addShadowPath(enemy, cam);
    ctx.fill();
  }

  function draw(enemy, cam) {
    const w = enemy.width, h = w * hexHeight;
    const y = enemy.y + cam + (w - h) / 2;
    const side = Jumper.tiles.sprite('darkenerCell');
    for (const slot of enemy.cells) {
      if (!slot.active) continue;
      const core = slot === enemy.core;
      ctx.drawImage(core ? Jumper.tiles.sprite('darkener') : side, slot.x - w / 2, y + slot.dy, w, h);
    }
    if (enemy.hp > 0) {
      ctx.fillStyle = '#ffdfd9';
      for (let i = 0; i < enemy.hp; i++) {
        ctx.fillRect(enemy.x + w * (.24 + i * .2), y + h * .62, w * .12, h * .08);
      }
    }
  }

  Jumper.enemies.darkener = { create, hit, passThrough, update, draw, blockAlpha,
    drawShadow, addShadowPath, shadowShape, isShadowActive };
})();
