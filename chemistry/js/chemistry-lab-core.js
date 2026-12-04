/* 化学探秘「图形演示」的运算层：纯计算，不碰 DOM，可以在 node 里直接测。
 *
 * 格式和物理探秘完全一致（由 /shared/lab-render.js 规定）：
 *   curves  曲线，shapes 图形，vectors 箭头，waves 波纹，
 *   markers 关键点，labels 点旁的名字，facts 结论。
 *
 * 化学特有的画法：
 *   原子用一个圆加一个符号表示，分子用「原子 + 连接线」表示；
 *   电子用绕核转动的小圆点表示（animate 里 t 推进）。
 */
(function (root) {
  'use strict';

  function f(zh, en) { return { zh: zh, en: en }; }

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

  var R_AVOGADRO = 6.02e23;

  /* 常用原子的相对原子质量 */
  var MASS = { H: 1.008, C: 12.01, N: 14.01, O: 16.00, Na: 22.99, Cl: 35.45, K: 39.10, Ca: 40.08, Fe: 55.85, Cu: 63.55, Zn: 65.38, Ag: 107.87 };

  var FAMILIES = {};

  /* ================================================================
   * 初中
   * ================================================================ */

  /* ---------- 原子结构：核外电子排布 ---------- */
  FAMILIES.atomShell = {
    params: [
      { key: 'Z', options: [1, 2, 6, 7, 8, 11, 17, 20], value: 8, label: f('核电荷数 Z（质子数）', 'nuclear charge Z (protons)') }
    ],
    view: { xMin: -12, xMax: 12, yMin: -12, yMax: 12, square: true },
    build: function (v) {
      /* 电子层排布：2、8、8、18 … */
      var shells = [];
      var rest = v.Z;
      var cap = 2;
      while (rest > 0) {
        var take = Math.min(cap, rest);
        shells.push(take);
        rest -= take;
        cap = cap === 2 ? 8 : (cap === 8 ? 18 : 32);
      }
      var NAMES = ['第一层', '第二层', '第三层', '第四层'];
      var ENAMES = ['K', 'L', 'M', 'N'];
      var SYMBOL = { 1: 'H', 2: 'He', 6: 'C', 7: 'N', 8: 'O', 11: 'Na', 17: 'Cl', 20: 'Ca' };
      var facts = [
        { label: f('质子数', 'Protons'), value: f(fmt(v.Z) + ' 个（= 核电荷数 = 原子序数）', fmt(v.Z) + ' (equal to the nuclear charge and the atomic number)') },
        { label: f('电子数', 'Electrons'), value: f(fmt(v.Z) + ' 个（中性原子）', fmt(v.Z) + ' (in a neutral atom)') },
        { label: f('电子层排布', 'Shell structure'), value: f(shells.map(function (n, i) { return NAMES[i] + ' ' + n + ' 个'; }).join('，'), shells.map(function (n, i) { return ENAMES[i] + ' shell: ' + n; }).join(', ')) },
        { label: f('最外层电子数', 'Outer shell'), value: f(fmt(shells[shells.length - 1]) + ' 个（决定化学性质）', fmt(shells[shells.length - 1]) + ' (these decide the chemical behaviour)') },
        { label: f('相对原子质量', 'Relative atomic mass'), value: f(SYMBOL[v.Z] ? SYMBOL[v.Z] + ' 约 ' + fmt(MASS[SYMBOL[v.Z]]) : '—', SYMBOL[v.Z] ? SYMBOL[v.Z] + ' ≈ ' + fmt(MASS[SYMBOL[v.Z]]) : '—') }
      ];
      var shapes = [];
      var markers = [];
      var labels = [];
      for (var i = 0; i < shells.length; i++) {
        var radius = 2.6 + i * 2.6;
        shapes.push({ type: 'circle', center: [0, 0], radius: radius, color: 'c3', width: 1.4 });
        labels.push({ x: radius, y: 0, label: f(ENAMES[i] + ' 层 ' + shells[i], ENAMES[i] + ' ' + shells[i]), color: 'c3', dx: 4, dy: -4 });
      }
      markers.push({ x: 0, y: 0, r: 4 });
      labels.push({ x: 0, y: 0, label: f('核', 'nucleus'), align: 'center', dx: 0, dy: 4, color: 'c1', bold: true });
      return {
        view: { xMin: -12, xMax: 12, yMin: -12, yMax: 12, square: true },
        shapes: shapes,
        markers: markers,
        labels: labels,
        facts: facts
      };
    }
  };

  /* ---------- 离子化合物与共价化合物 ---------- */
  FAMILIES.bonding = {
    params: [
      { key: 'type', options: ['ionic', 'covalent'], value: 'ionic', label: f('结合类型', 'type of bond') }
    ],
    view: { xMin: -12, xMax: 12, yMin: -9, yMax: 9, square: true },
    build: function (v) {
      var ionic = v.type === 'ionic';
      var shapes = [];
      var markers = [];
      var labels = [];
      if (ionic) {
        /* NaCl：电子从钠传给氯 */
        markers.push({ x: -4, y: 0, r: 7, color: 'c1' });
        markers.push({ x: 4, y: 0, r: 8, color: 'c2' });
        labels.push({ x: -4, y: 0, label: f('Na⁺', 'Na⁺'), align: 'center', dx: 0, dy: 4, color: 'c1', bold: true });
        labels.push({ x: 4, y: 0, label: f('Cl⁻', 'Cl⁻'), align: 'center', dx: 0, dy: 4, color: 'c2', bold: true });
        shapes.push({ type: 'line', points: [[-4, 0], [4, 0]], color: 'c3', width: 1.6, dashed: true });
        labels.push({ x: 0, y: 3, label: f('静电作用', 'electrostatic attraction'), align: 'center', dx: 0, dy: 0, color: 'c3' });
        shapes.push({ type: 'circle', center: [0, 0], radius: 5.4, color: 'c3', width: 1, dashed: true });
      } else {
        /* H2O：共用电子对 */
        markers.push({ x: -3.4, y: 0, r: 5.5, color: 'c1' });
        markers.push({ x: 0, y: 0, r: 5.5, color: 'c3' });
        markers.push({ x: 3.4, y: 0, r: 5.5, color: 'c2' });
        labels.push({ x: -3.4, y: 0, label: f('H', 'H'), align: 'center', dx: 0, dy: 4, color: 'c1', bold: true });
        labels.push({ x: 0, y: 0, label: f('O', 'O'), align: 'center', dx: 0, dy: 4, color: 'c3', bold: true });
        labels.push({ x: 3.4, y: 0, label: f('H', 'H'), align: 'center', dx: 0, dy: 4, color: 'c2', bold: true });
        shapes.push({ type: 'line', points: [[-3.4, 0], [3.4, 0]], color: 'c3', width: 2 });
        labels.push({ x: 0, y: 3, label: f('共用电子对', 'shared electron pair'), align: 'center', dx: 0, dy: 0, color: 'c3' });
      }
      var facts = ionic ? [
        { label: f('构成微粒', 'Constituent particles'), value: f('阳离子和阴离子，靠静电作用结合', 'cations and anions held together by electrostatic attraction') },
        { label: f('电子的转移', 'Transfer of electrons'), value: f('钠失去 1 个电子变成 Na⁺，氯得到 1 个电子变成 Cl⁻', 'sodium loses one electron to become Na⁺, chlorine gains one to become Cl⁻') },
        { label: f('化合价', 'Valency'), value: f('Na 为 +1，Cl 为 −1，所以是 NaCl', 'Na is +1 and Cl is −1, hence NaCl') }
      ] : [
        { label: f('构成微粒', 'Constituent particles'), value: f('分子，靠共用电子对结合', 'molecules held together by shared electron pairs') },
        { label: f('电子的偏移', 'Shift of electrons'), value: f('共用电子对偏向电负性大的氧原子', 'the shared pair is pulled towards the more electronegative oxygen') },
        { label: f('共价键', 'Covalent bond'), value: f('H 和 O 各出一个电子，形成一对共用电子', 'H and O each contribute one electron to form a shared pair') }
      ];
      return {
        view: { xMin: -12, xMax: 12, yMin: -9, yMax: 9, square: true },
        shapes: shapes,
        markers: markers,
        labels: labels,
        facts: facts
      };
    }
  };

  /* ---------- 质量守恒定律：粒子模型 ---------- */
  FAMILIES.massConservation = {
    params: [
      { key: 'mode', options: ['react', 'product'], value: 'react', label: f('显示', 'show') }
    ],
    view: { xMin: -14, xMax: 14, yMin: -8, yMax: 8, square: true },
    build: function (v) {
      var react = v.mode === 'react';
      /* 2H₂ + O₂ → 2H₂O：左边 4 个原子，右边 2 个水分子共 6 个原子 */
      var markers = [];
      var labels = [];
      var shapes = [];
      if (react) {
        /* 左边：2 个 H2 分子 + 1 个 O2 分子 */
        var hx = [-10, -10, -5.5, -5.5];
        var hy = [1.6, -1.6, 1.6, -1.6];
        for (var i = 0; i < 4; i++) {
          markers.push({ x: hx[i], y: hy[i], r: 4.5, color: 'c1' });
        }
        labels.push({ x: -10, y: 0, label: f('H₂', 'H₂'), align: 'center', dx: 0, dy: 12, color: 'c1' });
        labels.push({ x: -5.5, y: 0, label: f('H₂', 'H₂'), align: 'center', dx: 0, dy: 12, color: 'c1' });
        var o1 = [0.5, 0.5], o2 = [0.5, -0.5];
        /* O2 画成上下两个 */
        markers.push({ x: 0.5, y: 2.2, r: 7, color: 'c2' });
        markers.push({ x: 0.5, y: -2.2, r: 7, color: 'c2' });
        shapes.push({ type: 'line', points: [[0.5, 1.2], [0.5, -1.2]], color: 'c3', width: 1.8 });
        labels.push({ x: 0.5, y: 0, label: f('O₂', 'O₂'), align: 'center', dx: 0, dy: 4, color: 'c2', bold: true });
        labels.push({ x: 7, y: 0, label: f('→  2H₂O', '→  2H₂O'), align: 'center', dx: 0, dy: 0, color: 'c4' });
        labels.push({ x: -7, y: 5, label: f('反应物：共 6 个原子', 'reactants: 6 atoms in all'), align: 'center', dx: 0, dy: 0, color: 'c3' });
      } else {
        /* 右边：2 个水分子 */
        var positions = [[6.5, 2.2, 0], [6.5, -2.2, 0], [10.5, 0, 0]];
        for (var k = 0; k < 2; k++) {
          var cx = 6 + k * 6;
          markers.push({ x: cx, y: 1.6, r: 4.5, color: 'c1' });
          markers.push({ x: cx, y: -1.6, r: 4.5, color: 'c1' });
          markers.push({ x: cx + 3.4, y: 0, r: 6, color: 'c3' });
          shapes.push({ type: 'line', points: [[cx, 1.6], [cx + 3.4, 0]], color: 'c3', width: 1.8 });
          shapes.push({ type: 'line', points: [[cx, -1.6], [cx + 3.4, 0]], color: 'c3', width: 1.8 });
        }
        labels.push({ x: 7.7, y: 4.5, label: f('H₂O', 'H₂O'), align: 'center', dx: 0, dy: 0, color: 'c1' });
        labels.push({ x: 13.7, y: 4.5, label: f('H₂O', 'H₂O'), align: 'center', dx: 0, dy: 0, color: 'c1' });
        labels.push({ x: 3, y: 0, label: f('2H₂ + O₂', '2H₂ + O₂'), align: 'center', dx: 0, dy: 0, color: 'c4' });
        labels.push({ x: 10, y: -5, label: f('生成物：共 6 个原子', 'products: 6 atoms in all'), align: 'center', dx: 0, dy: 0, color: 'c3' });
      }
      var facts = [
        { label: f('反应前后', 'Before and after'), value: f('原子种类和数目都不变', 'neither the kinds nor the numbers of atoms change') },
        { label: f('微粒 viewpoint', 'At particle level'), value: f('分子分成原子，原子重新组合成新分子', 'molecules break into atoms, and the atoms regroup into new molecules') },
        { label: f('所以', 'Therefore'), value: f('反应前后总质量相等（密闭容器中）', 'the total mass before and after is the same (in a closed container)') },
        { label: f('验证实验', 'How it is checked'), value: f('镁条燃烧后固体质量变大，因为结合了空气中的氧', 'burning magnesium gains mass because it takes oxygen from the air') }
      ];
      return {
        view: { xMin: -14, xMax: 14, yMin: -8, yMax: 8, square: true },
        shapes: shapes,
        markers: markers,
        labels: labels,
        facts: facts
      };
    }
  };

  /* ---------- 溶液：溶解度曲线 ---------- */
  FAMILIES.solubility = {
    params: [
      { key: 'T', min: 0, max: 100, step: 1, value: 40, label: f('温度 T (°C)', 'temperature T (°C)') }
    ],
    view: { xMin: 0, xMax: 100, yMin: 0, yMax: 60 },
    build: function (v) {
      var T = v.T;
      /* 硝酸钾式的溶解度曲线（随温度明显上升） */
      function s(t) { return 13 + 0.28 * t + 0.0035 * t * t; }
      var sT = s(T);
      var facts = [
        { label: f('溶解度', 'Solubility'), value: f(fmt(sT) + ' g / 100 g 水', fmt(sT) + ' g per 100 g of water') },
        { label: f('含义', 'What it means'), value: f('在 ' + fmt(T) + '°C 时，100 g 水最多溶解 ' + fmt(sT) + ' g 该物质', 'at ' + fmt(T) + '°C, 100 g of water dissolves at most ' + fmt(sT) + ' g of it') },
        { label: f('大多数固体', 'Most solids'), value: f('温度越高溶解度越大（曲线上升）', 'the higher the temperature, the larger the solubility (the curve rises)') },
        { label: f('例外', 'Exceptions'), value: f('Ca(OH)₂ 随温度升高溶解度反而减小', 'calcium hydroxide is the exception: it gets less soluble as it gets hotter') }
      ];
      var sat = sT / 100 * 100;
      var points = [];
      for (var t = 0; t <= 100; t += 1) points.push([t, s(t)]);
      return {
        view: { xMin: 0, xMax: 100, yMin: 0, yMax: 60 },
        curves: [{ points: points, color: 'c1', label: f('KNO₃ 溶解度曲线', 'the solubility curve of KNO₃') }],
        guides: [{ kind: 'vline', at: T }],
        markers: [{ x: T, y: sT }],
        labels: [{ x: T, y: sT, label: f('(' + fmt(T) + ', ' + fmt(sT) + ')', '(' + fmt(T) + ', ' + fmt(sT) + ')'), dx: 8, dy: -6 }],
        axisLabels: { x: 'T (°C)', y: 'S (g/100 g 水)' },
        facts: facts
      };
    }
  };

  /* ---------- 酸碱：pH 与指示剂 ---------- */
  FAMILIES.phScale = {
    params: [
      { key: 'pH', min: 0, max: 14, step: 0.1, value: 3, label: f('溶液 pH', 'pH of the solution') }
    ],
    view: { xMin: 0, xMax: 14, yMin: -6, yMax: 6 },
    build: function (v) {
      var pH = v.pH;
      var acid = pH < 7;
      var neutral = Math.abs(pH - 7) < 0.05;
      /* 石蕊的颜色随 pH 变化 */
      var hue = neutral ? 265 : (pH < 7 ? 265 - (7 - pH) * 22 : 265 + (pH - 7) * 14);
      if (hue < 0) hue = 0; if (hue > 340) hue = 340;
      var facts = [
        { label: f('溶液酸碱性', 'Acidity'), value: f(neutral ? '中性' : (acid ? '酸性' : '碱性'), neutral ? 'neutral' : (acid ? 'acidic' : 'alkaline')) },
        { label: f('pH 的含义', 'What pH means'), value: f('pH < 7 显酸性，pH = 7 显中性，pH > 7 显碱性', 'pH < 7 is acidic, pH = 7 neutral, pH > 7 alkaline') },
        { label: f('石蕊的颜色', 'Litmus colour'), value: f(pH < 7 ? '石蕊变红' : (pH > 7 ? '石蕊变蓝' : '石蕊呈紫色'), pH < 7 ? 'litmus turns red' : (pH > 7 ? 'litmus turns blue' : 'litmus stays purple')) },
        { label: f('pH 每差 1', 'One pH unit'), value: f('氢离子浓度相差 10 倍', 'the hydrogen ion concentration differs by a factor of 10') },
        { label: f('稀释', 'Dilution'), value: f('加水稀释酸性减弱，pH 变大（无限接近 7 但不会超过）', 'diluting an acid raises the pH towards 7 without reaching it') }
      ];
      return {
        view: { xMin: 0, xMax: 14, yMin: -6, yMax: 6 },
        shapes: [{ type: 'line', points: [[0, 0], [14, 0]], color: 'c3', width: 3 }],
        markers: [{ x: pH, y: 0, r: 8, color: 'c4' }],
        labels: [
          { x: pH, y: 0, label: f('pH ' + fmt(pH), 'pH ' + fmt(pH)), align: 'center', dx: 0, dy: -14, color: 'c4', bold: true },
          { x: 0, y: 0, label: f('酸性', 'acidic'), align: 'center', dx: 0, dy: 16, color: 'c1' },
          { x: 7, y: 0, label: f('中性', 'neutral'), align: 'center', dx: 0, dy: 16, color: 'c3' },
          { x: 14, y: 0, label: f('碱性', 'alkaline'), align: 'center', dx: 0, dy: 16, color: 'c2' }
        ],
        axisLabels: { x: 'pH' },
        facts: facts
      };
    }
  };

  /* ---------- 中和滴定曲线 ---------- */
  FAMILIES.titration = {
    params: [
      { key: 'V', min: 0, max: 40, step: 0.1, value: 20, label: f('滴入碱的体积 V (mL)', 'volume of base added V (mL)') }
    ],
    view: { xMin: 0, xMax: 40, yMin: 0, yMax: 14 },
    build: function (v) {
      var V = v.V;
      var Ve = 20;                              /* 等量点 */
      var pH;
      if (V < Ve) {
        pH = -Math.log10(V / Ve * 0.1);
      } else if (V === Ve) {
        pH = 7;
      } else {
        pH = 7 + Math.log10((V - Ve) / Ve * 0.1);
      }
      if (pH < 0) pH = 0; if (pH > 14) pH = 14;
      var facts = [
        { label: f('当前 pH', 'Current pH'), value: f(fmt(pH), fmt(pH)) },
        { label: f('等量点', 'Equivalence point'), value: f('V = ' + fmt(Ve) + ' mL 时 pH = 7（强酸强碱）', 'at V = ' + fmt(Ve) + ' mL the pH is 7 (strong acid, strong base)') },
        { label: f('突跃范围', 'The jump'), value: f('约 ' + fmt(Ve - 1) + ' ~ ' + fmt(Ve + 1) + ' mL 之间 pH 急剧变化', 'the pH changes sharply between about ' + fmt(Ve - 1) + ' and ' + fmt(Ve + 1) + ' mL') },
        { label: f('指示剂选择', 'Choosing an indicator'), value: f('看突跃范围里包含哪种指示剂的变色范围（酚酞 8.2~10.0、甲基橙 3.1~4.4）', 'pick an indicator whose colour-change range falls inside the jump (phenolphthalein 8.2–10.0, methyl orange 3.1–4.4)') }
      ];
      var pts = [];
      for (var x = 0; x <= 40; x += 0.4) {
        var y;
        if (x < Ve) y = -Math.log10(x / Ve * 0.1);
        else if (x === Ve) y = 7;
        else y = 7 + Math.log10((x - Ve) / Ve * 0.1);
        pts.push([x, Math.max(0, Math.min(14, y))]);
      }
      return {
        view: { xMin: 0, xMax: 40, yMin: 0, yMax: 14 },
        curves: [{ points: pts, color: 'c1', label: f('滴定曲线', 'titration curve') }],
        guides: [{ kind: 'vline', at: Ve }],
        markers: [{ x: V, y: pH }],
        labels: [{ x: V, y: pH, label: f(fmt(pH), fmt(pH)), dx: 8, dy: -6 }],
        axisLabels: { x: 'V (mL)', y: 'pH' },
        facts: facts
      };
    }
  };

  /* ---------- 化学反应速率 ---------- */
  FAMILIES.rateCurve = {
    params: [
      { key: 'c', min: 0.1, max: 2, step: 0.05, value: 1, label: f('浓度倍数', 'concentration factor') },
      { key: 'T', min: 20, max: 100, step: 1, value: 40, label: f('温度 T (°C)', 'temperature T (°C)') }
    ],
    view: { xMin: 0, xMax: 100, yMin: 0, yMax: 100 },
    build: function (v) {
      var c = v.c, T = v.T;
      /* 速率随浓度上升，随温度上升更明显（阿伦尼乌斯式的示意） */
      function rate(cc, tt) {
        return Math.min(99, cc * Math.pow(2, (tt - 20) / 20) * 6);
      }
      var pts = [];
      for (var x = 0; x <= 100; x += 1) pts.push([x, rate(c, T)]);
      var base = [];
      for (var x2 = 0; x2 <= 100; x2 += 1) base.push([x2, rate(1, 20)]);
      var facts = [
        { label: f('浓度的影响', 'Effect of concentration'), value: f('浓度越大，反应越快（分子碰撞机会增多）', 'a higher concentration means faster collisions and a faster reaction') },
        { label: f('温度的影响', 'Effect of temperature'), value: f('温度每升高 10 °C，速率约增大到原来的 2~4 倍', 'each 10 °C rise roughly doubles or triples the rate') },
        { label: f('为什么温度影响大', 'Why temperature matters most'), value: f('升温时活化分子百分数增大，图中曲线变陡', 'raising the temperature increases the fraction of molecules that can react, so the curve gets steeper') },
        { label: f('催化剂', 'A catalyst'), value: f('降低活化能，速率变快，但平衡不移动', 'it lowers the activation energy; the reaction speeds up but the equilibrium stays put') }
      ];
      return {
        view: { xMin: 0, xMax: 100, yMin: 0, yMax: 100 },
        curves: [
          { points: pts, color: 'c1', label: f('当前条件', 'the current conditions') },
          { points: base, color: 'c3', dashed: true, label: f('常温、低浓度', 'room temperature, low concentration') }
        ],
        axisLabels: { x: '反应时间', y: '反应速率' },
        facts: facts
      };
    }
  };

  /* ---------- 金属活动性顺序与置换 ---------- */
  FAMILIES.metalActivity = {
    params: [
      { key: 'metal', options: [0, 1, 2, 3], value: 0, label: f('放入的金属', 'metal placed in the solution') }
    ],
    view: { xMin: -14, xMax: 14, yMin: -9, yMax: 9, square: true },
    build: function (v) {
      /* 顺序：K Ca Na Mg Al Zn Fe Sn Pb (H) Cu Hg Ag Pt Au */
      var METALS = [
        { zh: 'Mg（镁）', en: 'Mg', pos: 3 },
        { zh: 'Zn（锌）', en: 'Zn', pos: 5 },
        { zh: 'Fe（铁）', en: 'Fe', pos: 6 },
        { zh: 'Cu（铜）', en: 'Cu', pos: 10 }
      ];
      var SOLUTIONS = [
        { zh: 'MgSO₄ 溶液', en: 'MgSO₄ solution' },
        { zh: 'ZnSO₄ 溶液', en: 'ZnSO₄ solution' },
        { zh: 'FeSO₄ 溶液', en: 'FeSO₄ solution' },
        { zh: 'CuSO₄ 溶液', en: 'CuSO₄ solution' }
      ];
      var m = METALS[v.metal], s = SOLUTIONS[v.metal];
      var reacts = m.pos < s.pos;             /* 金属在溶液金属之前 → 能置换 */
      var facts = [
        { label: f('金属活动性顺序', 'Activity series'), value: f('K Ca Na Mg Al Zn Fe Sn Pb (H) Cu Hg Ag Pt Au', 'K Ca Na Mg Al Zn Fe Sn Pb (H) Cu Hg Ag Pt Au') },
        { label: f('能否反应', 'Does it react'), value: f(reacts ? '能：金属把溶液中的金属置换出来' : '不能：金属在溶液中的金属之后', reacts ? 'yes: the metal displaces the one in solution' : 'no: it sits below the metal in solution in the series') },
        { label: f('现象', 'What you see'), value: f(reacts ? '固体表面覆盖一层新金属，溶液由蓝色逐渐变浅' : '无明显现象', reacts ? 'a layer of new metal forms and the blue solution fades' : 'nothing obvious happens') },
        { label: f('规律', 'The rule'), value: f('前面的金属能把后面的金属从其盐溶液中置换出来', 'a metal higher in the series displaces a lower one from its salt solution') }
      ];
      var markers = [];
      var labels = [];
      var shapes = [];
      /* 左边金属块 */
      shapes.push({ type: 'poly', points: [[-10, -1.6], [-6.4, -1.6], [-6.4, 1.6], [-10, 1.6]], closed: true, fill: true, color: 'c1' });
      labels.push({ x: -8.2, y: 0, label: f(m.zh, m.en), align: 'center', dx: 0, dy: 4, color: 'c1', bold: true });
      /* 右边烧杯 */
      shapes.push({ type: 'poly', points: [[1, -4], [8, -4], [8, 3], [1, 3]], closed: true, color: 'c3', width: 2 });
      shapes.push({ type: 'poly', points: [[1.3, -3.2], [7.7, -3.2], [7.7, 2.4], [1.3, 2.4]], closed: true, fill: true, color: 'c2' });
      labels.push({ x: 4.5, y: -0.4, label: f(s.zh, s.en), align: 'center', dx: 0, dy: 4, color: 'c2' });
      if (reacts) {
        markers.push({ x: 2.2, y: 2, r: 4, color: 'c4' });
        markers.push({ x: 3.4, y: 1.2, r: 4, color: 'c4' });
        labels.push({ x: 2.8, y: 3.4, label: f('置换出的金属', 'the metal that comes out'), align: 'center', dx: 0, dy: 0, color: 'c4' });
      } else {
        labels.push({ x: 4.5, y: 3.6, label: f('无明显现象', 'nothing happens'), align: 'center', dx: 0, dy: 0, color: 'c3' });
      }
      return {
        view: { xMin: -14, xMax: 14, yMin: -9, yMax: 9, square: true },
        shapes: shapes,
        markers: markers,
        labels: labels,
        facts: facts
      };
    }
  };

  /* ---------- 氧化还原：电子转移 ---------- */
  FAMILIES.redox = {
    params: [
      { key: 'n', options: [1, 2, 3], value: 2, label: f('失去/得到电子数', 'electrons lost or gained') }
    ],
    view: { xMin: -14, xMax: 14, yMin: -9, yMax: 9, square: true },
    build: function (v) {
      var n = v.n;
      var facts = [
        { label: f('失电子', 'Losing electrons'), value: f('化合价升高，被氧化，是还原剂', 'the oxidation state rises: the substance is oxidised and acts as the reducing agent') },
        { label: f('得电子', 'Gaining electrons'), value: f('化合价降低，被还原，是氧化剂', 'the oxidation state falls: the substance is reduced and acts as the oxidising agent') },
        { label: f('升失氧', 'The rule'), value: f('化合价升高失电子，被氧化；降低得电子，被还原', 'rising oxidation state means losing electrons (oxidation); falling means gaining them (reduction)') },
        { label: f('电子守恒', 'Conservation of electrons'), value: f('得电子总数 = 失电子总数', 'the electrons gained equal the electrons lost') }
      ];
      var shapes = [];
      var markers = [];
      var labels = [];
      /* 左边还原剂失电子 */
      shapes.push({ type: 'circle', center: [-7, 0], radius: 2.6, color: 'c1', width: 2.4 });
      labels.push({ x: -7, y: 0, label: f('Fe', 'Fe'), align: 'center', dx: 0, dy: 4, color: 'c1', bold: true });
      for (var i = 0; i < n; i++) {
        markers.push({ x: -7 + (i - (n - 1) / 2) * 1.4, y: 4.2, r: 3, color: 'c4' });
      }
      labels.push({ x: -7, y: 6.4, label: f('失去 ' + n + ' 个电子', 'loses ' + n + ' electrons'), align: 'center', dx: 0, dy: 0, color: 'c4' });
      /* 箭头 */
      shapes.push({ type: 'line', points: [[-4, 0], [4, 0]], color: 'c3', width: 1.6, dashed: true });
      /* 右边氧化剂得电子 */
      shapes.push({ type: 'circle', center: [7, 0], radius: 3, color: 'c2', width: 2.4 });
      labels.push({ x: 7, y: 0, label: f('Cu²⁺', 'Cu²⁺'), align: 'center', dx: 0, dy: 4, color: 'c2', bold: true });
      for (var k = 0; k < n; k++) {
        markers.push({ x: 7 + (k - (n - 1) / 2) * 1.4, y: -4.2, r: 3, color: 'c4' });
      }
      labels.push({ x: 7, y: -6.4, label: f('得到 ' + n + ' 个电子', 'gains ' + n + ' electrons'), align: 'center', dx: 0, dy: 0, color: 'c4' });
      return {
        view: { xMin: -14, xMax: 14, yMin: -9, yMax: 9, square: true },
        shapes: shapes,
        markers: markers,
        labels: labels,
        facts: facts
      };
    }
  };

  /* ================================================================
   * 高中
   * ================================================================ */

  /* ---------- 元素周期律：原子半径与电负性 ---------- */
  FAMILIES.periodicTrend = {
    params: [
      { key: 'group', min: 1, max: 18, step: 1, value: 1, unit: 'count', label: f('族序数', 'group number') },
      { key: 'period', min: 1, max: 4, step: 1, value: 2, unit: 'count', label: f('周期数', 'period number') }
    ],
    view: { xMin: 0, xMax: 19, yMin: 0, yMax: 5 },
    build: function (v) {
      var g = v.group, p = v.period;
      /* 原子半径：同周期从左到右变小，同主族从上到下变大 */
      var radius = 1.1 - (g - 1) * 0.035 + (p - 1) * 0.22;
      var en = g <= 2 ? 2.2 + (p - 1) * 0.1 : (3.0 - (g - 3) * 0.075 + (p - 1) * 0.12);
      var facts = [
        { label: f('原子半径', 'Atomic radius'), value: f(fmt(radius) + '（相对大小）', fmt(radius) + ' (relative)') },
        { label: f('同周期规律', 'Across a period'), value: f('从左到右原子半径逐渐减小（核电荷增大，层数不变）', 'the radius shrinks from left to right (more nuclear charge, same number of shells)') },
        { label: f('同主族规律', 'Down a group'), value: f('从上到下原子半径逐渐增大（电子层增多）', 'the radius grows down a group (more shells)') },
        { label: f('电负性', 'Electronegativity'), value: f(fmt(en) + '（同周期从左到右增大）', fmt(en) + ' (it grows from left to right across a period)') },
        { label: f('金属性非金属性', 'Metallic vs non-metallic'), value: f('同周期从左到右金属性减弱、非金属性增强', 'across a period the metallic character fades and the non-metallic one grows') }
      ];
      var cells = [];
      for (var row = 1; row <= 4; row++) {
        for (var col = 1; col <= 18; col++) {
          if (row > 2 && (col === 1 || col === 2)) continue;   /* 主族位置简化 */
          var isSel = (row === p && col === g);
          cells.push({
            type: 'poly',
            points: [[col - 0.42, 5 - row - 0.42], [col + 0.42, 5 - row - 0.42], [col + 0.42, 5 - row + 0.42], [col - 0.42, 5 - row + 0.42]],
            closed: true,
            fill: isSel,
            color: isSel ? 'c4' : 'c3',
            width: isSel ? 2.6 : 1
          });
        }
      }
      return {
        view: { xMin: 0, xMax: 19, yMin: 0, yMax: 5 },
        shapes: cells,
        markers: [{ x: g, y: 5 - p, r: 6, color: 'c4' }],
        labels: [{ x: g, y: 5 - p, label: f('第 ' + fmt(p) + ' 周期 第 ' + fmt(g) + ' 族', 'period ' + fmt(p) + ', group ' + fmt(g)), align: 'center', dx: 0, dy: 20, color: 'c4', bold: true }],
        facts: facts
      };
    }
  };

  /* ---------- 化学平衡：勒夏特列原理 ---------- */
  FAMILIES.equilibrium = {
    params: [
      { key: 'shift', options: [-1, 0, 1], value: 1, label: f('施加的影响（加压/升温/加反应物）', 'the disturbance applied') },
      { key: 'progress', min: 0, max: 100, step: 1, value: 50, label: f('反应进度 (%)', 'reaction progress (%)') }
    ],
    view: { xMin: 0, xMax: 100, yMin: 0, yMax: 100 },
    build: function (v) {
      var shift = v.shift;
      var prog = v.progress;
      /* 平衡常数不变：温度变则 K 变；这里演示的是「平衡移动」 */
      var facts = [
        { label: f('勒夏特列原理', "Le Chatelier's principle"), value: f('如果改变影响平衡的一个条件，平衡就向能够减弱这种改变的方向移动', 'if a condition affecting the equilibrium is changed, the equilibrium shifts to oppose that change') },
        { label: f('当前平衡', 'The current equilibrium'), value: f(shift === 0 ? '正向进行到底（不可逆反应）' : '正向与逆向速率相等，处于动态平衡', shift === 0 ? 'the reaction has gone to completion (it is irreversible)' : 'forward and reverse rates are equal: a dynamic equilibrium') },
        { label: f('加压的影响', 'Effect of pressure'), value: f('气体分子数减少的方向移动（N₂ + 3H₂ ⇌ 2NH₃ 向右）', 'it shifts towards fewer gas molecules (N₂ + 3H₂ ⇌ 2NH₃ goes right)') },
        { label: f('升温的影响', 'Effect of temperature'), value: f('吸热反应正向移动（升温利于吸热方向）', 'towards the endothermic direction (heating favours the endothermic side)') },
        { label: f('催化剂', 'A catalyst'), value: f('同等程度改变正逆反应速率，平衡不移动', 'it speeds up both directions equally, so the equilibrium does not shift') }
      ];
      /* 正、逆反应速率随时间变化，交点就是平衡 */
      var forward = [], reverse = [];
      for (var t = 0; t <= 100; t += 1) {
        var p = t / 100;
        var fwd = 60 * Math.exp(-Math.pow((p - prog / 100) / 0.28, 2));
        var rev = 60 * Math.exp(-Math.pow((p - (100 - prog) / 100) / 0.28, 2));
        if (shift > 0) { fwd *= 1.35; rev *= 0.8; }
        if (shift < 0) { fwd *= 0.8; rev *= 1.35; }
        forward.push([t, fwd]);
        reverse.push([t, rev]);
      }
      return {
        view: { xMin: 0, xMax: 100, yMin: 0, yMax: 100 },
        curves: [
          { points: forward, color: 'c1', label: f('正反应速率', 'forward rate') },
          { points: reverse, color: 'c2', label: f('逆反应速率', 'reverse rate') }
        ],
        axisLabels: { x: '反应时间', y: '速率' },
        facts: facts
      };
    }
  };

  /* ---------- 电化学：原电池 ---------- */
  FAMILIES.galvanicCell = {
    params: [
      { key: 'E1', min: 0.1, max: 2, step: 0.05, value: 0.8, label: f('正极电极电势 E₁ (V)', 'potential of electrode 1 (V)') },
      { key: 'E2', min: -1, max: 1, step: 0.05, value: -0.3, label: f('负极电极电势 E₂ (V)', 'potential of electrode 2 (V)') },
      { key: 'salt', options: ['NaCl', 'CuSO4'], value: 'NaCl', label: f('电解质溶液', 'electrolyte solution') }
    ],
    view: { xMin: -14, xMax: 14, yMin: -9, yMax: 9, square: true },
    build: function (v) {
      var E1 = v.E1, E2 = v.E2;
      var E = E1 - E2;
      var works = E > 0;
      var facts = [
        { label: f('电动势', 'EMF'), value: f('E = E正 − E负 = ' + fmt(E1) + ' − (' + fmt(E2) + ') = ' + fmt(E) + ' V', 'E = E+ − E− = ' + fmt(E1) + ' − (' + fmt(E2) + ') = ' + fmt(E) + ' V') },
        { label: f('电子流向', 'Electron flow'), value: f(works ? '负极 → 外电路 → 正极（用导线）' : 'E 差为负，这个装置不能对外供电', works ? 'negative electrode → external circuit → positive electrode' : 'a negative E means this arrangement cannot drive a current') },
        { label: f('电流方向', 'Current direction'), value: f(works ? '与电子流向相反：正极 → 负极' : '—', works ? 'opposite to the electrons: positive → negative' : '—') },
        { label: f('电解质的作用', 'Role of the electrolyte'), value: f(v.salt === 'NaCl' ? 'NaCl 溶液提供离子，让电路能通' : 'CuSO₄ 溶液既导电又能参与反应', v.salt === 'NaCl' ? 'the NaCl solution supplies ions so the circuit can conduct' : 'the CuSO₄ solution conducts and takes part in the reaction') },
        { label: f('能量转化', 'Energy change'), value: f('化学能 → 电能', 'chemical energy → electrical energy') }
      ];
      var shapes = [];
      var vectors = [];
      var labels = [];
      /* 左电极（负极），右电极（正极） */
      shapes.push({ type: 'poly', points: [[-9, -2.4], [-6.6, -2.4], [-6.6, 2.4], [-9, 2.4]], closed: true, fill: true, color: 'c1' });
      shapes.push({ type: 'poly', points: [[6.6, -2.4], [9, -2.4], [9, 2.4], [6.6, 2.4]], closed: true, fill: true, color: 'c2' });
      labels.push({ x: -7.8, y: 0, label: f('负极', 'anode'), align: 'center', dx: 0, dy: 4, color: 'c1', bold: true });
      labels.push({ x: 7.8, y: 0, label: f('正极', 'cathode'), align: 'center', dx: 0, dy: 4, color: 'c2', bold: true });
      /* 电解质槽 */
      shapes.push({ type: 'poly', points: [[-6, -5.4], [6, -5.4], [6, 5.4], [-6, 5.4]], closed: true, color: 'c3', width: 2 });
      shapes.push({ type: 'poly', points: [[-5.6, -5], [5.6, -5], [5.6, 5], [-5.6, 5]], closed: true, fill: true, color: 'c4' });
      labels.push({ x: 0, y: -3.6, label: f(v.salt + ' 溶液', v.salt + ' solution'), align: 'center', dx: 0, dy: 0, color: 'c4' });
      /* 外电路与电子流 */
      shapes.push({ type: 'line', points: [[-7.8, 2.4], [-7.8, 7], [7.8, 7], [7.8, 2.4]], color: 'c3', width: 2 });
      if (works) {
        vectors.push({ from: [-7, 7], to: [7, 7], color: 'c1', width: 2.6 });
        labels.push({ x: 0, y: 7, label: f('电子 e⁻ 流向', 'electron flow'), align: 'center', dx: 0, dy: -6, color: 'c1' });
        labels.push({ x: 0, y: -7.4, label: f('E = ' + fmt(E) + ' V', 'E = ' + fmt(E) + ' V'), align: 'center', dx: 0, dy: 0, color: 'c4', bold: true });
      }
      return {
        view: { xMin: -14, xMax: 14, yMin: -9, yMax: 9, square: true },
        shapes: shapes,
        vectors: vectors,
        labels: labels,
        facts: facts
      };
    }
  };

  /* ---------- 有机物：甲烷、乙烯、苯的结构 ---------- */
  FAMILIES.organicStructures = {
    params: [
      { key: 'molecule', options: ['CH4', 'C2H4', 'C6H6'], value: 'CH4', label: f('分子', 'molecule') }
    ],
    view: { xMin: -12, xMax: 12, yMin: -9, yMax: 9, square: true },
    build: function (v) {
      var shapes = [], markers = [], labels = [];
      var facts;
      if (v.molecule === 'CH4') {
        /* 正四面体 */
        var c = [0, 0];
        var dirs = [[-1, 0.55], [1, 0.55], [-0.45, -0.9], [0.45, -0.9]];
        var hs = [[-3.4, 1.9], [3.4, 1.9], [-1.6, -3.1], [1.6, -3.1]];
        for (var i = 0; i < 4; i++) {
          shapes.push({ type: 'line', points: [c, hs[i]], color: 'c3', width: 1.8 });
          markers.push({ x: hs[i][0], y: hs[i][1], r: 4.5, color: 'c1' });
        }
        markers.push({ x: 0, y: 0, r: 6, color: 'c2' });
        labels.push({ x: 0, y: 0, label: f('C', 'C'), align: 'center', dx: 0, dy: 4, color: 'c2', bold: true });
        facts = [
          { label: f('空间构型', 'Shape'), value: f('正四面体（4 个 C—H 键完全等长）', 'regular tetrahedron (all four C–H bonds are equal)') },
          { label: f('键角', 'Bond angle'), value: f('约 109°28′', 'about 109°28′') },
          { label: f('取代反应', 'Substitution'), value: f('CH₄ + Cl₂ → CH₃Cl + HCl（光照下）', 'CH₄ + Cl₂ → CH₃Cl + HCl (in light)') }
        ];
      } else if (v.molecule === 'C2H4') {
        /* 乙烯：平面结构 */
        shapes.push({ type: 'line', points: [[-1.2, 0], [1.2, 0]], color: 'c3', width: 3 });
        shapes.push({ type: 'line', points: [[-1.2, 0.7], [1.2, 0.7]], color: 'c3', width: 3 });
        markers.push({ x: -1.2, y: 0, r: 5.5, color: 'c2' });
        markers.push({ x: 1.2, y: 0, r: 5.5, color: 'c2' });
        labels.push({ x: -1.2, y: 0, label: f('C', 'C'), align: 'center', dx: 0, dy: 4, color: 'c2', bold: true });
        labels.push({ x: 1.2, y: 0, label: f('C', 'C'), align: 'center', dx: 0, dy: 4, color: 'c2', bold: true });
        var hs = [[-4, 1.4], [-4, -1.4], [4, 1.4], [4, -1.4]];
        for (var k = 0; k < 4; k++) {
          shapes.push({ type: 'line', points: [[k < 2 ? -1.2 : 1.2, k % 2 ? -1.4 : 1.4], hs[k]], color: 'c3', width: 1.6 });
          markers.push({ x: hs[k][0], y: hs[k][1], r: 4.5, color: 'c1' });
        }
        facts = [
          { label: f('结构', 'Structure'), value: f('含有一个碳碳双键，所有原子共平面', 'it has a carbon–carbon double bond and all the atoms lie in one plane') },
          { label: f('键角', 'Bond angle'), value: f('约 120°', 'about 120°') },
          { label: f('加成反应', 'Addition'), value: f('CH₂=CH₂ + Br₂ → CH₂Br—CH₂Br（褪色）', 'CH₂=CH₂ + Br₂ → CH₂Br—CH₂Br (the colour fades)') }
        ];
      } else {
        /* 苯：平面正六边形 */
        var r = 3.6;
        var hex = [];
        for (var i2 = 0; i2 < 6; i2++) {
          var a = Math.PI / 2 + i2 * Math.PI / 3;
          hex.push([r * Math.cos(a), r * Math.sin(a)]);
        }
        shapes.push({ type: 'poly', points: hex, closed: true, color: 'c3', width: 2.4 });
        shapes.push({ type: 'circle', center: [0, 0], radius: 1.9, color: 'c3', width: 1.6 });
        for (var j = 0; j < 6; j++) {
          markers.push({ x: hex[j][0], y: hex[j][1], r: 4.5, color: 'c2' });
        }
        facts = [
          { label: f('结构', 'Structure'), value: f('平面正六边形，碳碳键完全等同（介于单键和双键之间）', 'a planar regular hexagon; all the carbon–carbon bonds are equivalent') },
          { label: f('键角', 'Bond angle'), value: f('120°', '120°') },
          { label: f('特征', 'Its character'), value: f('难取代、易取代、易燃烧、不能使酸性高锰酸钾褪色', 'hard to substitute, easy to substitute, burns easily, and does not decolourise acidified permanganate') }
        ];
      }
      return {
        view: { xMin: -12, xMax: 12, yMin: -9, yMax: 9, square: true },
        shapes: shapes,
        markers: markers,
        labels: labels,
        facts: facts
      };
    }
  };

  /* ---------- 物质的量：摩尔与粒子数 ---------- */
  FAMILIES.mole = {
    params: [
      { key: 'n', min: 0.1, max: 5, step: 0.1, value: 1.5, label: f('物质的量 n (mol)', 'amount n (mol)') },
      { key: 'mass', min: 1, max: 200, step: 1, value: 54, label: f('质量 m (g)', 'mass m (g)') }
    ],
    view: { xMin: 0, xMax: 10, yMin: 0, yMax: 10, square: true },
    build: function (v) {
      var n = v.n, m = v.mass;
      var M = m / n;                             /* 摩尔质量 */
      var N = n * R_AVOGADRO;
      var facts = [
        { label: f('摩尔质量', 'Molar mass'), value: f('M = m/n = ' + fmt(m) + '/' + fmt(n) + ' = ' + fmt(M) + ' g/mol', 'M = m/n = ' + fmt(m) + '/' + fmt(n) + ' = ' + fmt(M) + ' g/mol') },
        { label: f('粒子数', 'Number of particles'), value: f('N = n·Nₐ = ' + fmt(n) + '×6.02×10²³ ≈ ' + N.toExponential(2) + ' 个', 'N = n·Nₐ = ' + fmt(n) + '×6.02×10²³ ≈ ' + N.toExponential(2)) },
        { label: f('阿伏加德罗常数', "Avogadro's constant"), value: f('1 mol 任何微粒都含 6.02×10²³ 个', 'one mole of any particles contains 6.02×10²³ of them') },
        { label: f('物质的量', 'Amount of substance'), value: f('n = m/M = N/Nₐ = V/Vₘ', 'n = m/M = N/Nₐ = V/Vₘ') }
      ];
      /* 画一摩尔：12 个粒子代表 6.02×10²³ */
      var markers = [];
      for (var i = 0; i < 12; i++) {
        var col = i % 4, row = Math.floor(i / 4);
        markers.push({ x: 1.4 + col * 1.7, y: 6.4 - row * 1.7, r: 5, color: i % 2 ? 'c1' : 'c2' });
      }
      return {
        view: { xMin: 0, xMax: 10, yMin: 0, yMax: 10, square: true },
        markers: markers,
        labels: [
          { x: 3.5, y: 8.4, label: f('1 mol 约 ' + N.toExponential(2) + ' 个粒子', '1 mol ≈ ' + N.toExponential(2) + ' particles'), align: 'center', dx: 0, dy: 0, color: 'c3' },
          { x: 3.5, y: 1.4, label: f('每个点代表 ' + (N / 12).toExponential(2) + ' 个', 'each dot stands for ' + (N / 12).toExponential(2)), align: 'center', dx: 0, dy: 0, color: 'c3' }
        ],
        facts: facts
      };
    }
  };

  /* ---------- 焓变与盖斯定律：能量图 ---------- */
  FAMILIES.enthalpy = {
    params: [
      { key: 'dH', min: -300, max: 300, step: 10, value: -150, label: f('反应热 ΔH (kJ/mol)', 'enthalpy change ΔH (kJ/mol)') },
      { key: 'Ea', min: 20, max: 200, step: 10, value: 120, label: f('正反应活化能 Ea (kJ/mol)', 'activation energy Ea (kJ/mol)') }
    ],
    view: { xMin: 0, xMax: 100, yMin: -100, yMax: 120 },
    build: function (v) {
      var dH = v.dH, Ea = v.Ea;
      var start = 0, peak = Ea, end = dH;
      var pts = [];
      for (var t = 0; t <= 50; t += 0.5) pts.push([t, start + (peak - start) * Math.sin(t / 50 * Math.PI / 2)]);
      var pts2 = [];
      for (var t2 = 50; t2 <= 100; t2 += 0.5) pts2.push([t2, peak + (end - peak) * (t2 - 50) / 50]);
      var facts = [
        { label: f('反应热', 'Enthalpy change'), value: f('ΔH = ' + fmt(dH) + ' kJ/mol（' + (dH < 0 ? '放热反应' : '吸热反应') + '）', 'ΔH = ' + fmt(dH) + ' kJ/mol (' + (dH < 0 ? 'exothermic' : 'endothermic') + ')') },
        { label: f('活化能', 'Activation energy'), value: f('Ea = ' + fmt(Ea) + ' kJ/mol（正反应）', 'Ea = ' + fmt(Ea) + ' kJ/mol (forward)') },
        { label: f('逆反应活化能', 'Reverse activation energy'), value: f('Ea′ = Ea − ΔH = ' + fmt(Ea - dH) + ' kJ/mol', 'Ea′ = Ea − ΔH = ' + fmt(Ea - dH) + ' kJ/mol') },
        { label: f('盖斯定律', "Hess's law"), value: f('反应热只和始态、末态有关，与路径无关', 'the enthalpy change depends only on the start and end, not on the path') },
        { label: f('催化剂', 'A catalyst'), value: f('只降低活化能（Ea 变矮），不改变 ΔH', 'it lowers the activation energy without changing ΔH') }
      ];
      return {
        view: { xMin: 0, xMax: 100, yMin: -100, yMax: 120 },
        curves: [
          { points: pts, color: 'c1', label: f('正反应', 'forward') },
          { points: pts2, color: 'c1', label: '' }
        ],
        shapes: [{ type: 'line', points: [[0, 0], [100, 0]], color: 'c3', width: 1.4, dashed: true }],
        markers: [{ x: 50, y: peak }, { x: 100, y: end }, { x: 0, y: 0 }],
        labels: [
          { x: 50, y: peak, label: f('活化能 Ea', 'Ea'), align: 'center', dx: 0, dy: -8, color: 'c4' },
          { x: 100, y: end, label: f('生成物', 'products'), align: 'right', dx: -6, dy: 14, color: 'c2' },
          { x: 0, y: 0, label: f('反应物', 'reactants'), dx: 6, dy: 14, color: 'c1' }
        ],
        axisLabels: { x: '反应进程', y: '能量' },
        facts: facts
      };
    }
  };

  /* ---------- 晶体结构与晶胞 ---------- */
  FAMILIES.crystal = {
    params: [
      { key: 'type', options: ['nacl', 'diamond'], value: 'nacl', label: f('晶体类型', 'crystal type') }
    ],
    view: { xMin: -10, xMax: 10, yMin: -10, yMax: 10, square: true },
    build: function (v) {
      var shapes = [], markers = [], labels = [];
      if (v.type === 'nacl') {
        /* NaCl 晶胞：Cl⁻ 在顶点和面心，Na⁺ 在棱心和体心 */
        var cl = [[-6, -6, 6, 6]];
        var corners = [[-6, -6], [6, -6], [6, 6], [-6, 6]];
        var edges = [[0, -6], [6, 0], [0, 6], [-6, 0]];
        var faceC = [[0, 0]];
        corners.forEach(function (p) { markers.push({ x: p[0], y: p[1], r: 5, color: 'c2' }); });
        faceC.forEach(function (p) { markers.push({ x: p[0], y: p[1], r: 5, color: 'c2' }); });
        edges.forEach(function (p) { markers.push({ x: p[0], y: p[1], r: 4, color: 'c1' }); });
        markers.push({ x: 0, y: 0, r: 4, color: 'c1' });
        shapes.push({ type: 'poly', points: [[-6, -6], [6, -6], [6, 6], [-6, 6]], closed: true, color: 'c3', width: 1.6 });
        labels.push({ x: -6, y: -7.6, label: f('Cl⁻', 'Cl⁻'), color: 'c2', dx: 0, dy: 0 });
        labels.push({ x: 0, y: 1.4, label: f('Na⁺', 'Na⁺'), color: 'c1', dx: 0, dy: 0 });
        labels.push({ x: 0, y: 8, label: f('NaCl 晶胞', 'the NaCl unit cell'), align: 'center', dx: 0, dy: 0, color: 'c3' });
      } else {
        /* 金刚石：碳原子构成正四面体网络 */
        var pts = [[0, 0], [-4.5, -2.6], [4.5, -2.6], [0, 4.5]];
        for (var i = 0; i < 4; i++) {
          for (var j = i + 1; j < 4; j++) {
            shapes.push({ type: 'line', points: [pts[i], pts[j]], color: 'c3', width: 1.4 });
          }
        }
        pts.forEach(function (p) { markers.push({ x: p[0], y: p[1], r: 5.5, color: 'c1' }); });
        labels.push({ x: 0, y: 7.6, label: f('金刚石：每个 C 与 4 个 C 成键', 'diamond: each C bonds to 4 others'), align: 'center', dx: 0, dy: 0, color: 'c3' });
      }
      var facts = v.type === 'nacl' ? [
        { label: f('晶体类型', 'Type'), value: f('离子晶体：由 Na⁺ 和 Cl⁻ 构成', 'ionic crystal, made of Na⁺ and Cl⁻') },
        { label: f('粒子间作用力', 'Force between particles'), value: f('静电作用（阴、阳离子间的吸引力）', 'electrostatic attraction between the ions') },
        { label: f('熔点', 'Melting point'), value: f('较高（需要克服静电作用）', 'fairly high (the attraction must be overcome)') },
        { label: f('在熔融状态', 'In the molten state'), value: f('能导电，因为离子可以自由移动', 'it conducts, because the ions are free to move') }
      ] : [
        { label: f('晶体类型', 'Type'), value: f('原子晶体（共价晶体）：碳原子以共价键相连', 'atomic crystal: carbon atoms linked by covalent bonds') },
        { label: f('粒子间作用力', 'Force between particles'), value: f('共价键（很强）', 'covalent bonds (very strong)') },
        { label: f('熔点', 'Melting point'), value: f('很高（熔化要破坏大量共价键）', 'very high (melting breaks many covalent bonds)') },
        { label: f('硬度', 'Hardness'), value: f('很大，金刚石是天然存在的最硬物质', 'great — diamond is the hardest natural substance') }
      ];
      return {
        view: { xMin: -10, xMax: 10, yMin: -10, yMax: 10, square: true },
        shapes: shapes,
        markers: markers,
        labels: labels,
        facts: facts
      };
    }
  };

  /* ---------- 电解质在水中的电离（动画） ---------- */
  FAMILIES.ionization = {
    params: [
      { key: 'solute', options: ['NaCl', 'HCl', 'NaOH'], value: 'NaCl', label: f('溶质', 'solute') }
    ],
    view: { xMin: 0, xMax: 20, yMin: 0, yMax: 12, square: true },
    build: function (v, t) {
      var tt = t === undefined ? 0 : t;
      var kind = v.solute;
      var ions = [];
      var facts;
      if (kind === 'NaCl') {
        facts = [
          { label: f('电离方程式', 'Dissociation equation'), value: f('NaCl = Na⁺ + Cl⁻', 'NaCl = Na⁺ + Cl⁻') },
          { label: f('微粒', 'Particles'), value: f('水分子 + Na⁺ + Cl⁻（1:1:1）', 'water molecules plus Na⁺ and Cl⁻ (1:1:1)') },
          { label: f('为什么能导电', 'Why it conducts'), value: f('溶液中有可以自由移动的离子', 'there are free-moving ions in the solution') },
          { label: f('强电解质', 'Strong electrolyte'), value: f('在水中完全电离', 'it dissociates completely in water') }
        ];
        for (var i = 0; i < 8; i++) {
          ions.push({ x: 2 + (i % 4) * 4.4 + Math.sin(tt * 2 + i) * 0.3, y: 3 + Math.floor(i / 4) * 4.6 + Math.cos(tt * 2 + i) * 0.3, r: 5, color: i % 2 ? 'c2' : 'c1', label: i % 2 ? 'Na⁺' : 'Cl⁻' });
        }
      } else if (kind === 'HCl') {
        facts = [
          { label: f('电离方程式', 'Dissociation equation'), value: f('HCl = H⁺ + Cl⁻', 'HCl = H⁺ + Cl⁻') },
          { label: f('溶液酸碱性', 'Acidity'), value: f('酸性：H⁺ 使溶液显酸性', 'acidic: the H⁺ ions make it acidic') },
          { label: f('实质', 'In water'), value: f('HCl + H₂O = H₃O⁺ + Cl⁻', 'HCl + H₂O = H₃O⁺ + Cl⁻') },
          { label: f('强电解质', 'Strong electrolyte'), value: f('在水中完全电离', 'it dissociates completely in water') }
        ];
        for (var k = 0; k < 8; k++) {
          ions.push({ x: 2 + (k % 4) * 4.4 + Math.sin(tt * 2 + k) * 0.3, y: 3 + Math.floor(k / 4) * 4.6 + Math.cos(tt * 2 + k) * 0.3, r: 5, color: k % 2 ? 'c2' : 'c4', label: k % 2 ? 'Cl⁻' : 'H⁺' });
        }
      } else {
        facts = [
          { label: f('电离方程式', 'Dissociation equation'), value: f('NaOH = Na⁺ + OH⁻', 'NaOH = Na⁺ + OH⁻') },
          { label: f('溶液酸碱性', 'Acidity'), value: f('碱性：OH⁻ 使溶液显碱性', 'alkaline: the OH⁻ ions make it alkaline') },
          { label: f('pH', 'pH'), value: f('pH > 7', 'pH > 7') },
          { label: f('强电解质', 'Strong electrolyte'), value: f('在水中完全电离', 'it dissociates completely in water') }
        ];
        for (var m = 0; m < 8; m++) {
          ions.push({ x: 2 + (m % 4) * 4.4 + Math.sin(tt * 2 + m) * 0.3, y: 3 + Math.floor(m / 4) * 4.6 + Math.cos(tt * 2 + m) * 0.3, r: 5, color: m % 2 ? 'c4' : 'c1', label: m % 2 ? 'OH⁻' : 'Na⁺' });
        }
      }
      var markers = [];
      var labels = [];
      ions.forEach(function (ion) {
        markers.push({ x: ion.x, y: ion.y, r: ion.r, color: ion.color });
        labels.push({ x: ion.x, y: ion.y, label: f(ion.label, ion.label), align: 'center', dx: 0, dy: 4, color: ion.color, bold: true });
      });
      return {
        view: { xMin: 0, xMax: 20, yMin: 0, yMax: 12, square: true },
        shapes: [{ type: 'poly', points: [[0.4, 0.4], [19.6, 0.4], [19.6, 11.6], [0.4, 11.6]], closed: true, color: 'c3', width: 2 }],
        markers: markers,
        labels: labels,
        animate: { period: 4 },
        facts: facts
      };
    }
  };

  /* ---------- 元素周期表：结构 ---------- */
  FAMILIES.periodicTable = {
    params: [
      { key: 'Z', min: 1, max: 20, step: 1, value: 8, label: f('原子序数 Z', 'atomic number Z') }
    ],
    view: { xMin: 0, xMax: 19, yMin: 0, yMax: 5 },
    build: function (v) {
      var Z = v.Z;
      var pos = {};
      var period = 0, group = 0;
      for (var i = 1; i <= 20; i++) {
        if (i === 1) { period = 1; group = 1; }
        else if (i === 2) { period = 1; group = 18; }
        else if (i === 3) { period = 2; group = 1; }
        else if (i <= 4) { period = 2; group = i - 2; }
        else if (i <= 10) { period = 2; group = i - 8; }
        else if (i === 11) { period = 3; group = 1; }
        else if (i === 12) { period = 3; group = 2; }
        else if (i <= 18) { period = 3; group = i - 10; }
        else { period = 4; group = i - 18; }
        pos[i] = { period: period, group: group };
      }
      var SYM = { 1: 'H', 2: 'He', 3: 'Li', 4: 'Be', 5: 'B', 6: 'C', 7: 'N', 8: 'O', 9: 'F', 10: 'Ne', 11: 'Na', 12: 'Mg', 13: 'Al', 14: 'Si', 15: 'P', 16: 'S', 17: 'Cl', 18: 'Ar', 19: 'K', 20: 'Ca' };
      var shapes = [], markers = [], labels = [];
      for (var z = 1; z <= 20; z++) {
        var p = pos[z];
        var x = p.group, y = 5 - p.period;
        var sel = z === Z;
        shapes.push({
          type: 'poly',
          points: [[x - 0.42, y - 0.42], [x + 0.42, y - 0.42], [x + 0.42, y + 0.42], [x - 0.42, y + 0.42]],
          closed: true, fill: sel, color: sel ? 'c4' : 'c3', width: sel ? 2.6 : 1
        });
        if (sel) {
          markers.push({ x: x, y: y, r: 3 });
          labels.push({ x: x, y: y, label: f(SYM[z], SYM[z]), align: 'center', dx: 0, dy: 4, color: 'c4', bold: true });
        }
      }
      var facts = [
        { label: f('原子序数', 'Atomic number'), value: f('Z = ' + fmt(Z) + '（核内质子数 = 核电荷数 = 核外电子数）', 'Z = ' + fmt(Z) + ' (protons = nuclear charge = electrons)') },
        { label: f('周期', 'Period'), value: f('第 ' + fmt(pos[Z].period) + ' 周期（电子层数 = 周期数）', 'period ' + fmt(pos[Z].period) + ' (the number of shells equals the period number)') },
        { label: f('族', 'Group'), value: f('第 ' + fmt(pos[Z].group) + ' 族', 'group ' + fmt(pos[Z].group)) },
        { label: f('周期表的方向', 'The directions'), value: f('横看周期（原子序数递增）、竖看族（电子层数递增）', 'across a period the atomic number grows; down a group the number of shells grows') },
        { label: f('分区', 'Blocks'), value: f('金属元素在左下，非金属在右上，稀有气体在最右', 'metals sit lower left, non-metals upper right, noble gases far right') }
      ];
      return {
        view: { xMin: 0, xMax: 19, yMin: 0, yMax: 5 },
        shapes: shapes,
        markers: markers,
        labels: labels,
        facts: facts
      };
    }
  };

  FAMILIES.weakAcid = {
    params: [
      { key: 'pKa', min: 2, max: 6, step: 0.1, value: 4.8, label: f('酸的 pKa', 'acid pKa') },
      { key: 'c', min: 0.01, max: 1, step: 0.01, value: 0.1, label: f('初始浓度 (mol/L)', 'initial concentration (mol/L)') }
    ],
    view: { xMin: 0, xMax: 1, yMin: 0, yMax: 7 },
    build: function (v) {
      var ka = Math.pow(10, -v.pKa);
      function hydrogen(c) { return 2 * ka * c / (Math.sqrt(ka * ka + 4 * ka * c) + ka); }
      function ph(c) { return -Math.log(hydrogen(c)) / Math.LN10; }
      var h = hydrogen(v.c), value = ph(v.c);
      return {
        curves: [{ points: sample(ph, 0.01, 1, 200), color: 'c1', label: f('pH', 'pH') }],
        markers: [{ x: v.c, y: value }],
        axisLabels: { x: 'c (mol/L)', y: 'pH' },
        facts: [
          { label: f('pH', 'pH'), value: f(fmt(value), fmt(value)) },
          { label: f('电离比例', 'Ionised fraction'), value: f(fmt(100 * h / v.c) + '%', fmt(100 * h / v.c) + '%') },
          { label: f('模型条件', 'Model assumptions'), value: f('单元弱酸；忽略活度和水的自解离', 'monoprotic weak acid; activity effects and water autoionisation are neglected') }
        ]
      };
    }
  };

  FAMILIES.firstOrderKinetics = {
    params: [
      { key: 'k', min: 0.1, max: 2, step: 0.1, value: 0.5, label: f('速率常数 k (s⁻¹)', 'rate constant k (s⁻¹)') },
      { key: 'c0', min: 0.2, max: 2, step: 0.1, value: 1, label: f('初始浓度 (mol/L)', 'initial concentration (mol/L)') },
      { key: 't', min: 0, max: 10, step: 0.1, value: 2, label: f('时间 t (s)', 'time t (s)') }
    ],
    view: { xMin: 0, xMax: 10, yMin: 0, yMax: 2 },
    build: function (v) {
      var concentration = v.c0 * Math.exp(-v.k * v.t);
      return {
        curves: [{ points: sample(function (t) { return v.c0 * Math.exp(-v.k * t); }, 0, 10, 200),
          color: 'c1', label: f('反应物浓度', 'reactant concentration') }],
        markers: [{ x: v.t, y: concentration }],
        axisLabels: { x: 't (s)', y: 'c (mol/L)' },
        facts: [
          { label: f('当前浓度', 'Concentration'), value: f(fmt(concentration) + ' mol/L', fmt(concentration) + ' mol/L') },
          { label: f('半衰期', 'Half-life'), value: f('ln 2 / k = ' + fmt(Math.LN2 / v.k) + ' s', 'ln 2 / k = ' + fmt(Math.LN2 / v.k) + ' s') },
          { label: f('模型条件', 'Model assumptions'), value: f('恒定速率常数的一阶反应', 'first-order reaction with a constant rate coefficient') }
        ]
      };
    }
  };

  FAMILIES.bufferEquilibrium = {
    params: [
      { key: 'pKa', min: 3, max: 8, step: 0.1, value: 5, label: f('酸的 pKa', 'acid pKa') },
      { key: 'logRatio', min: -2, max: 2, step: 0.1, value: 0, label: f('lg([A⁻]/[HA])', 'log₁₀([A⁻]/[HA])') }
    ],
    view: { xMin: -2, xMax: 2, yMin: 0, yMax: 11 },
    build: function (v) {
      var ph = v.pKa + v.logRatio;
      return {
        curves: [{ points: sample(function (x) { return v.pKa + x; }, -2, 2, 80),
          color: 'c1', label: f('平衡 pH', 'equilibrium pH') }],
        markers: [{ x: v.logRatio, y: ph }],
        axisLabels: { x: 'log₁₀([A⁻]/[HA])', y: 'pH' },
        facts: [
          { label: f('pH', 'pH'), value: f(fmt(ph), fmt(ph)) },
          { label: f('平衡浓度比', 'Equilibrium concentration ratio'), value: f(fmt(Math.pow(10, v.logRatio)), fmt(Math.pow(10, v.logRatio))) },
          { label: f('模型条件', 'Model assumptions'), value: f('使用平衡浓度；忽略活度影响', 'equilibrium concentrations; activity effects are neglected') }
        ]
      };
    }
  };

  root.ChemistryLabCore = {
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
