/* =============================================================
   lab-render.js —— 「可视化实验室」的画布渲染器
   ------------------------------------------------------------
   三个学科（数学、物理、化学）共用这一套画图代码。

   一个「场景」(scene) 说清楚要画什么：
   {
     view:    {xMin, xMax, yMin, yMax, square?}   画哪一块
     curves:  [{points, color, dashed, label}]      函数曲线（采样点；null 表示断开）
     shapes:  [{type, points|center, radius, ...}]  图形：线段 / 多边形 / 圆 / 弧
     vectors: [{from, to, color, label}]            带箭头的矢量（力、光线、电场线）
     markers: [{x, y, color, r}]                   关键点
     labels:  [{x, y, label, dx, dy, align, color}] 点旁的名字
     bands:   [{from, to, side}]                   浅色区间
     guides:  [{kind, at, label}]                  辅助线
     facts:   [{label, value}]                     结论（双语）
   }

   动画类知识点靠 scene.animate：给出随时间 t 变化的部分，
   由 lab.js 每帧重画。
   ============================================================= */
(function (root) {
  'use strict';

  /* ---------- 绘图小工具 ---------- */
  function hexToRgba(hex, alpha) {
    var h = String(hex || '').trim();
    if (h.charAt(0) !== '#') return h;
    if (h.length === 4) h = '#' + h[1] + h[1] + h[2] + h[2] + h[3] + h[3];
    if (h.length !== 7) return h;
    var r = parseInt(h.slice(1, 3), 16);
    var g = parseInt(h.slice(3, 5), 16);
    var b = parseInt(h.slice(5, 7), 16);
    return 'rgba(' + r + ',' + g + ',' + b + ',' + alpha + ')';
  }

  /* 箭头：在终点画一个小三角头 */
  function arrowHead(ctx, x1, y1, x2, y2, size) {
    var angle = Math.atan2(y2 - y1, x2 - x1);
    var len = size || 9;
    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - len * Math.cos(angle - Math.PI / 7), y2 - len * Math.sin(angle - Math.PI / 7));
    ctx.lineTo(x2 - len * Math.cos(angle + Math.PI / 7), y2 - len * Math.sin(angle + Math.PI / 7));
    ctx.closePath();
    ctx.fill();
  }

  /* 波浪线：画在一条水平带上（声波、水波、电场线） */
  function wavePath(ctx, sx, sy, x0, x1, amplitude, wavelength, phase) {
    var step = 2;
    ctx.beginPath();
    for (var px = x0; px <= x1; px += step) {
      var u = (px - x0) / wavelength * Math.PI * 2;
      var y = sy(amplitude * Math.sin(u + (phase || 0)));
      if (px === x0) ctx.moveTo(px, y); else ctx.lineTo(px, y);
    }
  }

  /* ---------- 主渲染 ---------- */
  function draw(canvas, scene, opts) {
    opts = opts || {};
    var view = scene.view || { xMin: -8, xMax: 8, yMin: -8, yMax: 8 };
    var width = canvas.clientWidth || 720;
    var height = opts.height || Math.max(300, Math.min(560, Math.round(width * 0.62)));
    var ratio = (root.devicePixelRatio || 1);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    canvas.style.height = height + 'px';
    var ctx = canvas.getContext('2d');
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);

    var pad = { left: 44, right: 18, top: 18, bottom: 30 };
    var plotW = width - pad.left - pad.right;
    var plotH = height - pad.top - pad.bottom;
    var C = opts.colors;

    /* 几何图形要「一个单位一样长」，不然圆会被拉成椭圆 */
    if (view.square) {
      var unitX = plotW / (view.xMax - view.xMin);
      var unitY = plotH / (view.yMax - view.yMin);
      if (unitX > unitY) {
        var spanY = plotH / unitX;
        var midY = (view.yMin + view.yMax) / 2;
        view = { xMin: view.xMin, xMax: view.xMax, yMin: midY - spanY / 2, yMax: midY + spanY / 2 };
      } else if (unitY > unitX) {
        var spanX = plotW / unitY;
        var midX = (view.xMin + view.xMax) / 2;
        view = { xMin: midX - spanX / 2, xMax: midX + spanX / 2, yMin: view.yMin, yMax: view.yMax };
      }
    }

    function sx(x) { return pad.left + (x - view.xMin) / (view.xMax - view.xMin) * plotW; }
    function sy(y) { return pad.top + (view.yMax - y) / (view.yMax - view.yMin) * plotH; }
    function unit() { return Math.min(plotW / (view.xMax - view.xMin), plotH / (view.yMax - view.yMin)); }

    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = C.surface;
    ctx.fillRect(0, 0, width, height);

    /* 网格 */
    ctx.strokeStyle = C.line;
    ctx.lineWidth = 1;
    ctx.globalAlpha = 0.55;
    ctx.beginPath();
    var gx, gy;
    for (gx = Math.ceil(view.xMin); gx <= view.xMax; gx++) {
      if (gx === 0) continue;
      ctx.moveTo(Math.round(sx(gx)) + 0.5, pad.top);
      ctx.lineTo(Math.round(sx(gx)) + 0.5, pad.top + plotH);
    }
    for (gy = Math.ceil(view.yMin); gy <= view.yMax; gy++) {
      if (gy === 0) continue;
      ctx.moveTo(pad.left, Math.round(sy(gy)) + 0.5);
      ctx.lineTo(pad.left + plotW, Math.round(sy(gy)) + 0.5);
    }
    ctx.stroke();
    ctx.globalAlpha = 1;

    /* 坐标轴 */
    ctx.strokeStyle = C.muted;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(pad.left, Math.round(sy(0)) + 0.5);
    ctx.lineTo(pad.left + plotW, Math.round(sy(0)) + 0.5);
    ctx.moveTo(Math.round(sx(0)) + 0.5, pad.top);
    ctx.lineTo(Math.round(sx(0)) + 0.5, pad.top + plotH);
    ctx.stroke();

    /* 刻度数字：步长太密就跳着标，不然一排全是数字 */
    ctx.fillStyle = C.muted;
    ctx.font = '11px -apple-system, "PingFang SC", sans-serif';
    var xSpan = view.xMax - view.xMin;
    var ySpan = view.yMax - view.yMin;
    var xStep = xSpan > 30 ? 5 : (xSpan > 14 ? 2 : 1);
    var yStep = ySpan > 30 ? 5 : (ySpan > 14 ? 2 : 1);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    var tx, ty;
    for (tx = Math.ceil(view.xMin / xStep) * xStep; tx <= view.xMax; tx += xStep) {
      if (Math.abs(tx) < 1e-9) continue;
      if (tx < view.xMin || tx > view.xMax) continue;
      ctx.fillText(String(tx), sx(tx), pad.top + plotH + 7);
    }
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (ty = Math.ceil(view.yMin / yStep) * yStep; ty <= view.yMax; ty += yStep) {
      if (Math.abs(ty) < 1e-9) continue;
      if (ty < view.yMin || ty > view.yMax) continue;
      ctx.fillText(String(ty), pad.left - 7, sy(ty));
    }
    ctx.fillText('0', pad.left - 7, sy(0));

    /* 轴的名字（物理和化学常用：x / t / v …） */
    if (scene.axisLabels) {
      ctx.fillStyle = C.muted;
      ctx.font = '12px -apple-system, "PingFang SC", sans-serif';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'bottom';
      if (scene.axisLabels.x) ctx.fillText(scene.axisLabels.x, pad.left + plotW, pad.top + plotH + 26);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      if (scene.axisLabels.y) ctx.fillText(scene.axisLabels.y, 6, 4);
    }

    /* 辅助线 */
    (scene.guides || []).forEach(function (guide) {
      ctx.save();
      ctx.strokeStyle = C.muted;
      ctx.globalAlpha = 0.65;
      ctx.lineWidth = 1.2;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      if (guide.kind === 'vline') {
        ctx.moveTo(Math.round(sx(guide.at)) + 0.5, pad.top);
        ctx.lineTo(Math.round(sx(guide.at)) + 0.5, pad.top + plotH);
      } else {
        ctx.moveTo(pad.left, Math.round(sy(guide.at)) + 0.5);
        ctx.lineTo(pad.left + plotW, Math.round(sy(guide.at)) + 0.5);
      }
      ctx.stroke();
      ctx.restore();
    });

    /* 浅色区间 */
    (scene.bands || []).forEach(function (band) {
      var x0 = Math.max(view.xMin, band.from);
      var x1 = Math.min(view.xMax, band.to);
      if (x1 <= x0) return;
      var top = band.side === 'above' ? pad.top : sy(0);
      var bottom = band.side === 'above' ? sy(0) : pad.top + plotH;
      ctx.save();
      ctx.fillStyle = C.band;
      ctx.globalAlpha = 0.07;
      ctx.fillRect(sx(x0), top, sx(x1) - sx(x0), bottom - top);
      ctx.restore();
    });

    /* 图形：线段 / 多边形 / 圆 / 弧 */
    (scene.shapes || []).forEach(function (shape) {
      var stroke = C.curves[{ c1: 0, c2: 1, c3: 2, c4: 3 }[shape.color] || 0];
      ctx.save();
      ctx.strokeStyle = stroke;
      ctx.fillStyle = stroke;
      ctx.lineWidth = shape.width || 2.2;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      if (shape.dashed) ctx.setLineDash([6, 4]);
      ctx.beginPath();
      if (shape.type === 'circle' || shape.type === 'arc') {
        ctx.arc(sx(shape.center[0]), sy(shape.center[1]), shape.radius * unit(),
                shape.a0 === undefined ? 0 : shape.a0,
                shape.a1 === undefined ? Math.PI * 2 : shape.a1,
                shape.counterclockwise ? true : false);
        if (shape.type === 'arc') { ctx.stroke(); ctx.restore(); return; }
        if (shape.fill) { ctx.globalAlpha = 0.08; ctx.fill(); ctx.globalAlpha = 1; }
        ctx.stroke();
      } else {
        var pts = shape.points || [];
        pts.forEach(function (point, index) {
          var px = sx(point[0]);
          var py = sy(point[1]);
          if (index === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        });
        if (shape.closed) ctx.closePath();
        if (shape.fill) { ctx.globalAlpha = 0.10; ctx.fill(); ctx.globalAlpha = 1; }
        ctx.stroke();
      }
      ctx.restore();
    });

    /* 矢量：带箭头的线段（力、光线、电场线、电流方向） */
    (scene.vectors || []).forEach(function (vec) {
      var stroke = C.curves[{ c1: 0, c2: 1, c3: 2, c4: 3 }[vec.color] || 0];
      var x1 = sx(vec.from[0]), y1 = sy(vec.from[1]);
      var x2 = sx(vec.to[0]), y2 = sy(vec.to[1]);
      ctx.save();
      ctx.strokeStyle = stroke;
      ctx.fillStyle = stroke;
      ctx.lineWidth = vec.width || 2.4;
      ctx.lineCap = 'round';
      if (vec.dashed) ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      if (vec.head !== false) arrowHead(ctx, x1, y1, x2, y2, vec.headSize || 9);
      ctx.restore();
    });

    /* 曲线 */
    (scene.curves || []).forEach(function (curve) {
      var stroke = C.curves[{ c1: 0, c2: 1, c3: 2, c4: 3 }[curve.color] || 0];
      ctx.save();
      ctx.strokeStyle = stroke;
      ctx.lineWidth = curve.width || 2.6;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      if (curve.dashed) ctx.setLineDash([7, 5]);
      ctx.beginPath();
      var pen = false;
      (curve.points || []).forEach(function (point) {
        if (!point) { pen = false; return; }
        var px = sx(point[0]);
        var py = sy(point[1]);
        if (!pen) { ctx.moveTo(px, py); pen = true; } else { ctx.lineTo(px, py); }
      });
      ctx.stroke();
      ctx.restore();
    });

    /* 波纹带（声波、水面波） */
    if (scene.waves) {
      (scene.waves || []).forEach(function (wave) {
        var stroke = C.curves[{ c1: 0, c2: 1, c3: 2, c4: 3 }[wave.color] || 0];
        ctx.save();
        ctx.strokeStyle = stroke;
        ctx.lineWidth = wave.width || 2.2;
        ctx.setLineDash(wave.dashed ? [6, 4] : []);
        wavePath(ctx, sx, sy, sx(wave.x0), sx(wave.x1), wave.amplitude, wave.wavelength, wave.phase);
        ctx.stroke();
        ctx.restore();
      });
    }

    /* 关键点 */
    (scene.markers || []).forEach(function (marker) {
      var px = sx(marker.x);
      var py = sy(marker.y);
      ctx.save();
      ctx.fillStyle = marker.color ? C.curves[{ c1: 0, c2: 1, c3: 2, c4: 3 }[marker.color] || 0] : C.accent;
      ctx.strokeStyle = C.surface;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(px, py, marker.r || 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    });

    /* 点旁的名字 */
    (scene.labels || []).forEach(function (label) {
      var px = sx(label.x);
      var py = sy(label.y);
      ctx.save();
      ctx.font = (label.bold ? '600 ' : '') + '13px -apple-system, "PingFang SC", sans-serif';
      ctx.textAlign = label.align || 'left';
      ctx.textBaseline = label.baseline || 'bottom';
      var dx = label.dx === undefined ? 6 : label.dx;
      var dy = label.dy === undefined ? 4 : label.dy;
      var text = opts.pick ? opts.pick(label.label) : String(label.label);
      var tw = ctx.measureText(text).width;
      var tx = px + dx;
      if (ctx.textAlign === 'center') tx = px + dx - tw / 2;
      if (ctx.textAlign === 'right') tx = px + dx - tw;
      ctx.fillStyle = C.surface;
      ctx.globalAlpha = 0.85;
      ctx.fillRect(tx - 2, py + dy - 12, tw + 4, 14);
      ctx.globalAlpha = 1;
      ctx.fillStyle = label.color ? C.curves[{ c1: 0, c2: 1, c3: 2, c4: 3 }[label.color] || 0] : C.ink;
      ctx.fillText(text, tx, py + dy);
      ctx.restore();
    });

    /* 图例 */
    var seen = {};
    var legend = (scene.curves || []).filter(function (c) {
      if (!c.label) return false;
      var key = (opts.pick ? opts.pick(c.label) : String(c.label)) + '|' + c.color;
      if (seen[key]) return false;
      seen[key] = true;
      return true;
    }).slice(0, 3);
    if (legend.length) {
      ctx.font = '11px -apple-system, "PingFang SC", sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      var lx = pad.left + 6;
      legend.forEach(function (curve) {
        var stroke = C.curves[{ c1: 0, c2: 1, c3: 2, c4: 3 }[curve.color] || 0];
        ctx.save();
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 2.4;
        if (curve.dashed) ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.moveTo(lx, pad.top + 10);
        ctx.lineTo(lx + 20, pad.top + 10);
        ctx.stroke();
        ctx.restore();
        ctx.fillStyle = C.ink;
        var text = opts.pick ? opts.pick(curve.label) : String(curve.label);
        ctx.fillText(text, lx + 26, pad.top + 15);
        lx += 30 + ctx.measureText(text).width;
      });
    }
  }

  root.LabRender = {
    draw: draw,
    hexToRgba: hexToRgba,
    arrowHead: arrowHead
  };
})(typeof window !== 'undefined' ? window : globalThis);
