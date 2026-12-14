window.Jumper = window.Jumper || {};

(() => {
  const {
    ABILITY_BOX_DURATION_MIN_MS,
    ABILITY_BOX_DURATION_MAX_MS,
    ABILITY_STRIKE_INTERVAL_SLOW_MS,
    ABILITY_STRIKE_INTERVAL_FAST_MS,
    ABILITY_LIGHTNING_ZIG_AMP_MIN,
    ABILITY_LIGHTNING_ZIG_AMP_MAX,
    ABILITY_LIGHTNING_BLOCK_RADIUS_MIN,
    ABILITY_LIGHTNING_BLOCK_RADIUS_MAX,
    boxLevelProgress,
  } = Jumper.config;

  Jumper.boxes = Jumper.boxes || {};

  // Параметры шариков молнии на этом уровне прокачки ящика.
  //
  // Прокачка ящика влияет на три вещи: сколько шарики молнии живут,
  // как часто они бьют и насколько широко бьют. Уровни считаются ровно,
  // поэтому промежуточные значения дают промежуточные параметры.
  //
  // На первом уровне: 20 с действия, удар раз в секунду, узкий коридор.
  // На десятом: 40 с действия, удар втрое чаще, коридор вдвое шире и
  // зигзаг вдвое глубже.
  function lightningParams(level) {
    const progress = boxLevelProgress(level);
    return {
      // Сколько живут шарики молнии: таймер идёт от третьего шарика.
      durationMs: Math.round(
        ABILITY_BOX_DURATION_MIN_MS
        + (ABILITY_BOX_DURATION_MAX_MS - ABILITY_BOX_DURATION_MIN_MS) * progress
      ),
      // Пауза между ударами: чем выше уровень, тем чаще бьёт молния.
      strikeIntervalMs: Math.round(
        ABILITY_STRIKE_INTERVAL_SLOW_MS
        + (ABILITY_STRIKE_INTERVAL_FAST_MS - ABILITY_STRIKE_INTERVAL_SLOW_MS) * progress
      ),
      // Глубина зуба зигзага: область поражения становится шире.
      zigAmp: Math.round(
        ABILITY_LIGHTNING_ZIG_AMP_MIN
        + (ABILITY_LIGHTNING_ZIG_AMP_MAX - ABILITY_LIGHTNING_ZIG_AMP_MIN) * progress
      ),
      // Ширина коридора вокруг разряда: молния выжигает более широкий след.
      blockRadius: Math.round(
        ABILITY_LIGHTNING_BLOCK_RADIUS_MIN
        + (ABILITY_LIGHTNING_BLOCK_RADIUS_MAX - ABILITY_LIGHTNING_BLOCK_RADIUS_MIN) * progress
      ),
    };
  }

  // Сколько длится действие шариков молнии на этом уровне прокачки.
  function lightningDurationMs(level) {
    return lightningParams(level).durationMs;
  }

  // Включает молнию: ящик «Молния» выдаёт шарику три шарика молнии.
  function activateLightning(level) {
    const params = lightningParams(level);
    Jumper.ability.activate(params.durationMs, params);
    return params.durationMs;
  }

  // Активна ли молния сейчас.
  function isActive() {
    return Jumper.ability.isEnabled();
  }

  // Сколько миллисекунд осталось до конца действия шариков молнии.
  function timeLeft() {
    return Jumper.ability.timeLeft();
  }

  Jumper.boxes.lightning = {
    activateLightning,
    lightningDurationMs,
    lightningParams,
    isActive,
    timeLeft,
  };
})();
