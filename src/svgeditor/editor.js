// === SVG-редактор элементов для Jumper ===
// Простой редактор: примитивы, правка кривых Безье, булевы операции, кадры и проигрывание.
(function () {
  'use strict';

  // === Утилиты ===
  var uidSeq = 1;
  function uid() { return 'id' + (uidSeq++) + '_' + Date.now().toString(36); }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function deepClone(obj) { return JSON.parse(JSON.stringify(obj)); }

  function dist(a, b) { var dx = a.x - b.x; var dy = a.y - b.y; return Math.sqrt(dx * dx + dy * dy); }

  // === Геометрия пути ===
  // Точка: { x, y, inX, inY, outX, outY, smooth }
  // in* — узел направляющей «входа» (к предыдущему сегменту), out* — «выхода» (к следующему).
  // smooth=true => направляющие зеркальны.

  function makePoint(x, y, inX, inY, outX, outY, smooth) {
    return {
      x: x, y: y,
      inX: inX != null ? inX : x,
      inY: inY != null ? inY : y,
      outX: outX != null ? outX : x,
      outY: outY != null ? outY : y,
      smooth: !!smooth
    };
  }

  function clonePoint(p) { return makePoint(p.x, p.y, p.inX, p.inY, p.outX, p.outY, p.smooth); }

  function makePath(points, closed) {
    return { points: points.map(clonePoint), closed: closed !== false };
  }

  function clonePath(path) {
    return { points: path.points.map(clonePoint), closed: path.closed !== false };
  }

  // === Примитивы ===
  function rectPath(x, y, w, h) {
    // Прямоугольник из 4 угловых точек без кривизны.
    return makePath([
      makePoint(x, y, x, y, x, y, false),
      makePoint(x + w, y, x + w, y, x + w, y, false),
      makePoint(x + w, y + h, x + w, y + h, x + w, y + h, false),
      makePoint(x, y + h, x, y + h, x, y + h, false)
    ], true);
  }

  function circlePath(cx, cy, r) {
    // Круг из 4 кубических Безье (kappa).
    var k = 0.5522847498307936;
    var kr = r * k;
    return makePath([
      makePoint(cx + r, cy, cx + r, cy - kr, cx + r, cy + kr, true),
      makePoint(cx, cy + r, cx + kr, cy + r, cx - kr, cy + r, true),
      makePoint(cx - r, cy, cx - r, cy + kr, cx - r, cy - kr, true),
      makePoint(cx, cy - r, cx - kr, cy - r, cx + kr, cy - r, true)
    ], true);
  }

  // === SVG path d ===
  function pathToD(path) {
    var pts = path.points;
    if (!pts.length) return '';
    var d = 'M ' + fmt(pts[0].x) + ' ' + fmt(pts[0].y);
    for (var i = 1; i < pts.length; i++) {
      d += segToD(pts[i - 1], pts[i]);
    }
    if (path.closed && pts.length > 1) {
      d += segToD(pts[pts.length - 1], pts[0]);
      d += ' Z';
    }
    return d;
  }

  function segToD(a, b) {
    var aLine = isLineHandle(a, a.outX, a.outY, 'out') && isLineHandle(b, b.inX, b.inY, 'in');
    if (aLine) {
      return ' L ' + fmt(b.x) + ' ' + fmt(b.y);
    }
    return ' C ' + fmt(a.outX) + ' ' + fmt(a.outY) + ' ' + fmt(b.inX) + ' ' + fmt(b.inY) + ' ' + fmt(b.x) + ' ' + fmt(b.y);
  }

  function isLineHandle(p, hx, hy) {
    // Направляющая совпадает с точкой — считаем прямым сегментом.
    return Math.abs(hx - p.x) < 0.001 && Math.abs(hy - p.y) < 0.001;
  }

  function fmt(n) { return Number(n.toFixed(2)).toString(); }

  // === Построение SVG path из d (для импорта простых фигур) ===
  function pathFromSvgPathData(d) {
    // Минимальный парсер: M, L, H, V, C, Q, Z. Для сложных путей fallback.
    var tokens = d.match(/[a-zA-Z]|-?\d*\.?\d+(?:e[-+]?\d+)?/g);
    if (!tokens) return null;
    var i = 0;
    var cmd = null;
    var cx = 0, cy = 0, sx = 0, sy = 0;
    var points = [];
    var closed = false;
    function readNum() { return parseFloat(tokens[i++]); }
    function hasNum() { return i < tokens.length && !/^[a-zA-Z]$/.test(tokens[i]); }

    while (i < tokens.length) {
      if (/^[a-zA-Z]$/.test(tokens[i])) { cmd = tokens[i++]; }
      if (!cmd) break;
      switch (cmd) {
        case 'M':
          cx = readNum(); cy = readNum();
          points.push(makePoint(cx, cy, cx, cy, cx, cy, false));
          sx = cx; sy = cy; cmd = 'L';
          break;
        case 'm':
          cx += readNum(); cy += readNum();
          points.push(makePoint(cx, cy, cx, cy, cx, cy, false));
          sx = cx; sy = cy; cmd = 'l';
          break;
        case 'L':
          while (hasNum()) { cx = readNum(); cy = readNum(); points.push(makePoint(cx, cy, cx, cy, cx, cy, false)); }
          break;
        case 'l':
          while (hasNum()) { cx += readNum(); cy += readNum(); points.push(makePoint(cx, cy, cx, cy, cx, cy, false)); }
          break;
        case 'H':
          while (hasNum()) { cx = readNum(); points.push(makePoint(cx, cy, cx, cy, cx, cy, false)); }
          break;
        case 'h':
          while (hasNum()) { cx += readNum(); points.push(makePoint(cx, cy, cx, cy, cx, cy, false)); }
          break;
        case 'V':
          while (hasNum()) { cy = readNum(); points.push(makePoint(cx, cy, cx, cy, cx, cy, false)); }
          break;
        case 'v':
          while (hasNum()) { cy += readNum(); points.push(makePoint(cx, cy, cx, cy, cx, cy, false)); }
          break;
        case 'C':
          while (hasNum()) {
            var c1x = readNum(), c1y = readNum(), c2x = readNum(), c2y = readNum(), x = readNum(), y = readNum();
            var prev = points[points.length - 1];
            if (prev) { prev.outX = c1x; prev.outY = c1y; }
            points.push(makePoint(x, y, c2x, c2y, x, y, false));
            cx = x; cy = y;
          }
          break;
        case 'c':
          while (hasNum()) {
            var cc1x = cx + readNum(), cc1y = cy + readNum(), cc2x = cx + readNum(), cc2y = cy + readNum();
            var dx = readNum(), dy = readNum();
            var prevC = points[points.length - 1];
            if (prevC) { prevC.outX = cc1x; prevC.outY = cc1y; }
            cx += dx; cy += dy;
            points.push(makePoint(cx, cy, cc2x, cc2y, cx, cy, false));
          }
          break;
        case 'Q': {
          while (hasNum()) {
            var qx = readNum(), qy = readNum(), qex = readNum(), qey = readNum();
            var prevQ = points[points.length - 1];
            // Перевод квадратичной в кубическую.
            var p0 = prevQ ? { x: prevQ.x, y: prevQ.y } : { x: cx, y: cy };
            var c1qx = p0.x + 2 / 3 * (qx - p0.x);
            var c1qy = p0.y + 2 / 3 * (qy - p0.y);
            var c2qx = qex + 2 / 3 * (qx - qex);
            var c2qy = qey + 2 / 3 * (qy - qey);
            if (prevQ) { prevQ.outX = c1qx; prevQ.outY = c1qy; }
            points.push(makePoint(qex, qey, c2qx, c2qy, qex, qey, false));
            cx = qex; cy = qey;
          }
          break;
        }
        case 'q': {
          while (hasNum()) {
            var qqx = cx + readNum(), qqy = cy + readNum();
            var qdx = readNum(), qdy = readNum();
            var qex2 = cx + qdx, qey2 = cy + qdy;
            var prevQ2 = points[points.length - 1];
            var p0q = prevQ2 ? { x: prevQ2.x, y: prevQ2.y } : { x: cx, y: cy };
            if (prevQ2) { prevQ2.outX = p0q.x + 2 / 3 * (qqx - p0q.x); prevQ2.outY = p0q.y + 2 / 3 * (qqy - p0q.y); }
            points.push(makePoint(qex2, qey2, qex2 + 2 / 3 * (qqx - qex2), qey2 + 2 / 3 * (qqy - qey2), qex2, qey2, false));
            cx = qex2; cy = qey2;
          }
          break;
        }
        case 'Z':
        case 'z':
          closed = true;
          cx = sx; cy = sy;
          break;
        default:
          // Неподдерживаемая команда — пропускаем число, чтобы не зациклиться.
          if (hasNum()) readNum(); else i++;
          break;
      }
    }
    if (points.length < 2) return null;
    // Убираем дублирующую замыкающую точку.
    if (closed && points.length > 1) {
      var first = points[0];
      var last = points[points.length - 1];
      if (dist(first, last) < 0.5) points.pop();
    }
    return makePath(points, closed);
  }

  // === Трансформация пути ===
  function translatePath(path, dx, dy) {
    return {
      closed: path.closed,
      points: path.points.map(function (p) {
        return makePoint(p.x + dx, p.y + dy, p.inX + dx, p.inY + dy, p.outX + dx, p.outY + dy, p.smooth);
      })
    };
  }

  function scalePath(path, cx, cy, sx, sy) {
    return {
      closed: path.closed,
      points: path.points.map(function (p) {
        return makePoint(
          cx + (p.x - cx) * sx, cy + (p.y - cy) * sy,
          cx + (p.inX - cx) * sx, cy + (p.inY - cy) * sy,
          cx + (p.outX - cx) * sx, cy + (p.outY - cy) * sy,
          p.smooth
        );
      })
    };
  }

  function pathBounds(path) {
    var pts = path.points;
    if (!pts.length) return { x: 0, y: 0, w: 0, h: 0 };
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    function add(x, y) { if (x < minX) minX = x; if (y < minY) minY = y; if (x > maxX) maxX = x; if (y > maxY) maxY = y; }
    for (var i = 0; i < pts.length; i++) {
      add(pts[i].x, pts[i].y);
      add(pts[i].inX, pts[i].inY);
      add(pts[i].outX, pts[i].outY);
    }
    return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
  }

  function pathCenter(path) {
    var b = pathBounds(path);
    return { x: b.x + b.w / 2, y: b.y + b.h / 2 };
  }

  // === Сглаживание точки (зеркальные направляющие) ===
  function mirrorHandle(p, fromIn) {
    // Если тянем out, зеркалим in и наоборот.
    if (fromIn) {
      var dx = p.x - p.inX;
      var dy = p.y - p.inY;
      p.outX = p.x + dx;
      p.outY = p.y + dy;
    } else {
      var dx2 = p.x - p.outX;
      var dy2 = p.y - p.outY;
      p.inX = p.x + dx2;
      p.inY = p.y + dy2;
    }
  }

  // === Растеризация пути на canvas (для булевых операций) ===
  function drawPathToCtx(ctx, path) {
    var pts = path.points;
    if (!pts.length) return;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (var i = 1; i < pts.length; i++) {
      var a = pts[i - 1];
      var b = pts[i];
      ctx.bezierCurveTo(a.outX, a.outY, b.inX, b.inY, b.x, b.y);
    }
    if (path.closed && pts.length > 1) {
      var last = pts[pts.length - 1];
      var first = pts[0];
      ctx.bezierCurveTo(last.outX, last.outY, first.inX, first.inY, first.x, first.y);
      ctx.closePath();
    }
  }

  function rasterizePaths(paths, width, height, offsetX, offsetY, scale) {
    var c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    var ctx = c.getContext('2d');
    ctx.clearRect(0, 0, width, height);
    ctx.save();
    ctx.translate(-offsetX * scale, -offsetY * scale);
    ctx.scale(scale, scale);
    ctx.fillStyle = '#fff';
    for (var i = 0; i < paths.length; i++) {
      drawPathToCtx(ctx, paths[i]);
    }
    ctx.fill('evenodd');
    ctx.restore();
    return ctx.getImageData(0, 0, width, height);
  }

  // === Булевы операции (растр + трассировка контура) ===
  function booleanOp(shapeA, shapeB, op) {
    // shapeA/shapeB: { paths: [...] }
    // op: 'union' | 'subtract' | 'intersect'
    var pathsA = shapeA.paths;
    var pathsB = shapeB.paths;
    var bA = shapeListBounds(pathsA);
    var bB = shapeListBounds(pathsB);
    if (!bA || !bB) return null;
    var pad = 10;
    var minX = Math.min(bA.x, bB.x) - pad;
    var minY = Math.min(bA.y, bB.y) - pad;
    var maxX = Math.max(bA.x + bA.w, bB.x + bB.w) + pad;
    var maxY = Math.max(bA.y + bA.h, bB.y + bB.h) + pad;
    var scale = 2; // разрешение растра
    var w = Math.max(2, Math.ceil((maxX - minX) * scale));
    var h = Math.max(2, Math.ceil((maxY - minY) * scale));
    // Ограничение размера, чтобы не взорвать память.
    var maxSide = 1600;
    if (w > maxSide || h > maxSide) {
      var k = maxSide / Math.max(w, h);
      scale *= k;
      w = Math.max(2, Math.ceil((maxX - minX) * scale));
      h = Math.max(2, Math.ceil((maxY - minY) * scale));
    }

    var imgA = rasterizePaths(pathsA, w, h, minX, minY, scale);
    var imgB = rasterizePaths(pathsB, w, h, minX, minY, scale);
    var out = new Uint8Array(w * h);

    for (var y = 0; y < h; y++) {
      for (var x = 0; x < w; x++) {
        var idx = y * w + x;
        var a = imgA.data[idx * 4 + 3] > 20 ? 1 : 0;
        var b = imgB.data[idx * 4 + 3] > 20 ? 1 : 0;
        var v = 0;
        if (op === 'union') v = (a || b) ? 1 : 0;
        else if (op === 'subtract') v = (a && !b) ? 1 : 0;
        else if (op === 'intersect') v = (a && b) ? 1 : 0;
        out[idx] = v;
      }
    }

    var contours = traceContours(out, w, h);
    if (!contours.length) return null;
    var resultPaths = [];
    for (var ci = 0; ci < contours.length; ci++) {
      var contour = contours[ci];
      var simplified = simplifyContour(contour, 1.2);
      if (simplified.length < 3) continue;
      var pts = simplified.map(function (pt) {
        var wx = minX + pt.x / scale;
        var wy = minY + pt.y / scale;
        return makePoint(wx, wy, wx, wy, wx, wy, false);
      });
      resultPaths.push(makePath(pts, true));
    }
    if (!resultPaths.length) return null;
    return { paths: resultPaths };
  }

  function rotatePoint(pt, cx, cy, angleDeg) {
    var a = angleDeg * Math.PI / 180;
    var cos = Math.cos(a);
    var sin = Math.sin(a);
    var dx = pt.x - cx;
    var dy = pt.y - cy;
    return { x: cx + dx * cos - dy * sin, y: cy + dx * sin + dy * cos };
  }

  function rotatePointInverse(pt, cx, cy, angleDeg) {
    return rotatePoint(pt, cx, cy, -angleDeg);
  }

  function shapeCenter(shape) {
    var b = shapeListBounds(shape.paths);
    return { x: b.x + b.w / 2, y: b.y + b.h / 2 };
  }

  function shapeBounds(shape) {
    var b = shapeListBounds(shape.paths);
    var rot = shape.rotation || 0;
    if (!rot) return b;
    var c = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
    var corners = [
      rotatePoint({ x: b.x, y: b.y }, c.x, c.y, rot),
      rotatePoint({ x: b.x + b.w, y: b.y }, c.x, c.y, rot),
      rotatePoint({ x: b.x + b.w, y: b.y + b.h }, c.x, c.y, rot),
      rotatePoint({ x: b.x, y: b.y + b.h }, c.x, c.y, rot)
    ];
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (var i = 0; i < corners.length; i++) {
      if (corners[i].x < minX) minX = corners[i].x;
      if (corners[i].y < minY) minY = corners[i].y;
      if (corners[i].x > maxX) maxX = corners[i].x;
      if (corners[i].y > maxY) maxY = corners[i].y;
    }
    return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
  }

  function shapeListBounds(paths) {
    if (!paths || !paths.length) return null;
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (var i = 0; i < paths.length; i++) {
      var b = pathBounds(paths[i]);
      if (b.w === 0 && b.h === 0 && !paths[i].points.length) continue;
      if (b.x < minX) minX = b.x;
      if (b.y < minY) minY = b.y;
      if (b.x + b.w > maxX) maxX = b.x + b.w;
      if (b.y + b.h > maxY) maxY = b.y + b.h;
    }
    if (minX === Infinity) return null;
    return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
  }

  // === Трассировка контуров бинарной маски ===
  function traceContours(mask, w, h) {
    // Ищем границы по переходу 0->1. Обходим по часовой стрелке.
    var visited = new Uint8Array(w * h);
    var contours = [];

    function get(x, y) {
      if (x < 0 || y < 0 || x >= w || y >= h) return 0;
      return mask[y * w + x];
    }
    function isBoundary(x, y) {
      if (!get(x, y)) return false;
      return !get(x - 1, y) || !get(x + 1, y) || !get(x, y - 1) || !get(x, y + 1);
    }

    for (var y = 0; y < h; y++) {
      for (var x = 0; x < w; x++) {
        if (!isBoundary(x, y)) continue;
        if (visited[y * w + x]) continue;
        if (get(x - 1, y)) continue;
        var contour = walkBoundary(mask, w, h, x, y, visited);
        if (contour && contour.length >= 3) {
          contours.push(contour);
        }
      }
    }

    if (!contours.length) {
      var any = false;
      for (var i = 0; i < mask.length; i++) { if (mask[i]) { any = true; break; } }
      if (any) {
        var minX = w, minY = h, maxX = -1, maxY = -1;
        for (var yy = 0; yy < h; yy++) {
          for (var xx = 0; xx < w; xx++) {
            if (!mask[yy * w + xx]) continue;
            if (xx < minX) minX = xx;
            if (yy < minY) minY = yy;
            if (xx > maxX) maxX = xx;
            if (yy > maxY) maxY = yy;
          }
        }
        contours.push([{x:minX,y:minY},{x:maxX,y:minY},{x:maxX,y:maxY},{x:minX,y:maxY}]);
      }
    }
    return contours;
  }

  function walkBoundary(mask, w, h, sx, sy, visited) {
    function get(x, y) {
      if (x < 0 || y < 0 || x >= w || y >= h) return 0;
      return mask[y * w + x];
    }
    // 8 соседей по часовой стрелке.
    var nx = [-1, -1, 0, 1, 1, 1, 0, -1];
    var ny = [0, -1, -1, -1, 0, 1, 1, 1];

    var points = [];
    var cx = sx, cy = sy;
    var backDir = 0;
    var maxSteps = w * h * 4;
    var steps = 0;
    var startX = sx, startY = sy;
    var started = false;

    while (steps++ < maxSteps) {
      points.push({ x: cx + 0.5, y: cy + 0.5 });
      visited[cy * w + cx] = 1;

      var found = false;
      var startScan = backDir;
      var nextDir = -1;
      for (var i = 0; i < 8; i++) {
        var dir = (startScan + i) % 8;
        var tx = cx + nx[dir];
        var ty = cy + ny[dir];
        if (get(tx, ty)) {
          nextDir = dir;
          found = true;
          break;
        }
      }
      if (!found) break;

      var nextX = cx + nx[nextDir];
      var nextY = cy + ny[nextDir];
      for (var bi = 0; bi < 8; bi++) {
        if (nx[bi] === (cx - nextX) && ny[bi] === (cy - nextY)) {
          backDir = (bi + 1) % 8;
          break;
        }
      }

      cx = nextX;
      cy = nextY;

      if (started && cx === startX && cy === startY) break;
      started = true;
      if (points.length > w * h) break;
    }

    return compactContour(points);
  }

  function compactContour(points) {
    if (points.length <= 3) return points;
    var out = [];
    for (var i = 0; i < points.length; i++) {
      var prev = points[(i - 1 + points.length) % points.length];
      var cur = points[i];
      var next = points[(i + 1) % points.length];
      var sameX = prev.x === cur.x && cur.x === next.x;
      var sameY = prev.y === cur.y && cur.y === next.y;
      if (sameX || sameY) continue;
      out.push(cur);
    }
    return out.length >= 3 ? out : points;
  }

  // === Упрощение контура (Ramer-Douglas-Peucker) ===
  function simplifyContour(points, epsilon) {
    if (points.length <= 3) return points.slice();
    var maxD = -1, ia = 0, ib = 0;
    for (var i = 0; i < points.length; i++) {
      for (var j = i + 1; j < points.length; j++) {
        var d = dist(points[i], points[j]);
        if (d > maxD) { maxD = d; ia = i; ib = j; }
      }
    }
    if (maxD < 1) return points.slice(0, 4);

    var part1 = [];
    for (var k = ia; k <= ib; k++) part1.push(points[k]);
    var part2 = [];
    for (var k2 = ib; k2 < points.length; k2++) part2.push(points[k2]);
    for (var k3 = 0; k3 <= ia; k3++) part2.push(points[k3]);

    var s1 = rdp(part1, epsilon);
    var s2 = rdp(part2, epsilon);
    var res = s1.slice(0, s1.length - 1).concat(s2.slice(0, s2.length - 1));
    return res.length >= 3 ? res : points.slice();
  }

  function rdp(points, epsilon) {
    if (points.length <= 2) return points.slice();
    var maxD = 0;
    var index = 0;
    var end = points.length - 1;
    for (var i = 1; i < end; i++) {
      var d = perpDist(points[i], points[0], points[end]);
      if (d > maxD) { maxD = d; index = i; }
    }
    if (maxD > epsilon) {
      var left = rdp(points.slice(0, index + 1), epsilon);
      var right = rdp(points.slice(index), epsilon);
      return left.slice(0, left.length - 1).concat(right);
    }
    return [points[0], points[end]];
  }

  function perpDist(p, a, b) {
    var dx = b.x - a.x;
    var dy = b.y - a.y;
    var len2 = dx * dx + dy * dy;
    if (len2 === 0) return dist(p, a);
    var t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
    var px = a.x + t * dx;
    var py = a.y + t * dy;
    return dist(p, { x: px, y: py });
  }


  // === Модель данных ===
  // element: { id, name, frames: [ { duration, shapes: [shape] } ], activeFrame }
  // shape: { id, fill, stroke, strokeWidth, opacity, paths: [path] }

  function normalizeHex(v) {
    if (!v) return null;
    v = v.trim();
    if (v[0] !== '#') v = '#' + v;
    if (/^#[0-9a-fA-F]{3}$/.test(v) || /^#[0-9a-fA-F]{6}$/.test(v) || /^#[0-9a-fA-F]{8}$/.test(v)) return v.toLowerCase();
    return null;
  }

  function hexForPicker(v) {
    var n = normalizeHex(v);
    if (!n) return '#000000';
    if (n.length === 4) {
      return '#' + n[1] + n[1] + n[2] + n[2] + n[3] + n[3];
    }
    return n.slice(0, 7);
  }

  function opacityFromControls() {
    var input = document.getElementById('shapeOpacity');
    var raw = input ? parseFloat(input.value) : 100;
    return isFinite(raw) ? clamp(raw, 0, 100) / 100 : 1;
  }

  function normalizeOpacity(v) {
    var n = parseFloat(v);
    return isFinite(n) ? clamp(n, 0, 1) : 1;
  }

  function shapeOpacity(shape) {
    return shape ? normalizeOpacity(shape.opacity != null ? shape.opacity : 1) : 1;
  }

  function defaultStyle() {
    var fillHex = normalizeHex(document.getElementById('fillColorHex').value) || document.getElementById('fillColor').value || '#5aa9ff';
    var strokeHex = normalizeHex(document.getElementById('strokeColorHex').value) || document.getElementById('strokeColor').value || '#d7e6f7';
    return {
      fill: fillHex,
      fillEnabled: document.getElementById('fillEnabled').checked,
      stroke: strokeHex,
      strokeEnabled: document.getElementById('strokeEnabled').checked,
      strokeWidth: parseFloat(document.getElementById('strokeWidth').value || '2'),
      opacity: opacityFromControls()
    };
  }

  function makeShape(paths, style) {
    var s = style || defaultStyle();
    return {
      id: uid(),
      fill: s.fill,
      fillEnabled: s.fillEnabled !== false,
      stroke: s.stroke,
      strokeEnabled: s.strokeEnabled !== false,
      strokeWidth: s.strokeWidth != null ? s.strokeWidth : 2,
      opacity: typeof s.opacity === 'number' && isFinite(s.opacity) ? clamp(s.opacity, 0, 1) : 1,
      rotation: s.rotation || 0,
      paths: paths.map(clonePath)
    };
  }

  function cloneShape(shape) {
    return {
      id: uid(),
      fill: shape.fill,
      fillEnabled: shape.fillEnabled,
      stroke: shape.stroke,
      strokeEnabled: shape.strokeEnabled,
      strokeWidth: shape.strokeWidth,
      opacity: shapeOpacity(shape),
      rotation: shape.rotation || 0,
      paths: shape.paths.map(clonePath)
    };
  }

  function makeFrame(shapes, duration) {
    return { duration: duration != null ? duration : 200, shapes: shapes.map(cloneShape) };
  }

  function cloneFrame(frame) {
    return { duration: frame.duration, shapes: frame.shapes.map(cloneShape) };
  }

  function makeElement(name, shapes, duration) {
    return {
      id: uid(),
      name: name || ('Элемент ' + (state.elements.length + 1)),
      frames: [makeFrame(shapes || [], duration != null ? duration : 200)],
      activeFrame: 0,
      visible: true
    };
  }

  // === Состояние ===
  var state = {
    elements: [],
    selectedIds: [],
    activeElementId: null,
    tool: 'select',
    mode: 'object', // object | points
    selectedPoint: null, // { shapeIndex, pathIndex, pointIndex }
    drag: null,
    playing: false,
    playTimer: null,
    playFrameIndex: 0,
    activeFrame: 0, // глобальный активный кадр (общий для всех элементов)
    history: [],
    historyIndex: -1,
    historyLock: false,
    view: { x: 0, y: 0, w: 800, h: 600, baseW: 800, baseH: 600, zoom: 1 }
  };

  var svg = document.getElementById('editorSvg');
  var sceneLayer = document.getElementById('sceneLayer');
  var overlayLayer = document.getElementById('overlayLayer');
  var statusBar = document.getElementById('statusBar');

  // === История (undo/redo) ===
  function snapshotState() {
    return JSON.stringify({
      elements: state.elements,
      selectedIds: state.selectedIds,
      activeElementId: state.activeElementId,
      activeFrame: state.activeFrame || 0,
      mode: state.mode
    });
  }

  function pushHistory() {
    if (state.historyLock) return;
    var snap = snapshotState();
    if (state.historyIndex >= 0 && state.history[state.historyIndex] === snap) return;
    state.history = state.history.slice(0, state.historyIndex + 1);
    state.history.push(snap);
    // Храним только последние 3 действия (+ текущее состояние).
    if (state.history.length > 4) {
      state.history.shift();
    }
    state.historyIndex = state.history.length - 1;
    autoSaveProject();
  }

  function restoreHistory(index) {
    if (index < 0 || index >= state.history.length) return;
    state.historyLock = true;
    var data = JSON.parse(state.history[index]);
    state.elements = data.elements;
    state.selectedIds = data.selectedIds || [];
    state.activeElementId = data.activeElementId || null;
    state.activeFrame = typeof data.activeFrame === 'number' ? data.activeFrame : 0;
    state.mode = data.mode || 'object';
    state.selectedPoint = null;
    state.historyIndex = index;
    state.historyLock = false;
    normalizeAllFrames();
    syncUI();
    render();
  }

  function undo() { restoreHistory(state.historyIndex - 1); setStatus('Отмена'); }
  function redo() { restoreHistory(state.historyIndex + 1); setStatus('Повтор'); }

  // === Доступ к активным данным ===
  function getElementById(id) {
    for (var i = 0; i < state.elements.length; i++) {
      if (state.elements[i].id === id) return state.elements[i];
    }
    return null;
  }

  function getActiveElement() {
    return getElementById(state.activeElementId);
  }

  function getFrameCount() {
    var max = 1;
    for (var i = 0; i < state.elements.length; i++) {
      var el = state.elements[i];
      if (el.frames && el.frames.length > max) max = el.frames.length;
    }
    return max;
  }

  function normalizeElementFrames(el, count) {
    if (!el.frames || !el.frames.length) el.frames = [makeFrame([], 200)];
    while (el.frames.length < count) {
      // Новый кадр по умолчанию — копия последнего (удобно для анимации).
      var last = el.frames[el.frames.length - 1];
      el.frames.push(last ? cloneFrame(last) : makeFrame([], 200));
    }
    if (el.frames.length > count) {
      el.frames = el.frames.slice(0, Math.max(1, count));
    }
    if (el.activeFrame == null) el.activeFrame = 0;
  }

  function normalizeAllFrames() {
    var count = getFrameCount();
    for (var i = 0; i < state.elements.length; i++) {
      normalizeElementFrames(state.elements[i], count);
    }
    state.activeFrame = clamp(state.activeFrame || 0, 0, Math.max(0, count - 1));
    for (var j = 0; j < state.elements.length; j++) {
      state.elements[j].activeFrame = state.activeFrame;
    }
  }

  function getActiveFrame(el) {
    if (!el || !el.frames || !el.frames.length) return null;
    var idx = clamp(state.activeFrame || 0, 0, el.frames.length - 1);
    // Держим per-element индекс синхронным для совместимости со старыми данными.
    el.activeFrame = idx;
    return el.frames[idx] || null;
  }

  function getSelectedElements() {
    return state.elements.filter(function (el) { return state.selectedIds.indexOf(el.id) !== -1; });
  }

  function getPrimarySelected() {
    if (!state.selectedIds.length) return null;
    return getElementById(state.selectedIds[state.selectedIds.length - 1]);
  }

  function ensureActiveElement() {
    var el = getActiveElement();
    if (el) return el;
    if (state.selectedIds.length) {
      state.activeElementId = state.selectedIds[state.selectedIds.length - 1];
      return getActiveElement();
    }
    if (state.elements.length) {
      state.activeElementId = state.elements[state.elements.length - 1].id;
      return getActiveElement();
    }
    return null;
  }

  function selectOnly(id, setActive) {
    state.selectedIds = id ? [id] : [];
    if (setActive !== false) state.activeElementId = id || null;
    state.selectedPoint = null;
  }

  function toggleSelect(id) {
    var idx = state.selectedIds.indexOf(id);
    if (idx === -1) state.selectedIds.push(id);
    else state.selectedIds.splice(idx, 1);
    state.activeElementId = id || (state.selectedIds.length ? state.selectedIds[state.selectedIds.length - 1] : null);
    state.selectedPoint = null;
  }

  // === SVG helpers ===
  function svgPoint(clientX, clientY) {
    var pt = svg.createSVGPoint();
    pt.x = clientX;
    pt.y = clientY;
    var ctm = svg.getScreenCTM();
    if (!ctm) return { x: 0, y: 0 };
    var p = pt.matrixTransform(ctm.inverse());
    return { x: p.x, y: p.y };
  }

  function snap(v) {
    var on = document.getElementById('snapGrid').checked;
    if (!on) return v;
    var step = parseFloat(document.getElementById('gridSize').value) || 20;
    return Math.round(v / step) * step;
  }

  function snapPt(p) { return { x: snap(p.x), y: snap(p.y) }; }

  function setStatus(text) { statusBar.textContent = text; }

  function uiScale() {
    // Масштаб UI-элементов оверлея в мировых единицах, чтобы на экране размер был постоянным.
    return (state.view.w / state.view.baseW) || 1;
  }

  // === Зум / вид ===
  function applyViewBox() {
    var v = state.view;
    svg.setAttribute('viewBox', v.x + ' ' + v.y + ' ' + v.w + ' ' + v.h);
    var label = document.getElementById('zoomLabel');
    if (label) label.textContent = Math.round(v.zoom * 100) + '%';
  }

  function setZoom(newZoom, centerPt) {
    var v = state.view;
    var z = clamp(newZoom, 0.1, 20);
    var cx = centerPt ? centerPt.x : (v.x + v.w / 2);
    var cy = centerPt ? centerPt.y : (v.y + v.h / 2);
    var k = v.zoom / z;
    var newW = v.baseW / z;
    var newH = v.baseH / z;
    v.x = cx - (cx - v.x) * (newW / v.w);
    v.y = cy - (cy - v.y) * (newH / v.h);
    v.w = newW;
    v.h = newH;
    v.zoom = z;
    applyViewBox();
  }

  function zoomIn(centerPt) { setZoom(state.view.zoom * 1.2, centerPt); }
  function zoomOut(centerPt) { setZoom(state.view.zoom / 1.2, centerPt); }

  function zoomFit() {
    var v = state.view;
    if (!state.elements.length) {
      v.x = 0; v.y = 0; v.w = v.baseW; v.h = v.baseH; v.zoom = 1;
      applyViewBox();
      return;
    }
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (var i = 0; i < state.elements.length; i++) {
      if (!state.elements[i].visible) continue;
      var frame = getActiveFrame(state.elements[i]);
      if (!frame) continue;
      for (var s = 0; s < frame.shapes.length; s++) {
        var b = shapeBounds(frame.shapes[s]);
        if (!b) continue;
        if (b.x < minX) minX = b.x;
        if (b.y < minY) minY = b.y;
        if (b.x + b.w > maxX) maxX = b.x + b.w;
        if (b.y + b.h > maxY) maxY = b.y + b.h;
      }
    }
    if (minX === Infinity) { v.x = 0; v.y = 0; v.w = v.baseW; v.h = v.baseH; v.zoom = 1; applyViewBox(); return; }
    var pad = 40;
    minX -= pad; minY -= pad; maxX += pad; maxY += pad;
    var bw = Math.max(10, maxX - minX);
    var bh = Math.max(10, maxY - minY);
    var ratio = Math.min(v.baseW / bw, v.baseH / bh);
    v.zoom = clamp(ratio, 0.1, 20);
    v.w = v.baseW / v.zoom;
    v.h = v.baseH / v.zoom;
    v.x = minX + bw / 2 - v.w / 2;
    v.y = minY + bh / 2 - v.h / 2;
    applyViewBox();
  }

  // === Рендер ===
  function render() {
    sceneLayer.innerHTML = '';
    overlayLayer.innerHTML = '';

    for (var i = 0; i < state.elements.length; i++) {
      var el = state.elements[i];
      if (el.visible === false) continue;
      var frame = getRenderFrame(el);
      if (!frame) continue;
      var g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      g.setAttribute('data-el-id', el.id);
      g.setAttribute('opacity', '1');

      for (var s = 0; s < frame.shapes.length; s++) {
        var shape = frame.shapes[s];
        var pathEl = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        pathEl.setAttribute('d', shapePathsToD(shape));
        pathEl.setAttribute('fill', shape.fillEnabled ? shape.fill : 'none');
        pathEl.setAttribute('stroke', shape.strokeEnabled ? shape.stroke : 'none');
        pathEl.setAttribute('stroke-width', String(shape.strokeWidth || 0));
        pathEl.setAttribute('opacity', String(shapeOpacity(shape)));
        pathEl.setAttribute('fill-rule', 'evenodd');
        pathEl.setAttribute('data-shape-id', shape.id);
        var rot = shape.rotation || 0;
        if (rot) {
          var c = shapeCenter(shape);
          pathEl.setAttribute('transform', 'rotate(' + rot + ' ' + c.x + ' ' + c.y + ')');
        }
        g.appendChild(pathEl);
      }
      sceneLayer.appendChild(g);
    }

    renderOverlay();
  }

  function getRenderFrame(el) {
    if (state.playing) {
      var idx = clamp(state.playFrameIndex || 0, 0, Math.max(0, (el.frames ? el.frames.length : 1) - 1));
      return (el.frames && el.frames[idx]) || getActiveFrame(el);
    }
    return getActiveFrame(el);
  }

  function shapePathsToD(shape) {
    return shape.paths.map(pathToD).join(' ');
  }

  function renderOverlay() {
    overlayLayer.innerHTML = '';
    var selected = getSelectedElements();

    // Рамка множественного выделения.
    if (state.drag && state.drag.type === 'marquee') {
      var m = state.drag;
      var x1 = Math.min(m.start.x, m.current.x);
      var y1 = Math.min(m.start.y, m.current.y);
      var x2 = Math.max(m.start.x, m.current.x);
      var y2 = Math.max(m.start.y, m.current.y);
      var sc = uiScale();
      var mr = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      mr.setAttribute('x', x1);
      mr.setAttribute('y', y1);
      mr.setAttribute('width', Math.max(0, x2 - x1));
      mr.setAttribute('height', Math.max(0, y2 - y1));
      mr.setAttribute('fill', 'rgba(90,169,255,0.12)');
      mr.setAttribute('stroke', '#7fd0ff');
      mr.setAttribute('stroke-width', String(1 * sc));
      mr.setAttribute('stroke-dasharray', (5 * sc) + ' ' + (3 * sc));
      mr.setAttribute('pointer-events', 'none');
      overlayLayer.appendChild(mr);
    }

    if (!selected.length) return;

    // Рамка выделения.
    for (var i = 0; i < selected.length; i++) {
      var el = selected[i];
      var frame = getActiveFrame(el);
      if (!frame) continue;
      for (var s = 0; s < frame.shapes.length; s++) {
        var b = shapeBounds(frame.shapes[s]);
        if (!b) continue;
        var sc = uiScale();
        var pad = 2 * sc;
        var r = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
        r.setAttribute('x', b.x - pad);
        r.setAttribute('y', b.y - pad);
        r.setAttribute('width', b.w + pad * 2);
        r.setAttribute('height', b.h + pad * 2);
        r.setAttribute('fill', 'none');
        r.setAttribute('stroke', el.id === state.activeElementId ? '#7fd0ff' : '#6f8aa8');
        r.setAttribute('stroke-width', String(1 * sc));
        r.setAttribute('stroke-dasharray', (4 * sc) + ' ' + (3 * sc));
        r.setAttribute('pointer-events', 'none');
        overlayLayer.appendChild(r);
      }
    }

    // Ручка поворота (для активного элемента, режим объекта).
    if (state.mode !== 'points' && selected.length === 1) {
      var activeEl = getActiveElement();
      var frameR = getActiveFrame(activeEl);
      if (frameR && frameR.shapes[0]) {
        drawRotationHandle(frameR.shapes[0]);
      }
    }

    // Точки и направляющие — только для активного элемента в режиме правки точек.
    if (state.mode === 'points') {
      var active = getActiveElement();
      var frameA = getActiveFrame(active);
      if (active && frameA) {
        for (var si = 0; si < frameA.shapes.length; si++) {
          drawShapeHandles(frameA.shapes[si], si);
        }
      }
    }
  }

  function drawShapeHandles(shape, shapeIndex) {
    var rot = shape.rotation || 0;
    var c = rot ? shapeCenter(shape) : null;
    function tp(x, y) { return rot ? rotatePoint({ x: x, y: y }, c.x, c.y, rot) : { x: x, y: y }; }
    for (var pi = 0; pi < shape.paths.length; pi++) {
      var path = shape.paths[pi];
      for (var i = 0; i < path.points.length; i++) {
        var p = path.points[i];
        var ap = tp(p.x, p.y);
        var ip = tp(p.inX, p.inY);
        var op = tp(p.outX, p.outY);
        drawHandleLine(ap.x, ap.y, ip.x, ip.y);
        drawHandleLine(ap.x, ap.y, op.x, op.y);
        drawHandleNode(ip.x, ip.y, shapeIndex, pi, i, 'in');
        drawHandleNode(op.x, op.y, shapeIndex, pi, i, 'out');
        drawAnchor(ap.x, ap.y, shapeIndex, pi, i);
      }
    }
  }

  function drawHandleLine(x1, y1, x2, y2) {
    var s = uiScale();
    if (Math.abs(x1 - x2) < 0.5 * s && Math.abs(y1 - y2) < 0.5 * s) return;
    var line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    line.setAttribute('x1', x1); line.setAttribute('y1', y1);
    line.setAttribute('x2', x2); line.setAttribute('y2', y2);
    line.setAttribute('stroke', '#8fb6df');
    line.setAttribute('stroke-width', String(1 * s));
    line.setAttribute('pointer-events', 'none');
    overlayLayer.appendChild(line);
  }

  function drawHandleNode(x, y, shapeIndex, pathIndex, pointIndex, kind) {
    var s = uiScale();
    var c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    c.setAttribute('cx', x); c.setAttribute('cy', y);
    c.setAttribute('r', 4 * s);
    c.setAttribute('fill', '#1a2432');
    c.setAttribute('stroke', '#ffb86b');
    c.setAttribute('stroke-width', String(1.5 * s));
    c.setAttribute('data-handle', kind);
    c.setAttribute('data-si', shapeIndex);
    c.setAttribute('data-pi', pathIndex);
    c.setAttribute('data-pti', pointIndex);
    c.style.cursor = 'pointer';
    overlayLayer.appendChild(c);
  }

  function drawRotationHandle(shape) {
    var b = shapeBounds(shape);
    if (!b) return;
    var s = uiScale();
    var cx = b.x + b.w / 2;
    var topY = b.y - 22 * s;
    var line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    line.setAttribute('x1', cx); line.setAttribute('y1', b.y);
    line.setAttribute('x2', cx); line.setAttribute('y2', topY + 5 * s);
    line.setAttribute('stroke', '#7fd0ff');
    line.setAttribute('stroke-width', String(1 * s));
    line.setAttribute('pointer-events', 'none');
    overlayLayer.appendChild(line);

    var c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    c.setAttribute('cx', cx);
    c.setAttribute('cy', topY);
    c.setAttribute('r', 6 * s);
    c.setAttribute('fill', '#1f3048');
    c.setAttribute('stroke', '#7fd0ff');
    c.setAttribute('stroke-width', String(1.5 * s));
    c.setAttribute('data-rotate-handle', '1');
    c.style.cursor = 'grab';
    overlayLayer.appendChild(c);
  }

  function drawAnchor(x, y, shapeIndex, pathIndex, pointIndex) {
    var selected = state.selectedPoint &&
      state.selectedPoint.shapeIndex === shapeIndex &&
      state.selectedPoint.pathIndex === pathIndex &&
      state.selectedPoint.pointIndex === pointIndex;
    var s = uiScale();
    var size = 8 * s;
    var r = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    r.setAttribute('x', x - size / 2); r.setAttribute('y', y - size / 2);
    r.setAttribute('width', size); r.setAttribute('height', size);
    r.setAttribute('rx', String(2 * s));
    r.setAttribute('fill', selected ? '#ffd36a' : '#eaf4ff');
    r.setAttribute('stroke', selected ? '#ff9a2f' : '#2a8ad8');
    r.setAttribute('stroke-width', String(1.4 * s));
    r.setAttribute('data-anchor', '1');
    r.setAttribute('data-si', shapeIndex);
    r.setAttribute('data-pi', pathIndex);
    r.setAttribute('data-pti', pointIndex);
    r.style.cursor = 'move';
    overlayLayer.appendChild(r);
  }


  // === Хит-тест ===
  function hitTestElement(pt) {
    // Ищем сверху вниз.
    for (var i = state.elements.length - 1; i >= 0; i--) {
      var el = state.elements[i];
      if (el.visible === false) continue;
      var frame = getActiveFrame(el);
      if (!frame) continue;
      for (var s = frame.shapes.length - 1; s >= 0; s--) {
        if (hitTestShape(pt, frame.shapes[s])) return el.id;
      }
    }
    return null;
  }

  function hitTestShape(pt, shape) {
    var localPt = pt;
    var rot = shape.rotation || 0;
    if (rot) {
      var c0 = shapeCenter(shape);
      localPt = rotatePointInverse(pt, c0.x, c0.y, rot);
    }
    var c = hitTestShape._canvas || (hitTestShape._canvas = document.createElement('canvas'));
    c.width = 2; c.height = 2;
    var ctx = c.getContext('2d');
    for (var i = 0; i < shape.paths.length; i++) {
      drawPathToCtx(ctx, shape.paths[i]);
      if (ctx.isPointInPath(localPt.x, localPt.y)) return true;
    }
    var b = shapeListBounds(shape.paths);
    if (b) {
      var pad = Math.max(4, (shape.strokeWidth || 0) / 2 + 2);
      if (localPt.x >= b.x - pad && localPt.x <= b.x + b.w + pad && localPt.y >= b.y - pad && localPt.y <= b.y + b.h + pad) {
        if (isNearShapeEdge(localPt, shape, pad)) return true;
      }
    }
    return false;
  }

  function isNearShapeEdge(pt, shape, pad) {
    var pad2 = pad * pad;
    for (var pi = 0; pi < shape.paths.length; pi++) {
      var path = shape.paths[pi];
      var pts = path.points;
      var n = pts.length;
      for (var i = 0; i < n; i++) {
        var a = pts[i];
        var b = pts[(i + 1) % n];
        if (!path.closed && i === n - 1) break;
        if (distToSegmentApprox(pt, a, b) <= pad2) return true;
      }
    }
    return false;
  }

  function distToSegmentApprox(p, a, b) {
    var steps = 10;
    var prev = { x: a.x, y: a.y };
    var best = Infinity;
    for (var i = 1; i <= steps; i++) {
      var t = i / steps;
      var cur = cubicPoint(a, b, t);
      var d = distToStraightSq(p, prev, cur);
      if (d < best) best = d;
      prev = cur;
    }
    return best;
  }

  function cubicPoint(a, b, t) {
    var mt = 1 - t;
    var x = mt * mt * mt * a.x + 3 * mt * mt * t * a.outX + 3 * mt * t * t * b.inX + t * t * t * b.x;
    var y = mt * mt * mt * a.y + 3 * mt * mt * t * a.outY + 3 * mt * t * t * b.inY + t * t * t * b.y;
    return { x: x, y: y };
  }

  function cubicDerivative(a, b, t) {
    var mt = 1 - t;
    var x = 3 * mt * mt * (a.outX - a.x) + 6 * mt * t * (b.inX - a.outX) + 3 * t * t * (b.x - b.inX);
    var y = 3 * mt * mt * (a.outY - a.y) + 6 * mt * t * (b.inY - a.outY) + 3 * t * t * (b.y - b.inY);
    return { x: x, y: y };
  }

  function distToStraightSq(p, a, b) {
    var dx = b.x - a.x;
    var dy = b.y - a.y;
    var len2 = dx * dx + dy * dy;
    var t = len2 === 0 ? 0 : clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / len2, 0, 1);
    var px = a.x + t * dx;
    var py = a.y + t * dy;
    var ddx = p.x - px;
    var ddy = p.y - py;
    return ddx * ddx + ddy * ddy;
  }

  // === Поиск ближайшего сегмента для вставки точки ===
  function findNearestSegment(pt, shape, maxDist) {
    var best = null;
    var maxD2 = maxDist * maxDist;
    for (var pi = 0; pi < shape.paths.length; pi++) {
      var path = shape.paths[pi];
      var pts = path.points;
      var n = pts.length;
      var limit = path.closed ? n : n - 1;
      for (var i = 0; i < limit; i++) {
        var a = pts[i];
        var b = pts[(i + 1) % n];
        // Ищем ближайший t на кривой грубым перебором.
        var steps = 24;
        for (var s = 1; s < steps; s++) {
          var t = s / steps;
          var p = cubicPoint(a, b, t);
          var d2 = (p.x - pt.x) * (p.x - pt.x) + (p.y - pt.y) * (p.y - pt.y);
          if (d2 < maxD2) {
            maxD2 = d2;
            best = { pathIndex: pi, segIndex: i, t: t, point: p, dist2: d2 };
          }
        }
      }
    }
    return best;
  }

  function splitSegmentAt(path, segIndex, t) {
    // Делит сегмент segIndex -> segIndex+1 в точке t (de Casteljau).
    var n = path.points.length;
    var i1 = segIndex;
    var i2 = (segIndex + 1) % n;
    var p0 = path.points[i1];
    var p3 = path.points[i2];

    var p1 = { x: p0.outX, y: p0.outY };
    var p2 = { x: p3.inX, y: p3.inY };

    var q0 = lerpPt({ x: p0.x, y: p0.y }, p1, t);
    var q1 = lerpPt(p1, p2, t);
    var q2 = lerpPt(p2, { x: p3.x, y: p3.y }, t);
    var r0 = lerpPt(q0, q1, t);
    var r1 = lerpPt(q1, q2, t);
    var s0 = lerpPt(r0, r1, t);

    // Обновляем направляющие концов и вставляем новую точку.
    p0.outX = q0.x; p0.outY = q0.y;
    p3.inX = q2.x; p3.inY = q2.y;

    var newPoint = makePoint(s0.x, s0.y, r0.x, r0.y, r1.x, r1.y, true);

    var insertIndex = i1 + 1;
    // Для замкнутого пути вставка между последней и первой точкой.
    if (i2 === 0) {
      path.points.push(newPoint);
      return path.points.length - 1;
    }
    path.points.splice(insertIndex, 0, newPoint);
    return insertIndex;
  }

  function lerpPt(a, b, t) {
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  }


  // === Инструменты / указатель ===
  function setTool(tool) {
    state.tool = tool;
    document.querySelectorAll('.tool-btn[data-tool]').forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-tool') === tool);
    });
    if (tool !== 'select') {
      state.mode = 'object';
      state.selectedPoint = null;
    }
    setStatus(tool === 'rect' ? 'Инструмент: прямоугольник (тяни по холсту)' :
      tool === 'circle' ? 'Инструмент: круг (тяни по холсту)' :
      tool === 'zoom' ? 'Инструмент: лупа (клик — приблизить, Alt+клик — отдалить, колесо — зум)' :
      state.mode === 'points' ? 'Режим: правка точек (тяни точки и направляющие)' : 'Инструмент: выбор (тяни по пустому месту для рамки выделения)');
    render();
  }

  function enterPointsMode() {
    var el = getPrimarySelected() || ensureActiveElement();
    if (!el) { setStatus('Сначала выбери фигуру.'); return; }
    selectOnly(el.id, true);
    state.mode = 'points';
    setStatus('Режим правки точек: тяни точки/направляющие, двойной клик по контуру — добавить точку, Del — удалить точку.');
    syncUI();
    render();
  }

  function localPoint(evt) {
    var p = svgPoint(evt.clientX, evt.clientY);
    return snapPt(p);
  }

  svg.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  svg.addEventListener('dblclick', onDoubleClick);

  function onDoubleClick(evt) {
    var pt = localPoint(evt);

    // В режиме точек — двойной клик по контуру добавляет точку.
    if (state.mode === 'points' && state.tool === 'select') {
      var active = getActiveElement();
      var frame = getActiveFrame(active);
      if (active && frame) {
        // Если клик по якорю — ничего не делаем.
        var handleHit = hitHandleAt(evt);
        if (handleHit) return;
        var added = addPointNear(pt, frame);
        if (added) {
          state.selectedPoint = added;
          pushHistory();
          syncUI();
          render();
          setStatus('Точка добавлена.');
          return;
        }
      }
    }

    var hitId = hitTestElement(pt);
    if (hitId) {
      selectOnly(hitId, true);
      state.mode = 'points';
      setStatus('Режим правки точек: тяни точки и направляющие. Двойной клик по контуру — добавить точку.');
      syncUI();
      render();
    }
  }

  function addPointNear(pt, frame) {
    var bestShapeIndex = -1;
    var best = null;
    for (var si = 0; si < frame.shapes.length; si++) {
      var hit = findNearestSegment(pt, frame.shapes[si], 12);
      if (hit && (!best || hit.dist2 < best.dist2)) {
        best = hit;
        bestShapeIndex = si;
      }
    }
    if (!best) return null;
    var path = frame.shapes[bestShapeIndex].paths[best.pathIndex];
    var newIndex = splitSegmentAt(path, best.segIndex, best.t);
    return { shapeIndex: bestShapeIndex, pathIndex: best.pathIndex, pointIndex: newIndex };
  }

  function addPointToSelection() {
    var el = getActiveElement();
    var frame = getActiveFrame(el);
    if (!el || !frame) { setStatus('Сначала выбери элемент.'); return; }
    if (state.mode !== 'points') enterPointsMode();
    if (state.mode !== 'points') return;

    // Если есть выбранная точка — добавляем в середине следующего сегмента.
    var si = 0, pi = 0, pti = 0;
    if (state.selectedPoint) {
      si = state.selectedPoint.shapeIndex;
      pi = state.selectedPoint.pathIndex;
      pti = state.selectedPoint.pointIndex;
    }
    var shape = frame.shapes[si];
    if (!shape || !shape.paths[pi]) {
      // fallback: первая фигура/путь
      si = 0; pi = 0; pti = 0;
      shape = frame.shapes[0];
    }
    if (!shape || !shape.paths[pi]) { setStatus('Нет контура для добавления точки.'); return; }
    var path = shape.paths[pi];
    if (path.points.length < 2) return;
    var segIndex = Math.min(pti, path.points.length - 1);
    var newIndex = splitSegmentAt(path, segIndex, 0.5);
    state.selectedPoint = { shapeIndex: si, pathIndex: pi, pointIndex: newIndex };
    pushHistory();
    syncUI();
    render();
    setStatus('Точка добавлена.');
  }

  function deleteSelectedPoint() {
    var el = getActiveElement();
    var frame = getActiveFrame(el);
    if (!el || !frame || state.mode !== 'points' || !state.selectedPoint) return false;
    var sp = state.selectedPoint;
    var shape = frame.shapes[sp.shapeIndex];
    if (!shape) return false;
    var path = shape.paths[sp.pathIndex];
    if (!path) return false;
    if (path.points.length <= 2) {
      setStatus('Нельзя удалить точку: в контуре должно остаться минимум 2 точки.');
      return true;
    }
    path.points.splice(sp.pointIndex, 1);
    state.selectedPoint = null;
    pushHistory();
    syncUI();
    render();
    setStatus('Точка удалена.');
    return true;
  }

  function onPointerDown(evt) {
    if (evt.button !== 0) return;
    var pt = localPoint(evt);

    // 1) Режим правки точек — сначала хиты по направляющим/точкам.
    if (state.mode === 'points' && state.tool === 'select') {
      var handleHit = hitHandleAt(evt);
      if (handleHit) {
        evt.preventDefault();
        if (handleHit.kind === 'anchor') {
          state.selectedPoint = { shapeIndex: handleHit.shapeIndex, pathIndex: handleHit.pathIndex, pointIndex: handleHit.pointIndex };
        }
        startHandleDrag(handleHit, pt);
        render();
        return;
      }
    }

    // Ручка поворота.
    if (state.mode !== 'points' && state.tool === 'select') {
      var rotateHit = hitRotateHandle(evt);
      if (rotateHit) {
        evt.preventDefault();
        startRotateDrag(pt);
        return;
      }
    }

    if (state.tool === 'zoom') {
      evt.preventDefault();
      if (evt.altKey) zoomOut(pt); else zoomIn(pt);
      setStatus('Масштаб: ' + Math.round(state.view.zoom * 100) + '%');
      return;
    }

    if (state.tool === 'rect' || state.tool === 'circle') {
      evt.preventDefault();
      startDrawPrimitive(state.tool, pt);
      return;
    }

    // Выбор.
    var hitId = hitTestElement(pt);
    if (hitId) {
      evt.preventDefault();
      if (evt.shiftKey) {
        toggleSelect(hitId);
      } else if (state.selectedIds.indexOf(hitId) === -1) {
        selectOnly(hitId, true);
        state.mode = 'object';
      } else {
        state.activeElementId = hitId;
      }
      var active = getActiveElement();
      startMoveDrag(pt, active);
      syncUI();
      render();
    } else {
      // Клик в пустоту.
      if (state.mode === 'points' && state.tool === 'select') {
        state.selectedPoint = null;
        render();
        setStatus('Режим правки точек: тяни точки/направляющие, двойной клик по контуру — добавить точку.');
        return;
      }
      evt.preventDefault();
      startMarquee(pt, evt.shiftKey);
    }
  }

  function hitRotateHandle(evt) {
    var target = evt.target;
    if (!target || !target.getAttribute) return null;
    if (target.getAttribute('data-rotate-handle')) return { kind: 'rotate' };
    return null;
  }

  function startRotateDrag(pt) {
    var el = getActiveElement();
    var frame = getActiveFrame(el);
    if (!el || !frame || !frame.shapes[0]) return;
    var shape = frame.shapes[0];
    var c = shapeCenter(shape);
    var startAngle = Math.atan2(pt.y - c.y, pt.x - c.x) * 180 / Math.PI;
    state.drag = {
      type: 'rotate',
      startAngle: startAngle,
      startRotation: shape.rotation || 0,
      center: c,
      shapeIds: frame.shapes.map(function (s) { return s.id; })
    };
  }

  function updateRotateDrag(drag, pt) {
    var el = getActiveElement();
    var frame = getActiveFrame(el);
    if (!el || !frame) return;
    var angle = Math.atan2(pt.y - drag.center.y, pt.x - drag.center.x) * 180 / Math.PI;
    var delta = angle - drag.startAngle;
    var newRot = drag.startRotation + delta;
    // Shift-free snapping to 15 degrees when close? No, keep simple.
    frame.shapes.forEach(function (shape) {
      shape.rotation = newRot;
    });
    document.getElementById('propRotation').value = Math.round(newRot * 100) / 100;
  }

  function hitHandleAt(evt) {
    var target = evt.target;
    if (!target || !target.getAttribute) return null;
    if (target.getAttribute('data-anchor')) {
      return {
        kind: 'anchor',
        shapeIndex: parseInt(target.getAttribute('data-si'), 10),
        pathIndex: parseInt(target.getAttribute('data-pi'), 10),
        pointIndex: parseInt(target.getAttribute('data-pti'), 10)
      };
    }
    if (target.getAttribute('data-handle')) {
      return {
        kind: target.getAttribute('data-handle'),
        shapeIndex: parseInt(target.getAttribute('data-si'), 10),
        pathIndex: parseInt(target.getAttribute('data-pi'), 10),
        pointIndex: parseInt(target.getAttribute('data-pti'), 10)
      };
    }
    return null;
  }

  function startHandleDrag(hit, pt) {
    var el = getActiveElement();
    var frame = getActiveFrame(el);
    if (!el || !frame) return;
    state.drag = {
      type: 'handle',
      hit: hit,
      start: pt,
      frame: frame
    };
  }

  function startMarquee(pt, additive) {
    state.drag = {
      type: 'marquee',
      start: pt,
      current: pt,
      additive: !!additive,
      baseSelection: additive ? state.selectedIds.slice() : []
    };
    if (!additive) {
      selectOnly(null, true);
      state.mode = 'object';
      state.selectedPoint = null;
      syncUI();
      render();
    }
  }

  function updateMarquee(drag, pt) {
    drag.current = pt;
  }

  function finishMarquee(drag) {
    var x1 = Math.min(drag.start.x, drag.current.x);
    var y1 = Math.min(drag.start.y, drag.current.y);
    var x2 = Math.max(drag.start.x, drag.current.x);
    var y2 = Math.max(drag.start.y, drag.current.y);
    var w = x2 - x1;
    var h = y2 - y1;
    // Если это просто клик — ничего не выделяем.
    if (w < 3 && h < 3) {
      if (!drag.additive) {
        selectOnly(null, true);
        state.mode = 'object';
      }
      return;
    }
    var box = { x: x1, y: y1, w: w, h: h };
    var picked = [];
    for (var i = 0; i < state.elements.length; i++) {
      var el = state.elements[i];
      if (el.visible === false) continue;
      var frame = getActiveFrame(el);
      if (!frame) continue;
      for (var s = 0; s < frame.shapes.length; s++) {
        var b = shapeBounds(frame.shapes[s]);
        if (b && rectsIntersect(box, b)) {
          picked.push(el.id);
          break;
        }
      }
    }
    var next = drag.additive ? drag.baseSelection.slice() : [];
    for (var j = 0; j < picked.length; j++) {
      if (next.indexOf(picked[j]) === -1) next.push(picked[j]);
    }
    state.selectedIds = next;
    state.activeElementId = next.length ? next[next.length - 1] : null;
    if (!next.length) state.mode = 'object';
  }

  function rectsIntersect(a, b) {
    return !(a.x + a.w < b.x || b.x + b.w < a.x || a.y + a.h < b.y || b.y + b.h < a.y);
  }

  function startMoveDrag(pt, active) {
    if (!active) return;
    var frame = getActiveFrame(active);
    if (!frame) return;
    var originals = [];
    var selected = getSelectedElements();
    for (var i = 0; i < selected.length; i++) {
      var fr = getActiveFrame(selected[i]);
      originals.push({
        id: selected[i].id,
        frame: fr,
        shapes: fr ? fr.shapes.map(cloneShape) : []
      });
    }
    state.drag = {
      type: 'move',
      start: pt,
      originals: originals
    };
  }

  function startDrawPrimitive(tool, pt) {
    var style = defaultStyle();
    var shape = makeShape([rectPath(pt.x, pt.y, 1, 1)], style);
    var el = makeElement(tool === 'circle' ? 'Круг' : 'Прямоугольник', [shape], 200);
    state.elements.push(el);
    normalizeAllFrames();
    var frame = getActiveFrame(el);
    if (frame) frame.shapes = [shape];
    selectOnly(el.id, true);
    state.mode = 'object';
    state.drag = {
      type: 'draw',
      tool: tool,
      start: pt,
      elementId: el.id,
      style: style
    };
    syncUI();
    render();
  }

  function onPointerMove(evt) {
    if (!state.drag) return;
    var pt = localPoint(evt);
    var drag = state.drag;

    if (drag.type === 'draw') {
      updateDrawDrag(drag, pt);
    } else if (drag.type === 'move') {
      updateMoveDrag(drag, pt);
    } else if (drag.type === 'handle') {
      updateHandleDrag(drag, pt);
    } else if (drag.type === 'marquee') {
      updateMarquee(drag, pt);
    } else if (drag.type === 'rotate') {
      updateRotateDrag(drag, pt);
    }
    render();
  }

  function updateDrawDrag(drag, pt) {
    var el = getElementById(drag.elementId);
    if (!el) return;
    var frame = getActiveFrame(el);
    if (!frame || !frame.shapes[0]) return;
    var x1 = Math.min(drag.start.x, pt.x);
    var y1 = Math.min(drag.start.y, pt.y);
    var x2 = Math.max(drag.start.x, pt.x);
    var y2 = Math.max(drag.start.y, pt.y);
    var w = Math.max(1, x2 - x1);
    var h = Math.max(1, y2 - y1);
    var path;
    if (drag.tool === 'circle') {
      var r = Math.max(1, Math.min(w, h) / 2);
      path = circlePath(x1 + w / 2, y1 + h / 2, r);
    } else {
      path = rectPath(x1, y1, w, h);
    }
    frame.shapes[0].paths = [path];
  }

  function updateMoveDrag(drag, pt) {
    var dx = pt.x - drag.start.x;
    var dy = pt.y - drag.start.y;
    for (var i = 0; i < drag.originals.length; i++) {
      var orig = drag.originals[i];
      var el = getElementById(orig.id);
      var frame = getActiveFrame(el);
      if (!el || !frame) continue;
      frame.shapes = orig.shapes.map(function (s) {
        var ns = cloneShape(s);
        var localDx = dx;
        var localDy = dy;
        var rot = s.rotation || 0;
        if (rot) {
          var r = rotatePointInverse({ x: dx, y: dy }, 0, 0, rot);
          localDx = r.x;
          localDy = r.y;
        }
        ns.paths = ns.paths.map(function (p) { return translatePath(p, localDx, localDy); });
        ns.id = s.id;
        return ns;
      });
    }
  }

  function updateHandleDrag(drag, pt) {
    var el = getActiveElement();
    var frame = getActiveFrame(el);
    if (!el || !frame) return;
    var h = drag.hit;
    var shape = frame.shapes[h.shapeIndex];
    if (!shape) return;
    var path = shape.paths[h.pathIndex];
    if (!path) return;
    var point = path.points[h.pointIndex];
    if (!point) return;

    var localPt = pt;
    var rot = shape.rotation || 0;
    if (rot) {
      var c = shapeCenter(shape);
      localPt = rotatePointInverse(pt, c.x, c.y, rot);
    }

    if (h.kind === 'anchor') {
      var dx = localPt.x - point.x;
      var dy = localPt.y - point.y;
      point.x = localPt.x; point.y = localPt.y;
      point.inX += dx; point.inY += dy;
      point.outX += dx; point.outY += dy;
    } else if (h.kind === 'in') {
      point.inX = localPt.x; point.inY = localPt.y;
      if (point.smooth) mirrorHandle(point, true);
    } else if (h.kind === 'out') {
      point.outX = localPt.x; point.outY = localPt.y;
      if (point.smooth) mirrorHandle(point, false);
    }
  }

  function onPointerUp(evt) {
    if (!state.drag) return;
    var drag = state.drag;
    state.drag = null;

    if (drag.type === 'marquee') {
      finishMarquee(drag);
      syncUI();
      render();
      return;
    }

    if (drag.type === 'rotate') {
      pushHistory();
      syncUI();
      render();
      setStatus('Поворот применён.');
      return;
    }

    if (drag.type === 'draw') {
      var el = getElementById(drag.elementId);
      var frame = getActiveFrame(el);
      var b = frame && frame.shapes[0] ? shapeListBounds(frame.shapes[0].paths) : null;
      if (!b || b.w < 2 || b.h < 2) {
        state.elements = state.elements.filter(function (e) { return e.id !== drag.elementId; });
        selectOnly(null, true);
        setStatus('Фигура слишком маленькая — отменено');
      } else {
        pushHistory();
        setStatus('Фигура создана. Двойной клик — правка точек.');
        setTool('select');
      }
      syncUI();
      render();
      return;
    }

    if (drag.type === 'move' || drag.type === 'handle') {
      pushHistory();
      syncUI();
      render();
    }
  }


  // === Булевы операции ===
  function getSelectedShapesForBoolean() {
    var els = getSelectedElements();
    if (els.length !== 2) {
      setStatus('Для булевой операции выдели ровно 2 элемента (Shift+клик).');
      return null;
    }
    var aEl = els[0].id === state.activeElementId ? els[1] : els[0];
    var bEl = els[0].id === state.activeElementId ? els[0] : els[1];
    var aFrame = getActiveFrame(aEl);
    var bFrame = getActiveFrame(bEl);
    if (!aFrame || !bFrame) return null;
    var aPaths = [];
    var bPaths = [];
    aFrame.shapes.forEach(function (s) { aPaths = aPaths.concat(s.paths.map(clonePath)); });
    bFrame.shapes.forEach(function (s) { bPaths = bPaths.concat(s.paths.map(clonePath)); });
    if (!aPaths.length || !bPaths.length) {
      setStatus('В одном из элементов нет фигур.');
      return null;
    }
    return { aEl: aEl, bEl: bEl, aPaths: aPaths, bPaths: bPaths };
  }

  function applyBoolean(op) {
    var sel = getSelectedShapesForBoolean();
    if (!sel) return;
    var result = booleanOp({ paths: sel.aPaths }, { paths: sel.bPaths }, op);
    if (!result || !result.paths.length) {
      setStatus('Результат пустой. Проверь пересечение фигур.');
      return;
    }
    var style = defaultStyle();
    var bFrame = getActiveFrame(sel.bEl);
    if (bFrame && bFrame.shapes[0]) {
      var s0 = bFrame.shapes[0];
      style.fill = s0.fill; style.fillEnabled = s0.fillEnabled;
      style.stroke = s0.stroke; style.strokeEnabled = s0.strokeEnabled;
      style.strokeWidth = s0.strokeWidth;
      style.opacity = shapeOpacity(s0);
    }
    var newShape = makeShape(result.paths, style);
    var name = op === 'union' ? 'Объединение' : (op === 'subtract' ? 'Вычитание' : 'Пересечение');
    var newEl = makeElement(name, [newShape], 200);

    state.elements = state.elements.filter(function (el) { return el.id !== sel.aEl.id && el.id !== sel.bEl.id; });
    state.elements.push(newEl);
    normalizeAllFrames();
    selectOnly(newEl.id, true);
    state.mode = 'points';
    pushHistory();
    syncUI();
    render();
    setStatus('Булева операция: ' + name + '. Можно править точки и кривые.');
  }

  // === Кадры ===
  function copyPrevFrameForElement() {
    var selected = getSelectedElements();
    if (!selected.length) { setStatus('Выбери элемент.'); return; }
    normalizeAllFrames();
    var idx = clamp(state.activeFrame || 0, 0, getFrameCount() - 1);
    if (idx <= 0) { setStatus('Нет предыдущего кадра.'); return; }
    var prevIdx = idx - 1;
    var changed = 0;
    for (var i = 0; i < selected.length; i++) {
      var el = selected[i];
      var prevFrame = el.frames[prevIdx];
      var curFrame = el.frames[idx];
      if (!prevFrame || !curFrame) continue;
      curFrame.shapes = prevFrame.shapes.map(cloneShape);
      // Длительность кадра оставляем как есть (настройка таймлайна общая).
      changed++;
    }
    if (!changed) { setStatus('Не удалось скопировать кадр.'); return; }
    pushHistory();
    syncUI();
    render();
    setStatus('Скопирован предыдущий кадр для элемента (' + changed + ').');
  }

  function addFrameCopy() {
    if (!state.elements.length) { setStatus('Нет элементов для кадров.'); return; }
    normalizeAllFrames();
    var count = getFrameCount();
    var insertAt = clamp((state.activeFrame || 0) + 1, 0, count);
    var duration = parseInt(document.getElementById('frameDuration').value, 10) || 200;
    for (var i = 0; i < state.elements.length; i++) {
      var el = state.elements[i];
      var src = el.frames[clamp(state.activeFrame || 0, 0, el.frames.length - 1)];
      var nf = src ? cloneFrame(src) : makeFrame([], duration);
      nf.duration = duration;
      el.frames.splice(insertAt, 0, nf);
    }
    state.activeFrame = insertAt;
    normalizeAllFrames();
    pushHistory();
    syncUI();
    render();
    setStatus('Кадр добавлен (копия) для всех элементов.');
  }

  function addFrameEmpty() {
    if (!state.elements.length) { setStatus('Нет элементов для кадров.'); return; }
    normalizeAllFrames();
    var count = getFrameCount();
    var insertAt = clamp((state.activeFrame || 0) + 1, 0, count);
    var duration = parseInt(document.getElementById('frameDuration').value, 10) || 200;
    for (var i = 0; i < state.elements.length; i++) {
      var el = state.elements[i];
      var nf = makeFrame([], duration);
      el.frames.splice(insertAt, 0, nf);
    }
    state.activeFrame = insertAt;
    normalizeAllFrames();
    pushHistory();
    syncUI();
    render();
    setStatus('Пустой кадр добавлен для всех элементов.');
  }

  function deleteFrame() {
    normalizeAllFrames();
    var count = getFrameCount();
    if (count <= 1) { setStatus('Нельзя удалить последний кадр.'); return; }
    var idx = clamp(state.activeFrame || 0, 0, count - 1);
    for (var i = 0; i < state.elements.length; i++) {
      var el = state.elements[i];
      if (el.frames.length > 1) el.frames.splice(idx, 1);
    }
    state.activeFrame = clamp(idx, 0, getFrameCount() - 1);
    normalizeAllFrames();
    pushHistory();
    syncUI();
    render();
    setStatus('Кадр удалён у всех элементов.');
  }

  function setFrameDuration(value) {
    normalizeAllFrames();
    var count = getFrameCount();
    var idx = clamp(state.activeFrame || 0, 0, count - 1);
    var dur = clamp(parseInt(value, 10) || 200, 20, 10000);
    for (var i = 0; i < state.elements.length; i++) {
      var el = state.elements[i];
      var frame = el.frames[idx];
      if (frame) frame.duration = dur;
    }
    pushHistory();
    syncUI();
  }

  function selectFrame(index) {
    normalizeAllFrames();
    var count = getFrameCount();
    state.activeFrame = clamp(index, 0, Math.max(0, count - 1));
    for (var i = 0; i < state.elements.length; i++) {
      state.elements[i].activeFrame = state.activeFrame;
    }
    syncUI();
    render();
  }

  // === Проигрывание кадров ===
  function playFrames() {
    normalizeAllFrames();
    var count = getFrameCount();
    if (count <= 0) { setStatus('Нет кадров для проигрывания.'); return; }
    if (state.playing) return;
    state.playing = true;
    state.playFrameIndex = clamp(state.activeFrame || 0, 0, count - 1);
    schedulePlayTick();
    document.getElementById('playState').textContent = 'Играет';
    setStatus('Проигрывание кадров...');
    render();
  }

  function schedulePlayTick() {
    clearTimeout(state.playTimer);
    if (!state.playing) return;
    var count = getFrameCount();
    if (count <= 0) { stopFrames(); return; }
    var idx = clamp(state.playFrameIndex || 0, 0, count - 1);
    var refEl = getActiveElement() || state.elements[0];
    var frame = refEl && refEl.frames ? refEl.frames[idx] : null;
    var dur = frame ? clamp(frame.duration, 20, 10000) : 200;
    state.playTimer = setTimeout(function () {
      if (!state.playing) return;
      var c = getFrameCount();
      if (c <= 0) { stopFrames(); return; }
      state.playFrameIndex = (clamp(state.playFrameIndex || 0, 0, c - 1) + 1) % c;
      render();
      updatePlayStateLabel();
      schedulePlayTick();
    }, dur);
  }

  function stopFrames() {
    state.playing = false;
    clearTimeout(state.playTimer);
    state.playTimer = null;
    var count = getFrameCount();
    state.activeFrame = clamp(state.playFrameIndex || 0, 0, Math.max(0, count - 1));
    normalizeAllFrames();
    document.getElementById('playState').textContent = 'Остановлено';
    syncUI();
    render();
    setStatus('Проигрывание остановлено.');
  }

  function updatePlayStateLabel() {
    var count = getFrameCount();
    document.getElementById('playState').textContent = 'Кадр ' + ((state.playFrameIndex || 0) + 1) + '/' + count;
  }

  function stopFramesQuiet() {
    state.playing = false;
    clearTimeout(state.playTimer);
    state.playTimer = null;
    document.getElementById('playState').textContent = 'Остановлено';
  }

  function syncUI() {
    syncElementsList();
    syncFramesList();
    syncProps();
  }

  function syncElementsList() {
    var list = document.getElementById('elementsList');
    list.innerHTML = '';
    for (var i = state.elements.length - 1; i >= 0; i--) {
      (function (el) {
        var item = document.createElement('div');
        item.className = 'element-item' + (state.selectedIds.indexOf(el.id) !== -1 ? ' active' : '') + (el.visible === false ? ' hidden-layer' : '');
        item.setAttribute('data-id', el.id);

        var dot = document.createElement('span');
        dot.className = 'element-dot';
        var frame = getActiveFrame(el);
        var color = '#5aa9ff';
        if (frame && frame.shapes[0]) color = frame.shapes[0].fillEnabled ? frame.shapes[0].fill : (frame.shapes[0].stroke || '#888');
        dot.style.background = color;

        var name = document.createElement('span');
        name.className = 'layer-name';
        name.textContent = el.name;

        var copyPrev = document.createElement('button');
        copyPrev.className = 'layer-vis';
        copyPrev.type = 'button';
        copyPrev.textContent = '⟲';
        copyPrev.title = 'Скопировать форму и положение из предыдущего кадра';
        copyPrev.addEventListener('click', function (evt) {
          evt.stopPropagation();
          state.activeElementId = el.id;
          if (state.selectedIds.indexOf(el.id) === -1) state.selectedIds = [el.id];
          copyPrevFrameForElement();
        });

        var vis = document.createElement('button');
        vis.className = 'layer-vis';
        vis.type = 'button';
        vis.textContent = el.visible === false ? 'выкл' : 'глаз';
        vis.title = el.visible === false ? 'Показать слой' : 'Скрыть слой';
        vis.addEventListener('click', function (evt) {
          evt.stopPropagation();
          el.visible = el.visible === false ? true : false;
          if (el.visible === false) {
            state.selectedIds = state.selectedIds.filter(function (id) { return id !== el.id; });
            if (state.activeElementId === el.id) state.activeElementId = state.selectedIds.length ? state.selectedIds[state.selectedIds.length - 1] : null;
          }
          pushHistory();
          syncUI();
          render();
        });

        item.appendChild(dot);
        item.appendChild(name);
        item.appendChild(copyPrev);
        item.appendChild(vis);
        item.addEventListener('click', function (evt) {
          if (el.visible === false) {
            setStatus('Слой скрыт. Включи его, чтобы редактировать.');
            return;
          }
          var id = el.id;
          if (evt.shiftKey) toggleSelect(id);
          else selectOnly(id, true);
          state.mode = 'object';
          syncUI();
          render();
        });
        list.appendChild(item);
      })(state.elements[i]);
    }
  }

  function syncFramesList() {
    var list = document.getElementById('framesList');
    list.innerHTML = '';
    normalizeAllFrames();
    var count = getFrameCount();
    if (!state.elements.length) {
      list.innerHTML = '<div class="muted" style="padding:6px 2px;">Нет элементов</div>';
      return;
    }
    var refEl = getActiveElement() || state.elements[0];
    for (var i = 0; i < count; i++) {
      (function (index) {
        var frame = refEl.frames[index] || { duration: 200 };
        var item = document.createElement('div');
        item.className = 'frame-item' + (index === state.activeFrame ? ' active' : '');
        var name = document.createElement('span');
        name.className = 'frame-name';
        name.textContent = 'Кадр ' + (index + 1);
        var time = document.createElement('span');
        time.className = 'frame-time';
        time.textContent = (frame.duration || 200) + ' мс';
        item.appendChild(name);
        item.appendChild(time);
        item.addEventListener('click', function () { selectFrame(index); });
        list.appendChild(item);
      })(i);
    }
    var activeFrame = refEl.frames[state.activeFrame] || refEl.frames[0];
    if (activeFrame) {
      document.getElementById('frameDuration').value = activeFrame.duration || 200;
    }
  }

  function syncProps() {
    var el = getPrimarySelected();
    var nameInput = document.getElementById('propName');
    var info = document.getElementById('propInfo');
    if (!el) {
      nameInput.value = '';
      nameInput.disabled = true;
      info.textContent = 'Ничего не выбрано';
      document.getElementById('propRotation').value = 0;
      document.getElementById('propRotation').disabled = true;
      document.getElementById('propWidth').value = 0;
      document.getElementById('propHeight').value = 0;
      document.getElementById('propWidth').disabled = true;
      document.getElementById('propHeight').disabled = true;
      document.getElementById('shapeOpacity').value = 100;
      return;
    }
    document.getElementById('propRotation').disabled = false;
    document.getElementById('propWidth').disabled = false;
    document.getElementById('propHeight').disabled = false;
    nameInput.disabled = false;
    nameInput.value = el.name;
    var frame = getActiveFrame(el);
    var shapeCount = frame ? frame.shapes.length : 0;
    var pointCount = 0;
    if (frame) {
      frame.shapes.forEach(function (s) { s.paths.forEach(function (p) { pointCount += p.points.length; }); });
    }
    info.textContent = 'Фигур: ' + shapeCount + ', точек: ' + pointCount + ', кадров: ' + el.frames.length;

    // Подтягиваем стиль первой фигуры в контролы.
    if (frame && frame.shapes[0]) {
      var s0 = frame.shapes[0];
      var fill = normalizeHex(s0.fill) || '#5aa9ff';
      var stroke = normalizeHex(s0.stroke) || '#d7e6f7';
      document.getElementById('fillColor').value = hexForPicker(fill);
      document.getElementById('fillColorHex').value = fill;
      document.getElementById('fillEnabled').checked = !!s0.fillEnabled;
      document.getElementById('strokeColor').value = hexForPicker(stroke);
      document.getElementById('strokeColorHex').value = stroke;
      document.getElementById('strokeEnabled').checked = !!s0.strokeEnabled;
      document.getElementById('strokeWidth').value = s0.strokeWidth;
      document.getElementById('shapeOpacity').value = Math.round(shapeOpacity(s0) * 100);
      document.getElementById('propRotation').value = Math.round((s0.rotation || 0) * 100) / 100;
      var b = shapeListBounds(s0.paths);
      document.getElementById('propWidth').value = b ? Math.round(b.w * 100) / 100 : 0;
      document.getElementById('propHeight').value = b ? Math.round(b.h * 100) / 100 : 0;
    } else {
      document.getElementById('propRotation').value = 0;
      document.getElementById('propWidth').value = 0;
      document.getElementById('propHeight').value = 0;
    }
  }

  // === Действия ===
  function deleteSelection() {
    if (state.mode === 'points' && state.selectedPoint) {
      if (deleteSelectedPoint()) return;
    }
    if (!state.selectedIds.length) { setStatus('Нечего удалять.'); return; }
    state.elements = state.elements.filter(function (el) { return state.selectedIds.indexOf(el.id) === -1; });
    state.selectedIds = [];
    state.activeElementId = state.elements.length ? state.elements[state.elements.length - 1].id : null;
    state.mode = 'object';
    state.selectedPoint = null;
    pushHistory();
    syncUI();
    render();
    setStatus('Удалено.');
  }

  function moveLayer(dir) {
    var el = getActiveElement();
    if (!el) { setStatus('Сначала выбери слой.'); return; }
    var idx = state.elements.indexOf(el);
    if (idx < 0) return;
    var newIdx = idx + dir;
    if (newIdx < 0 || newIdx >= state.elements.length) return;
    state.elements.splice(idx, 1);
    state.elements.splice(newIdx, 0, el);
    pushHistory();
    syncUI();
    render();
    setStatus(dir > 0 ? 'Слой поднят выше.' : 'Слой опущен ниже.');
  }

  function toggleLayerVisibility() {
    var el = getActiveElement();
    if (!el) { setStatus('Сначала выбери слой.'); return; }
    el.visible = el.visible === false ? true : false;
    pushHistory();
    syncUI();
    render();
    setStatus(el.visible ? 'Слой показан.' : 'Слой скрыт.');
  }

  function duplicateSelection() {
    var selected = getSelectedElements();
    if (!selected.length) { setStatus('Нечего дублировать.'); return; }
    var newIds = [];
    for (var i = 0; i < selected.length; i++) {
      var src = selected[i];
      var copy = JSON.parse(JSON.stringify(src));
      copy.id = uid();
      copy.name = src.name + ' копия';
      copy.frames.forEach(function (frame) {
        frame.shapes.forEach(function (shape) {
          shape.id = uid();
          var localDx = 20;
          var localDy = 20;
          var rot = shape.rotation || 0;
          if (rot) {
            var r = rotatePointInverse({ x: 20, y: 20 }, 0, 0, rot);
            localDx = r.x;
            localDy = r.y;
          }
          shape.paths = shape.paths.map(function (p) { return translatePath(p, localDx, localDy); });
        });
      });
      state.elements.push(copy);
      newIds.push(copy.id);
    }
    normalizeAllFrames();
    state.selectedIds = newIds;
    state.activeElementId = newIds[newIds.length - 1];
    pushHistory();
    syncUI();
    render();
    setStatus('Дублировано.');
  }

  var STORAGE_KEY = 'jumper_svgeditor_project_v1';

  function getProjectData() {
    return {
      version: 1,
      elements: state.elements,
      selectedIds: state.selectedIds,
      activeElementId: state.activeElementId,
      activeFrame: state.activeFrame || 0,
      view: state.view
    };
  }

  function applyProjectData(data) {
    if (!data || !Array.isArray(data.elements)) throw new Error('Некорректный формат проекта');
    state.elements = data.elements;
    state.selectedIds = Array.isArray(data.selectedIds) ? data.selectedIds : [];
    state.activeElementId = data.activeElementId || (state.elements[0] && state.elements[0].id) || null;
    state.activeFrame = typeof data.activeFrame === 'number' ? data.activeFrame : 0;
    state.mode = 'object';
    state.selectedPoint = null;
    if (data.view && typeof data.view.zoom === 'number') {
      state.view = {
        x: Number(data.view.x) || 0,
        y: Number(data.view.y) || 0,
        w: Number(data.view.w) || 800,
        h: Number(data.view.h) || 600,
        baseW: Number(data.view.baseW) || 800,
        baseH: Number(data.view.baseH) || 600,
        zoom: Number(data.view.zoom) || 1
      };
    }
    // Нормализация старых данных.
    for (var i = 0; i < state.elements.length; i++) {
      if (state.elements[i].visible === undefined) state.elements[i].visible = true;
      if (!Array.isArray(state.elements[i].frames)) state.elements[i].frames = [makeFrame([], 200)];
    }
    normalizeAllFrames();
    applyViewBox();
  }

  function saveProject(manual) {
    try {
      var json = JSON.stringify(getProjectData());
      localStorage.setItem(STORAGE_KEY, json);
      if (manual) setStatus('Проект сохранён в браузере.');
      return true;
    } catch (e) {
      console.error(e);
      setStatus('Не удалось сохранить проект: ' + e.message);
      return false;
    }
  }

  function loadProject(manual) {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        if (manual) setStatus('Сохранённый проект не найден.');
        return false;
      }
      var data = JSON.parse(raw);
      stopFramesQuiet();
      applyProjectData(data);
      pushHistory();
      syncUI();
      render();
      if (manual) setStatus('Проект загружен из браузера.');
      return true;
    } catch (e) {
      console.error(e);
      setStatus('Не удалось загрузить проект: ' + e.message);
      return false;
    }
  }

  function autoSaveProject() {
    // Тихое автосохранение после изменений.
    saveProject(false);
  }

  function newProject() {
    if (state.elements.length && !confirm('Очистить проект? Несохранённые данные будут потеряны.')) return;
    stopFramesQuiet();
    state.elements = [];
    state.selectedIds = [];
    state.activeElementId = null;
    state.activeFrame = 0;
    state.mode = 'object';
    state.selectedPoint = null;
    pushHistory();
    syncUI();
    render();
    saveProject(false);
    setStatus('Новый проект.');
  }


  // === Экспорт / импорт ===
  function exportSvg() {
    var width = 800;
    var height = 600;
    var parts = [];
    parts.push('<?xml version="1.0" encoding="UTF-8"?>');
    parts.push('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + width + ' ' + height + '" width="' + width + '" height="' + height + '">');
    for (var i = 0; i < state.elements.length; i++) {
      var el = state.elements[i];
      var frame = getActiveFrame(el);
      if (!frame) continue;
      parts.push('  <g id="' + escapeXml(el.name) + '" data-element-id="' + escapeXml(el.id) + '">');
      for (var s = 0; s < frame.shapes.length; s++) {
        var shape = frame.shapes[s];
        var d = shapePathsToD(shape);
        var fill = shape.fillEnabled ? shape.fill : 'none';
        var stroke = shape.strokeEnabled ? shape.stroke : 'none';
        var rot = shape.rotation || 0;
        var transform = '';
        if (rot) {
          var c = shapeCenter(shape);
          transform = ' transform="rotate(' + rot + ' ' + c.x + ' ' + c.y + ')"';
        }
        parts.push('    <path d="' + escapeXml(d) + '" fill="' + escapeXml(fill) + '" stroke="' + escapeXml(stroke) + '" stroke-width="' + shape.strokeWidth + '" opacity="' + shapeOpacity(shape) + '" fill-rule="evenodd"' + transform + '/>');
      }
      parts.push('  </g>');
    }
    parts.push('</svg>');

    downloadSvg(parts.join('\n'), 'jumper-element.svg');
    setStatus('SVG экспортирован.');
  }

  // Скачивание готового SVG-текста.
  function downloadSvg(text, filename) {
    var blob = new Blob([text], { type: 'image/svg+xml;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }

  // === Экспорт в игровой формат ===
  // Игра рисует шар из SVG-квадрата 272×272 (круг шара по центру полотна),
  // а кадры — из спрайта с такими же квадратными клетками. Редактор живёт
  // на полотне 800×600, поэтому перед экспортом содержимое обрезается по
  // своим границам и вписывается в квадрат.
  var GAME_CELL = 272;
  var GAME_COLS = 5;

  function round2(v) { return Math.round(v * 100) / 100; }
  function round4(v) { return Math.round(v * 10000) / 10000; }

  // Фигуры сцены в кадре: у каждого элемента свой кадр, но если у элемента
  // кадров меньше, берётся последний. Так статичные элементы остаются
  // на месте, а анимированные меняются от кадра к кадру.
  function sceneFrameShapes(frameIndex) {
    var out = [];
    for (var i = 0; i < state.elements.length; i++) {
      var el = state.elements[i];
      if (el.visible === false) continue;
      var frame = null;
      if (frameIndex == null) {
        frame = getActiveFrame(el);
      } else {
        frame = el.frames[frameIndex] || el.frames[el.frames.length - 1] || getActiveFrame(el);
      }
      if (!frame) continue;
      for (var s = 0; s < frame.shapes.length; s++) {
        out.push(frame.shapes[s]);
      }
    }
    return out;
  }

  // Сколько кадров в сцене — по самому длинному элементу.
  function sceneFramesCount() {
    var max = 1;
    for (var i = 0; i < state.elements.length; i++) {
      var el = state.elements[i];
      if (el.visible === false) continue;
      if (el.frames.length > max) max = el.frames.length;
    }
    return max;
  }

  // Общие границы содержимого по всем кадрам: кадры не должны «гулять»
  // относительно друг друга, поэтому масштаб у всех один.
  function sceneBounds() {
    var frames = sceneFramesCount();
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (var f = 0; f < frames; f++) {
      var shapes = sceneFrameShapes(f);
      for (var i = 0; i < shapes.length; i++) {
        var b = shapeBounds(shapes[i]);
        if (!b) continue;
        if (b.x < minX) minX = b.x;
        if (b.y < minY) minY = b.y;
        if (b.x + b.w > maxX) maxX = b.x + b.w;
        if (b.y + b.h > maxY) maxY = b.y + b.h;
      }
    }
    if (minX === Infinity) return null;
    return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
  }

  // Фигуры в виде строк path (как в обычном экспорте).
  function shapesToPathLines(shapes) {
    var lines = [];
    for (var i = 0; i < shapes.length; i++) {
      var shape = shapes[i];
      var d = shapePathsToD(shape);
      var fill = shape.fillEnabled ? shape.fill : 'none';
      var stroke = shape.strokeEnabled ? shape.stroke : 'none';
      var rot = shape.rotation || 0;
      var transform = '';
      if (rot) {
        var c = shapeCenter(shape);
        transform = ' transform="rotate(' + rot + ' ' + c.x + ' ' + c.y + ')"';
      }
      lines.push('    <path d="' + escapeXml(d) + '" fill="' + escapeXml(fill) + '" stroke="' + escapeXml(stroke) + '" stroke-width="' + shape.strokeWidth + '" opacity="' + shapeOpacity(shape) + '" fill-rule="evenodd"' + transform + '/>');
    }
    return lines;
  }

  // Масштаб и сдвиг: содержимое вписывается в квадрат GAME_CELL по центру.
  function gameFit(bounds) {
    var s = Math.min(GAME_CELL / bounds.w, GAME_CELL / bounds.h);
    return {
      scale: s,
      tx: (GAME_CELL - bounds.w * s) / 2 - bounds.x * s,
      ty: (GAME_CELL - bounds.h * s) / 2 - bounds.y * s
    };
  }

  // Шар: кадр 0 сцены в квадрат 272×272 (src/models/ball.svg).
  function exportGameBall() {
    var bounds = sceneBounds();
    if (!bounds) { setStatus('Нет фигур для экспорта.'); return; }
    var fit = gameFit(bounds);
    var parts = [];
    parts.push('<?xml version="1.0" encoding="UTF-8"?>');
    parts.push('<!-- Jumper: шарик — игровой формат. Квадрат 272×272, круг шара по центру. -->');
    parts.push('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + GAME_CELL + ' ' + GAME_CELL + '" width="' + GAME_CELL + '" height="' + GAME_CELL + '">');
    parts.push('  <g transform="translate(' + round2(fit.tx) + ' ' + round2(fit.ty) + ') scale(' + round4(fit.scale) + ')">');
    parts = parts.concat(shapesToPathLines(sceneFrameShapes(0)));
    parts.push('  </g>');
    parts.push('</svg>');

    downloadSvg(parts.join('\n'), 'jumper-ball.svg');
    setStatus('Шар экспортирован (' + GAME_CELL + '×' + GAME_CELL + ').');
  }

  // Кадры: спрайт-сетка из квадратных клеток 272×272 (src/models/ball_frames.svg).
  // Кадр 0 уходит в отдельный файл шара, в спрайт попадают кадры 1..N-1.
  function exportGameSprite() {
    var frames = sceneFramesCount();
    if (frames < 2) { setStatus('Для спрайта нужно минимум два кадра.'); return; }
    var bounds = sceneBounds();
    if (!bounds) { setStatus('Нет фигур для экспорта.'); return; }
    var fit = gameFit(bounds);
    var cells = frames - 1;
    var cols = Math.min(GAME_COLS, cells);
    var rows = Math.ceil(cells / cols);
    var parts = [];
    parts.push('<?xml version="1.0" encoding="UTF-8"?>');
    parts.push('<!-- Jumper: спрайт кадров шара. Клетка ' + GAME_CELL + '×' + GAME_CELL + ', колонок: ' + cols + '. -->');
    parts.push('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + (cols * GAME_CELL) + ' ' + (rows * GAME_CELL) + '" width="' + (cols * GAME_CELL) + '" height="' + (rows * GAME_CELL) + '">');
    for (var c = 0; c < cells; c++) {
      var cx = (c % cols) * GAME_CELL;
      var cy = Math.floor(c / cols) * GAME_CELL;
      parts.push('  <g transform="translate(' + round2(cx + fit.tx) + ' ' + round2(cy + fit.ty) + ') scale(' + round4(fit.scale) + ')">');
      parts = parts.concat(shapesToPathLines(sceneFrameShapes(c + 1)));
      parts.push('  </g>');
    }
    parts.push('</svg>');

    downloadSvg(parts.join('\n'), 'jumper-ball-frames.svg');
    setStatus('Спрайт кадров экспортирован: ' + cells + ' клеток (' + cols + '×' + rows + ').');
  }

  function escapeXml(s) {
    return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function importSvgFile(file) {
    var reader = new FileReader();
    reader.onload = function () {
      try {
        importSvgText(String(reader.result));
        setStatus('SVG импортирован.');
      } catch (e) {
        console.error(e);
        setStatus('Ошибка импорта SVG: ' + e.message);
      }
    };
    reader.readAsText(file);
  }

  function importSvgText(text) {
    var parser = new DOMParser();
    var doc = parser.parseFromString(text, 'image/svg+xml');
    var svgEl = doc.querySelector('svg');
    if (!svgEl) throw new Error('SVG не найден');

    var shapes = [];

    function addShapeFromPath(d, style) {
      var path = pathFromSvgPathData(d);
      if (!path) return;
      shapes.push(makeShape([path], style));
    }

    function styleFromNode(node) {
      return {
        fill: node.getAttribute('fill') || '#5aa9ff',
        fillEnabled: node.getAttribute('fill') !== 'none',
        stroke: node.getAttribute('stroke') || '#d7e6f7',
        strokeEnabled: node.getAttribute('stroke') !== 'none' && !!node.getAttribute('stroke'),
        strokeWidth: parseFloat(node.getAttribute('stroke-width') || '2') || 2,
        opacity: node.hasAttribute('opacity') ? normalizeOpacity(node.getAttribute('opacity')) : 1
      };
    }

    var nodes = svgEl.querySelectorAll('path, rect, circle, ellipse, polygon, polyline');
    nodes.forEach(function (node) {
      var tag = node.tagName.toLowerCase();
      var st = styleFromNode(node);
      if (tag === 'path') {
        addShapeFromPath(node.getAttribute('d') || '', st);
      } else if (tag === 'rect') {
        var x = parseFloat(node.getAttribute('x') || '0');
        var y = parseFloat(node.getAttribute('y') || '0');
        var w = parseFloat(node.getAttribute('width') || '0');
        var h = parseFloat(node.getAttribute('height') || '0');
        if (w > 0 && h > 0) shapes.push(makeShape([rectPath(x, y, w, h)], st));
      } else if (tag === 'circle') {
        var cx = parseFloat(node.getAttribute('cx') || '0');
        var cy = parseFloat(node.getAttribute('cy') || '0');
        var r = parseFloat(node.getAttribute('r') || '0');
        if (r > 0) shapes.push(makeShape([circlePath(cx, cy, r)], st));
      } else if (tag === 'ellipse') {
        var ecx = parseFloat(node.getAttribute('cx') || '0');
        var ecy = parseFloat(node.getAttribute('cy') || '0');
        var rx = parseFloat(node.getAttribute('rx') || '0');
        var ry = parseFloat(node.getAttribute('ry') || '0');
        if (rx > 0 && ry > 0) {
          var p = circlePath(ecx, ecy, 1);
          p = scalePath(p, ecx, ecy, rx, ry);
          shapes.push(makeShape([p], st));
        }
      } else if (tag === 'polygon' || tag === 'polyline') {
        var pts = (node.getAttribute('points') || '').trim().split(/[\s,]+/).map(parseFloat);
        var arr = [];
        for (var i = 0; i + 1 < pts.length; i += 2) {
          arr.push(makePoint(pts[i], pts[i + 1], pts[i], pts[i + 1], pts[i], pts[i + 1], false));
        }
        if (arr.length > 1) shapes.push(makeShape([makePath(arr, tag === 'polygon')], st));
      }
    });

    if (!shapes.length) throw new Error('Не найдено поддерживаемых фигур');
    var el = makeElement('Импорт', shapes, 200);
    state.elements.push(el);
    normalizeAllFrames();
    selectOnly(el.id, true);
    pushHistory();
    syncUI();
    render();
    setStatus('Импортировано фигур: ' + shapes.length);
  }

  // === События UI ===
  // === Векторизация растрового изображения (PNG/JPG/...) ===
  function vectorizeRasterFile(file) {
    var reader = new FileReader();
    reader.onload = function () {
      var img = new Image();
      img.onload = function () {
        try {
          var result = vectorizeImageElement(img);
          if (!result || !result.paths.length) {
            setStatus('Не удалось векторизовать: контуры не найдены.');
            return;
          }
          var style = defaultStyle();
          style.fillEnabled = true;
          style.strokeEnabled = false;
          style.strokeWidth = 1;
          var shape = makeShape(result.paths, style);
          var name = (file.name || 'PNG').replace(/\.[^.]+$/, '') || 'Вектор';
          var el = makeElement(name, [shape], 200);
          state.elements.push(el);
          normalizeAllFrames();
          selectOnly(el.id, true);
          state.mode = 'object';
          pushHistory();
          syncUI();
          render();
          setStatus('Векторизовано: ' + result.paths.length + ' контур(ов).');
        } catch (e) {
          console.error(e);
          setStatus('Ошибка векторизации: ' + e.message);
        }
      };
      img.onerror = function () {
        setStatus('Не удалось загрузить изображение.');
      };
      img.src = String(reader.result);
    };
    reader.onerror = function () {
      setStatus('Не удалось прочитать файл.');
    };
    reader.readAsDataURL(file);
  }

  function vectorizeImageElement(img) {
    var srcW = img.naturalWidth || img.width;
    var srcH = img.naturalHeight || img.height;
    if (!srcW || !srcH) return null;

    // Ограничиваем размер растра для производительности.
    var maxSide = 900;
    var scale = 1;
    if (srcW > maxSide || srcH > maxSide) {
      scale = maxSide / Math.max(srcW, srcH);
    }
    var w = Math.max(2, Math.round(srcW * scale));
    var h = Math.max(2, Math.round(srcH * scale));

    var c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    var ctx = c.getContext('2d');
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    var imgData = ctx.getImageData(0, 0, w, h).data;

    var mask = buildVectorMask(imgData, w, h);
    var contours = traceContours(mask, w, h);
    if (!contours.length) return null;

    // Упрощаем контуры и переводим в пути (координаты в пикселях растра).
    var rawPaths = [];
    for (var i = 0; i < contours.length; i++) {
      var contour = contours[i];
      if (contour.length < 3) continue;
      var simplified = simplifyContour(contour, 1.5);
      if (simplified.length < 3) continue;
      var pts = simplified.map(function (pt) {
        return makePoint(pt.x, pt.y, pt.x, pt.y, pt.x, pt.y, false);
      });
      rawPaths.push(makePath(pts, true));
    }
    if (!rawPaths.length) return null;

    // Масштабируем и центрируем результат в кадре (артборде).
    var b = shapeListBounds(rawPaths);
    if (!b || b.w === 0 || b.h === 0) return null;
    var baseW = state.view.baseW || 800;
    var baseH = state.view.baseH || 600;
    var targetW = baseW * 0.7;
    var targetH = baseH * 0.7;
    var fit = Math.min(targetW / b.w, targetH / b.h);
    if (fit > 3) fit = 3;
    var cx = b.x + b.w / 2;
    var cy = b.y + b.h / 2;
    var outPaths = rawPaths.map(function (p) {
      return scalePath(p, cx, cy, fit, fit);
    });
    var bScaled = shapeListBounds(outPaths);
    var dx = (baseW / 2) - (bScaled.x + bScaled.w / 2);
    var dy = (baseH / 2) - (bScaled.y + bScaled.h / 2);
    outPaths = outPaths.map(function (p) { return translatePath(p, dx, dy); });

    return { paths: outPaths };
  }

  function buildVectorMask(imgData, w, h) {
    var total = w * h;
    var mask = new Uint8Array(total);
    var hasAlpha = false;
    var minA = 255;
    var maxA = 0;

    for (var i = 0; i < total; i++) {
      var a = imgData[i * 4 + 3];
      if (a < minA) minA = a;
      if (a > maxA) maxA = a;
      if (a < 250) hasAlpha = true;
    }

    // Прозрачный PNG: объект по альфа-каналу.
    if (hasAlpha && (maxA - minA) > 10) {
      for (var j = 0; j < total; j++) {
        mask[j] = imgData[j * 4 + 3] > 20 ? 1 : 0;
      }
      return mask;
    }

    // Непрозрачное изображение: объект по яркости (порог Отсу).
    var hist = [];
    for (var h0 = 0; h0 < 256; h0++) hist[h0] = 0;
    for (var k = 0; k < total; k++) {
      var o = k * 4;
      var lum = Math.round(imgData[o] * 0.299 + imgData[o + 1] * 0.587 + imgData[o + 2] * 0.114);
      if (lum < 0) lum = 0;
      if (lum > 255) lum = 255;
      hist[lum]++;
    }
    var sum = 0;
    for (var t = 0; t < 256; t++) sum += t * hist[t];
    var sumB = 0;
    var wB = 0;
    var varMax = -1;
    var threshold = 128;
    for (var t2 = 0; t2 < 256; t2++) {
      wB += hist[t2];
      if (wB === 0) continue;
      var wF = total - wB;
      if (wF === 0) break;
      sumB += t2 * hist[t2];
      var mB = sumB / wB;
      var mF = (sum - sumB) / wF;
      var between = wB * wF * (mB - mF) * (mB - mF);
      if (between > varMax) {
        varMax = between;
        threshold = t2;
      }
    }

    var darkCount = 0;
    for (var d = 0; d <= threshold; d++) darkCount += hist[d];
    var lightCount = total - darkCount;
    var objectIsDark = darkCount <= lightCount;

    for (var m = 0; m < total; m++) {
      var o2 = m * 4;
      var lum2 = imgData[o2] * 0.299 + imgData[o2 + 1] * 0.587 + imgData[o2 + 2] * 0.114;
      var isObj = objectIsDark ? (lum2 <= threshold) : (lum2 > threshold);
      mask[m] = isObj ? 1 : 0;
    }
    return mask;
  }

  function bindUI() {
    document.querySelectorAll('.tool-btn[data-tool]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        setTool(btn.getAttribute('data-tool'));
      });
    });

    document.getElementById('btnUnion').addEventListener('click', function () { applyBoolean('union'); });
    document.getElementById('btnSubtract').addEventListener('click', function () { applyBoolean('subtract'); });
    document.getElementById('btnIntersect').addEventListener('click', function () { applyBoolean('intersect'); });

    document.getElementById('btnEditPoints').addEventListener('click', enterPointsMode);
    document.getElementById('btnAddPoint').addEventListener('click', addPointToSelection);
    document.getElementById('btnDeletePoint').addEventListener('click', function () {
      if (!deleteSelectedPoint()) setStatus('Выбери точку в режиме правки точек (двойной клик по фигуре).');
    });

    document.getElementById('btnDelete').addEventListener('click', deleteSelection);
    document.getElementById('btnDuplicate').addEventListener('click', duplicateSelection);

    document.getElementById('btnZoomIn').addEventListener('click', function () { zoomIn(); });
    document.getElementById('btnZoomOut').addEventListener('click', function () { zoomOut(); });
    document.getElementById('btnZoomFit').addEventListener('click', zoomFit);

    document.getElementById('btnLayerUp').addEventListener('click', function () { moveLayer(1); });
    document.getElementById('btnLayerDown').addEventListener('click', function () { moveLayer(-1); });
    document.getElementById('btnLayerToggle').addEventListener('click', toggleLayerVisibility);

    document.getElementById('btnAddFrameCopy').addEventListener('click', addFrameCopy);
    document.getElementById('btnAddFrameEmpty').addEventListener('click', addFrameEmpty);
    document.getElementById('btnDeleteFrame').addEventListener('click', deleteFrame);
    document.getElementById('btnCopyPrevFrame').addEventListener('click', copyPrevFrameForElement);
    document.getElementById('frameDuration').addEventListener('change', function (e) { setFrameDuration(e.target.value); });

    document.getElementById('btnPlay').addEventListener('click', playFrames);
    document.getElementById('btnStop').addEventListener('click', stopFrames);

    document.getElementById('btnNewProject').addEventListener('click', newProject);
    document.getElementById('btnSaveProject').addEventListener('click', function () { saveProject(true); });
    document.getElementById('btnLoadProject').addEventListener('click', function () { loadProject(true); });
    document.getElementById('btnExportSvg').addEventListener('click', exportSvg);
    document.getElementById('btnExportBall').addEventListener('click', exportGameBall);
    document.getElementById('btnExportFrames').addEventListener('click', exportGameSprite);
    document.getElementById('importSvgInput').addEventListener('change', function (e) {
      var file = e.target.files && e.target.files[0];
      if (file) importSvgFile(file);
      e.target.value = '';
    });

    document.getElementById('vectorizePngInput').addEventListener('change', function (e) {
      var file = e.target.files && e.target.files[0];
      if (file) vectorizeRasterFile(file);
      e.target.value = '';
    });

    document.getElementById('btnUndo').addEventListener('click', undo);
    document.getElementById('btnRedo').addEventListener('click', redo);

    document.getElementById('propName').addEventListener('input', function (e) {
      var el = getPrimarySelected();
      if (!el) return;
      el.name = e.target.value;
      syncElementsList();
    });
    document.getElementById('propName').addEventListener('change', function () { pushHistory(); });

    document.getElementById('propRotation').addEventListener('change', function (e) {
      var val = parseFloat(e.target.value) || 0;
      applyRotationToSelection(val);
    });

    document.getElementById('propWidth').addEventListener('change', function () {
      applySizeToSelection();
    });
    document.getElementById('propHeight').addEventListener('change', function () {
      applySizeToSelection();
    });

    // Цвет заливки: color picker + hex
    document.getElementById('fillColor').addEventListener('input', function (e) {
      document.getElementById('fillColorHex').value = e.target.value;
      applyStyleFromControls();
    });
    document.getElementById('fillColorHex').addEventListener('change', function (e) {
      var hex = normalizeHex(e.target.value);
      if (!hex) { setStatus('Неверный цвет заливки. Пример: #ff8800'); return; }
      e.target.value = hex;
      document.getElementById('fillColor').value = hexForPicker(hex);
      applyStyleFromControls();
    });

    // Цвет обводки: color picker + hex
    document.getElementById('strokeColor').addEventListener('input', function (e) {
      document.getElementById('strokeColorHex').value = e.target.value;
      applyStyleFromControls();
    });
    document.getElementById('strokeColorHex').addEventListener('change', function (e) {
      var hex = normalizeHex(e.target.value);
      if (!hex) { setStatus('Неверный цвет обводки. Пример: #00ff88'); return; }
      e.target.value = hex;
      document.getElementById('strokeColor').value = hexForPicker(hex);
      applyStyleFromControls();
    });

    ['fillEnabled', 'strokeEnabled', 'strokeWidth', 'shapeOpacity'].forEach(function (id) {
      document.getElementById(id).addEventListener('change', applyStyleFromControls);
    });

    document.getElementById('snapGrid').addEventListener('change', function () {
      setStatus(this.checked ? 'Привязка к сетке включена' : 'Привязка к сетке выключена');
    });
    document.getElementById('gridSize').addEventListener('change', function () {
      var size = clamp(parseInt(this.value, 10) || 20, 2, 200);
      this.value = size;
      var pattern = document.getElementById('gridPattern');
      pattern.setAttribute('width', size);
      pattern.setAttribute('height', size);
      var p = pattern.querySelector('path');
      p.setAttribute('d', 'M ' + size + ' 0 L 0 0 0 ' + size);
    });

    svg.addEventListener('wheel', function (e) {
      e.preventDefault();
      var pt = svgPoint(e.clientX, e.clientY);
      if (e.deltaY < 0) zoomIn(pt); else zoomOut(pt);
    }, { passive: false });

    window.addEventListener('keydown', onKeyDown);
  }

  function applyRotationToSelection(angleDeg) {
    var selected = getSelectedElements();
    if (!selected.length) return;
    selected.forEach(function (el) {
      var frame = getActiveFrame(el);
      if (!frame) return;
      frame.shapes.forEach(function (shape) {
        shape.rotation = angleDeg;
      });
    });
    pushHistory();
    syncUI();
    render();
    setStatus('Поворот: ' + angleDeg + '°');
  }

  function applySizeToSelection() {
    var selected = getSelectedElements();
    if (!selected.length) return;
    var newW = parseFloat(document.getElementById('propWidth').value);
    var newH = parseFloat(document.getElementById('propHeight').value);
    if (!isFinite(newW) || !isFinite(newH) || newW <= 0 || newH <= 0) {
      setStatus('Ширина и высота должны быть больше 0.');
      return;
    }
    selected.forEach(function (el) {
      var frame = getActiveFrame(el);
      if (!frame) return;
      frame.shapes.forEach(function (shape) {
        var b = shapeListBounds(shape.paths);
        if (!b || b.w === 0 || b.h === 0) return;
        var sx = newW / b.w;
        var sy = newH / b.h;
        var cx = b.x + b.w / 2;
        var cy = b.y + b.h / 2;
        shape.paths = shape.paths.map(function (p) { return scalePath(p, cx, cy, sx, sy); });
      });
    });
    pushHistory();
    syncUI();
    render();
    setStatus('Размер: ' + Math.round(newW) + ' × ' + Math.round(newH));
  }

  function applyStyleFromControls() {
    var selected = getSelectedElements();
    if (!selected.length) return;
    var fill = normalizeHex(document.getElementById('fillColorHex').value) || document.getElementById('fillColor').value;
    var fillEnabled = document.getElementById('fillEnabled').checked;
    var stroke = normalizeHex(document.getElementById('strokeColorHex').value) || document.getElementById('strokeColor').value;
    var strokeEnabled = document.getElementById('strokeEnabled').checked;
    var strokeWidth = parseFloat(document.getElementById('strokeWidth').value || '2');
    var opacity = opacityFromControls();
    selected.forEach(function (el) {
      var frame = getActiveFrame(el);
      if (!frame) return;
      frame.shapes.forEach(function (shape) {
        shape.fill = fill;
        shape.fillEnabled = fillEnabled;
        shape.stroke = stroke;
        shape.strokeEnabled = strokeEnabled;
        shape.strokeWidth = strokeWidth;
        shape.opacity = opacity;
      });
    });
    pushHistory();
    syncUI();
    render();
  }

  function onKeyDown(e) {
    var tag = (e.target && e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return;

    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      deleteSelection();
      return;
    }
    if (e.ctrlKey && (e.key === 'z' || e.key === 'Z')) {
      e.preventDefault();
      undo();
      return;
    }
    if (e.ctrlKey && (e.key === 'y' || (e.shiftKey && (e.key === 'Z' || e.key === 'z')))) {
      e.preventDefault();
      redo();
      return;
    }
    if (e.ctrlKey && (e.key === 'd' || e.key === 'D')) {
      e.preventDefault();
      duplicateSelection();
      return;
    }
    if (e.key === 'v' || e.key === 'V') { setTool('select'); return; }
    if (e.key === 'r' || e.key === 'R') { setTool('rect'); return; }
    if (e.key === 'c' || e.key === 'C') { setTool('circle'); return; }
    if (e.key === 'z' || e.key === 'Z') { if (!e.ctrlKey) { setTool('zoom'); return; } }
    if (e.key === 'Escape') {
      state.mode = 'object';
      state.selectedPoint = null;
      setStatus('Режим выбора');
      render();
      return;
    }
    if (e.key === 'Enter') {
      if (state.mode === 'points') { state.mode = 'object'; state.selectedPoint = null; render(); setStatus('Режим выбора'); }
      else if (getPrimarySelected()) { enterPointsMode(); }
      return;
    }
    if (e.key === 'p' || e.key === 'P') { enterPointsMode(); return; }
    if (e.key === '+' || e.key === '=') { if (state.mode === 'points') { e.preventDefault(); addPointToSelection(); } return; }
  }

  // === Старт ===
  function init() {
    bindUI();
    applyViewBox();
    var restored = loadProject(false);
    if (!restored) {
      // Начальный пример, чтобы было видно возможности.
      var demo = makeElement('Пример', [
        makeShape([rectPath(140, 160, 180, 140)], { fill: '#5aa9ff', fillEnabled: true, stroke: '#d7e6f7', strokeEnabled: true, strokeWidth: 2 })
      ], 250);
      state.elements.push(demo);
      normalizeAllFrames();
      state.activeElementId = demo.id;
      state.selectedIds = [demo.id];
      pushHistory();
      syncUI();
      render();
      setStatus('Готово. Рисуй прямоугольник/круг. Двойной клик — правка точек. Тяни по пустому месту — выделение рамкой. Колесо — зум.');
    } else {
      setStatus('Проект восстановлен из сохранения браузера.');
    }
  }

  init();

})();
