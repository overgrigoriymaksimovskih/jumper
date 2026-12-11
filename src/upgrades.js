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

  // Ставит уровень улучшения по идентификатору.
  function setLevel(id, value) {
    const lv = clampLevel(value);
    if (id === 'radius') upgrades.radiusLevel = lv;
    else if (id === 'damage') upgrades.damageLevel = lv;
    else return UPGRADE_LEVEL_MIN;
    upgrades.version += 1;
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

  // Включена ли абилка «молния».
  function abilityEnabled() {
    return upgrades.ability ? 1 : 0;
  }

  // Переключает абилку «молния».
  function toggleAbility() {
    upgrades.ability = upgrades.ability ? 0 : 1;
    upgrades.version += 1;
    return upgrades.ability;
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
        id: 'ability',
        label: 'Абилка «молния»',
        hint: abilityEnabled()
          ? 'включена: копится заряд, три метки и разряд'
          : 'выключена: включи — на шарике будет копиться заряд',
        toggle: true,
        on: abilityEnabled(),
      },
    ];
  }

  Jumper.upgrades = {
    UPGRADE_IDS,
    getLevel,
    setLevel,
    changeLevel,
    radiusBonusPx,
    abilityEnabled,
    toggleAbility,
    craterDamage,
    craterRadii,
    getList,
    getVersion: () => upgrades.version,
  };
})();
