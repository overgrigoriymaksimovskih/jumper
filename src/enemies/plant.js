window.Jumper = window.Jumper || {};
(() => {
  const { world, level, ui, ball } = Jumper.state;
  const { ctx } = Jumper;
  const size = Jumper.config.ENEMY_SIZE_CELLS || 3;
  const delay = Jumper.config.ENEMY_PLANT_GROW_MS || 1800;
  const recovery = Jumper.config.ENEMY_PLANT_RECOVERY_MS || 6000;
  const directions = [[0,-1],[-1,0],[1,0],[0,1]];
  // Форма роста: в стене побег тянется вверх, выше стены крона
  // расходится конусом, а боковые ответвления тем вероятнее, чем
  // дальше клетка от корня.
  const growth = {
    crownHalf: 2.8,     // полуширина кроны у верхнего края стены
    crownSlope: .65,    // прирост полуширины на ряд выше стены
    minHalf: .5,        // полуширина у самого корня
    depthRef: 8,        // расстояние от корня, на котором ветвление максимально
    straightUp: 2.4,    // продолжение вверх прямее, чем поворот
    down: .004,         // вниз почти не растёт
    sideBase: .08,
    sideGain: .45,
    sidePower: 1.4,
    beyond: .02,        // блоки за пределами конуса — только как запасной путь
    beyondTol: 1.5,
    skyOut: 1.2,
    wallOut: 1,
    inward: .35,
    blockSide: .85,
    branchBase: .35,
    branchGain: 1.5,
    branchPower: 1.25,
    crowd: .05,         // штраф за соседство с чужой жилкой
  };
  let nextId = 1;

  function create(col, row) {
    const cell = Jumper.utils.cellSize();
    const enemy = {
      type: 'plant', id: nextId++, col, row, hp: 3, growTimer: delay,
      x: col * cell, y: world.groundTopY + row * cell,
      width: size * cell, height: size * cell, segments: [], vines: []
    };
    Jumper.enemies.field.clearRect(col, row, size, size);
    enemy.segments.push({ ...enemy, enemy, kind: 'enemy', part: 'root' });
    return enemy;
  }

  // Общая проверка для всех корней при изменении стены.
  const attached = new Set();
  let checkedVersion = -1;
  // Родитель всегда раньше потомка. Один проход обрывает всю срезанную ветку.
  function prune(enemy) {
    if (enemy.version === level.blocksVersion) return;
    enemy.version = level.blocksVersion;
    if (checkedVersion !== level.blocksVersion) {
      attached.clear();
      for (const b of level.blocks) if (b.vine) attached.add(b);
      checkedVersion = level.blocksVersion;
    }
    let n = 0;
    for (const v of enemy.vines) {
      v.live = (!v.parent || v.parent.live) && attached.has(v.block)
        && v.block.x === v.x && v.block.y === v.y;
      if (v.live) enemy.vines[n++] = v;
      else if (v.block.vine === v) delete v.block.vine;
    }
    if (n < enemy.vines.length) enemy.growTimer = Math.max(enemy.growTimer, recovery);
    enemy.vines.length = n;
  }

  function grow(enemy, field) {
    const { cols, rows, cell, topY, forbidden, occ } = field;
    const minRow = field.minRow ?? 0;
    const vines = enemy.vines;
    const count = vines.length + size * size;
    const rootRow = enemy.row;
    const center = enemy.col + (size - 1) / 2;
    // Внутри конуса свободные клетки и блоки собираются в отдельные пулы:
    // пока есть свободная клетка, блоки вообще не рассматриваются.
    // Клетки за конусом — отдельный запасной пул на случай, если внутри
    // всё занято или перекрыто препятствием.
    const free = [], blocked = [], outerFree = [], outerBlocked = [];
    let freeWeight = 0, blockedWeight = 0;
    let outerFreeWeight = 0, outerBlockedWeight = 0;
    // Есть ли у жилки хотя бы один потомок: концевой побег можно свести
    // с другим в одну клетку.
    const hasChild = new Set();
    for (const v of vines) if (v.parent) hasChild.add(v.parent);
    for (let i = 0; i < count; i++) {
      const parent = vines[i];
      const rootIndex = i - vines.length;
      const c = parent ? parent.col : enemy.col + rootIndex % size;
      const r = parent ? parent.row : enemy.row + Math.floor(rootIndex / size);
      for (const [dx,dy] of directions) {
        const a = c + dx, b = r + dy;
        if (a < 0 || a >= cols || b < minRow || b >= rows) continue;
        const key = b * cols + a;
        const block = occ.get(key);
        if (block?.vine || block?.unit || forbidden.has(key)) continue;
        if (!block && Math.abs(ball.x - (a+.5)*cell) < ball.radius + cell/2 &&
            Math.abs(ball.y - topY - (b+.5)*cell) < ball.radius + cell/2) continue;
        // Ветви не слипаются вдоль стенок: соседство с чужой жилкой
        // штрафует клетку, но не запрещает её. Если же в клетку
        // упираются два концевых побега (или больше), это общая цель —
        // штрафа нет, иначе она так и осталась бы пустой.
        let crowd = 0, tips = 0;
        for (const [ex,ey] of directions) {
          const nc = a + ex, nr = b + ey;
          if (nc < 0 || nc >= cols || nr < minRow || nr >= rows) continue;
          const other = occ.get(nr * cols + nc)?.vine;
          if (!other || other === parent) continue;
          const tip = !hasChild.has(other);
          const aimed = other.dirX === a - other.col
            && other.dirY === b - other.row;
          if (tip && aimed) continue;
          crowd++;
          if (tip) tips++;
        }
        const shared = tips >= 2;
        const above = Math.max(0, -b);
        const target = above > 0
          ? growth.crownHalf + above * growth.crownSlope
          : Math.max(growth.minHalf,
            (rootRow - b) / Math.max(1, rootRow) * growth.crownHalf);
        const absA = Math.abs(a - center);
        const absC = Math.abs(c - center);
        const outward = absA > absC;
        const beyond = absA > target + growth.beyondTol;
        const offX = c - center, offY = rootRow - r;
        const distance = Math.sqrt(offX * offX + offY * offY);
        const norm = Math.min(1, distance / growth.depthRef);
        let weight;
        if (dy < 0) {
          // Прямое продолжение вверх держит ствол; поворот в сторону
          // даёт ответвление.
          const straight = parent && parent.dirX === 0 && parent.dirY === -1;
          weight = straight ? growth.straightUp : 1;
        } else if (dy > 0) {
          weight = growth.down;
        } else if (beyond) {
          // Вбок за пределы конуса — только запасной ход.
          weight = growth.beyond;
        } else {
          weight = growth.sideBase
            + growth.sideGain * Math.pow(norm, growth.sidePower);
          if (outward) weight *= above > 0 ? growth.skyOut : growth.wallOut;
          else weight *= growth.inward * (absA <= target + .01 ? 1 : .5);
          if (block) weight *= growth.blockSide;
          // Чем дальше от источника, тем охотнее клетка ветвится.
          weight *= growth.branchBase
            + growth.branchGain * Math.pow(norm, growth.branchPower);
        }
        if (crowd > 0 && !shared) {
          weight *= Math.pow(growth.crowd, crowd);
        }
        if (!(weight > 0)) continue;
        const item = { weight, a, b, parent, dx, dy };
        const outer = dy === 0 && beyond;
        if (outer) {
          if (block) {
            outerBlocked.push(item);
            outerBlockedWeight += weight;
          } else {
            outerFree.push(item);
            outerFreeWeight += weight;
          }
        } else if (block) {
          blocked.push(item);
          blockedWeight += weight;
        } else {
          free.push(item);
          freeWeight += weight;
        }
      }
    }
    let pool, total;
    if (free.length) {
      pool = free;
      total = freeWeight;
    } else if (blocked.length) {
      pool = blocked;
      total = blockedWeight;
    } else if (outerFree.length) {
      pool = outerFree;
      total = outerFreeWeight;
    } else if (outerBlocked.length) {
      pool = outerBlocked;
      total = outerBlockedWeight;
    } else {
      return false;
    }
    if (!(total > 0)) return false;
    let pick = Math.random() * total;
    let chosen = pool[pool.length - 1];
    for (const item of pool) {
      pick -= item.weight;
      if (pick <= 0) {
        chosen = item;
        break;
      }
    }
    const { a: col, b: row, parent: from } = chosen;
    const x = col * cell, y = topY + row * cell;
    const key = row * cols + col;
    let block = occ.get(key);
    if (!block) {
      const width = Jumper.utils.blockSize();
      block = { x, y, width, height: width, hp: 1, maxHp: 1, unit: null };
      level.blocks.push(block);
      level.totalBlocks++;
      occ.set(key, block);
      field.changed = true;
    }
    const vine = {
      col, row, x, y, block, parent: from, live: true, born: ui.nowMs,
      dirX: chosen.dx, dirY: chosen.dy,
      // Сдвиг точки стыка вдоль границы блока: своя случайная точка у
      // каждой клетки, общая с родителем, поэтому жилки стыкуются.
      edge: .25 + Math.random() * .5
    };
    block.vine = vine;
    vines.push(vine);
    return true;
  }

  function update(enemy, dt, field) {
    prune(enemy);
    enemy.growTimer -= dt;
    if (enemy.growTimer > 0 || !Jumper.enemies.field.buildField) return field;
    enemy.growTimer = delay;
    const shared = !!field;
    field = field || Jumper.enemies.field.buildField();
    if (grow(enemy, field)) grow(enemy, field);
    if (!shared && field.changed) {
      Jumper.enemies.field.rebuildColumnCounts();
      field.changed = false;
    }
    return field;
  }

  function cut(enemy) {
    enemy.growTimer = recovery;
    enemy.hitUntil = ui.nowMs + 160;
    if (--enemy.hp > 0) return false;
    for (const v of enemy.vines) {
      if (v.block.vine === v) delete v.block.vine;
    }
    enemy.vines.length = 0;
    enemy.segments.length = 0;
    return true;
  }

  // Точка на общей границе двух соседних клеток. Сдвиг вдоль границы
  // случайный, но одна и та же точка у обеих клеток, поэтому жилки
  // стыкуются.
  function edgePoint(ac, ar, bc, br, shift, cell, baseY) {
    if (ac === bc) {
      const row = Math.max(ar, br);
      return { x: (ac + shift) * cell, y: baseY + row * cell };
    }
    const col = Math.max(ac, bc);
    return { x: col * cell, y: baseY + (ar + shift) * cell };
  }

  function draw(enemy, cam) {
    prune(enemy);
    const cell = Jumper.utils.cellSize();
    const w = enemy.width, x = enemy.x, y = enemy.y + cam;
    const baseY = enemy.y - enemy.row * cell;
    // Дети каждой жилки: от них зависит, прямо клетка идёт или поворачивает.
    const kids = new Map();
    for (const v of enemy.vines) {
      if (!v.parent) continue;
      let list = kids.get(v.parent);
      if (!list) kids.set(v.parent, list = []);
      list.push(v);
    }
    // Жилки соединяют соседние блоки: внутри клетки прямая с наклоном,
    // поворот идёт через середину клетки, затем в бок к потомку.
    ctx.save();
    ctx.beginPath();
    const rootX = x + w / 2, rootY = enemy.y + w / 2;
    for (const v of enemy.vines) {
      if (v.x < world.cameraX-cell*2 || v.x > world.cameraX+world.canvasW+cell) continue;
      const pc = v.parent ? v.parent.col : Math.max(enemy.col, Math.min(v.col, enemy.col + size - 1));
      const pr = v.parent ? v.parent.row : Math.max(enemy.row, Math.min(v.row, enemy.row + size - 1));
      const shift = v.edge === undefined ? .5 : v.edge;
      const entry = edgePoint(pc, pr, v.col, v.row, shift, cell, baseY);
      if (!v.parent) {
        // Первый побег выходит из-под корня: часть внутри корня скрыта спрайтом.
        ctx.moveTo(rootX, rootY + cam);
        ctx.lineTo(entry.x, entry.y + cam);
      }
      const cx = v.x + cell / 2, cy = v.y + cell / 2;
      const t = Math.max(0, Math.min(1, (ui.nowMs - v.born) / 280));
      if (t < 1) {
        ctx.moveTo(entry.x, entry.y + cam);
        ctx.lineTo(entry.x + (cx - entry.x) * t, entry.y + cam + (cy - entry.y) * t);
        continue;
      }
      const list = kids.get(v) || [];
      if (list.length === 0) {
        ctx.moveTo(entry.x, entry.y + cam);
        ctx.lineTo(cx, cy + cam);
        continue;
      }
      const out = (child) => edgePoint(
        v.col, v.row, child.col, child.row,
        child.edge === undefined ? .5 : child.edge, cell, baseY
      );
      const dx = v.col - pc, dy = v.row - pr;
      if (list.length === 1 && list[0].col - v.col === -dx && list[0].row - v.row === -dy) {
        // Сквозная клетка: одна наклонная прямая от входа к выходу.
        const next = out(list[0]);
        ctx.moveTo(entry.x, entry.y + cam);
        ctx.lineTo(next.x, next.y + cam);
        continue;
      }
      // Поворот или ветвление: до середины клетки, потом в бок.
      ctx.moveTo(entry.x, entry.y + cam);
      ctx.lineTo(cx, cy + cam);
      const first = out(list[0]);
      ctx.lineTo(first.x, first.y + cam);
      for (let i = 1; i < list.length; i++) {
        const next = out(list[i]);
        ctx.moveTo(cx, cy + cam);
        ctx.lineTo(next.x, next.y + cam);
      }
    }
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.lineWidth = cell*.34;
    ctx.strokeStyle = '#07122d';
    ctx.stroke();
    ctx.lineWidth = cell*.09;
    ctx.strokeStyle = '#54deec';
    ctx.stroke();
    ctx.restore();
    if (Jumper.tiles) ctx.drawImage(Jumper.tiles.sprite('plant'),x,y,w,w);
    else { ctx.fillStyle = '#145238'; ctx.fillRect(x,y,w,w); }
    if (enemy.hitUntil > ui.nowMs) {
      ctx.fillStyle = 'rgba(255,60,125,.45)';
      ctx.fillRect(x,y,w,w);
    }
    ctx.fillStyle = '#d7ffff';
    for (let i=0; i<enemy.hp; i++) ctx.fillRect(x+w*(.23+i*.19),y+w*.91,w*.15,w*.04);
  }
  Jumper.enemies.plant = { create, update, cut, draw };
})();
