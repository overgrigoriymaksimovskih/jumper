window.Jumper = window.Jumper || {};

(() => {
  const {
    UPGRADE_LEVEL_MIN,
    UPGRADE_LEVEL_MAX,
    RADIUS_UPGRADE_STEP_PX,
    craterRadiiPx,
  } = Jumper.config;
  const { upgrades } = Jumper.state;

  // Идентификаторы улучшений: по ним меню знает, что менять.
  const UPGRADE_IDS = ['radius', 'damage'];

  // Приводит уровень улучшения к диапазону 1..10.
  function clampLevel(value) {
    const parsed = Math.trunc(Number(value));
    if (!Number.isFinite(parsed)) return UPGRADE_LEVEL_MIN;
    return Math.min(UPGRADE_LEVEL_MAX, Math.max(UPGRADE_LEVEL_MIN, parsed));
  }

  // Текущий уровень улучшения по идентификатору.
  function getLevel(id) {
    if (id === 'radius') return clampLevel(upgrades.radiusLevel);
    if (id === 'damage') return clampLevel(upgrades.damageLevel);
    return UPGRADE_LEVEL_MIN;
  }

  // === Цена растёт на 100 баллов каждые две ступени.
  const saveKey = 'jumper.v2.skills';

  function cost(level) {
    return 100 * Math.ceil((level - UPGRADE_LEVEL_MIN) / 2);
  }

  function spent(level) {
    let total = 0;
    for (let n = UPGRADE_LEVEL_MIN + 1; n <= level; n++) total += cost(n);
    return total;
  }

  function available() {
    return upgrades.earned - UPGRADE_IDS.reduce(
      (sum, id) => sum + spent(getLevel(id)), 0
    );
  }

  function restore(earned) {
    upgrades.earned = earned;
    try {
      const saved = JSON.parse(localStorage.getItem(saveKey));
      if (!saved) return;
      for (const id of UPGRADE_IDS) {
        setLevel(id, saved[id], false);
      }
    } catch {}
  }

  // Ставит уровень в пределах заработанных очков.
  function setLevel(id, value, save = true) {
    let lv = clampLevel(value);
    const budget = available() + spent(getLevel(id));
    while (lv > UPGRADE_LEVEL_MIN && spent(lv) > budget) lv--;
    if (lv === getLevel(id)) return lv;
    if (id === 'radius') upgrades.radiusLevel = lv;
    else if (id === 'damage') upgrades.damageLevel = lv;
    else return UPGRADE_LEVEL_MIN;
    upgrades.version += 1;
    if (save) {
      try {
        localStorage.setItem(saveKey, JSON.stringify({
          radius: getLevel('radius'), damage: getLevel('damage'),
        }));
      } catch {}
    }
    return lv;
  }

  // Повышает или понижает уровень улучшения.
  function changeLevel(id, delta) {
    const step = Math.trunc(Number(delta)) || 0;
    return setLevel(id, getLevel(id) + step);
  }

  // Прибавка к радиусу воронки от улучшения «увеличитель радиуса»:
  // каждый пункт добавляет RADIUS_UPGRADE_STEP_PX пикселей.
  function radiusBonusPx() {
    return getLevel('radius') * RADIUS_UPGRADE_STEP_PX;
  }

  // Урон от одного удара шарика: столько прочности снимает удар.
  // На десятом пункте удар ломает даже блоки прочности 10.
  function craterDamage() {
    return getLevel('damage');
  }

  // Радиусы воронки с учётом улучшения «увеличитель радиуса».
  function craterRadii(power, rxIndex, ryIndex, cell) {
    return craterRadiiPx(power, rxIndex, ryIndex, cell, radiusBonusPx());
  }

  // Список улучшений для меню: подпись, пояснение и уровень.
  function getList() {
    const bonus = radiusBonusPx();
    const damage = craterDamage();
    return [
      {
        id: 'radius',
        label: 'Увеличитель радиуса',
        hint: '+' + RADIUS_UPGRADE_STEP_PX + ' px за пункт → сейчас +' + bonus + ' px',
        level: getLevel('radius'),
      },
      {
        id: 'damage',
        label: 'Сила разрушения',
        hint: 'урон ' + damage + ': блоки прочности ≤' + damage + ' ломаются сразу',
        level: getLevel('damage'),
      },
      {
        id: 'visualMode',
        label: 'Liquid Glass',
        hint: 'Стеклянный визуальный стиль (вкл/выкл)',
        level: 0,
        isToggle: true,
        value: (Jumper.state && Jumper.state.ui && Jumper.state.ui.visualMode === 'liquid'),
      },
    ];
  }

  Jumper.upgrades = {
    UPGRADE_IDS,
    available,
    cost,
    restore,
    getLevel,
    setLevel,
    changeLevel,
    radiusBonusPx,
    craterDamage,
    craterRadii,
    getList,
    getVersion: () => upgrades.version,
  };
})();
