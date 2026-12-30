window.Jumper = window.Jumper || {};
(() => {
  const { world, level, ui, ball } = Jumper.state;
  const { ctx } = Jumper;
  const size = Jumper.config.ENEMY_SIZE_CELLS || 3;
  const delay = Jumper.config.ENEMY_PLANT_GROW_MS || 1800;
  const recovery = Jumper.config.ENEMY_PLANT_RECOVERY_MS || 6000;
  const directions = [[0,-1],[-1,0],[1,0],[0,1]];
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
    const vines = enemy.vines;
    const count = vines.length + size * size;
    // Сначала заращиваем пустоты. В толще стены тянемся вверх,
    // на поверхности расширяем крону в стороны.
    let best = Infinity, from, col, row;
    for (let i = 0; i < count; i++) {
      const parent = vines[i];
      const rootIndex = i - vines.length;
      const c = parent ? parent.col : enemy.col + rootIndex % size;
      const r = parent ? parent.row : enemy.row + Math.floor(rootIndex / size);
      for (const [dx,dy] of directions) {
        const a = c + dx, b = r + dy;
        if (a < 0 || a >= cols || b < (field.minRow ?? 0) || b >= rows) continue;
        const key = b * cols + a;
        const block = occ.get(key);
        if (block?.vine || forbidden.has(key)) continue;
        if (!block && Math.abs(ball.x - (a+.5)*cell) < ball.radius + cell/2 &&
            Math.abs(ball.y - topY - (b+.5)*cell) < ball.radius + cell/2) continue;
        const distance = Math.abs(a - enemy.col - (size-1)/2);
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
