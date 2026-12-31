window.Jumper = window.Jumper || {};
(() => {
  const { world, ball } = Jumper.state;
  const { ctx } = Jumper;
  const reach = Jumper.config.DARKENER_SIDE_CELLS || 14;
  const hexHeight = Math.sqrt(3) / 2;
  let nextId = 1;

  function create(col, row, random = Math.random, y = null) {
    const cell = Jumper.utils.cellSize();
    // Плоский верх: соседний столбец смещён на ¾ ширины и ½ высоты.
    const h = cell * hexHeight;
    const pitch = cell * .75;
    const steps = Math.floor(reach * cell / pitch);
    const cells = [];
    function add(offset, shift) {
      const x = (col + .5) * cell + offset * pitch;
      if (x >= 0 && x < world.mapW) cells.push({ x, dy: shift*h, active: false });
    }
    add(0, 0);
    // Контур задаём один раз на весь пролёт.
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
      type: 'darkener', id: nextId++, col, row,
      x: col * cell, y: y ?? (world.groundTopY + row * cell), width: cell, height: cell,
      cells, visible: [], count: 0, emitting: true,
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
    preparePieces(enemy);
    if (changed || spans !== runs.length) enemy.shape.revision++;
    runs.length = spans;
  }

  // Корабль открывает только новые столбцы сот. Пробоины за ним остаются.
  function emit(enemy, dir, x) {
    const cells = enemy.cells;
    let i = enemy.cursor ?? (dir > 0 ? 0 : cells.length-1);
    const before = enemy.count;
    for (; i >= 0 && i < cells.length; i += dir) {
      const slot = cells[i];
      if ((slot.x-x)*dir > 0) break;
      if (touches(enemy, slot, ball.x, ball.y)) continue;
      slot.active = true;
      enemy.count++;
    }
    enemy.cursor = i;
    if (enemy.count !== before) rebuildRuns(enemy);
    enemy.emitting = i >= 0 && i < cells.length;
  }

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
      if (!slot.active || !touches(enemy, slot, x0, y0)) continue;
      slot.active = false;
      enemy.count--;
      changed = true;
    }
    if (changed) rebuildRuns(enemy);
  }

  function update(enemy, dt) {
    const s = enemy.shape;
    // Облако сот висит под кораблём, высоко над стеной. Тень от него падает
    // вниз до земли и сильнее, когда шар поднялся выше облака: под облаком
    // облако ещё не достаёт до шарика, и тень не гасит стену.
    // height > 0 — шар выше оси облака.
    const height = (enemy.y + enemy.height / 2 - ball.y) / s.cell;
    const t = Math.max(0, Math.min(1, (height + 6) / 11));
    const target = t * t * (3 - 2 * t);
    const limit = dt / 220;
    s.strength += Math.max(-limit, Math.min(limit, target - s.strength));
  }

  function shadowShape(enemy) {
    const s = enemy.shape;
    s.cx = enemy.x + enemy.width / 2;
    // Нижняя сота может быть смещена на целую высоту от оси облака.
    s.topY = enemy.y + enemy.height * (.5 + 1.5 * hexHeight);
    s.bottomY = world.groundY;
    return s;
  }

  function isShadowActive(enemy) {
    return enemy.shape.strength > 0 && enemy.count > 0;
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

  // Целые колонки соседствуют на общей картинке. На границе пробоины
  // отрезаем полсоты и дорисовываем её из чистого спрайта без соседей.
  function preparePieces(enemy) {
    const cells = enemy.cells, w = enemy.width;
    const pieces = enemy.pieces || (enemy.pieces = []);
    let n = 0;
    function piece(index, left, right) {
      const p = pieces[n] || (pieces[n] = {});
      p.index = index;
      p.left = left;
      p.right = right;
      n++;
    }
    for (let i = 0; i < cells.length;) {
      if (!cells[i].active) { i++; continue; }
      let first = i;
      while (i < cells.length && cells[i].active) i++;
      let last = i - 1;
      // Неполные колонки выводим поштучно, соседние целые остаются в полосе.
      while (first <= last && cells[first - 1]?.x === cells[first].x) {
        piece(first, cells[first].x - w / 2, cells[first].x + w / 2);
        first++;
      }
      while (last >= first && cells[last + 1]?.x === cells[last].x) last--;
      if (last - first < 3) {
        for (let k = first; k < i; k++) piece(k, cells[k].x - w / 2, cells[k].x + w / 2);
        continue;
      }
      const x = cells[first].x, end = cells[last].x;
      const trimLeft = first > 0 && x - cells[first - 1].x < w;
      const trimRight = last + 1 < cells.length && cells[last + 1].x - end < w;
      if (trimLeft) {
        for (let k = first; k <= last && cells[k].x === x; k++) piece(k, x - w / 2, x);
      }
      piece(-1, trimLeft ? x : x - w / 2, trimRight ? end : end + w / 2);
      if (trimRight) {
        for (let k = last; k >= first && cells[k].x === end; k--) piece(k, end, end + w / 2);
      }
      for (let k = last + 1; k < i; k++) piece(k, cells[k].x - w / 2, cells[k].x + w / 2);
    }
    enemy.pieceCount = n;
  }

  // Неизменяемая полоса всего облака. Шаг колонок кратен целому числу
  // пикселей, поэтому соседние фрагменты используют одну и ту же границу.
  function buildAtlas(enemy, side) {
    const w = enemy.width, h = w * hexHeight;
    const cells = enemy.cells;
    const origin = cells[0].x - w / 2;
    const density = Math.min(2, Math.max(1, (world.dpr || 1) * world.viewScale));
    const scale = Math.ceil(w * density / 4) * 4 / w;
    const image = document.createElement('canvas');
    image.width = Math.round((cells[cells.length - 1].x + w / 2 - origin) * scale);
    image.height = Math.ceil(3 * h * density);
    const g = image.getContext('2d');
    g.scale(scale, image.height / (3 * h));
    for (const slot of cells) {
      g.drawImage(side, slot.x - w / 2 - origin, h + slot.dy, w, h);
    }
    return { image, origin, scale };
  }

  function draw(enemy, cam) {
    const w = enemy.width, h = w * hexHeight;
    const center = enemy.y + cam + w / 2;
    const slots = enemy.visible;
    if (!slots.length || center + 1.5 * h < 0 || center - 1.5 * h > world.canvasH) return;
    const left = world.cameraX, right = left + world.canvasW;
    if (slots[0].x - w / 2 > right || slots[slots.length - 1].x + w / 2 < left) return;
    const side = Jumper.tiles.sprite('darkenerCell');
    for (let i = 0; i < enemy.pieceCount; i++) {
      const p = enemy.pieces[i];
      if (p.right <= left) continue;
      if (p.left >= right) break;
      const width = p.right - p.left;
      if (p.index < 0) {
        const atlas = enemy.atlas || (enemy.atlas = buildAtlas(enemy, side));
        ctx.drawImage(atlas.image, (p.left - atlas.origin) * atlas.scale, 0, width * atlas.scale,
          atlas.image.height, p.left, center - 1.5 * h, width, 3 * h);
      } else {
        const slot = enemy.cells[p.index];
        const sprite = side;
        const ratio = sprite.width / w;
        ctx.drawImage(sprite, (p.left - slot.x + w / 2) * ratio, 0, width * ratio, sprite.height,
          p.left, center + slot.dy - h / 2, width, h);
      }
    }
  }

  Jumper.enemies.darkener = { create, emit, passThrough, update, draw, blockAlpha,
    drawShadow, addShadowPath, shadowShape, isShadowActive };
})();
