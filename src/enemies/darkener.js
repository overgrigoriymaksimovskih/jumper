window.Jumper = window.Jumper || {};
(() => {
  const { world, ball } = Jumper.state;
  const { ctx } = Jumper;
  const reach = Jumper.config.DARKENER_SIDE_CELLS || 14;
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
    // Контур задаём один раз. Естественные просветы не попадают в очередь восстановления.
    for (const side of [-1, 1]) {
      let skipped = 0;
      const gapAt = Math.floor(steps * (.65 + random() * .2));
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        if (i < steps && skipped < 2 && (i === gapAt || random() < Math.max(0, t - .48))) {
          skipped++;
          continue;
        }
        skipped = 0;
        const sign = random() < .5 ? -1 : 1;
        if (i % 2) {
          add(i * side, sign * .5);
          if (i === 1 || random() < 1 - t * t) add(i * side, -sign * .5);
        } else {
          add(i * side, 0);
          if (t < .55 && random() < 1 - t * 1.6) {
            add(i * side, sign);
            if (t < .35 && random() < .55) add(i * side, -sign);
          }
        }
      }
    }
    // Порядок сот по X нужен для объединения теней, в крыльях — для роста.
    cells.sort((a, b) => a.x - b.x);
    const enemy = {
      type: 'darkener', id: nextId++, col, row, hp: 3,
      x: col * cell, y: world.groundTopY + row * cell, width: cell, height: cell,
      cells, core, wings, random, visible: [], count: 0, timer: growMs,
      shape: { runs: [], revision: 0, cell, strength: 0 }
    };
    rebuildRuns(enemy);
    return enemy;
  }

  // Изменение состава сот не всегда меняет их проекцию на стену.
  function rebuildRuns(enemy) {
    const { runs, cell } = enemy.shape;
    const visible = enemy.visible;
    let count = 0, start = 0, end = 0, spans = 0, changed = false;
    function finishRun() {
      let run = runs[spans++];
      if (!run) runs[spans - 1] = run = {};
      if (run.left === start && run.right === end) return;
      run.left = start;
      run.right = end;
      changed = true;
    }
    for (const slot of enemy.cells) {
      if (!slot.active) continue;
      const left = slot.x - cell / 2;
      if (!count || left > end) {
        if (count) finishRun();
        start = left;
      }
      end = slot.x + cell / 2;
      visible[count++] = slot;
    }
    if (count) finishRun();
    visible.length = count;
    if (changed || spans !== runs.length) enemy.shape.revision++;
    runs.length = spans;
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
    const range = ball.radius + enemy.height * 1.5;
    if (!enemy.count || Math.min(y0, ball.y) > cy + range || Math.max(y0, ball.y) < cy - range) return;
    const left = Math.min(x0, ball.x) - range, right = Math.max(x0, ball.x) + range;
    let changed = false;
    for (const slot of enemy.cells) {
      if (slot.x > right) break;
      if (slot.x < left) continue;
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
      // Соседние соты растут и за временной пробоиной.
      if (slot.cooldown > 0 || touches(enemy, slot, ball.x, ball.y)) continue;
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

  // Плавный переход вокруг ряда сот. Ограничение скорости сглаживает быстрый пролёт.
  function updateShadow(enemy, dt) {
    const s = enemy.shape;
    const height = (enemy.y + enemy.height / 2 - ball.y) / s.cell;
    const t = Math.max(0, Math.min(1, (height + 6) / 11));
    const target = t * t * (3 - 2 * t);
    const limit = dt / 220;
    s.strength += Math.max(-limit, Math.min(limit, target - s.strength));
  }

  function update(enemy, dt) {
    updateShadow(enemy, dt);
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
    // Нижняя сота может быть смещена на целую высоту от центра ядра.
    s.topY = enemy.y + enemy.height * (.5 + 1.5 * hexHeight);
    s.bottomY = world.groundY;
    return s;
  }

  function isShadowActive(enemy) {
    return enemy.shape.strength > 0 && (enemy.hp > 0 || enemy.count > 0);
  }

  function addShadowPath(enemy, cam) {
    const s = shadowShape(enemy);
    for (const run of s.runs) {
      ctx.rect(run.left, s.topY + cam, run.right - run.left, s.bottomY - s.topY);
    }
  }

  function blockAlpha(s, x, y) {
    const half = s.cell / 2;
    if (y + half <= s.topY || y - half >= s.bottomY) return 1;
    // Любое перекрытие скрывает клетку целиком. Три ступени идут наружу от тени.
    let nearest = 3;
    for (const run of s.runs) {
      const gap = (Math.max(run.left - x, x - run.right) - half) / s.cell;
      // Общая граница без перекрытия относится к первой видимой колонке.
      const distance = Math.floor(gap + 1e-7);
      if (distance < 0) return 0;
      nearest = Math.min(nearest, distance);
      if (x < run.left) break;
    }
    return (nearest + 1) / 4;
  }

  function drawShadow(enemy, cam) {
    if (!isShadowActive(enemy)) return;
    ctx.save();
    ctx.globalAlpha *= enemy.shape.strength;
    ctx.fillStyle = 'rgba(3,2,12,0.18)';
    const s = shadowShape(enemy);
    const top = Math.max(0, s.topY + cam);
    const height = Math.min(world.canvasH, s.bottomY + cam) - top;
    if (height > 0) {
      for (const run of s.runs) {
        if (run.right <= world.cameraX || run.left >= world.cameraX + world.canvasW) continue;
        ctx.fillRect(run.left, top, run.right - run.left, height);
      }
    }
    ctx.restore();
  }

  // Общая текстура для полных групп. При пробоинах она остаётся неизменной.
  const GROUP_SIZE = 6;
  function buildAtlas(enemy, side, core) {
    const w = enemy.width, h = w * hexHeight;
    const scale = Math.min(2, Math.max(1, (world.dpr || 1) * world.viewScale));
    const cells = enemy.cells;
    const image = document.createElement('canvas');
    let offset = 0;
    for (let i = 0; i < cells.length; i += GROUP_SIZE) {
      const first = cells[i], end = Math.min(i + GROUP_SIZE, cells.length);
      const last = cells[end - 1];
      const width = last.x - first.x + w;
      const pixels = Math.ceil(width * scale);
      first.group = { offset, pixels, width, last, count: end - i };
      offset += pixels + 2;
    }
    image.width = offset;
    image.height = Math.ceil(3 * h * scale);
    const g = image.getContext('2d');
    for (let i = 0; i < cells.length; i += GROUP_SIZE) {
      const first = cells[i], group = first.group;
      g.setTransform(group.pixels / group.width, 0, 0, image.height / (3 * h), group.offset, 0);
      for (let k = i; k < i + group.count; k++) {
        const slot = cells[k];
        g.drawImage(slot === enemy.core ? core : side, slot.x - first.x, h + slot.dy, w, h);
      }
    }
    return image;
  }

  function draw(enemy, cam) {
    const w = enemy.width, h = w * hexHeight;
    const center = enemy.y + cam + w / 2;
    const slots = enemy.visible;
    if (!slots.length || center + 1.5 * h < 0 || center - 1.5 * h > world.canvasH) return;
    const left = world.cameraX - w / 2, right = world.cameraX + world.canvasW + w / 2;
    if (slots[0].x > right || slots[slots.length - 1].x < left) return;
    const side = Jumper.tiles.sprite('darkenerCell');
    const core = Jumper.tiles.sprite('darkener');
    const atlas = enemy.atlas || (enemy.atlas = buildAtlas(enemy, side, core));
    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i];
      if (slot.x < left) continue;
      if (slot.x > right) break;
      const group = slot.group;
      // Активные соты отсортированы по X в порядке исходного массива.
      if (group && slots[i + group.count - 1] === group.last) {
        ctx.drawImage(atlas, group.offset, 0, group.pixels, atlas.height,
          slot.x - w / 2, center - 1.5 * h, group.width, 3 * h);
        i += group.count - 1;
      } else {
        ctx.drawImage(slot === enemy.core ? core : side, slot.x - w / 2, center + slot.dy - h / 2, w, h);
      }
    }
    if (enemy.hp > 0) {
      ctx.fillStyle = '#ffdfd9';
      for (let i = 0; i < enemy.hp; i++) {
        ctx.fillRect(enemy.x + w * (.24 + i * .2), center + h * .12, w * .12, h * .08);
      }
    }
  }

  Jumper.enemies.darkener = { create, hit, passThrough, update, draw, blockAlpha,
    drawShadow, addShadowPath, shadowShape, isShadowActive };
})();
