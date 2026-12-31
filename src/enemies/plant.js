window.Jumper = window.Jumper || {};
(() => {
  const { world, level, ui, ball } = Jumper.state;
  const { ctx } = Jumper;
  const delay = Jumper.config.ENEMY_PLANT_GROW_MS || 1800;
  const recovery = Jumper.config.ENEMY_PLANT_RECOVERY_MS || 6000;
  const directions = [[0,-1],[-1,0],[1,0],[0,1]];
  let nextId = 1;

  function create(col, row) {
    const cell = Jumper.utils.cellSize();
    const enemy = {
      type: 'plant', id: nextId++, col, row, hp: 3, growTimer: delay,
      x: col * cell, y: world.groundTopY + row * cell,
      width: cell, height: cell, segments: [], vines: []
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
    const vine = { col, row, x, y, block, parent: from, live: true, born: ui.nowMs };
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

  function draw(enemy, cam) {
    prune(enemy);
    const cell = Jumper.utils.cellSize();
    const w = enemy.width, x = enemy.x, y = enemy.y + cam;
    // Жилки соединяют соседние блоки. Два прохода на всю ветвь.
    ctx.save();
    ctx.beginPath();
    for (const v of enemy.vines) {
      if (v.x < world.cameraX-cell*2 || v.x > world.cameraX+world.canvasW+cell) continue;
      const px = v.parent ? v.parent.x + cell/2 : x + w/2;
      const py = v.parent ? v.parent.y + cell/2 : enemy.y + w/2;
      const t = Math.min(1, (ui.nowMs - v.born) / 280);
      ctx.moveTo(px,py+cam);
      ctx.lineTo(px+(v.x+cell/2-px)*t,py+cam+(v.y+cell/2-py)*t);
    }
    ctx.lineWidth = cell*.34;
    ctx.strokeStyle = '#07122d';
    ctx.stroke();
    ctx.lineWidth = cell*.09;
    ctx.strokeStyle = '#52ff90';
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
    return Math.max(top, reachable) + (shadow ? 0 : 3*cell);
  }

  function launch(route, cell, f) {
    const left = Math.max(0, Math.ceil(world.cameraX / cell));
    const right = Math.min(Jumper.utils.colsCount()-1, Math.floor((world.cameraX+world.canvasW)/cell)-1);
    const span = right-left;
    const start = route.dir > 0 ? left : right;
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
      const row = -7-Math.floor(f.random()*2);
      cloud = Jumper.enemies.darkener.create(col, row, f.random);
      level.enemies.push(cloud);
    }
    return {
      dir: route.dir, start, span, col: start - stride*route.dir, step: -stride,
      cloud,
      y: flightY(f.shadow, cell),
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
        s.interval /= 4;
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
    if (level.shadowFlights?.ship) level.shadowFlights.ship.y = flightY(true, cell);
    if (f?.ship) f.ship.y = flightY(false, cell);
    if (f?.seed) f.seed.y += dy;
  }
  Jumper.enemies.bomber = { schedule, touch, update: updateFlight, draw: drawFlight, shiftY };
  Jumper.enemies.plant = { create, update, cut, draw };
})();
