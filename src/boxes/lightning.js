window.Jumper = window.Jumper || {};

(() => {
  const {
    ABILITY_BOX_DURATION_MIN_MS,
    ABILITY_BOX_DURATION_MAX_MS,
    boxLevelProgress,
  } = Jumper.config;

  Jumper.boxes = Jumper.boxes || {};

  // Сколько длится молния на этом уровне прокачки ящика:
  // 10 с на первом уровне и 20 с на десятом. Уровни считаются ровно,
  // поэтому промежуточные значения дают промежуточное время.
  function lightningDurationMs(level) {
    const progress = boxLevelProgress(level);
    return Math.round(
      ABILITY_BOX_DURATION_MIN_MS
      + (ABILITY_BOX_DURATION_MAX_MS - ABILITY_BOX_DURATION_MIN_MS) * progress
    );
  }

  // Включает молнию: ящик «Молния» даёт эффект на несколько секунд.
  // Заряд, метки и разряд живут внутри этого времени.
  function activateLightning(level) {
    const duration = lightningDurationMs(level);
    Jumper.ability.activate(duration);
    return duration;
  }

  // Активна ли молния сейчас.
  function isActive() {
    return Jumper.ability.isEnabled();
  }

  // Сколько миллисекунд осталось до конца эффекта.
  function timeLeft() {
    return Jumper.ability.timeLeft();
  }

  Jumper.boxes.lightning = {
    activateLightning,
    lightningDurationMs,
    isActive,
    timeLeft,
  };
})();
