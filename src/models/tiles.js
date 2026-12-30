window.Jumper = window.Jumper || {};

(() => {
  // === Пиктограммы в координатах 32×32. В кадре только копируем готовый рисунок.
  const ink = '#080519', light = '#fffbea';
  const catalog = {
    miniballs: ['#91afff', 'Мини-шары', 'При ударах выпускают маленькие шары.'],
    glow: ['#ff8072', 'Подсветка', 'Показывает пустые колонки стены.'],
    teleport: ['#55dce9', 'Телепорт', 'Собирает блоки стены вокруг ящика.'],
    infection: ['#92ef64', 'Заражение', 'Заражает соседние блоки и разрушает их.'],
    purple: ['#cc94ff', 'Сквозной режим', 'Шар проходит сквозь блоки.'],
    brown: ['#e9a47a', 'Арканоид', 'Шарики отскакивают от блоков и разбивают их.'],
    white: ['#e8faff', 'Бур', 'Пробивает узкий проход вниз.'],
    black: ['#ff739e', 'Жизнь', 'Даёт ещё одну жизнь и прочную платформу.'],
    bomb: ['#ffad12', 'Бомба', 'После задержки взрывается и разбрасывает осколки.'],
    lightning: ['#ffdf45', 'Молния', 'Открывает удары молнией по отмеченным целям.'],
    last: ['#ff9461', 'Последний удар', 'В конце уровня на стену падают бомбы.'],
  };
  const sprites = new Map();

  function sprite(id) {
    if (sprites.has(id)) return sprites.get(id);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 96;
    const g = canvas.getContext('2d');
    g.scale(3, 3);
    const rect = (color,x,y,w,h) => {
      g.fillStyle = color;
      g.fillRect(x,y,w,h);
    };
    const disc = (color,x,y,r) => {
      g.fillStyle = color;
      g.beginPath();
      g.arc(x,y,r,0,Math.PI*2);
      g.fill();
    };
    const poly = (color,...p) => {
      g.fillStyle = color;
      g.beginPath();
      g.moveTo(p[0],p[1]);
      for (let i=2; i<p.length; i+=2) g.lineTo(p[i],p[i+1]);
      g.fill();
    };
    const tile = (color,l,t,r,b,k) =>
      poly(color,l+k,t,r-k,t,r,t+k,r,b-k,r-k,b,l+k,b,l,b-k,l,t+k);

    if (catalog[id]) {
      const face = catalog[id][0];
      tile('#030210',0,0,32,32,4);
      tile('#902567',.7,1.7,31.3,31.6,3.7);
      tile(ink,.5,.5,31.5,31,4);
      tile(face,1.6,1.5,30.4,29.8,3);
      // Две скошенные плоскости оставляют центр под чёрный знак.
      poly('#15052d3d',1.6,26.8,26.9,1.5,30.4,4.5,30.4,26.8,27.4,29.8,4.6,29.8);
      poly('#10072945',9,29.8,30.4,8.4,30.4,15,15.6,29.8);
      poly('#ffffff55',1.6,11,11.1,1.5,17.5,1.5,1.6,17.4);
      poly('#fff7',1.6,4.5,4.6,1.5,27.4,1.5,28.5,2.6,5,2.6,1.6,6);
    }
    // === Полированный тёмный металл. Два источника света по краям.
    const shell = '#07051c', cyan = '#39dbff', pink = '#ff137e';
    const arc = (x,y,r,a,b,width,color) => {
      g.strokeStyle = color;
      g.lineWidth = width;
      g.beginPath();
      g.arc(x,y,r,a,b);
      g.stroke();
    };
    switch (id) {
      case 'mine':
        disc('#070312',16,16,16);
        arc(16,16,13.7,3.23,4.93,4,'#342640');
        arc(16,16,14,3.37,4.36,2.5,'#82869d');
        arc(16,16,14,3.76,4.26,1.1,'#edfbff');
        arc(16,16,13.6,-.83,.18,3.9,'#501039');
        arc(16,16,14.3,.27,1.81,2.7,'#49062f');
        arc(16,16,15,.38,1.28,1.2,pink);
        disc('#78052f',16,16,6.5);
        disc('#ff123d',16,16,4.1);
        break;
      case 'plant':
        // Узкие грани расходятся из общего тёмного корня.
        poly(shell,0,15,9,20,2,4,14,17,26,0,22,16,32,10,25,30,9,32);
        poly('#24366d',3,5,14,16,18,30,10,22);
        poly('#54ddeb',3,5,13,18,14,23,10,18);
        poly('#3664ab',10,27,26,0,21,25,16,31);
        poly('#83f8ff',14,20,26,0,18,21,16,28);
        poly('#27134b',16,30,31,11,24,30);
        poly('#3888bd',19,28,31,11,26,23);
        poly('#31d2e7',22,23,31,11,26,20);
        poly('#3462a1',0,15,11,24,14,31,6,28);
        poly('#7be4fa',0,15,8,21,8,24);
        poly('#a11b70',24,30,30,20,27,28);
        poly(shell,5,26,12,29,19,27,27,27,24,32,8,32);
        break;
      case 'darkener':
      case 'darkenerCell': {
        const core = id === 'darkener';
        poly(shell,0,16,8,0,24,0,32,16,24,32,8,32);
        poly(core ? '#ae0028' : '#180c2c',1,16,8.5,1,23.5,1,31,16,23.5,31,8.5,31);
        poly(core ? '#ff233e' : '#302050',1,16,8.5,1,23.5,1,31,16);
        poly('#ffffff14',1,16,8.5,1,23,1,11,18,3,20);
        poly(core ? '#ff8690' : '#59efff',0,16,8,0,24,0,32,16,23,2.5,9,2.5);
        poly(core ? '#990021' : '#fc1581',0,16,8,32,24,32,32,16,23,29.5,9,29.5);
        break;
      }
      case 'miniballs':
        for (const [x,y] of [[16,10],[10.5,20],[21.5,20]]) {
          disc(ink,x,y,4.6);
          disc(light,x-1,y-1,1.5);
        }
        break;
      case 'glow':
        poly(ink,5,15,10,10,16,8,22,10,27,15,22,20,16,22,10,20);
        disc(light,16,15,5.4);
        disc(ink,16,15,3.2);
        disc(light,17,14,1);
        break;
      case 'teleport':
        poly(ink,5,14,9,9,19,9,19,5,27,11,19,17,19,14);
        poly(ink,27,17,23,22,13,22,13,26,5,20,13,14,13,17);
        break;
      case 'infection':
        for (const [dx,dy] of [[0,9],[8,4],[8,-4],[0,-9],[-8,-4],[-8,4]]) {
          disc(ink,16+dx,15+dy,1.8);
          disc(ink,16+dx*.75,15+dy*.75,1.6);
        }
        disc(ink,16,15,7);
        disc(light,14,13,2);
        disc(catalog[id][0],18,17,1.6);
        break;
      case 'purple':
        for (const x of [5,21]) {
          rect(ink,x,10,6,4);
          rect(ink,x,16,6,4);
        }
        poly(ink,14,5,18,5,18,18,22,18,16,25,10,18,14,18);
        break;
      case 'brown':
        rect(ink,8,22,16,3);
        poly(ink,6,9,9,7,16,17,22,9,25,11,16,23);
        disc(ink,23,9,4);
        disc(light,22,8,1.4);
        break;
      case 'white':
        rect(ink,8,6,16,4);
        poly(ink,8,12,24,12,22,15,11,17);
        poly(ink,12,19,21,17,16,25);
        break;
      case 'black':
        poly(ink,5,10,9,6,13,6,16,9,19,6,23,6,27,10,27,15,16,25,5,15);
        rect(light,14.5,10,3,10);
        rect(light,11,13.5,10,3);
        break;
      case 'bomb':
        disc(ink,13.3,18.6,7.7);
        poly(ink,14,12,16,8,21,11,19,15);
        poly(ink,17,10,19,7,23,6,23,7.6,20,8.5,19,11);
        poly(ink,24,3,24.7,5.5,27.3,4.5,26,7,28.4,8.5,25.3,8.4,25.5,11,23.6,9,21.5,10.4,22.1,7.8,20,6,22.8,6);
        break;
      case 'lightning':
        poly(ink,16,5,24,5,18,12,25,12,11,26,14,17,7,17);
        break;
      case 'last':
        for (const x of [9,16,23]) {
          const y = x === 16 ? 21 : 16;
          rect(ink,x-1.5,y-10,3,9);
          disc(ink,x,y,3.25);
        }
        break;
    }
    sprites.set(id,canvas);
    return canvas;
  }

  Jumper.tiles = { sprite, catalog };
})();
