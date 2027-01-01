window.Jumper = window.Jumper || {};

(() => {
  const { level, ui, world } = Jumper.state;
  const { ctx } = Jumper;
  const saveKey = 'jumper.v1.achievements';
  const medals = Array(Jumper.config.LEVEL_MAX + 1).fill(0);
  try {
    const stored = JSON.parse(localStorage.getItem(saveKey));
    for (let n = 1; n < medals.length; n++) {
      if (Number.isInteger(stored?.[n])) medals[n] = stored[n] & 7;
    }
  } catch {}

  // === Три независимых награды на карту. Счётчики — за одну попытку.
  function begin() {
    const n = level.number;
    const tier = Math.floor((n - 1) / 5);
    const stats = { burst: 0, lonely: 0, boxes: 0, bonuses: 0, units: 0 };
    function goal(id, name, condition, target) {
      return { id, name, condition, target, value: 0, ratio: 0 };
    }
    const burst = goal('burst', 'Мощный удар', 'Клетки за один удар или взрыв', 6 + tier * 2);
    const bonus = goal('bonuses', 'Коллекционер', 'Собрать бонусы', 2 + tier);
    const lonely = goal('lonely', 'Охотник', 'Разбить одинокие блоки', 2 + tier);
    const score = goal('score', 'На рекорд', 'Набрать игровые очки', 150 + 35 * n);
    const boxes = level.boxes.length
      ? goal('boxes', 'Кладоискатель', 'Открыть ящики', Math.min(level.boxes.length, 2 + tier))
      : burst;
    const units = level.units.length
      ? goal('units', 'Пролом', 'Разбить составные юниты', Math.min(level.units.length, 3 + tier))
      : lonely;
    const pairs = [[burst, score], [bonus, lonely], [boxes, score], [units, burst], [lonely, boxes]];
    const items = pairs[(n - 1) % pairs.length];
    // На картах с отключёнными ящиками и юнитами оставляем достижимые цели.
    if (items[0].id === items[1].id) items[1] = score;
    items.push(goal('clear', 'До последнего', 'Уничтожить все клетки стены', level.totalBlocks));
    // Старый рекорд подтверждает полную зачистку.
    if (level.mission.best === 100) medals[n] |= 4;
    level.achievements = { stats, items, newly: 0, closest: null, notice: '', noticeUntil: 0 };
    ui.achievementButton = null;
    update();
  }

  function update() {
    const a = level.achievements;
    const n = level.number;
    const previous = medals[n];
    a.closest = null;
    for (let i = 0; i < a.items.length; i++) {
      const item = a.items[i];
      const bit = 1 << i;
      let value = a.stats[item.id];
      if (item.id === 'score') value = level.score;
      if (item.id === 'clear') {
        item.target = Math.max(1, level.totalBlocks);
        value = level.mission.percent === 100 ? item.target : Math.min(item.target - 1, level.destroyedThisLevel);
      }
      if (!(previous & bit) && value >= item.target) {
        medals[n] |= bit;
        a.notice = item.name;
        a.noticeUntil = ui.nowMs + 1800;
      }
      item.done = !!(medals[n] & bit);
      item.value = item.done ? item.target : value;
      item.ratio = item.value / item.target;
      if (!item.done && (!a.closest || item.ratio > a.closest.ratio)) a.closest = item;
    }
    if (medals[n] !== previous) {
      a.newly += count(n) - countBits(previous);
      try { localStorage.setItem(saveKey, JSON.stringify(medals)); } catch {}
    }
  }

  function countBits(mask) {
    return (mask & 1) + ((mask >> 1) & 1) + ((mask >> 2) & 1);
  }

  function count(n) {
    return countBits(medals[n] | (Jumper.missions.getBest(n) === 100 ? 4 : 0));
  }

  function open() {
    ui.gameStateBeforeMenu = ui.gameState;
    ui.activePointerId = null;
    ui.activeTapX = 0;
    ui.achievementClose = null;
    ui.gameState = 'achievements';
  }

  // === Круговой индикатор и список достижений
  function ring(x, y, r, fraction, color, width) {
    ctx.lineWidth = width;
    ctx.lineCap = 'butt';
    ctx.strokeStyle = '#443f61';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.stroke();
    if (!fraction) return;
    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, -Math.PI / 2, Math.PI * (2 * fraction - .5));
    ctx.stroke();
  }

  function drawIndicator() {
    const { closest: item, notice, noticeUntil } = level.achievements;
    const x = Math.round(Math.min(world.screenW * .46, 165));
    const y = 34;
    ui.achievementButton = { x: x - 29, y: y - 29, w: 58, h: 72 };
    ctx.save();
    ctx.fillStyle = '#15112e';
    ctx.beginPath();
    ctx.arc(x, y, 28, 0, 2 * Math.PI);
    ctx.fill();
    ring(x, y, 24, item ? item.ratio : 1, item ? '#71e9ff' : '#ffdc78', 4);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffdc78';
    ctx.font = 'bold 20px Arial';
    ctx.fillText('★', x, y - 6);
    ctx.font = 'bold 11px Arial';
    ctx.fillStyle = '#fff';
    ctx.fillText(count(level.number) + '/3', x, y + 10);
    ctx.font = 'bold 12px Arial';
    ctx.shadowBlur = 4;
    ctx.shadowColor = '#000';
    ctx.fillText(item ? item.name : 'Все собраны', x, y + 37, 98);
    if (ui.nowMs < noticeUntil) {
      ctx.globalAlpha = Math.min(1, (noticeUntil - ui.nowMs) / 300);
      ctx.fillStyle = '#19152f';
      ctx.fillRect(x - 92, y + 49, 184, 26);
      ctx.fillStyle = '#ffdc78';
      ctx.fillText('★ Получено · ' + notice, x, y + 62, 176);
    }
    ctx.restore();
  }

  function drawPanel() {
    const w = Math.min(world.screenW - 20, 410);
    const h = Math.min(world.screenH - 16, 430);
    const x = (world.screenW - w) / 2;
    const y = (world.screenH - h) / 2;
    const mid = world.screenW / 2;
    const a = level.achievements;
    const back = ui.gameStateBeforeMenu === 'levelComplete';
    ctx.save();
    ctx.fillStyle = 'rgba(5,3,18,.82)';
    ctx.fillRect(0, 0, world.screenW, world.screenH);
    ctx.fillStyle = '#19152f';
    ctx.fillRect(x, y, w, h);
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffda77';
    ctx.font = 'bold 13px Arial';
    ctx.fillText((back ? '' : 'ПАУЗА   ·   ') + 'УРОВЕНЬ ' + level.number, mid, y + h * .055);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 20px Arial';
    ctx.fillText('Достижения   ' + count(level.number) + ' / 3', mid, y + h * .125);
    ctx.font = '12px Arial';
    ctx.fillStyle = '#c6c0e4';
    ctx.fillText('Условия за одну попытку. Награды сохраняются.', mid, y + h * .19, w - 18);
    for (let i = 0; i < a.items.length; i++) {
      const item = a.items[i];
      const cy = y + h * (.33 + i * .20);
      const left = x + 64;
      const color = item.done ? '#ffda77' : '#7beaff';
      ctx.fillStyle = item === a.closest ? '#293252' : '#272240';
      ctx.fillRect(x + 10, cy - h * .092, w - 20, h * .184);
      ring(x + 36, cy, Math.min(16, h * .055), item.ratio, color, 3);
      ctx.fillStyle = color;
      ctx.textAlign = 'center';
      ctx.font = 'bold 16px Arial';
      ctx.fillText(item.done ? '★' : String(i + 1), x + 36, cy);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 15px Arial';
      ctx.fillText(item.name, left, cy - 10, w - 166);
      ctx.fillStyle = '#ccc5e8';
      ctx.font = '12px Arial';
      ctx.fillText(item.condition, left, cy + 11, w - 84);
      ctx.textAlign = 'right';
      ctx.fillStyle = color;
      ctx.font = 'bold 12px Arial';
      ctx.fillText(item.value + ' / ' + item.target, x + w - 20, cy - 10, 80);
    }
    const b = { x: x + 12, y: y + h * .85, w: w - 24, h: h * .12 };
    ui.achievementClose = b;
    ctx.fillStyle = '#85ecff';
    ctx.fillRect(b.x, b.y, b.w, b.h);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#17132e';
    ctx.font = 'bold 16px Arial';
    ctx.fillText(back ? 'К результатам' : 'Продолжить игру', mid, b.y + b.h / 2);
    ctx.restore();
  }

  Jumper.achievements = { begin, update, count, open, drawIndicator, drawPanel, ring };
})();
