window.Jumper = window.Jumper || {};
(() => {
  const { world, level, ui, ball } = Jumper.state;
  const { ctx } = Jumper;
  const delay = Jumper.config.ENEMY_PLANT_GROW_MS || 1800;
  const recovery = Jumper.config.ENEMY_PLANT_RECOVERY_MS || 6000;
  const directions = [[0,-1],[-1,0],[1,0],[0,1]];
  // Геометрия лозы: у каждой клетки своя точка стыка со случайным сдвигом,
  // поэтому отрезки наклонены случайно, но всегда стыкуются. Настройки
  // читаются с запасом — из старого кэша config.js их может не быть.
  const HUB_JITTER = Jumper.config.ENEMY_VINE_HUB_JITTER || 0.34;
  const CROSS_JITTER = Jumper.config.ENEMY_VINE_CROSS_JITTER || 0.4;
  const GROW_MS = Jumper.config.ENEMY_VINE_GROW_MS || 280;
  const VINE_DARK = Jumper.config.ENEMY_COLOR_VINE_DARK || '#07122d';
  const VINE_COLOR = Jumper.config.ENEMY_COLOR_VINE || '#52ff90';
  // Высота полёта инвадеров в клетках от верхней точки маршрута.
  const BOMBER_FLY_CELLS = Jumper.config.ENEMY_BOMBER_FLY_CELLS ?? 3;
  const DARKENER_FLY_CELLS = Jumper.config.ENEMY_DARKENER_FLY_CELLS ?? 12;
  const DARKENER_WALL_CLEAR_CELLS = Jumper.config.ENEMY_DARKENER_WALL_CLEAR_CELLS ?? 2;
  let nextId = 1;
  let nextVineId = 1;

  // Детерминированный шум по числу: точка стыка лозы не меняется от кадра
  // к кадру, но у каждой клетки своя.
  function noise(seed) {
    let x = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
    x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35) >>> 0;
    x ^= x >>> 16;
    return (x >>> 0) / 4294967296;
  }

  function create(col, row) {
    const cell = Jumper.utils.cellSize();
    const enemy = {
      type: 'plant', id: nextId++, col, row, hp: 3, growTimer: delay,
      x: col * cell, y: world.groundTopY + row * cell,
      width: cell, height: cell, segments: [], vines: []
    };
    // Точка стыка в корневой клетке: от неё идут все побеги.
    enemy.hub = {
      ox: (noise(enemy.id * 4 + 1) - .5) * cell * HUB_JITTER,
      oy: (noise(enemy.id * 4 + 2) - .5) * cell * HUB_JITTER,
    };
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
    const vines = enemy.vines;
    // Сначала заращиваем пустоты. В толще стены тянемся вверх,
    // на поверхности расширяем крону в стороны.
    let best = Infinity, from, col, row;
    for (let i = 0; i <= vines.length; i++) {
      const parent = vines[i];
      const c = parent ? parent.col : enemy.col;
      const r = parent ? parent.row : enemy.row;
      for (const [dx,dy] of directions) {
        const a = c + dx, b = r + dy;
        if (a < 0 || a >= cols || b < (field.minRow ?? 0) || b >= rows) continue;
        const key = b * cols + a;
        const block = occ.get(key);
        if (block?.vine || forbidden.has(key)) continue;
        if (!block && Math.abs(ball.x - (a+.5)*cell) < ball.radius + cell/2 &&
            Math.abs(ball.y - topY - (b+.5)*cell) < ball.radius + cell/2) continue;
        const distance = Math.abs(a - enemy.col);
        const score = block ? rows + b + distance : Math.abs(b) + distance*.8;
        if (score >= best) continue;
        best = score;
        from = parent;
        col = a;
        row = b;
      }
    }
    if (best === Infinity) return false;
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
    const vineId = nextVineId++;
    const parentCol = from ? from.col : enemy.col;
    const parentRow = from ? from.row : enemy.row;
    const dirX = col - parentCol, dirY = row - parentRow;
    // Точка перехода через границу клеток: середина общего края со
    // случайным сдвигом вдоль него. Её берут обе клетки, поэтому отрезки
    // всегда стыкуются.
    const shift = (noise(vineId * 7 + 3) - .5) * cell * CROSS_JITTER;
    const vine = {
      id: vineId, col, row, x, y, block, parent: from, live: true, born: ui.nowMs,
      // Точка стыка внутри клетки: отрезок идёт к ней и уходит вбок.
      hub: {
        ox: (noise(vineId * 7 + 1) - .5) * cell * HUB_JITTER,
        oy: (noise(vineId * 7 + 2) - .5) * cell * HUB_JITTER,
      },
      cross: {
        ox: -dirX * cell / 2 - dirY * shift,
        oy: -dirY * cell / 2 + dirX * shift,
      },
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
    for (const v of enemy.vines) delete v.block.vine;
    enemy.segments.length = 0;
    return true;
  }

  function drawSeed(x,y,w) {
    if (Jumper.tiles) ctx.drawImage(Jumper.tiles.sprite('plant'),x-w/2,y-w/2,2*w,2*w);
    else { ctx.fillStyle = '#44ff78'; ctx.fillRect(x,y,w,w); }
  }

  // Точки одного отрезка лозы: от стыка родителя через границу клеток к
  // середине своей клетки. Поворот идёт через середину блока, а сдвиг
  // точки стыка даёт отрезку случайный наклон.
  const segScratch = [{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }];
  const ZERO_HUB = { ox: 0, oy: 0 };

  function vineSegment(enemy, v, t) {
    const cell = Jumper.utils.cellSize();
    const cx = v.x + cell / 2, cy = v.y + cell / 2;
    const hub = v.hub || ZERO_HUB;
    const cross = v.cross || ZERO_HUB;
    let sx, sy;
    if (v.parent) {
      const ph = v.parent.hub || ZERO_HUB;
      sx = v.parent.x + cell / 2 + ph.ox;
      sy = v.parent.y + cell / 2 + ph.oy;
    } else {
      const rh = enemy.hub || ZERO_HUB;
      sx = enemy.x + enemy.width / 2 + rh.ox;
      sy = enemy.y + enemy.height / 2 + rh.oy;
    }
    const p = segScratch;
    p[0].x = sx; p[0].y = sy;
    p[1].x = cx + cross.ox; p[1].y = cy + cross.oy;
    p[2].x = cx + hub.ox; p[2].y = cy + hub.oy;
    if (t >= 1) return 3;
    const l1 = Math.hypot(p[1].x - p[0].x, p[1].y - p[0].y);
    const l2 = Math.hypot(p[2].x - p[1].x, p[2].y - p[1].y);
    let rest = (l1 + l2) * t;
    if (rest <= l1) {
      const k = l1 > 0 ? rest / l1 : 0;
      p[1].x = p[0].x + (p[1].x - p[0].x) * k;
      p[1].y = p[0].y + (p[1].y - p[0].y) * k;
      return 2;
    }
    rest -= l1;
    const k = l2 > 0 ? rest / l2 : 0;
    p[2].x = p[1].x + (p[2].x - p[1].x) * k;
    p[2].y = p[1].y + (p[2].y - p[1].y) * k;
    return 3;
  }

  function draw(enemy, cam) {
    prune(enemy);
    const cell = Jumper.utils.cellSize();
    const w = enemy.width, x = enemy.x, y = enemy.y + cam;
    // Жилки соединяют соседние блоки: отрезок идёт от точки стыка
    // родителя через границу клеток к середине своей. Два прохода на всю
    // ветвь: тёмная подложка и яркая жила.
    ctx.save();
    ctx.beginPath();
    for (const v of enemy.vines) {
      if (v.x < world.cameraX-cell*2 || v.x > world.cameraX+world.canvasW+cell) continue;
      const t = Math.min(1, (ui.nowMs - v.born) / GROW_MS);
      const n = vineSegment(enemy, v, t);
      ctx.moveTo(segScratch[0].x, segScratch[0].y+cam);
      for (let i = 1; i < n; i++) ctx.lineTo(segScratch[i].x, segScratch[i].y+cam);
    }
    ctx.lineWidth = cell*.34;
    ctx.strokeStyle = VINE_DARK;
    ctx.stroke();
    ctx.lineWidth = cell*.09;
    ctx.strokeStyle = VINE_COLOR;
    ctx.stroke();
    ctx.restore();
    drawSeed(x,y,w);
    if (enemy.hitUntil > ui.nowMs) {
      ctx.fillStyle = 'rgba(255,60,125,.45)';
      ctx.fillRect(x,y,w,w);
    }
    ctx.fillStyle = '#d7ffff';
    for (let i=0; i<enemy.hp; i++) ctx.fillRect(x+w*(.23+i*.19),y+w*.91,w*.15,w*.04);
  }

  // === Полёты инвадеров. Шаг общий, маршруты независимы.
  const stride = 3;
  function schedule(count, random, shadow = false) {
    const routes = [];
    for (let i = 0; i < count; i++) {
      routes.push({ dir: random() < .5 ? 1 : -1, fraction: .5 + random()/6 });
    }
    const flight = { routes, wait: shadow ? 1200 : 700, ship: null, seed: null, shadow, random };
    if (shadow) level.shadowFlights = flight;
    else level.flights = flight;
  }

  function flightY(shadow, cell) {
    // Мировая высота общая для отрисовки, касания и сброса. Камеру добавляет только drawFlight.
    const top = Math.min(world.canvasH*.10, world.groundTopY-15*cell);
    const reachable = world.groundTopY - Jumper.config.POWER_REF_HEIGHT + cell;
    const base = Math.max(top, reachable);
    if (!shadow) return base + BOMBER_FLY_CELLS * cell;
    // Затемнитель летит ниже бомбардировщика: под ним висит облако сот,
    // и оно затеняет стену. Но в стену он не влезает — облако должно
    // остаться над верхним рядом стены.
    const limit = world.groundTopY - DARKENER_WALL_CLEAR_CELLS * cell;
    return Math.min(base + DARKENER_FLY_CELLS * cell, limit);
  }

  // Облако сот висит под кораблём: верх облака — у самого низа корпуса.
  // Клетка 0.8 — запас на полувысоту соты, она свисает над осью облака.
  const CLOUD_DROP = 2.8;
  function cloudY(shipY, cell) {
    return shipY + CLOUD_DROP*cell;
  }

  function launch(route, cell, f) {
    const left = Math.max(0, Math.ceil(world.cameraX / cell));
    const right = Math.min(Jumper.utils.colsCount()-1, Math.floor((world.cameraX+world.canvasW)/cell)-1);
    const span = right-left;
    const start = route.dir > 0 ? left : right;
    const shipY = flightY(f.shadow, cell);
    let cloud = null;
    if (f.shadow) {
      const reach = Jumper.config.DARKENER_SIDE_CELLS || 14;
      const margin = Math.min(reach, Math.floor(span/2));
      // Разносим новые облака по горизонтали, чтобы соты не накладывались.
      let col = left+margin, best = -1;
      for (let c = left+margin; c <= right-margin; c++) {
        let gap = 2*reach+1;
        for (const e of level.enemies) {
          if (e.type === 'darkener') gap = Math.min(gap, Math.abs(c-e.col));
        }
        const score = gap + f.random();
        if (score > best) { best = score; col = c; }
      }
      // Облако — на высоте корабля, а не у верха стены: инвадер и его
      // затемнение должны быть на одной высоте.
      const cloudTop = cloudY(shipY, cell);
      const row = Math.round((cloudTop-world.groundTopY)/cell);
      cloud = Jumper.enemies.darkener.create(col, row, f.random, cloudTop);
      cloud.followsShip = true;
      level.enemies.push(cloud);
    }
    return {
      dir: route.dir, start, span, col: start - stride*route.dir, step: -stride,
      cloud,
      y: shipY,
      drop: Infinity, target: Math.round(span*route.fraction), loaded: !f.shadow,
      interval: stride * Math.max(110, Math.min(285, 11200 / Math.max(1,span))), elapsed: 0
    };
  }

  // Корень занимает свободную клетку над первой опорой.
  function landingRow(col, aiming = false) {
    const cols = Jumper.utils.colsCount();
    const blocks = Jumper.utils.wallBlocks?.();
    const cell = Jumper.utils.cellSize();
    const top = world.blockTopY ?? world.groundTopY;
    let y = Infinity;
    if (blocks) {
      for (let r = 0; r < world.blockRows; r++) {
        if (blocks[r*cols+col]) { y = top+r*cell; break; }
      }
    } else {
      for (const b of level.blocks) if (Math.round(b.x/cell) === col) y = Math.min(y,b.y);
    }
    if (!Number.isFinite(y) || y < top+cell) return null;
    if (aiming && Math.abs(ball.x-(col+.5)*cell) < ball.radius+cell/2 &&
        Math.abs(ball.y-y+cell/2) < ball.radius+cell/2) return null;
    for (const e of level.enemies) {
      if (e.type === 'mine' && col >= e.col && col < e.col+e.width/cell) return null;
      if (e.type === 'plant' && e.col === col && e.y < y) return null;
    }
    for (const box of level.boxes) {
      if (box.y < y && col*cell >= box.x && col*cell < box.x+box.width) return null;
    }
    return Math.round((y-world.groundTopY)/cell)-1;
  }

  function chooseDrop(ship, cell) {
    const half = Math.ceil(ship.span/(2*stride))*stride;
    let best = Infinity;
    for (let i = half; i <= ship.span; i += stride) {
      const row = landingRow(ship.start+i*ship.dir, true);
      if (row === null || world.groundTopY+row*cell < ship.y+2*cell) continue;
      const score = Math.abs(i-ship.target) + (i > 2*ship.span/3 ? ship.span : 0);
      if (score < best) {
        best = score;
        ship.drop = i;
      }
    }
  }

  function finish(f) {
    if (f.ship.cloud) f.ship.cloud.emitting = false;
    f.ship = null;
  }

  function touch(x, y) {
    checkTouch(level.flights, x, y);
    checkTouch(level.shadowFlights, x, y);
  }

  function checkTouch(f, x, y) {
    const s = f?.ship;
    if (!s) return;
    const cell = Jumper.utils.cellSize();
    const cx = (s.col+.5)*cell, cy = s.y+cell;
    const vx = ball.x-x, vy = ball.y-y;
    const t = Math.max(0, Math.min(1, ((cx-x)*vx+(cy-y)*vy)/(vx*vx+vy*vy || 1)));
    const dx = Math.max(0, Math.abs(x+vx*t-cx)-2.5*cell);
    const dy = Math.max(0, Math.abs(y+vy*t-cy)-cell);
    if (dx*dx+dy*dy <= ball.radius*ball.radius) finish(f);
  }

  function updateFlight(dt) {
    updateRoute(level.flights, dt);
    updateRoute(level.shadowFlights, dt);
  }

  function updateRoute(f, dt) {
    if (!f) return;
    const cell = Jumper.utils.cellSize();
    if (f.seed) {
      const seed = f.seed;
      seed.speed += cell*48*dt/1000;
      seed.y += seed.speed*dt/1000;
      if (seed.y >= world.groundTopY+seed.row*cell) {
        // За время падения опора могла исчезнуть.
        seed.row = landingRow(seed.col);
        if (seed.row === null) f.seed = null;
        else if (seed.y >= world.groundTopY+seed.row*cell) {
          const plant = create(seed.col, seed.row);
          plant.kind = 'enemy';
          plant.enemy = plant;
          level.enemies.push(plant);
          f.seed = null;
        }
      }
    }
    if (!f.ship) {
      if (f.seed) return;
      if (!f.routes.length) {
        if (f.shadow) level.shadowFlights = null;
        else level.flights = null;
        return;
      }
      f.wait -= dt;
      if (f.wait > 0) return;
      f.ship = launch(f.routes.shift(), cell, f);
      f.wait = 6000;
    }
    const s = f.ship;
    s.elapsed += dt;
    while (s.elapsed >= s.interval) {
      s.elapsed -= s.interval;
      s.col += s.dir*stride;
      s.step += stride;
      if (s.step > s.span+3) { finish(f); return; }
      checkTouch(f, ball.x, ball.y);
      if (!f.ship) return;
      if (s.cloud?.emitting) Jumper.enemies.darkener.emit(s.cloud, s.dir, (s.col+.5)*cell);
      if (!s.loaded) continue;
      if (s.step >= s.span/2 && s.step-stride < s.span/2) chooseDrop(s, cell);
      if (s.step >= s.drop && s.step <= s.span) {
        const row = landingRow(s.col, true);
        if (row === null || world.groundTopY+row*cell < s.y+2*cell) continue;
        f.seed = { col: s.col, y: s.y+2*cell, speed: cell*6, row };
        s.loaded = false;
        // Сбросил растение — улетает вдвое медленнее обычного.
        s.interval *= 2;
      }
    }
  }

  function drawFlight(cam, visibilityAt) {
    const shadow = level.shadowFlights?.ship;
    const f = level.flights;
    if (!shadow && !f) return;
    const cell = Jumper.utils.cellSize();
    if (shadow) ctx.drawImage(Jumper.tiles.sprite('shadowShip'),
      (shadow.col-2)*cell,shadow.y+cam,cell*5,cell*2);
    if (!f) return;
    const s = f.ship;
    if (s) {
      const x = s.col*cell, y = s.y+cam;
      if (s.loaded) drawSeed(x,y+cell*2,cell);
      ctx.drawImage(Jumper.tiles.sprite('bomber'),x-cell*2,y,cell*5,cell*2);
    }
    if (f.seed) {
      const x = f.seed.col*cell, y = f.seed.y;
      const alpha = ctx.globalAlpha;
      ctx.globalAlpha = alpha * visibilityAt(x+cell/2,y+cell/2);
      drawSeed(x,y+cam,cell);
      ctx.globalAlpha = alpha;
    }
  }

  function shiftY(dy) {
    const f = level.flights;
    const cell = Jumper.utils.cellSize();
    // Корабль и его облако сот держатся на одной высоте: при смене размера
    // окна высоты пересчитываются вместе.
    const shadowShip = level.shadowFlights?.ship;
    if (shadowShip) {
      shadowShip.y = flightY(true, cell);
      if (shadowShip.cloud) shadowShip.cloud.y = cloudY(shadowShip.y, cell);
    }
    if (f?.ship) f.ship.y = flightY(false, cell);
    if (f?.seed) f.seed.y += dy;
  }
  Jumper.enemies.bomber = { schedule, touch, update: updateFlight, draw: drawFlight, shiftY };
  Jumper.enemies.plant = { create, update, cut, draw };
})();
