window.Jumper = window.Jumper || {};

(() => {
  // Палитра Liquid Glass режима
  Jumper.liquidColors = {
    BG_TOP: '#e8f4f8',
    BG_BOTTOM: '#d4e4f7',
    STRIPE: 'rgba(255, 255, 255, 0.15)',

    BLOCK_GRADIENTS: {
      1: { start: '#a0d8ef', end: '#d4a5f5' },
      2: { start: '#6ec1e4', end: '#c77dff' },
      3: { start: '#5ab9db', end: '#b967ff' },
      4: { start: '#48b0d2', end: '#ab51ff' },
      5: { start: '#36a7c9', end: '#9d3bff' },
      6: { start: '#249ec0', end: '#8f25ff' },
    },
    BLOCK_EDGE: 'rgba(255, 255, 255, 0.45)',
    BLOCK_TEXT: 'rgba(255, 255, 255, 0.92)',

    BALL_FILL: '#ff6b9d',
    BALL_STROKE: '#ffffff',
    BALL_GLOW: 'rgba(255, 107, 157, 0.35)',

    TRAIL_COLORS: [
      'rgba(255, 255, 255, 0)',
      'rgba(160, 216, 239, 0.2)',
      'rgba(199, 125, 255, 0.4)',
      'rgba(138, 180, 248, 0.6)',
      'rgba(255, 107, 157, 0.8)',
    ],

    PARTICLE_COLORS: ['#a0d8ef', '#ff6b9d', '#c77dff', '#6ec1e4', '#ffd97d'],

    BOX_GRADIENT_START: '#ffd97d',
    BOX_GRADIENT_END: '#ff6b9d',
    BOX_EDGE: '#ffffff',

    BONUS_BG: 'rgba(255, 255, 255, 0.55)',
    BONUS_EDGE: '#c77dff',

    HUD_TEXT: '#2d3748',
    HUD_ACCENT: '#c77dff',
    PANEL_BG: 'rgba(255, 255, 255, 0.86)',
    PANEL_BORDER: 'rgba(138, 180, 248, 0.55)',
    BUTTON_BG: 'rgba(255, 255, 255, 0.65)',
    BUTTON_BORDER: 'rgba(138, 180, 248, 0.55)',
    BUTTON_TEXT: '#2d3748',
    HINT_TEXT: 'rgba(45, 55, 72, 0.72)',
  };
})();
