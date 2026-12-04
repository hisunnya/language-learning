/* 物理探秘「图形演示」的运算层：纯计算，不碰 DOM，可以在 node 里直接测。
 *
 * 一个「函数族」（family）说清楚四件事：
 *   1. 有哪些滑块：params；
 *   2. 参数和动画时间 t 怎么变成场景：build(v, t)；
 *   3. 场景里画什么：curves / shapes / vectors / markers / labels / waves；
 *   4. 结论是什么：facts。
 *
 * 场景的格式由 /shared/lab-render.js 规定，物理和化学共用：
 *   curves  函数曲线（采样点，null 表示断开）
 *   shapes  线段 / 多边形 / 圆 / 弧
 *   vectors 带箭头的矢量（力、光线、电场线、电流）
 *   waves   波纹带（声波、水面波）
 *   markers 关键点，labels 点旁的名字
 */
(function (root) {
  'use strict';

  function f(zh, en) { return { zh: zh, en: en }; }

  /* 最多两位小数 */
  function fmt(n) {
    if (n === null || n === undefined || !isFinite(n)) return '—';
    var r = Math.round(n * 100) / 100;
    return String(r === 0 ? 0 : r);
  }

  function sample(fn, xMin, xMax, n) {
    var out = [];
    var step = (xMax - xMin) / n;
    for (var i = 0; i <= n; i++) {
      var x = xMin + step * i;
      var y = fn(x);
      out.push((y === null || !isFinite(y)) ? null : [x, y]);
    }
    return out;
  }

  var G = 10;                 /* 初高中取 g = 10 m/s² */
  var C_LIGHT = 3e8;          /* 光速 m/s */
  var C_SOUND = 340;          /* 空气中声速 m/s */

  var FAMILIES = {};

  /* ================================================================
   * 初中
   * ================================================================ */

  /* ---------- 匀速直线运动：s-t 与 v-t 图 ---------- */
  FAMILIES.uniformMotion = {
    params: [
      { key: 'v', min: 0, max: 20, step: 0.1, value: 5, label: f('速度 v (m/s)', 'speed v (m/s)') },
      { key: 't', min: 0, max: 20, step: 0.1, value: 10, label: f('时间 t (s)', 'time t (s)') }
    ],
    view: { xMin: 0, xMax: 20, yMin: 0, yMax: 20 },
    build: function (v) {
      var vt = v.t, v0 = v.v;
      var st = v0 * vt;
      var facts = [
        { label: f('路程', 'Distance'), value: f('s = vt = ' + fmt(v0) + '×' + fmt(vt) + ' = ' + fmt(st) + ' m', 's = vt = ' + fmt(v0) + '×' + fmt(vt) + ' = ' + fmt(st) + ' m') },
        { label: f('平均速度', 'Average speed'), value: f(fmt(v0) + ' m/s（匀速运动，速度不变）', fmt(v0) + ' m/s (uniform motion keeps the speed constant)') },
        { label: f('s-t 图象', 'The s-t graph'), value: f('是一条过原点的直线，斜率就是速度', 'a straight line through the origin; its slope is the speed') },
        { label: f('v-t 图象', 'The v-t graph'), value: f('是一条水平线，高度就是速度', 'a horizontal line; its height is the speed') }
      ];
      return {
        view: { xMin: 0, xMax: 20, yMin: 0, yMax: 20 },
        curves: [
          { points: sample(function (t) { return v0 * t; }, 0, 20, 240), color: 'c1', label: f('s-t 图象', 's-t graph') },
          { points: sample(function (t) { return v0; }, 0, 20, 60), color: 'c2', label: f('v-t 图象', 'v-t graph') }
        ],
        markers: [{ x: vt, y: st }],
        labels: [{ x: vt, y: st, label: f('(' + fmt(vt) + ', ' + fmt(st) + ')', '(' + fmt(vt) + ', ' + fmt(st) + ')'), align: 'left', dx: 8, dy: -6 }],
        axisLabels: { x: 't (s)', y: 's (m) / v (m/s)' },
        facts: facts
      };
    }
  };

  /* ---------- 力的作用效果：力的大小和方向 ---------- */
  FAMILIES.forceEffect = {
    params: [
      { key: 'F', min: 0, max: 20, step: 0.1, value: 8, label: f('推力 F (N)', 'push F (N)') },
      { key: 'theta', min: 0, max: 90, step: 1, value: 30, unit: 'deg', label: f('与水平夹角 θ (°)', 'angle θ to the horizontal (°)') }
    ],
    view: { xMin: -2, xMax: 22, yMin: -2, yMax: 22, square: true },
    build: function (v) {
      var F = v.F, th = v.theta * Math.PI / 180;
      var fx = F * Math.cos(th), fy = F * Math.sin(th);
      var facts = [
        { label: f('水平分力', 'Horizontal component'), value: f('F cos θ = ' + fmt(fx) + ' N', 'F cos θ = ' + fmt(fx) + ' N') },
        { label: f('竖直分力', 'Vertical component'), value: f('F sin θ = ' + fmt(fy) + ' N', 'F sin θ = ' + fmt(fy) + ' N') },
        { label: f('合力', 'Resultant'), value: f(fmt(F) + ' N（分解只是换个角度看同一个力）', fmt(F) + ' N (decomposing just changes how you look at it)') },
        { label: f('作用效果', 'Effect'), value: f('水平方向看 ' + fmt(fx) + ' N，竖直方向看 ' + fmt(fy) + ' N', fx + ' N horizontally and ' + fy + ' N vertically') }
      ];
      return {
        view: { xMin: -2, xMax: 22, yMin: -2, yMax: 22, square: true },
        shapes: [{ type: 'poly', points: [[0, 0], [8, 0], [8, 4]], closed: true, fill: true, color: 'c3' }],
        vectors: [
          { from: [0, 0], to: [fx, fy], color: 'c1', width: 3 },
          { from: [0, 0], to: [fx, 0], color: 'c2' },
          { from: [fx, 0], to: [fx, fy], color: 'c4' }
        ],
        labels: [
          { x: fx, y: fy, label: f('F', 'F'), color: 'c1', dx: 8, dy: -6 },
          { x: fx, y: 0, label: f('F cosθ', 'F cosθ'), color: 'c2', dx: 6, dy: 12 },
          { x: fx, y: fy / 2, label: f('F sinθ', 'F sinθ'), color: 'c4', dx: 8, dy: 0 }
        ],
        axisLabels: { x: 'x', y: 'y' },
        facts: facts
      };
    }
  };

  /* ---------- 滑动摩擦力与压力 ---------- */
  FAMILIES.friction = {
    params: [
      { key: 'm', min: 0.5, max: 20, step: 0.1, value: 5, label: f('质量 m (kg)', 'mass m (kg)') },
      { key: 'mu', min: 0, max: 1, step: 0.05, value: 0.3, label: f('动摩擦因数 μ', 'friction coefficient μ') }
    ],
    view: { xMin: -2, xMax: 22, yMin: -2, yMax: 24, square: true },
    build: function (v) {
      var m = v.m, mu = v.mu;
      var N = m * G;
      var fFric = mu * N;
      var facts = [
        { label: f('压力（支持力）', 'Normal force'), value: f('N = mg = ' + fmt(m) + '×' + G + ' = ' + fmt(N) + ' N', 'N = mg = ' + fmt(m) + '×' + G + ' = ' + fmt(N) + ' N') },
        { label: f('滑动摩擦力', 'Friction'), value: f('f = μN = ' + fmt(fFric) + ' N', 'f = μN = ' + fmt(fFric) + ' N') },
        { label: f('摩擦力的大小', 'Size of friction'), value: f('与压力成正比，与接触面积无关', 'proportional to the pressure, independent of the contact area') },
        { label: f('滑动摩擦力方向', 'Direction'), value: f('总是与相对运动方向相反', 'always opposite to the relative motion') }
      ];
      return {
        view: { xMin: -2, xMax: 22, yMin: -2, yMax: 24, square: true },
        shapes: [{ type: 'poly', points: [[0, 0], [8, 0], [8, 5]], closed: true, fill: true, color: 'c3' }],
        vectors: [
          { from: [4, 5], to: [4, 5 + N / 4], color: 'c2' },
          { from: [4, 0], to: [4, -fFric / 4], color: 'c1' }
        ],
        labels: [
          { x: 4, y: 5 + N / 4, label: f('N = ' + fmt(N) + ' N', 'N = ' + fmt(N) + ' N'), color: 'c2', align: 'center', dx: 0, dy: -6 },
          { x: 4, y: -fFric / 4, label: f('f = ' + fmt(fFric) + ' N', 'f = ' + fmt(fFric) + ' N'), color: 'c1', align: 'center', dx: 0, dy: 14 }
        ],
        facts: facts
      };
    }
  };

  /* ---------- 压强：固体、液体 ---------- */
  FAMILIES.pressure = {
    params: [
      { key: 'F', min: 1, max: 200, step: 0.5, value: 50, label: f('压力 F (N)', 'force F (N)') },
      { key: 'S', min: 0.01, max: 1, step: 0.01, value: 0.25, label: f('受力面积 S (m²)', 'area S (m²)') }
    ],
    view: { xMin: -1, xMax: 12, yMin: -1, yMax: 12, square: true },
    build: function (v) {
      var F = v.F, S = v.S;
      var p = F / S;
      var facts = [
        { label: f('压强', 'Pressure'), value: f('p = F/S = ' + fmt(F) + '/' + fmt(S) + ' = ' + fmt(p) + ' Pa', 'p = F/S = ' + fmt(F) + '/' + fmt(S) + ' = ' + fmt(p) + ' Pa') },
        { label: f('面积越小', 'Smaller area'), value: f('压强越大（刀刃、针尖的道理）', 'the pressure gets larger (that is why knives and needles are sharp)') },
        { label: f('单位换算', 'Unit conversion'), value: f('1 Pa = 1 N/m²', '1 Pa = 1 N/m²') },
        { label: f('液体压强', 'Pressure in a liquid'), value: f('p = ρgh，只跟密度和深度有关，跟容器形状无关', 'p = ρgh: only the density and the depth matter, not the shape of the vessel') }
      ];
      return {
        view: { xMin: -1, xMax: 12, yMin: -1, yMax: 12, square: true },
        shapes: [
          { type: 'poly', points: [[0, 0], [8, 0], [8, 6]], closed: true, fill: true, color: 'c3' },
          { type: 'poly', points: [[1, 6], [7, 6], [7, 8], [1, 8]], closed: true, fill: true, color: 'c4' }
        ],
        vectors: [{ from: [4, 8], to: [4, 8 + F / 20], color: 'c1', width: 3 }],
        labels: [{ x: 4, y: 8 + F / 20, label: f('F = ' + fmt(F) + ' N', 'F = ' + fmt(F) + ' N'), color: 'c1', align: 'center', dx: 0, dy: -6 }],
        facts: facts
      };
    }
  };

  /* ---------- 浮力 ---------- */
  FAMILIES.buoyancy = {
    params: [
      { key: 'V', min: 0.001, max: 0.01, step: 0.0005, value: 0.002, label: f('排开液体的体积 V (m³)', 'displaced volume V (m³)') },
      { key: 'rho', min: 800, max: 1100, step: 10, value: 1000, label: f('液体密度 ρ (kg/m³)', 'liquid density ρ (kg/m³)') }
    ],
    view: { xMin: -2, xMax: 12, yMin: -6, yMax: 10, square: true },
    build: function (v) {
      var V = v.V, rho = v.rho;
      var Fb = rho * G * V;
      var facts = [
        { label: f('浮力', 'Buoyant force'), value: f('F浮 = ρ液 g V排 = ' + fmt(rho) + '×' + G + '×' + fmt(V) + ' = ' + fmt(Fb) + ' N', 'F浮 = ρgV = ' + fmt(rho) + '×' + G + '×' + fmt(V) + ' = ' + fmt(Fb) + ' N') },
        { label: f('阿基米德原理', 'Archimedes'), value: f('浮力等于排开液体所受的重力', 'the buoyant force equals the weight of the displaced liquid') },
        { label: f('浮沉条件', 'Floating condition'), value: f('F浮 > G 上浮；F浮 = G 悬浮；F浮 < G 下沉', 'F浮 > G floats up; F浮 = G stays suspended; F浮 < G sinks') },
        { label: f('液体密度越大', 'Denser liquid'), value: f('同样的体积排开更多液体，浮力更大', 'the same volume displaces heavier liquid, so the buoyant force is larger') }
      ];
      return {
        view: { xMin: -2, xMax: 12, yMin: -6, yMax: 10, square: true },
        shapes: [
          { type: 'poly', points: [[0, -6], [10, -6], [10, 4], [0, 4]], closed: true, fill: true, color: 'c2' },
          { type: 'poly', points: [[3, -1], [7, -1], [7, 1], [3, 1]], closed: true, fill: true, color: 'c4' }
        ],
        vectors: [
          { from: [5, 1], to: [5, 1 + Fb / 8], color: 'c1', width: 3 },
          { from: [5, -1], to: [5, -1 - Fb / 8], color: 'c4', width: 3 }
        ],
        labels: [
          { x: 5, y: 1 + Fb / 8, label: f('F浮 = ' + fmt(Fb) + ' N', 'F浮 = ' + fmt(Fb) + ' N'), color: 'c1', align: 'center', dx: 0, dy: -6 },
          { x: 5, y: -1 - Fb / 8, label: f('G', 'G'), color: 'c4', align: 'center', dx: 0, dy: 14 }
        ],
        facts: facts
      };
    }
  };

  /* ---------- 光的反射：入射角等于反射角 ---------- */
  FAMILIES.reflection = {
    params: [
      { key: 'theta', min: 5, max: 80, step: 1, value: 35, unit: 'deg', label: f('入射角 θ (°)', 'angle of incidence θ (°)') }
    ],
    view: { xMin: -10, xMax: 10, yMin: -8, yMax: 8, square: true },
    build: function (v) {
      var th = v.theta * Math.PI / 180;
      var facts = [
        { label: f('反射定律', 'Law of reflection'), value: f('反射角 = 入射角 = ' + fmt(v.theta) + '°', 'angle of reflection = angle of incidence = ' + fmt(v.theta) + '°') },
        { label: f('光线与法线', 'Light and the normal'), value: f('都夹在法线两侧，法线与界面垂直', 'both lie on either side of the normal, and the normal is perpendicular to the surface') },
        { label: f('改变入射角', 'Changing the angle'), value: f('反射角跟着等量改变', 'the reflected angle changes by the same amount') }
      ];
      var L = 7;
      var dx = Math.sin(th) * L, dy = Math.cos(th) * L;
      return {
        view: { xMin: -10, xMax: 10, yMin: -8, yMax: 8, square: true },
        shapes: [
          { type: 'line', points: [[-9, 0], [9, 0]], color: 'c3', width: 2.6 },
          { type: 'line', points: [[0, -8], [0, 7]], color: 'c3', width: 1.4, dashed: true }
        ],
        vectors: [
          { from: [-dx, dy], to: [0, 0], color: 'c1', width: 2.6 },
          { from: [0, 0], to: [dx, dy], color: 'c2', width: 2.6 }
        ],
        markers: [{ x: 0, y: 0 }],
        labels: [
          { x: 0, y: 0, label: f('O', 'O'), align: 'right', dx: -7, dy: 12 },
          { x: -dx * 0.55, y: dy * 0.55, label: f('入射光线', 'incident ray'), color: 'c1', align: 'right', dx: -8, dy: -4 },
          { x: dx * 0.55, y: dy * 0.55, label: f('反射光线', 'reflected ray'), color: 'c2', dx: 8, dy: -4 },
          { x: 0, y: 7, label: f('法线', 'normal'), align: 'center', dx: 0, dy: -4, color: 'c3' }
        ],
        facts: facts
      };
    }
  };

  /* ---------- 凸透镜成像 ---------- */
  FAMILIES.lens = {
    params: [
      { key: 'f', min: 2, max: 10, step: 0.1, value: 6, label: f('焦距 f (cm)', 'focal length f (cm)') },
      { key: 'u', min: 4, max: 30, step: 0.1, value: 18, label: f('物距 u (cm)', 'object distance u (cm)') }
    ],
    view: { xMin: -30, xMax: 30, yMin: -12, yMax: 12, square: true },
    build: function (v) {
      var focal = v.f, u = v.u;
      var vImg = 1 / (1 / focal - 1 / u);      /* 1/v = 1/f − 1/u */
      var magn = Math.abs(vImg / u);
      var real = vImg > 0;                       /* 实像在光屏一侧 */
      var kind = u > 2 * focal ? '缩小' : (Math.abs(u - 2 * focal) < 0.25 ? '等大' : '放大');
      var facts = [
        { label: f('像距', 'Image distance'), value: f('v = ' + fmt(vImg) + ' cm', 'v = ' + fmt(vImg) + ' cm') },
        { label: f('放大倍数', 'Magnification'), value: f('|v/u| = ' + fmt(magn), '|v/u| = ' + fmt(magn)) },
        { label: f('像的性质', 'Nature of the image'), value: f(kind + '、' + (real ? '实像' : '虚像') + '、' + (real ? '倒立' : '正立'), kind + ', ' + (real ? 'real' : 'virtual') + ', ' + (real ? 'inverted' : 'upright')) },
        { label: f('成像规律', 'Imaging rule'), value: f('u > 2f 缩小实像；u = 2f 等大实像；f < u < 2f 放大实像；u < f 放大虚像', 'u > 2f: smaller real image; u = 2f: same-size real image; f < u < 2f: larger real image; u < f: larger virtual image') }
      ];
      var s = 0.34;                              /* 画图时的缩放 */
      var objH = 4.5;
      var imgH = objH * magn * (real ? -1 : 1);
      return {
        view: { xMin: -30, xMax: 30, yMin: -12, yMax: 12, square: true },
        shapes: [
          { type: 'line', points: [[0, -10], [0, 10]], color: 'c3', width: 3 },
          { type: 'line', points: [[-28, 0], [28, 0]], color: 'c3', width: 1.6 },
          { type: 'line', points: [[0, -10], [0, 0]], color: 'c3', width: 1, dashed: true }
        ],
        vectors: [
          { from: [-u * s, objH], to: [0, 0], color: 'c1', width: 2 },
          { from: [-u * s, objH], to: [0, objH], color: 'c1', width: 2 },
          { from: [0, objH], to: [vImg * s, imgH], color: 'c2', width: 2 },
          { from: [0, 0], to: [vImg * s, imgH], color: 'c2', width: 2 }
        ],
        markers: [{ x: -u * s, y: objH }, { x: vImg * s, y: imgH }],
        labels: [
          { x: -u * s, y: objH, label: f('物 AB', 'object AB'), color: 'c1', align: 'right', dx: -8, dy: -4 },
          { x: vImg * s, y: imgH, label: f('像 A′B′', 'image A′B′'), color: 'c2', dx: 8, dy: imgH < 0 ? 14 : -4 },
          { x: 0, y: -10, label: f('凸透镜', 'convex lens'), align: 'center', dx: 0, dy: -4, color: 'c3' },
          { x: focal * s, y: 0, label: f('F', 'F'), dx: -4, dy: 14, color: 'c3' },
          { x: -focal * s, y: 0, label: f('F′', 'F′'), align: 'right', dx: 4, dy: 14, color: 'c3' }
        ],
        facts: facts
      };
    }
  };

  /* ---------- 电路：欧姆定律 ---------- */
  FAMILIES.ohm = {
    params: [
      { key: 'U', min: 1, max: 24, step: 0.1, value: 12, label: f('电压 U (V)', 'voltage U (V)') },
      { key: 'R', min: 1, max: 40, step: 0.1, value: 6, label: f('电阻 R (Ω)', 'resistance R (Ω)') }
    ],
    view: { xMin: 0, xMax: 24, yMin: 0, yMax: 24, square: true },
    build: function (v) {
      var U = v.U, R = v.R;
      var I = U / R;
      var P = U * I;
      var facts = [
        { label: f('电流', 'Current'), value: f('I = U/R = ' + fmt(U) + '/' + fmt(R) + ' = ' + fmt(I) + ' A', 'I = U/R = ' + fmt(U) + '/' + fmt(R) + ' = ' + fmt(I) + ' A') },
        { label: f('电功率', 'Power'), value: f('P = UI = ' + fmt(P) + ' W', 'P = UI = ' + fmt(P) + ' W') },
        { label: f('电阻越大', 'Larger resistance'), value: f('电流越小（电压不变时）', 'the current is smaller (for the same voltage)') },
        { label: f('串联与并联', 'Series and parallel'), value: f('串联电流处处相等；并联各支路电压相等', 'in series the current is the same everywhere; in parallel the voltage is the same across branches') }
      ];
      var w = 14, h = 10;
      return {
        view: { xMin: 0, xMax: 24, yMin: 0, yMax: 24, square: true },
        shapes: [
          { type: 'line', points: [[3, 3], [3 + w, 3]], color: 'c3', width: 2 },
          { type: 'line', points: [[3 + w, 3], [3 + w, 3 + h]], color: 'c3', width: 2 },
          { type: 'line', points: [[3 + w, 3 + h], [3, 3 + h]], color: 'c3', width: 2 },
          { type: 'line', points: [[3, 3 + h], [3, 3]], color: 'c3', width: 2 },
          { type: 'poly', points: [[3, 3 + h - 2], [3, 3 + h], [3 + 2, 3 + h]], closed: false, color: 'c3', width: 2 },
          { type: 'poly', points: [[3 + w - 2, 3], [3 + w, 3], [3 + w, 5]], closed: false, color: 'c3', width: 2 }
        ],
        vectors: [{ from: [3 + w, 3 + h / 2], to: [3 + w, 3 + h / 2 + I * 2], color: 'c1', width: 3 }],
        labels: [
          { x: 3 + w / 2, y: 3 + h + 1.5, label: f('电源 ' + fmt(U) + ' V', 'source ' + fmt(U) + ' V'), align: 'center', dx: 0, dy: 0, color: 'c3' },
          { x: 3 + w + 1.5, y: 3 + h / 2, label: f('R = ' + fmt(R) + ' Ω', 'R = ' + fmt(R) + ' Ω'), color: 'c3', dx: 0, dy: 0 },
          { x: 3 + w, y: 3 + h / 2 + I * 2, label: f('I = ' + fmt(I) + ' A', 'I = ' + fmt(I) + ' A'), color: 'c1', align: 'center', dx: 0, dy: -6 }
        ],
        facts: facts
      };
    }
  };

  /* ---------- 声波 ---------- */
  FAMILIES.sound = {
    params: [
      { key: 'f', min: 20, max: 2000, step: 10, value: 440, label: f('频率 f (Hz)', 'frequency f (Hz)') },
      { key: 'A', min: 0.2, max: 4, step: 0.1, value: 2, label: f('振幅 A', 'amplitude A') }
    ],
    view: { xMin: 0, xMax: 0.02, yMin: -5, yMax: 5 },
    build: function (v) {
      var freq = v.f, A = v.A;
      var lambda = C_SOUND / freq;
      var facts = [
        { label: f('波长', 'Wavelength'), value: f('λ = v/f = 340/' + fmt(freq) + ' = ' + fmt(lambda * 1000) + ' mm', 'λ = v/f = 340/' + fmt(freq) + ' = ' + fmt(lambda * 1000) + ' mm') },
        { label: f('音调', 'Pitch'), value: f('由频率决定：频率越高，音调越高', 'set by the frequency: the higher it is, the higher the pitch') },
        { label: f('响度', 'Loudness'), value: f('由振幅决定：振幅越大，响度越大', 'set by the amplitude: bigger swings are louder') },
        { label: f('音色', 'Timbre'), value: f('由发声体本身决定', 'set by the instrument itself') }
      ];
      var period = 0.004;                        /* 图上画 5 个周期 */
      var waves = [];
      for (var i = 0; i < 3; i++) {
        waves.push({ x0: 0.0005, x1: 0.0195, amplitude: A - i * 0.7, wavelength: period, phase: i * 0.9, color: ['c1', 'c2', 'c3'][i], width: 2.2 });
      }
      return {
        view: { xMin: 0, xMax: 0.02, yMin: -5, yMax: 5 },
        waves: waves,
        axisLabels: { x: 't (s)', y: '位移' },
        facts: facts
      };
    }
  };

  /* ================================================================
   * 高中
   * ================================================================ */

  /* ---------- 匀变速直线运动的 v-t 图 ---------- */
  FAMILIES.accelMotion = {
    params: [
      { key: 'v0', min: 0, max: 20, step: 0.1, value: 0, label: f('初速度 v₀ (m/s)', 'initial speed v₀ (m/s)') },
      { key: 'a', min: -8, max: 8, step: 0.1, value: 2, label: f('加速度 a (m/s²)', 'acceleration a (m/s²)') },
      { key: 't', min: 1, max: 10, step: 0.1, value: 5, label: f('时间 t (s)', 'time t (s)') }
    ],
    view: { xMin: 0, xMax: 10, yMin: -10, yMax: 20 },
    build: function (v) {
      var v0 = v.v0, a = v.a, t = v.t;
      var vt = v0 + a * t;
      var s = v0 * t + 0.5 * a * t * t;
      var facts = [
        { label: f('末速度', 'Final speed'), value: f('v = v₀ + at = ' + fmt(v0) + ' + ' + fmt(a) + '×' + fmt(t) + ' = ' + fmt(vt) + ' m/s', 'v = v₀ + at = ' + fmt(v0) + ' + ' + fmt(a) + '×' + fmt(t) + ' = ' + fmt(vt) + ' m/s') },
        { label: f('位移', 'Displacement'), value: f('x = v₀t + ½at² = ' + fmt(s) + ' m', 'x = v₀t + ½at² = ' + fmt(s) + ' m') },
        { label: f('v-t 图象的面积', 'Area under v-t'), value: f('就是位移：' + fmt(s) + ' m', 'that is the displacement: ' + fmt(s) + ' m') },
        { label: f('v-t 图象的斜率', 'Slope of v-t'), value: f('就是加速度：' + fmt(a) + ' m/s²', 'that is the acceleration: ' + fmt(a) + ' m/s²') }
      ];
      return {
        view: { xMin: 0, xMax: 10, yMin: -10, yMax: 20 },
        curves: [{ points: sample(function (tt) { return v0 + a * tt; }, 0, 10, 300), color: 'c1', label: f('v-t 图象', 'v-t graph') }],
        markers: [{ x: t, y: vt }],
        labels: [{ x: t, y: vt, label: f('(' + fmt(t) + ', ' + fmt(vt) + ')', '(' + fmt(t) + ', ' + fmt(vt) + ')'), dx: 8, dy: -6 }],
        bands: [{ from: 0, to: t, side: vt >= 0 ? 'above' : 'below' }],
        axisLabels: { x: 't (s)', y: 'v (m/s)' },
        facts: facts
      };
    }
  };

  /* ---------- 自由落体与平抛 ---------- */
  FAMILIES.projectile = {
    params: [
      { key: 'v0', min: 0, max: 30, step: 0.1, value: 20, label: f('初速度 v₀ (m/s)', 'initial speed v₀ (m/s)') },
      { key: 'g', min: 1, max: 20, step: 0.1, value: 10, label: f('重力加速度 g (m/s²)', 'gravity g (m/s²)') },
      { key: 'h', min: 2, max: 30, step: 0.1, value: 15, label: f('下落高度 h (m)', 'drop height h (m)') }
    ],
    view: { xMin: 0, xMax: 40, yMin: -2, yMax: 40 },
    build: function (v, t) {
      var v0 = v.v0, g = v.g, h = v.h;
      var tt = (t === undefined ? 1.2 : t);
      var x = v0 * tt;
      var y = h - 0.5 * g * tt * tt;
      var facts = [
        { label: f('下落时间', 'Fall time'), value: f('t = √(2h/g) = ' + fmt(Math.sqrt(2 * h / g)) + ' s', 't = √(2h/g) = ' + fmt(Math.sqrt(2 * h / g)) + ' s') },
        { label: f('落地速度', 'Impact speed'), value: f('v = √(2gh) = ' + fmt(Math.sqrt(2 * g * h)) + ' m/s', 'v = √(2gh) = ' + fmt(Math.sqrt(2 * g * h)) + ' m/s') },
        { label: f('水平分运动', 'Horizontal motion'), value: f('匀速：x = v₀t', 'uniform: x = v₀t') },
        { label: f('竖直分运动', 'Vertical motion'), value: f('自由落体：y = h − ½gt²', 'free fall: y = h − ½gt²') }
      ];
      var pts = [];
      for (var i = 0; i <= 160; i++) {
        var t2 = Math.sqrt(2 * h / g) * i / 160;
        pts.push([v0 * t2, h - 0.5 * g * t2 * t2]);
      }
      var land = Math.sqrt(2 * h / g);
      /* 时间不能超过落地时刻，否则小球会「沉到地下」 */
      var tNow = Math.min(tt, land);
      var cx = Math.min(v0 * tNow, 38);
      var cy = Math.max(0, h - 0.5 * g * tNow * tNow);
      return {
        view: { xMin: 0, xMax: 40, yMin: -2, yMax: 40 },
        curves: [{ points: pts, color: 'c1', label: f('平抛轨迹', 'projectile path') }],
        shapes: [{ type: 'line', points: [[0, h], [38, h]], color: 'c3', width: 2 }],
        markers: [{ x: cx, y: cy, color: 'c4' }],
        labels: [
          { x: 0, y: h, label: f('抛出点', 'launch point'), color: 'c3', dx: 6, dy: -4 },
          { x: cx, y: cy, label: f('小球', 'ball'), color: 'c4', dx: 8, dy: -4 }
        ],
        axisLabels: { x: 'x (m)', y: 'y (m)' },
        animate: { period: 2 },
        facts: facts
      };
    }
  };

  /* ---------- 简谐运动 ---------- */
  FAMILIES.shm = {
    params: [
      { key: 'A', min: 0.5, max: 5, step: 0.1, value: 3, label: f('振幅 A (m)', 'amplitude A (m)') },
      { key: 'w', min: 0.5, max: 4, step: 0.1, value: 2, label: f('角频率 ω (rad/s)', 'angular frequency ω (rad/s)') }
    ],
    view: { xMin: -6, xMax: 6, yMin: -6, yMax: 6 },
    build: function (v, t) {
      var A = v.A, w = v.w;
      var tt = t === undefined ? 0 : t;
      var period = 2 * Math.PI / w;
      var phase = (tt / period) * 2 * Math.PI;
      var x = A * Math.cos(phase);
      var facts = [
        { label: f('周期', 'Period'), value: f('T = 2π/ω = ' + fmt(period) + ' s', 'T = 2π/ω = ' + fmt(period) + ' s') },
        { label: f('频率', 'Frequency'), value: f('f = 1/T = ' + fmt(w / (2 * Math.PI)) + ' Hz', 'f = 1/T = ' + fmt(w / (2 * Math.PI)) + ' Hz') },
        { label: f('回复力', 'Restoring force'), value: f('F = −kx，与位移方向相反（图上按比例缩放过）', 'F = −kx, always opposite to the displacement (scaled in the figure)') },
        { label: f('能量', 'Energy'), value: f('动能和势能互相转化，总能量不变', 'kinetic and potential energy trade over; the total stays the same') }
      ];
      /* 位移和回复力画在同一个图上，但回复力的量纲不同，
         所以按 ω² 归一化后再画，形状关系才看得出来。 */
      return {
        view: { xMin: -6, xMax: 6, yMin: -6, yMax: 6 },
        curves: [
          { points: sample(function (p) { return A * Math.cos(p); }, -Math.PI, Math.PI, 240), color: 'c1', label: f('位移 x', 'displacement x') },
          { points: sample(function (p) { return -A * Math.cos(p); }, -Math.PI, Math.PI, 240), color: 'c2', dashed: true, label: f('回复力 F（归一化）', 'restoring force F (scaled)') }
        ],
        markers: [{ x: x, y: A * Math.cos(phase), color: 'c4' }],
        axisLabels: { x: '相位', y: 'x 与 F' },
        animate: { period: period },
        facts: facts
      };
    }
  };

  /* ---------- 机械波：横波 ---------- */
  FAMILIES.wave = {
    params: [
      { key: 'A', min: 0.2, max: 3, step: 0.1, value: 1.5, label: f('振幅 A (m)', 'amplitude A (m)') },
      { key: 'lambda', min: 1, max: 10, step: 0.1, value: 6, label: f('波长 λ (m)', 'wavelength λ (m)') },
      { key: 'v', min: 1, max: 20, step: 0.1, value: 6, label: f('波速 v (m/s)', 'wave speed v (m/s)') }
    ],
    view: { xMin: 0, xMax: 24, yMin: -4, yMax: 4 },
    build: function (v, t) {
      var A = v.A, lambda = v.lambda, sp = v.v;
      var tt = t === undefined ? 0 : t;
      var period = lambda / sp;
      var facts = [
        { label: f('周期', 'Period'), value: f('T = λ/v = ' + fmt(period) + ' s', 'T = λ/v = ' + fmt(period) + ' s') },
        { label: f('频率', 'Frequency'), value: f('f = v/λ = ' + fmt(sp / lambda) + ' Hz', 'f = v/λ = ' + fmt(sp / lambda) + ' Hz') },
        { label: f('波的传播', 'How it travels'), value: f('波形沿 x 轴平移，介质质点只在原地振动', 'the shape moves along x while each point only vibrates in place') },
        { label: f('上下坡', 'Which way it tilts'), value: f('上坡处质点向下坡方向振动', 'a point on a rising slope moves down the slope') }
      ];
      var phase = -2 * Math.PI * (sp * tt) / lambda;
      var pts = sample(function (x) { return A * Math.sin(2 * Math.PI * x / lambda + phase); }, 0, 24, 400);
      var markers = [];
      for (var i = 0; i <= 4; i++) {
        var xm = i * lambda;
        markers.push({ x: xm, y: 0 });
      }
      return {
        view: { xMin: 0, xMax: 24, yMin: -4, yMax: 4 },
        curves: [{ points: pts, color: 'c1', label: f('波形', 'the wave') }],
        markers: markers,
        axisLabels: { x: 'x (m)', y: 'y (m)' },
        animate: { period: period },
        facts: facts
      };
    }
  };

  /* ---------- 静电场：电场线 ---------- */
  FAMILIES.electricField = {
    params: [
      { key: 'k', min: 0.5, max: 5, step: 0.1, value: 2, label: f('场源电荷倍数 k', 'source charge factor k') },
      { key: 'sign', options: [1, -1], value: 1, label: f('电荷正负', 'sign of the charge') }
    ],
    view: { xMin: -10, xMax: 10, yMin: -10, yMax: 10, square: true },
    build: function (v) {
      var k = v.k, sign = v.sign;
      var facts = [
        { label: f('场源电荷', 'Source charge'), value: f(sign > 0 ? '正电荷（电场线向外发散）' : '负电荷（电场线向内汇聚）', sign > 0 ? 'positive: the field lines spread outwards' : 'negative: the field lines converge inwards') },
        { label: f('场强方向', 'Field direction'), value: f('每点的电场线指向就是该点场强方向', 'the tangent to a field line gives the field direction there') },
        { label: f('疏密', 'Density'), value: f('电场线越密的地方场强越大', 'the closer the lines, the stronger the field') },
        { label: f('点电荷场强', 'Field of a point charge'), value: f('E = kQ/r²，随距离平方衰减', 'E = kQ/r², falling off with the square of the distance') }
      ];
      var lines = [];
      var colors = ['c1', 'c2', 'c3', 'c4'];
      for (var i = 0; i < 8; i++) {
        var ang = i * Math.PI / 4;
        var pts = [];
        for (var r = 1.2; r <= 8.5; r += 0.25) {
          var rr = r * (1 + (k - 2) * 0.06);
          pts.push([rr * Math.cos(ang), rr * Math.sin(ang)]);
        }
        if (sign < 0) pts.reverse();
        lines.push({ type: 'line', points: pts, color: colors[i % 4], width: 1.8 });
      }
      return {
        view: { xMin: -10, xMax: 10, yMin: -10, yMax: 10, square: true },
        shapes: lines,
        markers: [{ x: 0, y: 0, r: 6 }],
        labels: [{ x: 0, y: 0, label: sign > 0 ? f('+Q', '+Q') : f('−Q', '−Q'), align: 'center', dx: 0, dy: 4, color: 'c1', bold: true }],
        facts: facts
      };
    }
  };

  /* ---------- 闭合电路欧姆定律 ---------- */
  FAMILIES.closedCircuit = {
    params: [
      { key: 'E', min: 1, max: 12, step: 0.1, value: 6, label: f('电源电动势 E (V)', 'emf E (V)') },
      { key: 'r', min: 0.5, max: 8, step: 0.1, value: 2, label: f('内阻 r (Ω)', 'internal resistance r (Ω)') },
      { key: 'R', min: 1, max: 30, step: 0.1, value: 10, label: f('外电阻 R (Ω)', 'load R (Ω)') }
    ],
    view: { xMin: 0, xMax: 24, yMin: 0, yMax: 24, square: true },
    build: function (v) {
      var E = v.E, r = v.r, R = v.R;
      var I = E / (R + r);
      var U = I * R;
      var facts = [
        { label: f('电流', 'Current'), value: f('I = E/(R+r) = ' + fmt(I) + ' A', 'I = E/(R+r) = ' + fmt(I) + ' A') },
        { label: f('路端电压', 'Terminal voltage'), value: f('U = IR = E − Ir = ' + fmt(U) + ' V', 'U = IR = E − Ir = ' + fmt(U) + ' V') },
        { label: f('路端电压随 R', 'Terminal voltage vs R'), value: f('R 越大，U 越接近 E；R = 0 时 U = 0', 'the larger R, the closer U is to E; at R = 0, U = 0') },
        { label: f('短路电流', 'Short-circuit current'), value: f('R = 0 时 I = E/r = ' + fmt(E / r) + ' A（很大，所以不能短路）', 'with R = 0, I = E/r = ' + fmt(E / r) + ' A (huge, so never short-circuit)') }
      ];
      var w = 15, h = 11;
      return {
        view: { xMin: 0, xMax: 24, yMin: 0, yMax: 24, square: true },
        shapes: [
          { type: 'line', points: [[3, 3], [3 + w, 3]], color: 'c3', width: 2 },
          { type: 'line', points: [[3 + w, 3], [3 + w, 3 + h]], color: 'c3', width: 2 },
          { type: 'line', points: [[3 + w, 3 + h], [3, 3 + h]], color: 'c3', width: 2 },
          { type: 'line', points: [[3, 3 + h], [3, 3]], color: 'c3', width: 2 },
          { type: 'poly', points: [[3, 3 + h - 2], [3, 3 + h], [3 + 2, 3 + h]], closed: false, color: 'c3', width: 2 },
          { type: 'poly', points: [[3 + w - 2, 3], [3 + w, 3], [3 + w, 5]], closed: false, color: 'c3', width: 2 }
        ],
        vectors: [
          { from: [3 + w / 2, 3], to: [3 + w / 2, 3 - I * 2], color: 'c1', width: 3 },
          { from: [3, 3 + h / 2], to: [3, 3 + h / 2 + I * 2], color: 'c2', width: 3 }
        ],
        labels: [
          { x: 3 + w / 2, y: 3 - I * 2, label: f('I = ' + fmt(I) + ' A', 'I = ' + fmt(I) + ' A'), color: 'c1', align: 'center', dx: 0, dy: 14 },
          { x: 3, y: 3 + h / 2 + I * 2, label: f('U = ' + fmt(U) + ' V', 'U = ' + fmt(U) + ' V'), color: 'c2', dx: 8, dy: -6 },
          { x: 3 + w / 2, y: 3 + h + 1.5, label: f('R = ' + fmt(R) + ' Ω', 'R = ' + fmt(R) + ' Ω'), align: 'center', dx: 0, dy: 0, color: 'c3' }
        ],
        facts: facts
      };
    }
  };

  /* ---------- 电磁感应：楞次定律 ---------- */
  FAMILIES.lenz = {
    params: [
      { key: 'v', min: 0, max: 10, step: 0.1, value: 4, label: f('磁铁速度 v (m/s)', 'magnet speed v (m/s)') },
      { key: 'N', min: 1, max: 10, step: 1, value: 5, unit: 'count', label: f('线圈匝数 N', 'number of turns N') }
    ],
    view: { xMin: -14, xMax: 14, yMin: -8, yMax: 8, square: true },
    build: function (v, t) {
      var tt = t === undefined ? 0 : t;
      var speed = v.v;
      var pos = -8 + (tt * 3) % 16;
      var dir = ((tt * 3) % 16) < 8 ? 1 : -1;
      var induced = dir > 0 ? -1 : 1;         /* 磁铁靠近，磁通增大，感应电流要反抗它 */
      var facts = [
        { label: f('磁通量变化', 'Change of flux'), value: f(dir > 0 ? '磁铁靠近，穿过线圈的磁通量增大' : '磁铁远离，穿过线圈的磁通量减小', dir > 0 ? 'the magnet approaches, so the flux through the coil grows' : 'the magnet withdraws, so the flux through the coil falls') },
        { label: f('感应电流方向', 'Direction of the induced current'), value: f(dir > 0 ? '与原磁通方向相反（产生排斥）' : '与原磁通方向相同（产生吸引）', dir > 0 ? 'opposite to the original flux (so it repels)' : 'the same as the original flux (so it attracts)') },
        { label: f('感应电动势', 'Induced emf'), value: f('E = N·ΔΦ/Δt，磁通变化越快越大', 'E = N·ΔΦ/Δt: the faster the flux changes, the larger it is') },
        { label: f('匝数越多', 'More turns'), value: f('同样磁通变化下，感应电动势越大', 'for the same change in flux, more turns give a larger emf') }
      ];
      return {
        view: { xMin: -14, xMax: 14, yMin: -8, yMax: 8, square: true },
        shapes: [
          { type: 'poly', points: [[-3, -5], [-3, 5], [5, 5], [5, -5]], closed: true, color: 'c2', width: 2.4 },
          { type: 'line', points: [[-3, -5], [-3, 5]], color: 'c3', width: 2 },
          { type: 'line', points: [[5, -5], [5, 5]], color: 'c3', width: 2 },
          { type: 'poly', points: [[pos - 1.6, -1.6], [pos - 1.6, 1.6], [pos + 1.6, 1.6], [pos + 1.6, -1.6]], closed: true, fill: true, color: 'c4' }
        ],
        vectors: [{ from: [pos, 0], to: [pos + dir * 3, 0], color: 'c1', width: 2.6 }],
        labels: [
          { x: pos, y: 0, label: f('磁铁', 'magnet'), color: 'c4', align: 'center', dx: 0, dy: 16 },
          { x: pos + dir * 3, y: 0, label: f('v', 'v'), color: 'c1', dx: dir > 0 ? 8 : -8, dy: -6 },
          { x: 1, y: 5, label: f('线圈（' + fmt(v.N) + ' 匝）', 'coil (' + fmt(v.N) + ' turns)'), color: 'c2', align: 'center', dx: 0, dy: -4 },
          { x: -10, y: 6.5, label: f('感应电流方向：' + (dir > 0 ? '排斥磁铁（逆时针）' : '吸引磁铁（顺时针）'), 'induced current: ' + (dir > 0 ? 'repels the magnet (anticlockwise)' : 'attracts the magnet (clockwise)')), color: 'c1', dx: 0, dy: 0 }
        ],
        animate: { period: 4 },
        facts: facts
      };
    }
  };

  /* ---------- 原子物理：能级跃迁 ---------- */
  FAMILIES.atomLevels = {
    params: [
      { key: 'n', options: [1, 2, 3, 4, 5], value: 3, label: f('初始能级 n', 'initial level n') },
      { key: 'm', options: [1, 2, 3, 4, 5], value: 1, label: f('末能级 m', 'final level m') }
    ],
    view: { xMin: -8, xMax: 10, yMin: -1, yMax: 6 },
    build: function (v) {
      var n = v.n, m = v.m;
      var E = function (k) { return -13.6 / (k * k); };
      var dE = E(m) - E(n);
      var emit = n > m;
      var lambda = emit ? 1240 / Math.abs(dE) : 1240 / Math.abs(dE);
      var facts = [
        { label: f('能级', 'Levels'), value: f('Eₙ = −13.6/n² eV（n = 1,2,3…）', 'Eₙ = −13.6/n² eV (n = 1, 2, 3…)') },
        { label: f('能级差', 'Energy difference'), value: f('ΔE = ' + fmt(Math.abs(dE)) + ' eV', 'ΔE = ' + fmt(Math.abs(dE)) + ' eV') },
        { label: f('跃迁类型', 'Type of transition'), value: f(emit ? '从高能级到低能级：放出光子' : '从低能级到高能级：吸收光子', emit ? 'down to a lower level: a photon is emitted' : 'up to a higher level: a photon is absorbed') },
        { label: f('光子波长', 'Photon wavelength'), value: f('λ = ' + fmt(lambda) + ' nm（λ = 1240/ΔE）', 'λ = ' + fmt(lambda) + ' nm (λ = 1240/ΔE)') },
        { label: f('基态', 'Ground state'), value: f('n = 1，最低能量；n 越大电子离核越远', 'n = 1 is the lowest energy; the larger n, the further the electron sits') }
      ];
      var levels = [];
      for (var k = 1; k <= 5; k++) levels.push({ n: k, y: -13.6 / (k * k) });
      var shapes = [];
      var labels = [];
      levels.forEach(function (lv) {
        shapes.push({ type: 'line', points: [[-6, lv.y], [6, lv.y]], color: 'c3', width: 1.4, dashed: true });
        labels.push({ x: -6, y: lv.y, label: f('n=' + lv.n, 'n=' + lv.n), align: 'right', dx: -8, dy: 4, color: 'c3' });
      });
      var yn = E(n), ym = E(m);
      shapes.push({ type: 'line', points: [[-6, yn], [6, yn]], color: 'c1', width: 2.4 });
      shapes.push({ type: 'line', points: [[-6, ym], [6, ym]], color: 'c2', width: 2.4 });
      shapes.push({ type: 'line', points: [[0, yn], [0, ym]], color: 'c4', width: 2.4 });
      labels.push({ x: 0, ym, label: f('光子', 'photon'), color: 'c4', align: 'center', dx: 0, dy: ym > yn ? 14 : -6 });
      return {
        view: { xMin: -8, xMax: 10, yMin: -14.5, yMax: 1.5 },
        shapes: shapes,
        labels: labels,
        axisLabels: { y: 'E (eV)' },
        facts: facts
      };
    }
  };

  /* ---------- 动量守恒：碰撞 ---------- */
  FAMILIES.collision = {
    params: [
      { key: 'm1', min: 1, max: 10, step: 0.1, value: 2, label: f('m₁ (kg)', 'm₁ (kg)') },
      { key: 'm2', min: 1, max: 10, step: 0.1, value: 4, label: f('m₂ (kg)', 'm₂ (kg)') },
      { key: 'v1', min: 0, max: 20, step: 0.1, value: 10, label: f('v₁ (m/s)', 'v₁ (m/s)') }
    ],
    view: { xMin: -6, xMax: 26, yMin: -1, yMax: 6 },
    build: function (v, t) {
      var m1 = v.m1, m2 = v.m2, v1 = v.v1;
      var v2 = 0;
      /* 弹性碰撞（一维）：v1′ = (m1−m2)/(m1+m2)·v1，v2′ = 2m1/(m1+m2)·v1 */
      var u1 = (m1 - m2) / (m1 + m2) * v1;
      var u2 = 2 * m1 / (m1 + m2) * v1;
      var tt = t === undefined ? 0 : t;
      var phase = tt / 3;
      var x1 = -4 + (v1 * 2.2) * Math.min(phase, 0.45);
      var x2 = 16 - 0;
      if (phase > 0.45) {
        var after = (phase - 0.45) / 0.55;
        x1 = -4 + v1 * 2.2 * 0.45 + u1 * 2.2 * after;
        x2 = 16 + u2 * 2.2 * after;
      }
      var facts = [
        { label: f('碰后速度', 'Speeds after the collision'), value: f("v₁′ = " + fmt(u1) + ' m/s，v₂′ = ' + fmt(u2) + ' m/s', "v₁′ = " + fmt(u1) + ' m/s, v₂′ = ' + fmt(u2) + ' m/s') },
        { label: f('动量守恒', 'Momentum'), value: f('碰前 ' + fmt(m1 * v1) + ' kg·m/s，碰后 ' + fmt(m1 * u1 + m2 * u2) + ' kg·m/s', 'before ' + fmt(m1 * v1) + ' kg·m/s, after ' + fmt(m1 * u1 + m2 * u2) + ' kg·m/s') },
        { label: f('质量关系', 'Mass relation'), value: f(m1 < m2 ? '碰后 m₁ 会被弹回去' : (m1 > m2 ? '碰后 m₁ 继续向前' : '碰后两者同向'), m1 < m2 ? 'the lighter one bounces back' : (m1 > m2 ? 'the incoming one carries on' : 'both move on together')) },
        { label: f('动能', 'Kinetic energy'), value: f(m1 === m2 ? '弹性碰撞时动能守恒' : '弹性碰撞（不计损失）时动能也守恒', m1 === m2 ? 'with equal masses the kinetic energy is kept too' : 'in an elastic collision the kinetic energy is kept as well') }
      ];
      return {
        view: { xMin: -6, xMax: 26, yMin: -1, yMax: 6 },
        shapes: [{ type: 'line', points: [[-6, 0], [26, 0]], color: 'c3', width: 1.6 }],
        markers: [{ x: x1, y: 0, r: 7, color: 'c1' }, { x: x2, y: 0, r: 9, color: 'c2' }],
        labels: [
          { x: x1, y: 0, label: f('m₁', 'm₁'), color: 'c1', align: 'center', dx: 0, dy: -10 },
          { x: x2, y: 0, label: f('m₂', 'm₂'), color: 'c2', align: 'center', dx: 0, dy: -12 },
          { x: 10, y: 3.5, label: f('碰撞前', 'before'), align: 'center', dx: 0, dy: 0, color: 'c3' },
          { x: 20, y: 3.5, label: f('碰撞后', 'after'), align: 'center', dx: 0, dy: 0, color: 'c3' }
        ],
        animate: { period: 3 },
        facts: facts
      };
    }
  };

  /* ---------- 动能定理 ---------- */
  FAMILIES.workEnergy = {
    params: [
      { key: 'F', min: 1, max: 50, step: 0.1, value: 20, label: f('恒力 F (N)', 'constant force F (N)') },
      { key: 's', min: 1, max: 20, step: 0.1, value: 8, label: f('位移 s (m)', 'displacement s (m)') },
      { key: 'm', min: 1, max: 20, step: 0.1, value: 4, label: f('质量 m (kg)', 'mass m (kg)') },
      { key: 'v0', min: 0, max: 10, step: 0.1, value: 2, label: f('初速度 v₀ (m/s)', 'initial speed v₀ (m/s)') }
    ],
    view: { xMin: 0, xMax: 20, yMin: 0, yMax: 30 },
    build: function (v) {
      var F = v.F, s = v.s, m = v.m, v0 = v.v0;
      var W = F * s;
      var dEk = W;
      var v1 = Math.sqrt(v0 * v0 + 2 * dEk / m);
      var facts = [
        { label: f('做功', 'Work done'), value: f('W = Fs = ' + fmt(F) + '×' + fmt(s) + ' = ' + fmt(W) + ' J', 'W = Fs = ' + fmt(F) + '×' + fmt(s) + ' = ' + fmt(W) + ' J') },
        { label: f('动能变化', 'Change in kinetic energy'), value: f('ΔEk = ' + fmt(dEk) + ' J', 'ΔEk = ' + fmt(dEk) + ' J') },
        { label: f('末速度', 'Final speed'), value: f('v = √(v₀² + 2W/m) = ' + fmt(v1) + ' m/s', 'v = √(v₀² + 2W/m) = ' + fmt(v1) + ' m/s') },
        { label: f('动能定理', 'Work–energy theorem'), value: f('合外力做的功等于动能的变化', 'the work done by the net force equals the change in kinetic energy') }
      ];
      return {
        view: { xMin: 0, xMax: 20, yMin: 0, yMax: 30 },
        curves: [
          { points: [[0, 0], [s, W]], color: 'c1', label: f('W–s 图象', 'W–s graph') },
          { points: [[0, 0.5 * m * v0 * v0], [s, 0.5 * m * v0 * v0 + W]], color: 'c2', label: f('Ek–s 图象', 'Ek–s graph') }
        ],
        markers: [{ x: s, y: W }, { x: s, y: 0.5 * m * v0 * v0 + W }],
        axisLabels: { x: 's (m)', y: 'W (J) / Ek (J)' },
        facts: facts
      };
    }
  };

  /* ---------- 机械能守恒：单摆 ---------- */
  FAMILIES.pendulum = {
    params: [
      { key: 'L', min: 0.5, max: 4, step: 0.1, value: 2, label: f('摆长 L (m)', 'length L (m)') },
      { key: 'theta0', min: 5, max: 80, step: 1, value: 40, unit: 'deg', label: f('最大摆角 θ₀ (°)', 'max angle θ₀ (°)') }
    ],
    view: { xMin: -6, xMax: 6, yMin: -5, yMax: 5, square: true },
    build: function (v, t) {
      var L = v.L, th0 = v.theta0 * Math.PI / 180;
      var tt = t === undefined ? 0 : t;
      var period = 2 * Math.PI * Math.sqrt(L / G);
      var angle = th0 * Math.sin(2 * Math.PI * tt / period);
      var h = L * (1 - Math.cos(angle));
      var vmax = Math.sqrt(2 * G * L * (1 - Math.cos(th0)));
      var facts = [
        { label: f('周期', 'Period'), value: f('T = 2π√(L/g) = ' + fmt(period) + ' s', 'T = 2π√(L/g) = ' + fmt(period) + ' s') },
        { label: f('机械能', 'Mechanical energy'), value: f('E = mgh = ½mv²，转化中总量不变', 'E = mgh = ½mv²; the total stays constant while it changes form') },
        { label: f('最大速度', 'Maximum speed'), value: f('在最低点：v = ' + fmt(vmax) + ' m/s', 'at the lowest point: v = ' + fmt(vmax) + ' m/s') },
        { label: f('等时性', 'Isochronism'), value: f('摆长越长周期越大，与振幅无关（小角度）', 'the longer the pendulum, the longer the period, independent of the amplitude (for small angles)') }
      ];
      var px = L * Math.sin(angle), py = -L * Math.cos(angle);
      return {
        view: { xMin: -6, xMax: 6, yMin: -5, yMax: 5, square: true },
        shapes: [
          { type: 'line', points: [[0, 0], [px, py]], color: 'c3', width: 1.8 },
          { type: 'line', points: [[-5, 0], [5, 0]], color: 'c3', width: 2 },
          { type: 'line', points: [[0, 0], [L * Math.sin(th0), -L * Math.cos(th0)]], color: 'c2', width: 1, dashed: true },
          { type: 'line', points: [[0, 0], [L * Math.sin(-th0), -L * Math.cos(-th0)]], color: 'c2', width: 1, dashed: true }
        ],
        markers: [{ x: px, y: py, r: 7, color: 'c1' }],
        labels: [{ x: px, y: py, label: f('小球', 'bob'), color: 'c1', align: 'center', dx: 0, dy: 18 }],
        animate: { period: period },
        facts: facts
      };
    }
  };

  /* ---------- 气体动理论：分子的运动 ---------- */
  FAMILIES.gasMolecules = {
    params: [
      { key: 'T', min: 100, max: 900, step: 10, value: 300, label: f('温度 T (K)', 'temperature T (K)') },
      { key: 'N', min: 4, max: 40, step: 1, value: 18, unit: 'count', label: f('分子数（示意）', 'number of molecules') }
    ],
    view: { xMin: 0, xMax: 20, yMin: 0, yMax: 12, square: true },
    build: function (v, t) {
      var T = v.T, N = v.N;
      var tt = t === undefined ? 0 : t;
      var speed = Math.sqrt(T / 300) * 3;
      var facts = [
        { label: f('温度的含义', 'What temperature means'), value: f('温度是分子无规则运动的剧烈程度', 'temperature measures how vigorous the random motion is') },
        { label: f('分子运动快慢', 'How fast they move'), value: f('温度越高，平均动能越大，速度越快', 'the higher the temperature, the larger the average kinetic energy') },
        { label: f('分子间作用力', 'Forces between molecules'), value: f('气体分子间距很大，作用力可以忽略', 'in a gas the molecules are far apart, so the forces between them hardly matter') },
        { label: f('压强与温度', 'Pressure and temperature'), value: f('体积一定时，温度越高压强越大', 'at fixed volume, the higher the temperature, the larger the pressure') }
      ];
      var dots = [];
      for (var i = 0; i < N; i++) {
        var seed = (i * 9301 + 49297) % 233280 / 233280;
        var seed2 = (i * 4021 + 12345) % 233280 / 233280;
        var seed3 = (i * 7919 + 65537) % 233280 / 233280;
        var x = 1 + seed * 18;
        var y = 1 + seed2 * 10;
        var vx = (seed3 - 0.5) * 2 * speed;
        var vy = (seed - 0.5) * 2 * speed;
        var nx = x + vx * tt * 3, ny = y + vy * tt * 3;
        if (nx < 0.5) nx += 19; if (nx > 19.5) nx -= 19;
        if (ny < 0.5) ny += 11; if (ny > 11.5) ny -= 11;
        dots.push({ x: nx, y: ny, r: 3.2, color: i % 3 === 0 ? 'c2' : 'c1' });
      }
      return {
        view: { xMin: 0, xMax: 20, yMin: 0, yMax: 12, square: true },
        shapes: [{ type: 'poly', points: [[0.4, 0.4], [19.6, 0.4], [19.6, 11.6], [0.4, 11.6]], closed: true, color: 'c3', width: 2 }],
        markers: dots,
        animate: { period: 3 },
        facts: facts
      };
    }
  };

  FAMILIES.rcCharging = {
    params: [
      { key: 'R', min: 1, max: 10, step: 0.1, value: 5, label: f('电阻 R (kΩ)', 'resistance R (kΩ)') },
      { key: 'C', min: 100, max: 1000, step: 10, value: 400, label: f('电容 C (μF)', 'capacitance C (μF)') },
      { key: 'V', min: 2, max: 10, step: 0.1, value: 6, label: f('电源电压 (V)', 'supply voltage (V)') },
      { key: 't', min: 0, max: 30, step: 0.1, value: 2, label: f('时间 t (s)', 'time t (s)') }
    ],
    view: { xMin: 0, xMax: 30, yMin: 0, yMax: 10 },
    build: function (v) {
      var tau = v.R * v.C / 1000;
      var voltage = v.V * (1 - Math.exp(-v.t / tau));
      var current = v.V / v.R * Math.exp(-v.t / tau);
      return {
        curves: [{ points: sample(function (t) { return v.V * (1 - Math.exp(-t / tau)); }, 0, 30, 240),
          color: 'c1', label: f('电容电压 Uc (V)', 'capacitor voltage Uc (V)') }],
        markers: [{ x: v.t, y: voltage }],
        axisLabels: { x: 't (s)', y: 'Uc (V)' },
        facts: [
          { label: f('时间常数', 'Time constant'), value: f('τ = RC = ' + fmt(tau) + ' s', 'τ = RC = ' + fmt(tau) + ' s') },
          { label: f('电容电压', 'Capacitor voltage'), value: f('Uc = ' + fmt(voltage) + ' V', 'Uc = ' + fmt(voltage) + ' V') },
          { label: f('电流', 'Current'), value: f('I = ' + fmt(current) + ' mA', 'I = ' + fmt(current) + ' mA') },
          { label: f('模型条件', 'Model assumptions'), value: f('理想直流电源、电阻和初始未充电的电容', 'ideal DC source and resistor, with an initially uncharged capacitor') }
        ]
      };
    }
  };

  FAMILIES.quantumWell = {
    params: [
      { key: 'n', min: 1, max: 4, step: 1, unit: 'count', value: 1, label: f('量子数 n', 'quantum number n') },
      { key: 'L', min: 0.2, max: 2, step: 0.1, value: 1, label: f('阱宽 L (nm)', 'well width L (nm)') }
    ],
    view: { xMin: 0, xMax: 1, yMin: -1.2, yMax: 1.2 },
    build: function (v) {
      var energy = 0.37603 * v.n * v.n / (v.L * v.L);
      return {
        curves: [{ points: sample(function (x) { return Math.sin(v.n * Math.PI * x); }, 0, 1, 240),
          color: 'c1', label: f('波函数（相对幅度）', 'wavefunction (relative amplitude)') }],
        axisLabels: { x: 'x/L', y: 'ψ / ψmax' },
        facts: [
          { label: f('能量', 'Energy'), value: f('Eₙ ≈ ' + fmt(energy) + ' eV', 'Eₙ ≈ ' + fmt(energy) + ' eV') },
          { label: f('内部节点', 'Interior nodes'), value: f(String(v.n - 1), String(v.n - 1)) },
          { label: f('模型条件', 'Model assumptions'), value: f('单个电子处于一维无限深势阱', 'one electron in a one-dimensional infinite potential well') }
        ]
      };
    }
  };

  FAMILIES.isothermalGas = {
    params: [
      { key: 'n', min: 0.1, max: 1, step: 0.1, value: 0.5, label: f('物质的量 n (mol)', 'amount n (mol)') },
      { key: 'T', min: 200, max: 400, step: 10, value: 300, label: f('温度 T (K)', 'temperature T (K)') },
      { key: 'V', min: 5, max: 50, step: 0.1, value: 10, label: f('体积 V (L)', 'volume V (L)') }
    ],
    view: { xMin: 0, xMax: 50, yMin: 0, yMax: 700 },
    build: function (v) {
      function pressure(volume) { return v.n * 8.314 * v.T / volume; }
      var p = pressure(v.V);
      return {
        curves: [{ points: sample(pressure, 5, 50, 180), color: 'c1', label: f('等温线', 'isotherm') }],
        markers: [{ x: v.V, y: p }],
        axisLabels: { x: 'V (L)', y: 'p (kPa)' },
        facts: [
          { label: f('压强', 'Pressure'), value: f(fmt(p) + ' kPa', fmt(p) + ' kPa') },
          { label: f('压强与体积的乘积', 'Pressure-volume product'), value: f('pV = ' + fmt(v.n * 8.314 * v.T) + ' J', 'pV = ' + fmt(v.n * 8.314 * v.T) + ' J') },
          { label: f('模型条件', 'Model assumptions'), value: f('固定物质的量和温度的理想气体', 'ideal gas at fixed amount and temperature') }
        ]
      };
    }
  };

  root.PhysicsLabCore = {
    FAMILIES: FAMILIES,
    fmt: fmt,
    sample: sample,
    params: function (family) {
      var spec = FAMILIES[family];
      return spec ? spec.params : [];
    },
    defaults: function (family) {
      var spec = FAMILIES[family];
      if (!spec) return {};
      var out = {};
      spec.params.forEach(function (p) { out[p.key] = p.value; });
      return out;
    },
    /* 算场景：t 是动画时间（秒），不需要动画的知识点忽略它 */
    scene: function (family, values, t) {
      var spec = FAMILIES[family];
      if (!spec) return null;
      var v = {};
      spec.params.forEach(function (p) { v[p.key] = (values && values[p.key] !== undefined) ? values[p.key] : p.value; });
      var out = spec.build(v, t) || {};
      out.view = out.view || spec.view;
      out.family = family;
      return out;
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
