window.Jumper = window.Jumper || {};

(() => {
  // === Пиктограммы в координатах 32×32. В кадре только копируем готовый рисунок.
  const ink = '#080519';
  const boxYellow = '#ffea16';
  const catalog = {
    miniballs: [boxYellow, 'Мини-шары', 'При ударах выпускают маленькие шары.'],
    glow: [boxYellow, 'Подсветка', 'Показывает пустые колонки стены.'],
    teleport: [boxYellow, 'Телепорт', 'Собирает блоки стены вокруг ящика.'],
    infection: [boxYellow, 'Заражение', 'Заражает соседние блоки и разрушает их.'],
    purple: [boxYellow, 'Сквозной режим', 'Шар проходит сквозь блоки.'],
    brown: [boxYellow, 'Арканоид', 'Шарики отскакивают от блоков и разбивают их.'],
    white: [boxYellow, 'Бур', 'Пробивает узкий проход вниз.'],
    black: [boxYellow, 'Жизнь', 'Даёт ещё одну жизнь и прочную платформу.'],
    bomb: [boxYellow, 'Бомба', 'После задержки взрывается и разбрасывает осколки.'],
    lightning: [boxYellow, 'Молния', 'Открывает удары молнией по отмеченным целям.'],
    last: [boxYellow, 'Последний удар', 'В конце уровня на стену падают бомбы.'],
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

    // Корпус ящика: яркая кромка окружает чуть более тёмное стекло.
    const boxFrame = (face) => {
      rect(ink,0,0,32,32);
      rect(face,.67,.67,30.66,30.66);
      poly('#ffffff65',.67,.67,31.33,.67,29,3,3,3,3,29,.67,31.33);
      poly('#ffffffee',1,1,23,1,20,2,2,2,2,12,1,15);
      rect('#10052c88',2.67,2.67,26.66,26.66);
      rect(face,3.33,3.33,25.34,25.34);
      poly('#12053822',3.33,23,23,3.33,28.67,3.33,28.67,28.67,3.33,28.67);
      poly('#ffffff40',3.33,10,10,3.33,17,3.33,3.33,17);
      poly('#ffffff99',19,30,30,30,30,23,31,22,31,31,18,31);
    };
    if (catalog[id]) boxFrame(catalog[id][0]);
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
        // Восемь контактных рожков. Геометрия собирается один раз в спрайте.
        g.save();
        g.translate(16,16);
        for (let i = 0; i < 8; i++) {
          poly('#353450',-2.6,-10,-1.5,-15,1.5,-15,2.6,-10);
          rect('#adb7d2',-1.35,-15,1.35,4.5);
          tile(i < 4 ? '#ff3874' : '#ffa8b9',-2,-16,2,-13.9,.55);
          g.rotate(Math.PI / 4);
        }
        g.scale(.705,.705);
        g.translate(-16,-16);
        disc('#070312',16,16,16);
        arc(16,16,13.7,3.23,4.93,4,'#342640');
        arc(16,16,14,3.37,4.36,2.5,'#82869d');
        arc(16,16,14,3.76,4.26,1.1,'#edfbff');
        arc(16,16,13.6,-.83,.18,3.9,'#501039');
        arc(16,16,14.3,.27,1.81,2.7,'#49062f');
        arc(16,16,15,.38,1.28,1.2,pink);
        disc('#78052f',16,16,6.5);
        disc('#ff123d',16,16,4.6);
        g.restore();
        break;
      case 'plant':
        // Ореол запекаем в спрайт. Сам блок занимает центральные 16×16.
        tile('#20ff7224',0,0,32,32,8);
        tile('#32ff8855',4,4,28,28,5);
        tile('#aaffbc',8,8,24,24,2);
        tile('#15f567',9,9,23,23,1);
        rect('#04ae52',10,21,12,2);
        rect('#edfff0',10,8,9,1.5);
        rect('#053628',15,15,2,6);
        poly('#053628',16,18,12,17,10,13,14,13,16,15);
        poly('#053628',16,16,17,12,22,11,21,15,17,17);
        break;
      case 'bomber':
      case 'shadowShip': {
        const shadow = id === 'shadowShip';
        const hull = shadow ? '#8242ea' : '#25e779';
        const rim = shadow ? '#59efff' : '#26ff81';
        const base = shadow ? '#351458' : '#024636';
        for (const side of [-1,1]) {
          const bar = (color,x,y,w,h) => rect(color,16+(side>0 ? x : -x-w)*1.6,y*4,w*1.6,h*4);
          bar(base,0,2,9,4);
          bar(base,8,1,2,6);
          bar(hull,0,1,5,4);
          bar(hull,0,0,3,1);
          bar(rim,4,3,5,2);
          bar(rim,8,1,2,4);
          bar(shadow ? '#e8fdff' : '#b9ffd2',8,1,2,1);
          bar(shadow ? '#e4caff' : '#b9ffd2',0,0,3,1);
          bar('#072436',0,2,4,2);
          bar(shadow ? '#ff4ea9' : '#d5fff1',0,2,3,1);
          if (shadow) {
            bar(hull,4,5,4,2);
            bar('#ff208c',6,7,2,1);
            bar('#59efff',0,6,2,1);
            bar('#edffff',0,7,1,1);
          } else {
            bar('#05ac58',3,5,2,3);
            bar('#77ff9c',2,7,2,1);
            bar('#a7ff96',6,6,2,1);
          }
        }
        break;
      }
      case 'darkener':
      case 'darkenerCell': {
        poly('#ad83ff',1,16,8.5,1,23.5,1,31,16,23.5,31,8.5,31);
        break;
      }
      // Единый трафарет: тёмные грани и открытые прорези цвета корпуса.
      case 'miniballs':
        for (const [x,y] of [[16,10],[10.5,20],[21.5,20]]) {
          tile(ink,x-4.5,y-4.5,x+4.5,y+4.5,2.8);
        }
        break;
      case 'glow':
        poly(ink,5,14,11,8,21,8,27,14,22,12,10,12);
        tile(ink,12.5,13.5,19.5,20.5,2);
        poly(ink,5,16,11,21,21,21,27,16,21,24,11,24);
        break;
      case 'teleport':
        poly(ink,5,15,10,9,18,9,18,5,27,12,18,17,18,13,12,13);
        poly(ink,27,16,22,22,14,22,14,26,5,19,14,14,14,18,20,18);
        break;
      case 'infection':
        for (let i = 0; i < 4; i++) {
          g.save();
          g.translate(16,16);
          g.rotate(i * Math.PI / 2);
          poly(ink,-4,-11,4,-11,1.5,-8,1.5,-5,-1.5,-5,-1.5,-8);
          g.restore();
        }
        tile(ink,9.5,9.5,22.5,22.5,4);
        rect(catalog[id][0],14,14,4,4);
        break;
      case 'purple':
        rect(ink,5,12,6,4);
        rect(ink,21,12,6,4);
        poly(ink,14,6,18,6,18,17,23,17,16,25,9,17,14,17);
        break;
      case 'brown':
        poly(ink,6,8,11,8,16,15,19,11,22,14,16,21);
        tile(ink,18,5,26,13,2.5);
        poly(ink,7,22,25,22,23,25,9,25);
        break;
      case 'white':
        rect(ink,8,6,16,4);
        poly(ink,8,12,24,12,22,15,11,17);
        poly(ink,12,19,21,17,16,25);
        break;
      case 'black':
        poly(ink,6,10,10,6,13,6,16,9,19,6,22,6,26,10,26,15,16,25,6,15);
        rect(catalog[id][0],14.5,11,3,9);
        rect(catalog[id][0],11.5,14,9,3);
        break;
      case 'bomb':
        tile(ink,6,11,21,26,4.5);
        poly(ink,13,11,17,7,22,12,19,15);
        poly(ink,22,9,23,5,27,5,26,9);
        break;
      case 'lightning':
        poly(ink,16,5,24,5,18,12,25,12,11,26,14,17,7,17);
        break;
      case 'last':
        for (const x of [9,16,23]) {
          const y = x === 16 ? 25 : 20;
          rect(ink,x-2,y-14,4,5);
          poly(ink,x-3,y-7,x+3,y-7,x+3,y-4,x,y,x-3,y-4);
        }
        break;
    }
    sprites.set(id,canvas);
    return canvas;
  }

  Jumper.tiles = { sprite, catalog };
})();
