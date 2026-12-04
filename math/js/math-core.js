/* 数学探秘的运算层：纯计算，不碰 DOM，所以可以在 node 里直接测（见 tests/js/math.test.js）。
 *
 * 一个「函数族」（family）说清楚四件事：
 *   1. 有哪些滑块（参数）：params；
 *   2. 参数怎么变成曲线：build(v) 里的 curves；
 *   3. 曲线上标哪些点、画哪些辅助线：markers / guides / bands；
 *   4. 滑块一动，结论（观察）怎么变：facts。
 * 页面只负责画图和读结论，结论都在这里算。
 */
(function (root) {
  'use strict';

  function f(zh, en) { return { zh: zh, en: en }; }

  /* 坐标、数值这类语言无关的内容：中文用「，」隔开，英文用「, 」隔开 */
  function joined(items) {
    return f(items.join('，'), items.join(', '));
  }

  /* 最多两位小数，去掉多余的 0 */
  function fmt(n) {
    if (n === null || n === undefined || !isFinite(n)) return '—';
    var r = Math.round(n * 100) / 100;
    return String(r === 0 ? 0 : r);
  }

  function fmtPair(p) { return '(' + fmt(p[0]) + ', ' + fmt(p[1]) + ')'; }

  /* 采样：把一段定义域切成 n+1 个点；断点处放 null，渲染层据此把曲线断开 */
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

  /* 数值求根：在 [xMin, xMax] 上扫符号变化，再二分逼近（用于两条曲线求交点） */
  function rootsInRange(fn, xMin, xMax, steps) {
    var out = [];
    var step = (xMax - xMin) / steps;

    function add(x) {
      /* 同一个根可能被扫到两次（正好落在采样点上），太近的只留一个 */
      for (var i = 0; i < out.length; i++) {
        if (Math.abs(out[i] - x) < step * 0.5) return;
      }
      out.push(x);
    }

    var prevX = xMin, prevY = fn(xMin);
    for (var i = 1; i <= steps; i++) {
      var x = xMin + step * i;
      var y = fn(x);
      if (isFinite(prevY) && isFinite(y)) {
        if (prevY === 0) {
          add(prevX);
        } else if ((prevY < 0) !== (y < 0)) {
          /* 二分逼近：保号的一端不断向根靠近 */
          var lo = prevX, hi = x, loY = prevY;
          for (var k = 0; k < 60; k++) {
            var mid = (lo + hi) / 2;
            var midY = fn(mid);
            if (midY === 0) { lo = hi = mid; break; }
            if ((loY < 0) !== (midY < 0)) hi = mid; else { lo = mid; loY = midY; }
          }
          add((lo + hi) / 2);
        }
      }
      prevX = x; prevY = y;
    }
    if (prevY === 0) add(prevX);
    return out;
  }

  /* 二次函数的根：判别式 Δ=b²-4ac。按从小到大排好，
     不然 a < 0 时公式给出的顺序是反的（区间会重叠）。 */
  function quadraticRoots(a, b, c) {
    var d = b * b - 4 * a * c;
    if (d < 0) return [];
    if (Math.abs(d) < 1e-12) return [-b / (2 * a)];
    var s = Math.sqrt(d);
    var roots = [(-b - s) / (2 * a), (-b + s) / (2 * a)];
    if (roots[0] > roots[1]) { var t = roots[0]; roots[0] = roots[1]; roots[1] = t; }
    return roots;
  }

  function monotonicText(a, h) {
    /* a 是二次项系数，h 是对称轴；返回「在哪个区间增、在哪个区间减」 */
    if (a > 0) {
      return { zh: '在对称轴左侧递减、右侧递增', en: 'decreasing left of the axis, increasing right of it' };
    }
    return { zh: '在对称轴左侧递增、右侧递减', en: 'increasing left of the axis, decreasing right of it' };
  }

  var FAMILIES = {};

  /* ---------- 一次函数 y = kx + b ---------- */
  FAMILIES.linear = {
    params: [
      { key: 'k', min: -5, max: 5, step: 0.1, value: 2, label: f('斜率 k', 'slope k') },
      { key: 'b', min: -6, max: 6, step: 0.1, value: 1, label: f('纵截距 b', 'y-intercept b') }
    ],
    view: { xMin: -8, xMax: 8, yMin: -8, yMax: 8 },
    build: function (v) {
      var k = v.k, b = v.b;
      var facts = [
        { label: f('斜率', 'Slope'), value: f(fmt(k), fmt(k)) },
        { label: f('与 y 轴交点', 'y-intercept'), value: f(fmtPair([0, b]), fmtPair([0, b])) },
        { label: f('与 x 轴交点', 'x-intercept'), value: k === 0 ? f('无（与 x 轴平行）', 'none (parallel to the x-axis)') : f(fmt(-b / k), fmt(-b / k)) }
      ];
      facts.push({
        label: f('增减性', 'Monotonicity'),
        value: k > 0 ? f('y 随 x 增大而增大', 'increasing') : (k < 0 ? f('y 随 x 增大而减小', 'decreasing') : f('常函数', 'constant'))
      });
      facts.push({
        label: f('特殊位置', 'Special point'),
        value: Math.abs(b) < 1e-12 ? f('经过原点', 'passes through the origin') : f('不经过原点', 'does not pass through the origin')
      });
      var markers = [];
      if (k !== 0) markers.push({ x: -b / k, y: 0, kind: 'root', label: f('与 x 轴交点', 'x-intercept') });
      markers.push({ x: 0, y: b, kind: 'point', label: f('与 y 轴交点', 'y-intercept') });
      return {
        curves: [{ points: sample(function (x) { return k * x + b; }, -8, 8, 480), color: 'c1', label: f('y = kx + b', 'y = kx + b') }],
        markers: markers,
        guides: [],
        facts: facts
      };
    }
  };

  /* ---------- 二次函数 y = ax² + bx + c ---------- */
  FAMILIES.quadratic = {
    params: [
      { key: 'a', min: -3, max: 3, step: 0.1, value: 1, label: f('二次项系数 a', 'quadratic coefficient a') },
      { key: 'b', min: -6, max: 6, step: 0.1, value: -2, label: f('一次项系数 b', 'linear coefficient b') },
      { key: 'c', min: -8, max: 8, step: 0.1, value: 0, label: f('常数项 c', 'constant c') }
    ],
    view: { xMin: -8, xMax: 8, yMin: -8, yMax: 8 },
    build: function (v) {
      var a = v.a, b = v.b, c = v.c;
      if (Math.abs(a) < 1e-9) a = 0.5;              /* a = 0 就不再是二次函数，给一个最小的开口 */
      var h = -b / (2 * a);
      var yv = a * h * h + b * h + c;
      var delta = b * b - 4 * a * c;
      var roots = quadraticRoots(a, b, c);
      var mono = monotonicText(a, h);

      var facts = [
        { label: f('开口方向', 'Opening'), value: a > 0 ? f('向上开口', 'opens upward') : f('向下开口', 'opens downward') },
        { label: f('对称轴', 'Axis of symmetry'), value: f('x = ' + fmt(h), 'x = ' + fmt(h)) },
        { label: f('顶点', 'Vertex'), value: f(fmtPair([h, yv]), fmtPair([h, yv])) },
        { label: f('判别式 Δ', 'Discriminant Δ'), value: f(fmt(delta), fmt(delta)) },
        { label: f('与 x 轴交点', 'x-intercepts'), value: roots.length === 0 ? f('无交点', 'none') : joined(roots.map(function (r) { return fmt(r); })) },
        { label: f('最值', 'Extreme value'), value: f((a > 0 ? '最小值 ' : '最大值 ') + fmt(yv) + '（在 x = ' + fmt(h) + ' 处）', (a > 0 ? 'minimum ' : 'maximum ') + fmt(yv) + ' (at x = ' + fmt(h) + ')') },
        { label: f('单调性', 'Monotonicity'), value: f(mono.zh, mono.en) }
      ];

      var markers = [{ x: h, y: yv, kind: 'vertex', label: f('顶点', 'vertex') }];
      roots.forEach(function (r) { markers.push({ x: r, y: 0, kind: 'root', label: f('零点', 'zero') }); });

      /* 曲线在 x 轴上方 / 下方的区间：一元二次不等式就是看这两块。
         side = 'above' 表示这一段里曲线在 x 轴上方（即这里是 y > 0 的解集）。 */
      var bands = [];
      if (roots.length === 2) {
        bands.push({ from: -8, to: roots[0], side: a > 0 ? 'above' : 'below' });
        bands.push({ from: roots[1], to: 8, side: a > 0 ? 'above' : 'below' });
        bands.push({ from: roots[0], to: roots[1], side: a > 0 ? 'below' : 'above' });
      } else if (roots.length === 1) {
        /* 相切：曲线除切点外始终在 x 轴的同一侧 */
        bands.push({ from: -8, to: 8, side: a > 0 ? 'above' : 'below' });
      } else {
        bands.push({ from: -8, to: 8, side: a > 0 ? 'above' : 'below' });
      }

      return {
        curves: [{ points: sample(function (x) { return a * x * x + b * x + c; }, -8, 8, 640), color: 'c1', label: f('y = ax² + bx + c', 'y = ax² + bx + c') }],
        markers: markers,
        guides: [{ kind: 'vline', at: h, label: f('对称轴', 'axis') }],
        bands: bands,
        facts: facts
      };
    }
  };

  /* ---------- 顶点式 y = a(x-h)² + k：看平移 ---------- */
  FAMILIES.quadraticShift = {
    params: [
      { key: 'a', min: -3, max: 3, step: 0.1, value: 1, label: f('开口 a', 'opening a') },
      { key: 'h', min: -6, max: 6, step: 0.1, value: 2, label: f('左右平移 h', 'horizontal shift h') },
      { key: 'k', min: -8, max: 8, step: 0.1, value: 1, label: f('上下平移 k', 'vertical shift k') }
    ],
    view: { xMin: -8, xMax: 8, yMin: -8, yMax: 8 },
    build: function (v) {
      var a = v.a, h = v.h, k = v.k;
      if (Math.abs(a) < 1e-9) a = 0.5;
      var facts = [
        { label: f('顶点', 'Vertex'), value: f(fmtPair([h, k]), fmtPair([h, k])) },
        { label: f('对称轴', 'Axis of symmetry'), value: f('x = ' + fmt(h), 'x = ' + fmt(h)) },
        { label: f('开口方向', 'Opening'), value: a > 0 ? f('向上开口', 'opens upward') : f('向下开口', 'opens downward') },
        { label: f('与 y = ax² 相比', 'Compared with y = ax²'), value: h === 0 ? f('左右没有平移', 'no horizontal shift') : f((h > 0 ? '向右平移 ' : '向左平移 ') + fmt(Math.abs(h)) + ' 个单位', (h > 0 ? 'shifted right by ' : 'shifted left by ') + fmt(Math.abs(h)) + ' units') },
        { label: f('上下移动', 'Vertical move'), value: k === 0 ? f('没有上下平移', 'no vertical shift') : f((k > 0 ? '向上平移 ' : '向下平移 ') + fmt(Math.abs(k)) + ' 个单位', (k > 0 ? 'shifted up by ' : 'shifted down by ') + fmt(Math.abs(k)) + ' units') },
        { label: f('最值', 'Extreme value'), value: f((a > 0 ? '最小值 ' : '最大值 ') + fmt(k), (a > 0 ? 'minimum ' : 'maximum ') + fmt(k)) }
      ];
      return {
        curves: [
          { points: sample(function (x) { return a * (x - h) * (x - h) + k; }, -8, 8, 640), color: 'c1', label: f('y = a(x-h)² + k', 'y = a(x-h)² + k') },
          { points: sample(function (x) { return a * x * x; }, -8, 8, 480), color: 'c3', dashed: true, label: f('y = ax²（原来的）', 'y = ax² (the original)') }
        ],
        markers: [{ x: h, y: k, kind: 'vertex', label: f('顶点', 'vertex') }],
        guides: [{ kind: 'vline', at: h, label: f('对称轴', 'axis') }],
        facts: facts
      };
    }
  };

  /* ---------- 反比例函数 y = k/x ---------- */
  FAMILIES.inverse = {
    params: [
      { key: 'k', min: -6, max: 6, step: 0.1, value: 2, label: f('比例常数 k', 'constant k') }
    ],
    view: { xMin: -8, xMax: 8, yMin: -8, yMax: 8 },
    build: function (v) {
      var k = v.k;
      if (Math.abs(k) < 1e-9) k = 0.5;
      var facts = [
        { label: f('比例常数', 'Constant'), value: f(fmt(k), fmt(k)) },
        { label: f('两支所在象限', 'Branches lie in'), value: k > 0 ? f('第一、三象限', 'quadrants I and III') : f('第二、四象限', 'quadrants II and IV') },
        { label: f('定义域', 'Domain'), value: f('x ≠ 0', 'x ≠ 0') },
        { label: f('值域', 'Range'), value: f('y ≠ 0', 'y ≠ 0') },
        { label: f('渐近线', 'Asymptotes'), value: f('x = 0 与 y = 0', 'x = 0 and y = 0') },
        { label: f('增减性', 'Monotonicity'), value: f('在每一支上，y 都随 x 增大而减小', 'on each branch y decreases as x increases') },
        { label: f('特殊点', 'Special points'), value: f('(1, ' + fmt(k) + ') 与 (-1, ' + fmt(-k) + ')', '(1, ' + fmt(k) + ') and (-1, ' + fmt(-k) + ')') }
      ];
      return {
        curves: [
          { points: sample(function (x) { return k / x; }, -8, -0.18, 320), color: 'c1', label: f('y = k/x', 'y = k/x') },
          { points: sample(function (x) { return k / x; }, 0.18, 8, 320), color: 'c1', label: f('y = k/x', 'y = k/x') }
        ],
        markers: [
          { x: 1, y: k, kind: 'point', label: f('(1, k)', '(1, k)') },
          { x: -1, y: -k, kind: 'point', label: f('(-1, -k)', '(-1, -k)') }
        ],
        guides: [],
        facts: facts
      };
    }
  };

  /* ---------- 幂函数 y = ax^α ---------- */
  var POWER_INFO = {
    '0.5': { domain: f('[0, +∞)', '[0, +∞)'), range: f('[0, +∞)', '[0, +∞)'), parity: f('非奇非偶', 'neither even nor odd'), mono: f('在 [0, +∞) 上递增', 'increasing on [0, +∞)') },
    '1': { domain: f('全体实数', 'all reals'), range: f('全体实数', 'all reals'), parity: f('奇函数', 'odd'), mono: f('在全体实数上递增', 'increasing on all reals') },
    '2': { domain: f('全体实数', 'all reals'), range: f('[0, +∞)', '[0, +∞)'), parity: f('偶函数', 'even'), mono: f('先减后增，对称轴是 y 轴', 'decreasing then increasing, symmetric about the y-axis') },
    '3': { domain: f('全体实数', 'all reals'), range: f('全体实数', 'all reals'), parity: f('奇函数', 'odd'), mono: f('在全体实数上递增', 'increasing on all reals') },
    '-1': { domain: f('x ≠ 0', 'x ≠ 0'), range: f('y ≠ 0', 'y ≠ 0'), parity: f('奇函数', 'odd'), mono: f('在每一支上递减', 'decreasing on each branch') }
  };

  FAMILIES.power = {
    params: [
      { key: 'a', min: -3, max: 3, step: 0.1, value: 1, label: f('系数 a', 'coefficient a') },
      { key: 'n', options: [0.5, 1, 2, 3, -1], value: 2, label: f('指数 α', 'exponent α') }
    ],
    view: { xMin: -6, xMax: 6, yMin: -8, yMax: 8 },
    build: function (v) {
      var a = v.a, n = v.n;
      var info = POWER_INFO[String(n)] || POWER_INFO['2'];
      function power(x) {
        if (n === 0.5) return x < 0 ? null : a * Math.sqrt(x);
        return a * Math.pow(x, n);
      }
      var curves = [];
      if (n === 0.5) {
        curves.push({ points: sample(power, 0, 6, 320), color: 'c1', label: f('y = ax^α', 'y = ax^α') });
      } else if (n === -1) {
        curves.push({ points: sample(power, -6, -0.2, 260), color: 'c1', label: f('y = ax^α', 'y = ax^α') });
        curves.push({ points: sample(power, 0.2, 6, 260), color: 'c1', label: f('y = ax^α', 'y = ax^α') });
      } else {
        curves.push({ points: sample(power, -6, 6, 480), color: 'c1', label: f('y = ax^α', 'y = ax^α') });
      }
      var facts = [
        { label: f('函数', 'Function'), value: f('y = ' + fmt(a) + 'x^' + fmt(n), 'y = ' + fmt(a) + 'x^' + fmt(n)) },
        { label: f('定义域', 'Domain'), value: info.domain },
        { label: f('值域', 'Range'), value: info.range },
        { label: f('奇偶性', 'Parity'), value: info.parity },
        { label: f('单调性', 'Monotonicity'), value: info.mono },
        { label: f('定点', 'Fixed point'), value: f('恒过 (1, ' + fmt(a) + ')', 'always passes through (1, ' + fmt(a) + ')') }
      ];
      if (n === 2) facts.push({ label: f('对称轴', 'Axis of symmetry'), value: f('x = 0（y 轴）', 'x = 0 (the y-axis)') });
      if (n === 3 || n === 1 || n === -1) facts.push({ label: f('对称中心', 'Centre of symmetry'), value: f('(0, 0)（原点）', '(0, 0) (the origin)') });
      return { curves: curves, markers: [{ x: 1, y: a, kind: 'point', label: f('(1, a)', '(1, a)') }], guides: [], facts: facts };
    }
  };

  /* ---------- 指数函数 y = a^x ---------- */
  FAMILIES.exponential = {
    params: [
      { key: 'a', options: [0.5, 2, 3, 4, 10], value: 2, label: f('底数 a', 'base a') }
    ],
    view: { xMin: -6, xMax: 6, yMin: -6, yMax: 12 },
    build: function (v) {
      var a = v.a;
      var facts = [
        { label: f('定义域', 'Domain'), value: f('全体实数', 'all reals') },
        { label: f('值域', 'Range'), value: f('(0, +∞)', '(0, +∞)') },
        { label: f('增减性', 'Monotonicity'), value: a > 1 ? f('a > 1，y 随 x 增大而增大', 'a > 1, increasing') : f('0 < a < 1，y 随 x 增大而减小', '0 < a < 1, decreasing') },
        { label: f('定点', 'Fixed point'), value: f('恒过 (0, 1)', 'always passes through (0, 1)') },
        { label: f('渐近线', 'Asymptote'), value: f('y = 0（x → -∞ 时贴近）', 'y = 0 (approached as x → -∞)') },
        { label: f('底数的范围', 'Allowed bases'), value: f('a > 0 且 a ≠ 1', 'a > 0 and a ≠ 1') }
      ];
      return {
        curves: [{ points: sample(function (x) { return Math.pow(a, x); }, -6, 6, 480), color: 'c1', label: f('y = a^x', 'y = a^x') }],
        markers: [{ x: 0, y: 1, kind: 'point', label: f('(0, 1)', '(0, 1)') }],
        guides: [{ kind: 'hline', at: 0, label: f('渐近线', 'asymptote') }],
        facts: facts
      };
    }
  };

  /* ---------- 对数函数 y = log_a x ---------- */
  FAMILIES.log = {
    params: [
      { key: 'a', options: [2, 3, 10, 0.5], value: 2, label: f('底数 a', 'base a') }
    ],
    view: { xMin: -4, xMax: 10, yMin: -6, yMax: 6 },
    build: function (v) {
      var a = v.a;
      var facts = [
        { label: f('定义域', 'Domain'), value: f('x > 0', 'x > 0') },
        { label: f('值域', 'Range'), value: f('全体实数', 'all reals') },
        { label: f('增减性', 'Monotonicity'), value: a > 1 ? f('a > 1，y 随 x 增大而增大', 'a > 1, increasing') : f('0 < a < 1，y 随 x 增大而减小', '0 < a < 1, decreasing') },
        { label: f('定点', 'Fixed point'), value: f('恒过 (1, 0)', 'always passes through (1, 0)') },
        { label: f('渐近线', 'Asymptote'), value: f('x = 0（y 轴）', 'x = 0 (the y-axis)') },
        { label: f('与指数函数的关系', 'Relation to the exponential'), value: f('y = log_a x 与 y = a^x 互为反函数', 'y = log_a x and y = a^x are inverse functions') }
      ];
      return {
        curves: [{ points: sample(function (x) { return x > 0 ? Math.log(x) / Math.log(a) : null; }, 0.03, 10, 480), color: 'c2', label: f('y = log_a x', 'y = log_a x') }],
        markers: [{ x: 1, y: 0, kind: 'point', label: f('(1, 0)', '(1, 0)') }],
        guides: [{ kind: 'vline', at: 0, label: f('渐近线', 'asymptote') }],
        facts: facts
      };
    }
  };

  /* ---------- 指数与对数互为反函数 ---------- */
  FAMILIES.expLog = {
    params: [
      { key: 'a', options: [2, 3, 10, 0.5], value: 2, label: f('底数 a', 'base a') }
    ],
    view: { xMin: -4, xMax: 10, yMin: -6, yMax: 8 },
    build: function (v) {
      var a = v.a;
      var facts = [
        { label: f('两个函数', 'The two functions'), value: f('y = ' + fmt(a) + '^x 与 y = log_' + fmt(a) + ' x', 'y = ' + fmt(a) + '^x and y = log_' + fmt(a) + ' x') },
        { label: f('关系', 'Relation'), value: f('互为反函数：图象关于 y = x 对称', 'inverse functions: the graphs are symmetric about y = x') },
        { label: f('定点对应', 'Fixed points swap'), value: f('(0, 1) 与 (1, 0) 互换', '(0, 1) and (1, 0) swap') },
        { label: f('定义域与值域', 'Domain and range swap'), value: f('指数函数的值域就是对数函数的定义域', 'the range of one is the domain of the other') }
      ];
      return {
        curves: [
          { points: sample(function (x) { return Math.pow(a, x); }, -4, 6, 420), color: 'c1', label: f('y = a^x', 'y = a^x') },
          { points: sample(function (x) { return x > 0 ? Math.log(x) / Math.log(a) : null; }, 0.03, 8, 420), color: 'c2', label: f('y = log_a x', 'y = log_a x') },
          { points: sample(function (x) { return x; }, -4, 8, 240), color: 'c3', dashed: true, label: f('y = x', 'y = x') }
        ],
        markers: [
          { x: 0, y: 1, kind: 'point', label: f('(0, 1)', '(0, 1)') },
          { x: 1, y: 0, kind: 'point', label: f('(1, 0)', '(1, 0)') }
        ],
        guides: [],
        facts: facts
      };
    }
  };

  /* ---------- 一次函数与反比例函数的交点 ---------- */
  FAMILIES.compareLinearInverse = {
    params: [
      { key: 'k', min: -4, max: 4, step: 0.1, value: 1, label: f('直线的斜率 k', 'slope k of the line') },
      { key: 'b', min: -6, max: 6, step: 0.1, value: 2, label: f('直线的截距 b', 'intercept b of the line') },
      { key: 'm', min: -6, max: 6, step: 0.1, value: 3, label: f('反比例函数的 k', 'constant k of the hyperbola') }
    ],
    view: { xMin: -8, xMax: 8, yMin: -8, yMax: 8 },
    build: function (v) {
      var k = v.k, b = v.b, m = v.m;
      var line = function (x) { return k * x + b; };
      var hyper = function (x) { return x === 0 ? null : m / x; };
      var diff = function (x) { return x === 0 ? null : line(x) - hyper(x); };
      var xs = rootsInRange(diff, -8, 8, 800).filter(function (x) { return Math.abs(x) > 1e-6; });
      var facts = [
        { label: f('两个图象的交点个数', 'Number of intersections'), value: xs.length === 0 ? f('没有交点', 'none') : (xs.length === 1 ? f('1 个交点', 'one') : f('2 个交点', 'two')) },
        { label: f('交点坐标', 'Intersection points'), value: xs.length === 0 ? f('—', '—') : joined(xs.map(function (x) { return fmtPair([x, line(x)]); })) },
        { label: f('交点满足的方程', 'Equation behind it'), value: f('kx + b = m/x，即 kx² + bx - m = 0', 'kx + b = m/x, i.e. kx² + bx - m = 0') },
        { label: f('判别式', 'Discriminant'), value: f('Δ = b² + 4km = ' + fmt(b * b + 4 * k * m), 'Δ = b² + 4km = ' + fmt(b * b + 4 * k * m)) }
      ];
      var markers = xs.map(function (x) { return { x: x, y: line(x), kind: 'vertex', label: f('交点', 'intersection') }; });
      return {
        curves: [
          { points: sample(line, -8, 8, 480), color: 'c1', label: f('y = kx + b', 'y = kx + b') },
          { points: sample(hyper, -8, -0.18, 300), color: 'c2', label: f('y = m/x', 'y = m/x') },
          { points: sample(hyper, 0.18, 8, 300), color: 'c2', label: f('y = m/x', 'y = m/x') }
        ],
        markers: markers,
        guides: [],
        facts: facts
      };
    }
  };

  /* ---------- 二次函数与反比例函数的交点 ---------- */
  FAMILIES.compareQuadInverse = {
    params: [
      { key: 'a', min: -2, max: 2, step: 0.1, value: 1, label: f('二次项系数 a', 'quadratic coefficient a') },
      { key: 'b', min: -4, max: 4, step: 0.1, value: 0, label: f('一次项系数 b', 'linear coefficient b') },
      { key: 'c', min: -6, max: 6, step: 0.1, value: -2, label: f('常数项 c', 'constant c') },
      { key: 'm', min: -6, max: 6, step: 0.1, value: 2, label: f('反比例函数的 k', 'constant k of the hyperbola') }
    ],
    view: { xMin: -8, xMax: 8, yMin: -8, yMax: 8 },
    build: function (v) {
      var a = v.a, b = v.b, c = v.c, m = v.m;
      var quad = function (x) { return a * x * x + b * x + c; };
      var hyper = function (x) { return x === 0 ? null : m / x; };
      var diff = function (x) { return x === 0 ? null : quad(x) - hyper(x); };
      var xs = rootsInRange(diff, -8, 8, 1200).filter(function (x) { return Math.abs(x) > 1e-6; });
      var facts = [
        { label: f('两个图象的交点个数', 'Number of intersections'), value: xs.length === 0 ? f('没有交点', 'none') : (xs.length === 1 ? f('1 个交点', 'one') : f(xs.length + ' 个交点', String(xs.length))) },
        { label: f('交点坐标', 'Intersection points'), value: xs.length === 0 ? f('—', '—') : joined(xs.map(function (x) { return fmtPair([x, quad(x)]); })) },
        { label: f('交点满足的方程', 'Equation behind it'), value: f('ax² + bx + c = m/x，即 ax³ + bx² + cx - m = 0', 'ax² + bx + c = m/x, i.e. ax³ + bx² + cx - m = 0') },
        { label: f('提示', 'Hint'), value: f('两边同乘 x 会多出 x = 0，要检验它是不是根', 'multiplying by x adds x = 0, so check whether it is a root') }
      ];
      var markers = xs.map(function (x) { return { x: x, y: quad(x), kind: 'vertex', label: f('交点', 'intersection') }; });
      return {
        curves: [
          { points: sample(quad, -8, 8, 640), color: 'c1', label: f('y = ax² + bx + c', 'y = ax² + bx + c') },
          { points: sample(hyper, -8, -0.18, 300), color: 'c2', label: f('y = m/x', 'y = m/x') },
          { points: sample(hyper, 0.18, 8, 300), color: 'c2', label: f('y = m/x', 'y = m/x') }
        ],
        markers: markers,
        guides: [],
        facts: facts
      };
    }
  };

  /* ---------- 分段函数 ---------- */
  FAMILIES.piecewise = {
    params: [
      { key: 'c', min: -5, max: 5, step: 0.1, value: 1, label: f('分界点 c', 'break point c') },
      { key: 'k1', min: -4, max: 4, step: 0.1, value: 2, label: f('左边斜率', 'slope on the left') },
      { key: 'k2', min: -4, max: 4, step: 0.1, value: -1, label: f('右边斜率', 'slope on the right') }
    ],
    view: { xMin: -8, xMax: 8, yMin: -8, yMax: 8 },
    build: function (v) {
      var c = v.c, k1 = v.k1, k2 = v.k2;
      function fn(x) { return x <= c ? k1 * (x - c) : k2 * (x - c); }
      var facts = [
        { label: f('分段点', 'Break point'), value: f('x = ' + fmt(c), 'x = ' + fmt(c)) },
        { label: f('左段', 'Left piece'), value: f('y = ' + fmt(k1) + '(x - ' + fmt(c) + ')，x ≤ ' + fmt(c), 'y = ' + fmt(k1) + '(x - ' + fmt(c) + '), x ≤ ' + fmt(c)) },
        { label: f('右段', 'Right piece'), value: f('y = ' + fmt(k2) + '(x - ' + fmt(c) + ')，x > ' + fmt(c), 'y = ' + fmt(k2) + '(x - ' + fmt(c) + '), x > ' + fmt(c)) },
        { label: f('连续性', 'Continuity'), value: f('在 x = ' + fmt(c) + ' 处连续（两段都过同一个点）', 'continuous at x = ' + fmt(c) + ' (both pieces meet at one point)') },
        { label: f('整体形状', 'Overall shape'), value: k1 === k2 ? f('两段斜率相同，其实是一条直线', 'the two slopes match, so it is really a straight line') : f('两段斜率不同，拐点处出现「尖角」', 'the slopes differ, so there is a corner at the break point') }
      ];
      return {
        curves: [
          { points: sample(function (x) { return fn(x); }, -8, c, 320), color: 'c1', label: f('y = ' + fmt(k1) + '(x - ' + fmt(c) + ')', 'left piece') },
          { points: sample(function (x) { return fn(x); }, c, 8, 320), color: 'c1', label: f('y = ' + fmt(k2) + '(x - ' + fmt(c) + ')', 'right piece') }
        ],
        markers: [{ x: c, y: 0, kind: 'vertex', label: f('分界点', 'break point') }],
        guides: [{ kind: 'vline', at: c, label: f('分界点', 'break point') }],
        facts: facts
      };
    }
  };

  /* ---------- 三角函数 y = A·sin(ωx + φ) + k ---------- */
  FAMILIES.trig = {
    params: [
      { key: 'A', min: 0.5, max: 4, step: 0.1, value: 2, label: f('振幅 A', 'amplitude A') },
      { key: 'w', min: 0.5, max: 3, step: 0.1, value: 1, label: f('角频率 ω', 'angular frequency ω') },
      { key: 'phi', min: -3.1, max: 3.1, step: 0.1, value: 0, label: f('初相 φ（弧度）', 'phase φ (radians)') },
      { key: 'k', min: -4, max: 4, step: 0.1, value: 0, label: f('上下平移 k', 'vertical shift k') }
    ],
    view: { xMin: -12, xMax: 12, yMin: -6, yMax: 6 },
    build: function (v) {
      var A = v.A, w = v.w, phi = v.phi, k = v.k;
      var period = 2 * Math.PI / w;
      var facts = [
        { label: f('振幅', 'Amplitude'), value: f(fmt(A), fmt(A)) },
        { label: f('周期', 'Period'), value: f('T = 2π/ω ≈ ' + fmt(period), 'T = 2π/ω ≈ ' + fmt(period)) },
        { label: f('初相', 'Phase'), value: f('φ ≈ ' + fmt(phi) + ' 弧度', 'φ ≈ ' + fmt(phi) + ' rad') },
        { label: f('最大值与最小值', 'Max and min'), value: f('最大 ' + fmt(k + A) + '，最小 ' + fmt(k - A), 'max ' + fmt(k + A) + ', min ' + fmt(k - A)) },
        { label: f('中线（平衡位置）', 'Midline'), value: f('y = ' + fmt(k), 'y = ' + fmt(k)) },
        { label: f('对称轴', 'Axes of symmetry'), value: f('x = (π/2 - φ)/ω + n·T/ω', 'x = (π/2 - φ)/ω + n·T/ω') }
      ];
      return {
        curves: [{ points: sample(function (x) { return A * Math.sin(w * x + phi) + k; }, -12, 12, 720), color: 'c1', label: f('y = A·sin(ωx + φ) + k', 'y = A·sin(ωx + φ) + k') }],
        markers: [],
        guides: [{ kind: 'hline', at: k, label: f('中线', 'midline') }],
        facts: facts
      };
    }
  };

  /* ---------- 分式函数：看定义域与值域 ---------- */
  FAMILIES.rational = {
    params: [
      { key: 'a', min: -3, max: 3, step: 0.1, value: 1, label: f('分子常数 a', 'numerator constant a') },
      { key: 'b', min: -6, max: 6, step: 0.1, value: 2, label: f('分子常数 b', 'numerator constant b') },
      { key: 'c', min: -3, max: 3, step: 0.1, value: 1, label: f('分母常数 c', 'denominator constant c') },
      { key: 'd', min: -6, max: 6, step: 0.1, value: 3, label: f('分母常数 d', 'denominator constant d') }
    ],
    view: { xMin: -8, xMax: 8, yMin: -8, yMax: 8 },
    build: function (v) {
      var a = v.a, b = v.b, c = v.c, d = v.d;
      if (Math.abs(c) < 1e-9) c = 1;
      var hole = -d / c;
      var fn = function (x) { return Math.abs(x - hole) < 1e-9 ? null : (a * x + b) / (c * x + d); };
      var facts = [
        { label: f('函数', 'Function'), value: f('y = (' + fmt(a) + 'x + ' + fmt(b) + ') / (' + fmt(c) + 'x + ' + fmt(d) + ')', 'y = (' + fmt(a) + 'x + ' + fmt(b) + ') / (' + fmt(c) + 'x + ' + fmt(d) + ')') },
        { label: f('定义域', 'Domain'), value: f('x ≠ ' + fmt(hole), 'x ≠ ' + fmt(hole)) },
        { label: f('值域', 'Range'), value: Math.abs(a * d - b * c) < 1e-9 ? f('全体实数', 'all reals') : f('y ≠ ' + fmt(a / c), 'y ≠ ' + fmt(a / c)) },
        { label: f('为什么', 'Why'), value: f('分母为 0 的地方函数没有意义', 'the function is undefined where the denominator is 0') }
      ];
      return {
        curves: [
          { points: sample(fn, -8, hole - 0.15, 320), color: 'c1', label: f('分式函数', 'rational function') },
          { points: sample(fn, hole + 0.15, 8, 320), color: 'c1', label: f('分式函数', 'rational function') }
        ],
        markers: [],
        guides: [{ kind: 'vline', at: hole, label: f('分母为 0', 'denominator is 0') }],
        facts: facts
      };
    }
  };

  /* ---------- 复合函数 f(g(x)) = (kx + b)² + c ---------- */
  FAMILIES.compose = {
    params: [
      { key: 'k', min: -3, max: 3, step: 0.1, value: 1, label: f('内层斜率 k', 'inner slope k') },
      { key: 'b', min: -5, max: 5, step: 0.1, value: 1, label: f('内层常数 b', 'inner constant b') },
      { key: 'c', min: -6, max: 6, step: 0.1, value: 2, label: f('外层常数 c', 'outer constant c') }
    ],
    view: { xMin: -8, xMax: 8, yMin: -8, yMax: 12 },
    build: function (v) {
      var k = v.k, b = v.b, c = v.c;
      var inner = function (x) { return k * x + b; };
      var outer = function (u) { return u * u + c; };
      /* 复合后的顶点在内层取 -b/k 处 */
      var vx = k === 0 ? 0 : -b / k;
      var facts = [
        { label: f('内层 g(x)', 'Inner g(x)'), value: f('g(x) = ' + fmt(k) + 'x + ' + fmt(b), 'g(x) = ' + fmt(k) + 'x + ' + fmt(b)) },
        { label: f('外层 f(u)', 'Outer f(u)'), value: f('f(u) = u² + ' + fmt(c), 'f(u) = u² + ' + fmt(c)) },
        { label: f('复合 f(g(x))', 'Composite'), value: f('(kx + b)² + ' + fmt(c), '(kx + b)² + ' + fmt(c)) },
        { label: f('顶点', 'Vertex'), value: f(fmtPair([vx, outer(inner(vx))]), fmtPair([vx, outer(inner(vx))])) },
        { label: f('定义域', 'Domain'), value: f('全体实数', 'all real numbers') },
        { label: f('注意', 'Watch out'), value: f('f(g(x)) 与 g(f(x)) 一般不相等', 'f(g(x)) and g(f(x)) are generally different') }
      ];
      return {
        curves: [
          { points: sample(function (x) { return outer(inner(x)); }, -8, 8, 640), color: 'c1', label: f('f(g(x))', 'f(g(x))') },
          { points: sample(inner, -8, 8, 480), color: 'c2', dashed: true, label: f('g(x)', 'g(x)') }
        ],
        markers: [{ x: vx, y: outer(inner(vx)), kind: 'vertex', label: f('顶点', 'vertex') }],
        guides: [],
        facts: facts
      };
    }
  };

  /* ---------- 三次函数 y = ax³ + bx：导数与极值 ---------- */
  FAMILIES.cubic = {
    params: [
      { key: 'a', min: -2, max: 2, step: 0.1, value: 1, label: f('三次项系数 a', 'cubic coefficient a') },
      { key: 'b', min: -6, max: 6, step: 0.1, value: -3, label: f('一次项系数 b', 'linear coefficient b') }
    ],
    view: { xMin: -6, xMax: 6, yMin: -8, yMax: 8 },
    build: function (v) {
      var a = v.a, b = v.b;
      if (Math.abs(a) < 1e-9) a = 0.5;
      var fn = function (x) { return a * x * x * x + b * x; };
      var dfn = function (x) { return 3 * a * x * x + b; };
      var crit = [];
      if (a > 0 && b < 0) crit = [-Math.sqrt(-b / (3 * a)), Math.sqrt(-b / (3 * a))];
      var facts = [
        { label: f('原函数', 'Function'), value: f('y = ' + fmt(a) + 'x³ ' + (b >= 0 ? '+ ' : '- ') + fmt(Math.abs(b)) + 'x', 'y = ' + fmt(a) + 'x³ ' + (b >= 0 ? '+ ' : '- ') + fmt(Math.abs(b)) + 'x') },
        { label: f('导函数', 'Derivative'), value: f("y' = " + fmt(3 * a) + 'x² ' + (b >= 0 ? '+ ' : '- ') + fmt(Math.abs(b)), "y' = " + fmt(3 * a) + 'x² ' + (b >= 0 ? '+ ' : '- ') + fmt(Math.abs(b))) },
        { label: f('极值点', 'Critical points'), value: crit.length === 0 ? f('没有极值点（导函数恒不为负）', 'none (the derivative never changes sign)') : joined(crit.map(function (x) { return fmt(x); })) },
        { label: f('极值', 'Extreme values'), value: crit.length === 0 ? f('—', '—') : joined(crit.map(function (x) { return fmtPair([x, fn(x)]); })) },
        { label: f('增减性', 'Monotonicity'), value: crit.length === 0 ? (a > 0 ? f('在全体实数上递增', 'increasing everywhere') : f('在全体实数上递减', 'decreasing everywhere')) : (a > 0 ? f('先减后增再减', 'decreasing, then increasing, then decreasing') : f('先增后减再增', 'increasing, then decreasing, then increasing')) }
      ];
      var markers = crit.map(function (x) { return { x: x, y: fn(x), kind: 'vertex', label: f('极值点', 'critical point') }; });
      return {
        curves: [{ points: sample(fn, -6, 6, 720), color: 'c1', label: f('y = ax³ + bx', 'y = ax³ + bx') }],
        markers: markers,
        guides: [],
        facts: facts
      };
    }
  };

  /* ---------- 由表格读函数 ---------- */
  FAMILIES.table = {
    params: [
      { key: 'k', min: -5, max: 5, step: 0.1, value: 2, label: f('斜率 k', 'slope k') },
      { key: 'b', min: -6, max: 6, step: 0.1, value: 1, label: f('纵截距 b', 'y-intercept b') }
    ],
    view: { xMin: -8, xMax: 8, yMin: -8, yMax: 8 },
    build: function (v) {
      var k = v.k, b = v.b;
      var rows = [];
      for (var x = -3; x <= 3; x++) rows.push([x, k * x + b]);
      var facts = [
        { label: f('观察', 'Look for'), value: f('x 每增加 1，y 增加 ' + fmt(k), 'as x increases by 1, y increases by ' + fmt(k)) },
        { label: f('规律', 'Pattern'), value: f('这是正比例关系 y = ' + fmt(k) + 'x 加上一段固定偏移 ' + fmt(b), 'a direct proportion y = ' + fmt(k) + 'x plus a fixed shift of ' + fmt(b)) },
        { label: f('解析式', 'Formula'), value: f('y = ' + fmt(k) + 'x + ' + fmt(b), 'y = ' + fmt(k) + 'x + ' + fmt(b)) }
      ];
      return {
        curves: [{ points: sample(function (x) { return k * x + b; }, -8, 8, 480), color: 'c1', label: f('y = kx + b', 'y = kx + b') }],
        markers: rows.map(function (r) { return { x: r[0], y: r[1], kind: 'point', label: f('(' + r[0] + ', ' + fmt(r[1]) + ')', '(' + r[0] + ', ' + fmt(r[1]) + ')') }; }),
        guides: [],
        table: rows,
        facts: facts
      };
    }
  };

  /* ================================================================
   * 几何部分：圆、三角形、动点
   *
   * 函数图象用 curves（采样点，null 表示断开）；几何图形用 shapes：
   *   line   两点之间的线段
   *   poly   折线（closed 为 true 就是多边形）
   *   circle 圆（按「一个单位一样长」画，所以是圆不是椭圆）
   *   arc    圆弧（a0、a1 是弧度）
   * 点旁的名字（A、B、O、P）放在 labels 里，界面上会画出来。
   * ================================================================ */

  function merge(target, opts) {
    if (!opts) return target;
    for (var key in opts) {
      if (Object.prototype.hasOwnProperty.call(opts, key)) target[key] = opts[key];
    }
    return target;
  }

  function seg(a, b, opts) { return merge({ type: 'line', points: [a, b] }, opts); }
  function poly(points, opts) { return merge({ type: 'poly', points: points, closed: true }, opts); }
  function circ(cx, cy, r, opts) { return merge({ type: 'circle', center: [cx, cy], radius: r }, opts); }
  function arc(cx, cy, r, a0, a1, opts) { return merge({ type: 'arc', center: [cx, cy], radius: r, a0: a0, a1: a1 }, opts); }

  function rad(deg) { return deg * Math.PI / 180; }
  function deg(rad0) { return rad0 * 180 / Math.PI; }

  /* 一个圆周的采样点（椭圆、抛物线也用它） */
  function ring(cx, cy, rx, ry, steps) {
    var out = [];
    for (var i = 0; i <= steps; i++) {
      var t = i / steps * Math.PI * 2;
      out.push([cx + rx * Math.cos(t), cy + ry * Math.sin(t)]);
    }
    return out;
  }

  /* ---------- 三角形：内角和 ---------- */
  FAMILIES.triangle = {
    params: [
      { key: 'A', min: 20, max: 120, step: 1, value: 50, unit: 'deg', label: f('∠A（度）', 'angle A (deg)') },
      { key: 'B', min: 20, max: 120, step: 1, value: 60, unit: 'deg', label: f('∠B（度）', 'angle B (deg)') }
    ],
    view: { xMin: -2, xMax: 10, yMin: -2, yMax: 8, square: true },
    build: function (v) {
      var A = v.A, B = v.B, C = 180 - A - B;
      if (C <= 0) { C = 5; }
      /* 按三个角摆一个三角形：底边水平 */
      var base = 8;
      var a = base * Math.sin(rad(B)) / Math.sin(rad(C));
      var hgt = a * Math.sin(rad(A)) / Math.sin(rad(B));
      var P1 = [0, 0], P2 = [base, 0], P3 = [base - a, hgt];
      var facts = [
        { label: f('∠A', 'angle A'), value: f(fmt(A) + '°', fmt(A) + '°') },
        { label: f('∠B', 'angle B'), value: f(fmt(B) + '°', fmt(B) + '°') },
        { label: f('∠C', 'angle C'), value: f(fmt(C) + '°（三角形内角和 180°）', fmt(C) + '° (angles of a triangle add up to 180°)') },
        { label: f('外角', 'Exterior angle'), value: f('∠A 的外角 = ∠B + ∠C = ' + fmt(B + C) + '°', 'the exterior angle at A = ∠B + ∠C = ' + fmt(B + C) + '°') },
        { label: f('三边关系', 'Side lengths'), value: f('a + b > c（任意两边之和大于第三边）', 'a + b > c (any two sides add up to more than the third)') }
      ];
      return {
        curves: [],
        shapes: [poly([P1, P2, P3], { fill: true, color: 'c1' }), seg(P1, P2), seg(P2, P3), seg(P3, P1)],
        markers: [{ x: P1[0], y: P1[1] }, { x: P2[0], y: P2[1] }, { x: P3[0], y: P3[1] }],
        labels: [
          { x: P1[0], y: P1[1], label: f('A', 'A'), align: 'right', dx: -6, dy: 12 },
          { x: P2[0], y: P2[1], label: f('B', 'B'), dx: 6, dy: 14 },
          { x: P3[0], y: P3[1], label: f('C', 'C'), dx: 4, dy: -4 }
        ],
        facts: facts
      };
    }
  };

  /* ---------- 勾股定理 ---------- */
  FAMILIES.pythagoras = {
    params: [
      { key: 'a', min: 0.5, max: 8, step: 0.1, value: 3, label: f('直角边 a', 'leg a') },
      { key: 'b', min: 0.5, max: 8, step: 0.1, value: 4, label: f('直角边 b', 'leg b') }
    ],
    view: { xMin: -2, xMax: 11, yMin: -2, yMax: 9, square: true },
    build: function (v) {
      var a = v.a, b = v.b;
      var c = Math.sqrt(a * a + b * b);
      var A = [0, 0], B = [a, 0], C = [0, b];
      var facts = [
        { label: f('勾股定理', 'Pythagoras'), value: f('a² + b² = c²，即 ' + fmt(a * a) + ' + ' + fmt(b * b) + ' = ' + fmt(c * c), 'a² + b² = c², i.e. ' + fmt(a * a) + ' + ' + fmt(b * b) + ' = ' + fmt(c * c)) },
        { label: f('斜边 c', 'Hypotenuse c'), value: f(fmt(c), fmt(c)) },
        { label: f('两个锐角', 'The acute angles'), value: f(fmt(deg(Math.atan2(b, a))) + '° 与 ' + fmt(90 - deg(Math.atan2(b, a))) + '°', fmt(deg(Math.atan2(b, a))) + '° and ' + fmt(90 - deg(Math.atan2(b, a))) + '°') },
        { label: f('面积', 'Area'), value: f(fmt(a * b / 2), fmt(a * b / 2)) },
        { label: f('周长', 'Perimeter'), value: f(fmt(a + b + c), fmt(a + b + c)) }
      ];
      return {
        curves: [],
        shapes: [poly([A, B, C], { fill: true, color: 'c1' }), seg(A, B), seg(A, C), seg(B, C)],
        markers: [{ x: A[0], y: A[1] }, { x: B[0], y: B[1] }, { x: C[0], y: C[1] }],
        labels: [
          { x: A[0], y: A[1], label: f('A', 'A'), align: 'right', dx: -7, dy: 12 },
          { x: B[0], y: B[1], label: f('B', 'B'), dx: 6, dy: 14 },
          { x: C[0], y: C[1], label: f('C', 'C'), dx: -6, dy: -4, align: 'right' },
          { x: (a / 2), y: 0, label: f('a = ' + fmt(a), 'a = ' + fmt(a)), align: 'center', dx: 0, dy: 14 },
          { x: 0, y: b / 2, label: f('b = ' + fmt(b), 'b = ' + fmt(b)), align: 'right', dx: -8, dy: 0 },
          { x: a / 2, y: b / 2, label: f('c = ' + fmt(c), 'c = ' + fmt(c)), align: 'center', dx: 0, dy: -4, color: 'c2' }
        ],
        facts: facts
      };
    }
  };

  /* ---------- 锐角三角函数（单位圆上的定义） ---------- */
  FAMILIES.trigRatio = {
    params: [
      { key: 'theta', min: 5, max: 85, step: 1, value: 30, unit: 'deg', label: f('锐角 θ（度）', 'acute angle θ (deg)') }
    ],
    view: { xMin: -1.6, xMax: 1.6, yMin: -1.6, yMax: 1.6, square: true },
    build: function (v) {
      var th = rad(v.theta);
      var P = [Math.cos(th), Math.sin(th)];
      var Q = [Math.cos(th), 0];
      var facts = [
        { label: f('sin θ', 'sin θ'), value: f(fmt(Math.sin(th)), fmt(Math.sin(th))) },
        { label: f('cos θ', 'cos θ'), value: f(fmt(Math.cos(th)), fmt(Math.cos(th))) },
        { label: f('tan θ', 'tan θ'), value: f(fmt(Math.tan(th)), fmt(Math.tan(th))) },
        { label: f('关系', 'Relation'), value: f('sin²θ + cos²θ = 1，tan θ = sin θ / cos θ', 'sin²θ + cos²θ = 1 and tan θ = sin θ / cos θ') },
        { label: f('特殊角', 'Special angles'), value: f('30°: sin=0.5 cos=0.87 tan=0.58 ｜ 45°: 0.71 / 0.71 / 1 ｜ 60°: 0.87 / 0.5 / 1.73', '30°: 0.5 / 0.87 / 0.58 ｜ 45°: 0.71 / 0.71 / 1 ｜ 60°: 0.87 / 0.5 / 1.73') }
      ];
      return {
        curves: [],
        shapes: [
          circ(0, 0, 1, { color: 'c3', dashed: true }),
          seg([0, 0], P), seg(P, Q), seg([0, 0], Q),
          poly([[0, 0], P, Q], { fill: true, color: 'c1' })
        ],
        markers: [{ x: P[0], y: P[1] }, { x: Q[0], y: Q[1] }],
        labels: [
          { x: P[0], y: P[1], label: f('P', 'P'), dx: 6, dy: -2 },
          { x: Q[0], y: Q[1], label: f('Q', 'Q'), dx: 6, dy: 12 },
          { x: 0, y: 0, label: f('O', 'O'), align: 'right', dx: -7, dy: 12 },
          { x: Q[0] / 2, y: 0, label: f('cos θ = ' + fmt(Math.cos(th)), 'cos θ = ' + fmt(Math.cos(th))), align: 'center', dx: 0, dy: 14 },
          { x: P[0], y: P[1] / 2, label: f('sin θ = ' + fmt(Math.sin(th)), 'sin θ = ' + fmt(Math.sin(th))), align: 'right', dx: -8, dy: 0 },
          { x: P[0] / 2, y: P[1] / 2, label: f('tan θ', 'tan θ'), align: 'center', dx: 0, dy: -4, color: 'c2' }
        ],
        facts: facts
      };
    }
  };

  /* ---------- 解直角三角形 ---------- */
  FAMILIES.trigSolve = {
    params: [
      { key: 'theta', min: 15, max: 75, step: 1, value: 37, unit: 'deg', label: f('锐角 θ（度）', 'acute angle θ (deg)') },
      { key: 'h', min: 2, max: 10, step: 0.1, value: 6, label: f('斜边 h', 'hypotenuse h') }
    ],
    view: { xMin: -2, xMax: 12, yMin: -2, yMax: 10, square: true },
    build: function (v) {
      var th = rad(v.theta), h = v.h;
      var opp = h * Math.sin(th), adj = h * Math.cos(th);
      var A = [0, 0], B = [adj, 0], C = [adj, opp];
      var facts = [
        { label: f('对边（sin θ）', 'Opposite side (sin θ)'), value: f(fmt(opp), fmt(opp)) },
        { label: f('邻边（cos θ）', 'Adjacent side (cos θ)'), value: f(fmt(adj), fmt(adj)) },
        { label: f('斜边', 'Hypotenuse'), value: f(fmt(h), fmt(h)) },
        { label: f('另一个锐角', 'The other acute angle'), value: f(fmt(90 - v.theta) + '°', fmt(90 - v.theta) + '°') },
        { label: f('解题顺序', 'How to solve'), value: f('已知一角一边 → 用 sin/cos 求另一边 → 再求剩下的角', 'known: one angle and one side → use sin/cos for another side → find the last angle') }
      ];
      return {
        curves: [],
        shapes: [poly([A, B, C], { fill: true, color: 'c1' }), seg(A, B), seg(B, C), seg(A, C)],
        markers: [{ x: A[0], y: A[1] }, { x: B[0], y: B[1] }, { x: C[0], y: C[1] }],
        labels: [
          { x: A[0], y: A[1], label: f('A（θ = ' + fmt(v.theta) + '°）', 'A (θ = ' + fmt(v.theta) + '°)'), align: 'right', dx: -7, dy: 14 },
          { x: B[0], y: B[1], label: f('B', 'B'), dx: 6, dy: 14 },
          { x: C[0], y: C[1], label: f('C（直角）', 'C (right angle)'), dx: 6, dy: -2 },
          { x: adj / 2, y: 0, label: f(fmt(adj), fmt(adj)), align: 'center', dx: 0, dy: 14 },
          { x: adj, y: opp / 2, label: f(fmt(opp), fmt(opp)), align: 'center', dx: 8, dy: 0 },
          { x: adj / 2, y: opp / 2, label: f(fmt(h), fmt(h)), align: 'center', dx: 0, dy: -4, color: 'c2' }
        ],
        facts: facts
      };
    }
  };

  /* ---------- 等腰三角形 ---------- */
  FAMILIES.isosceles = {
    params: [
      { key: 'w', min: 0.5, max: 6, step: 0.1, value: 2, label: f('半底宽', 'half the base') },
      { key: 'h', min: 0.5, max: 8, step: 0.1, value: 5, label: f('高', 'height') }
    ],
    view: { xMin: -8, xMax: 8, yMin: -2, yMax: 9, square: true },
    build: function (v) {
      var w = v.w, h = v.h;
      var leg = Math.sqrt(w * w + h * h);
      var base = 2 * w;
      var baseAngle = deg(Math.atan2(h, w));
      var apex = 180 - 2 * baseAngle;
      var A = [-w, 0], B = [w, 0], C = [0, h], M = [0, 0];
      var facts = [
        { label: f('腰', 'Equal side'), value: f(fmt(leg), fmt(leg)) },
        { label: f('底', 'Base'), value: f(fmt(base), fmt(base)) },
        { label: f('底角', 'Base angle'), value: f(fmt(baseAngle) + '°', fmt(baseAngle) + '°') },
        { label: f('顶角', 'Apex angle'), value: f(fmt(apex) + '°', fmt(apex) + '°') },
        { label: f('三线合一', 'The three lines coincide'), value: f('顶角平分线、底边上的中线、底边上的高是同一条线', 'the apex bisector, the median and the altitude are one and the same line') }
      ];
      return {
        curves: [],
        shapes: [poly([A, B, C], { fill: true, color: 'c1' }), seg(A, B), seg(A, C), seg(B, C), seg(M, C, { color: 'c2', dashed: true })],
        markers: [{ x: A[0], y: A[1] }, { x: B[0], y: B[1] }, { x: C[0], y: C[1] }, { x: 0, y: 0 }],
        labels: [
          { x: A[0], y: A[1], label: f('A', 'A'), align: 'right', dx: -7, dy: 12 },
          { x: B[0], y: B[1], label: f('B', 'B'), dx: 6, dy: 12 },
          { x: C[0], y: C[1], label: f('C', 'C'), dx: 4, dy: -4 },
          { x: 0, y: 0, label: f('D（三线合一）', 'D (all three meet here)'), align: 'center', dx: 0, dy: 16 },
          { x: -w / 2, y: 0, label: f('底 = ' + fmt(base), 'base = ' + fmt(base)), align: 'center', dx: 0, dy: 14 },
          { x: 0, y: h / 2, label: f('h = ' + fmt(h), 'h = ' + fmt(h)), align: 'right', dx: -8, dy: 0 }
        ],
        facts: facts
      };
    }
  };

  /* ---------- 旋转 ---------- */
  FAMILIES.rotation = {
    params: [
      { key: 'theta', min: 0, max: 180, step: 1, value: 60, unit: 'deg', label: f('旋转角 θ（度）', 'rotation angle θ (deg)') },
      { key: 'r', min: 1, max: 6, step: 0.1, value: 4, label: f('旋转半径', 'radius') }
    ],
    view: { xMin: -8, xMax: 8, yMin: -8, yMax: 8, square: true },
    build: function (v) {
      var th = rad(v.theta), r = v.r;
      var O = [0, 0], A = [r, 0], A2 = [r * Math.cos(th), r * Math.sin(th)];
      var facts = [
        { label: f('旋转中心', 'Centre'), value: f('点 O', 'point O') },
        { label: f('旋转角', 'Rotation angle'), value: f(fmt(v.theta) + '°（顺时针为负）', fmt(v.theta) + '° (clockwise is negative)') },
        { label: f('OA = OA′', 'OA = OA′'), value: f(fmt(r) + ' = ' + fmt(r), fmt(r) + ' = ' + fmt(r)) },
        { label: f('∠AOA′', '∠AOA′'), value: f(fmt(v.theta) + '°', fmt(v.theta) + '°') },
        { label: f('旋转的性质', 'Property of a rotation'), value: f('对应点到旋转中心的距离相等，对应线段与旋转角相等', 'points keep their distance to the centre, and corresponding segments and angles are equal') }
      ];
      return {
        curves: [],
        shapes: [seg(O, A, { color: 'c3' }), seg(O, A2, { color: 'c1' }), seg(A, A2, { color: 'c2', dashed: true })],
        markers: [{ x: O[0], y: O[1] }, { x: A[0], y: A[1] }, { x: A2[0], y: A2[1] }],
        labels: [
          { x: O[0], y: O[1], label: f('O', 'O'), align: 'right', dx: -7, dy: 12 },
          { x: A[0], y: A[1], label: f('A', 'A'), dx: 6, dy: 12 },
          { x: A2[0], y: A2[1], label: f('A′', 'A′'), dx: 6, dy: -2 },
          { x: r / 2, y: 0, label: f('r = ' + fmt(r), 'r = ' + fmt(r)), align: 'center', dx: 0, dy: 14 }
        ],
        facts: facts
      };
    }
  };

  /* ---------- 相似三角形（位似） ---------- */
  FAMILIES.similar = {
    params: [
      { key: 'k', min: 0.3, max: 2.5, step: 0.1, value: 1.5, label: f('位似比 k', 'scale factor k') }
    ],
    view: { xMin: -10, xMax: 10, yMin: -8, yMax: 8, square: true },
    build: function (v) {
      var k = v.k;
      var O = [0, 0];
      var A = [-6, 0], B = [6, 0], C = [0, 6];
      var A2 = [O[0] + (A[0] - O[0]) * k, O[1] + (A[1] - O[1]) * k];
      var B2 = [O[0] + (B[0] - O[0]) * k, O[1] + (B[1] - O[1]) * k];
      var C2 = [O[0] + (C[0] - O[0]) * k, O[1] + (C[1] - O[1]) * k];
      var facts = [
        { label: f('位似中心', 'Centre of homothety'), value: f('点 O', 'point O') },
        { label: f('位似比', 'Scale factor'), value: f(fmt(k), fmt(k)) },
        { label: f('对应边之比', 'Ratio of corresponding sides'), value: f('OA′:OA = OB′:OB = OC′:OC = ' + fmt(k) + ':1', 'OA′:OA = OB′:OB = OC′:OC = ' + fmt(k) + ':1') },
        { label: f('对应角', 'Corresponding angles'), value: f('∠A′ = ∠A，∠B′ = ∠B，∠C′ = ∠C', '∠A′ = ∠A, ∠B′ = ∠B, ∠C′ = ∠C') },
        { label: f('面积之比', 'Ratio of areas'), value: f(fmt(k * k) + ' : 1（相似比的平方）', fmt(k * k) + ' : 1 (the square of the scale factor)') }
      ];
      return {
        curves: [],
        shapes: [
          poly([A, B, C], { color: 'c3', dashed: true }),
          poly([A2, B2, C2], { fill: true, color: 'c1' }),
          seg(O, A2, { color: 'c2', dashed: true }), seg(O, B2, { color: 'c2', dashed: true }), seg(O, C2, { color: 'c2', dashed: true })
        ],
        markers: [{ x: O[0], y: O[1] }, { x: A2[0], y: A2[1] }, { x: B2[0], y: B2[1] }, { x: C2[0], y: C2[1] }],
        labels: [
          { x: O[0], y: O[1], label: f('O', 'O'), align: 'right', dx: -7, dy: 12 },
          { x: A2[0], y: A2[1], label: f('A′', 'A′'), align: 'right', dx: -7, dy: 12 },
          { x: B2[0], y: B2[1], label: f('B′', 'B′'), dx: 6, dy: 12 },
          { x: C2[0], y: C2[1], label: f('C′', 'C′'), dx: 4, dy: -4 }
        ],
        facts: facts
      };
    }
  };

  /* ---------- 圆的基本性质与垂径定理 ---------- */
  FAMILIES.circleChord = {
    params: [
      { key: 'r', min: 2, max: 6, step: 0.1, value: 4, label: f('半径 r', 'radius r') },
      { key: 'd', min: 0, max: 6, step: 0.1, value: 2, label: f('圆心到弦的距离 d', 'distance from centre to the chord') }
    ],
    view: { xMin: -8, xMax: 8, yMin: -8, yMax: 8, square: true },
    build: function (v) {
      var r = v.r, d = Math.min(v.d, r);
      var half = Math.sqrt(Math.max(0, r * r - d * d));
      var A = [-half, d], B = [half, d], O = [0, 0], M = [0, d];
      var central = 2 * Math.asin(Math.min(1, half / r));
      var facts = [
        { label: f('垂径定理', 'Perpendicular-bisector theorem'), value: f('垂直于弦 AB 的直径平分弦，并且平分弦所对的弧', 'a diameter perpendicular to chord AB bisects the chord and the arcs it cuts off') },
        { label: f('弦长 AB', 'Chord AB'), value: f('2√(r² − d²) = ' + fmt(2 * half), '2√(r² − d²) = ' + fmt(2 * half)) },
        { label: f('半弦', 'Half the chord'), value: f(fmt(half), fmt(half)) },
        { label: f('圆心角 ∠AOB', 'Central angle ∠AOB'), value: f(fmt(deg(central)) + '°', fmt(deg(central)) + '°') },
        { label: f('弓形高', 'Height of the segment'), value: f('r − d = ' + fmt(r - d), 'r − d = ' + fmt(r - d)) },
        { label: f('到圆心的距离', 'Distance to the centre'), value: f('d = ' + fmt(d) + '（' + (d === 0 ? '弦过圆心' : (half > 0 ? '弦在圆内' : '弦退化成切点')) + '）', 'd = ' + fmt(d) + ' (' + (d === 0 ? 'the chord passes through the centre' : (half > 0 ? 'the chord lies inside' : 'the chord shrinks to a point')) + ')') }
      ];
      return {
        curves: [],
        shapes: [circ(0, 0, r, { color: 'c3' }), seg(A, B, { color: 'c1' }), seg(O, M, { color: 'c2', dashed: true })],
        markers: [{ x: O[0], y: O[1] }, { x: A[0], y: A[1] }, { x: B[0], y: B[1] }, { x: M[0], y: M[1] }],
        labels: [
          { x: O[0], y: O[1], label: f('O', 'O'), align: 'right', dx: -7, dy: 12 },
          { x: A[0], y: A[1], label: f('A', 'A'), align: 'right', dx: -7, dy: 12 },
          { x: B[0], y: B[1], label: f('B', 'B'), dx: 6, dy: 12 },
          { x: M[0], y: M[1], label: f('M', 'M'), dx: 6, dy: 12 },
          { x: 0, y: d / 2, label: f('d = ' + fmt(d), 'd = ' + fmt(d)), align: 'right', dx: -8, dy: 0 },
          { x: 0, y: -r / 2, label: f('r = ' + fmt(r), 'r = ' + fmt(r)), align: 'right', dx: -8, dy: 0, color: 'c2' }
        ],
        facts: facts
      };
    }
  };

  /* ---------- 圆周角定理 ---------- */
  FAMILIES.circleAngle = {
    params: [
      { key: 'r', min: 2, max: 5, step: 0.1, value: 3.5, label: f('半径 r', 'radius r') },
      { key: 'alpha', min: 20, max: 160, step: 1, value: 90, unit: 'deg', label: f('圆心角 α（度）', 'central angle α (deg)') }
    ],
    view: { xMin: -7, xMax: 7, yMin: -7, yMax: 7, square: true },
    build: function (v) {
      var r = v.r, alpha = rad(v.alpha);
      var O = [0, 0];
      var A = [r * Math.cos(alpha / 2), r * Math.sin(alpha / 2)];
      var B = [r * Math.cos(alpha / 2), -r * Math.sin(alpha / 2)];
      var C = [-r, 0];                     /* 圆周角在弧 AB 的另一侧 */
      var facts = [
        { label: f('圆周角定理', 'Inscribed-angle theorem'), value: f('同弧所对的圆周角等于圆心角的一半：∠ACB = ½∠AOB', 'an inscribed angle is half the central angle on the same arc: ∠ACB = ½∠AOB') },
        { label: f('圆心角 ∠AOB', 'Central angle ∠AOB'), value: f(fmt(v.alpha) + '°', fmt(v.alpha) + '°') },
        { label: f('圆周角 ∠ACB', 'Inscribed angle ∠ACB'), value: f(fmt(v.alpha / 2) + '°', fmt(v.alpha / 2) + '°') },
        { label: f('直径所对的圆周角', 'Angle in a semicircle'), value: f('90°（当 AB 是直径时）', '90° (when AB is a diameter)') },
        { label: f('推论', 'Corollary'), value: f('同弧所对的圆周角相等', 'angles standing on the same arc are equal') }
      ];
      return {
        curves: [],
        shapes: [
          circ(0, 0, r, { color: 'c3' }),
          seg(O, A, { color: 'c2' }), seg(O, B, { color: 'c2' }),
          seg(A, B, { color: 'c1' }), seg(A, C, { color: 'c1' }), seg(B, C, { color: 'c1' }),
          arc(0, 0, r, alpha / 2, -alpha / 2 + Math.PI * 2, { color: 'c4', width: 3 })
        ],
        markers: [{ x: O[0], y: O[1] }, { x: A[0], y: A[1] }, { x: B[0], y: B[1] }, { x: C[0], y: C[1] }],
        labels: [
          { x: O[0], y: O[1], label: f('O', 'O'), align: 'right', dx: -7, dy: 12 },
          { x: A[0], y: A[1], label: f('A', 'A'), dx: 6, dy: -2 },
          { x: B[0], y: B[1], label: f('B', 'B'), dx: 6, dy: 12 },
          { x: C[0], y: C[1], label: f('C', 'C'), align: 'right', dx: -7, dy: 4 }
        ],
        facts: facts
      };
    }
  };

  /* ---------- 直线与圆的位置关系 ---------- */
  FAMILIES.circleLine = {
    params: [
      { key: 'r', min: 1, max: 5, step: 0.1, value: 3, label: f('半径 r', 'radius r') },
      { key: 'd', min: 0, max: 7, step: 0.1, value: 1.5, label: f('圆心到直线的距离 d', 'distance from the centre to the line') }
    ],
    view: { xMin: -8, xMax: 8, yMin: -6, yMax: 8, square: true },
    build: function (v) {
      var r = v.r, d = v.d;
      var rel = d < r - 1e-9 ? 'secant' : (Math.abs(d - r) < 1e-9 ? 'tangent' : 'disjoint');
      var relZh = rel === 'secant' ? '相交（两点）' : (rel === 'tangent' ? '相切（一点）' : '相离');
      var relEn = rel === 'secant' ? 'secant (two points)' : (rel === 'tangent' ? 'tangent (one point)' : 'disjoint');
      var chord = d < r ? 2 * Math.sqrt(r * r - d * d) : 0;
      var facts = [
        { label: f('位置关系', 'Position'), value: f(relZh, relEn) },
        { label: f('判定方法', 'How to tell'), value: f('比较圆心到直线的距离 d 和半径 r：d < r 相交，d = r 相切，d > r 相离', 'compare d with r: d < r secant, d = r tangent, d > r disjoint') },
        { label: f('d 与 r', 'd and r'), value: f('d = ' + fmt(d) + '，r = ' + fmt(r), 'd = ' + fmt(d) + ', r = ' + fmt(r)) },
        { label: f('弦长', 'Chord length'), value: f(rel === 'disjoint' ? '没有弦' : (rel === 'tangent' ? '切点，弦长 0' : '2√(r² − d²) = ' + fmt(chord)), rel === 'disjoint' ? 'no chord' : (rel === 'tangent' ? 'a single tangent point, so the chord is 0' : '2√(r² − d²) = ' + fmt(chord))) },
        { label: f('切线', 'Tangent'), value: f('切线与圆只有一个公共点，并且垂直于经过该点的半径', 'a tangent meets the circle at one point and is perpendicular to the radius there') }
      ];
      return {
        curves: [],
        shapes: [
          circ(0, 0, r, { color: 'c3' }),
          seg([-7, d], [7, d], { color: rel === 'disjoint' ? 'c1' : 'c2', width: 2.6 }),
          d < r ? seg([-Math.sqrt(r * r - d * d), d], [Math.sqrt(r * r - d * d), d], { color: 'c1', dashed: true }) : null
        ].filter(Boolean),
        markers: [{ x: 0, y: 0 }].concat(d < r ? [{ x: -Math.sqrt(r * r - d * d), y: d }, { x: Math.sqrt(r * r - d * d), y: d }] : []),
        labels: [
          { x: 0, y: 0, label: f('O', 'O'), align: 'right', dx: -7, dy: 12 },
          { x: 0, y: d, label: f('d = ' + fmt(d), 'd = ' + fmt(d)), align: 'center', dx: 0, dy: -6 },
          { x: 0, y: -r, label: f('r = ' + fmt(r), 'r = ' + fmt(r)), align: 'center', dx: 0, dy: 16, color: 'c2' }
        ],
        facts: facts
      };
    }
  };

  /* ---------- 圆的切线与切线长 ---------- */
  FAMILIES.tangent = {
    params: [
      { key: 'r', min: 1, max: 4, step: 0.1, value: 2, label: f('半径 r', 'radius r') },
      { key: 'd', min: 2, max: 9, step: 0.1, value: 5, label: f('OP（圆心到外点的距离）', 'OP (centre to the outside point)') }
    ],
    view: { xMin: -6, xMax: 11, yMin: -6, yMax: 6, square: true },
    build: function (v) {
      var r = v.r, d = Math.max(v.d, r + 0.2);
      var O = [0, 0], P = [d, 0];
      var len = Math.sqrt(d * d - r * r);
      var T = [r * r / d, r * len / d];       /* 切点：OT ⊥ PT */
      var facts = [
        { label: f('切线长 PT', 'Tangent length PT'), value: f('√(OP² − r²) = ' + fmt(len), '√(OP² − r²) = ' + fmt(len)) },
        { label: f('为什么', 'Why'), value: f('切线 PT ⊥ 半径 OT，所以 △OPT 是直角三角形：OP² = OT² + PT²', 'the tangent is perpendicular to the radius, so △OPT is right-angled: OP² = OT² + PT²') },
        { label: f('切线的性质', 'Tangent properties'), value: f('切线垂直于过切点的半径；过圆外一点的两条切线段相等', 'a tangent is perpendicular to the radius through the point; the two tangents from an outside point are equal') },
        { label: f('OP', 'OP'), value: f(fmt(d) + '（必须大于半径 ' + fmt(r) + '）', fmt(d) + ' (must be larger than the radius ' + fmt(r) + ')') }
      ];
      return {
        curves: [],
        shapes: [
          circ(0, 0, r, { color: 'c3' }),
          seg(O, P, { color: 'c2', dashed: true }),
          seg(P, T, { color: 'c1' }),
          seg(O, T, { color: 'c4' })
        ],
        markers: [{ x: O[0], y: O[1] }, { x: P[0], y: P[1] }, { x: T[0], y: T[1] }],
        labels: [
          { x: O[0], y: O[1], label: f('O', 'O'), align: 'right', dx: -7, dy: 12 },
          { x: P[0], y: P[1], label: f('P', 'P'), dx: 6, dy: 12 },
          { x: T[0], y: T[1], label: f('T（切点）', 'T (tangent point)'), dx: 6, dy: -2 },
          { x: d / 2, y: 0, label: f('OP = ' + fmt(d), 'OP = ' + fmt(d)), align: 'center', dx: 0, dy: 16 },
          { x: (P[0] + T[0]) / 2, y: (P[1] + T[1]) / 2, label: f('PT = ' + fmt(len), 'PT = ' + fmt(len)), align: 'center', dx: 0, dy: -4, color: 'c1' }
        ],
        facts: facts
      };
    }
  };

  /* ---------- 动点（一）：矩形上的动点与面积 ---------- */
  FAMILIES.movingPoint = {
    params: [
      { key: 'w', min: 3, max: 10, step: 0.1, value: 6, label: f('矩形宽 AB', 'rectangle width AB') },
      { key: 'h', min: 1.5, max: 6, step: 0.1, value: 4, label: f('矩形高 AD', 'rectangle height AD') },
      { key: 't', min: 0, max: 6, step: 0.1, value: 2, label: f('动点 P 的位置 DP', 'position DP of the moving point P') }
    ],
    view: { xMin: -2, xMax: 12, yMin: -2, yMax: 8, square: true },
    build: function (v) {
      var w = v.w, h = v.h;
      var t = Math.min(Math.max(v.t, 0), w);
      var D = [0, 0], C = [w, 0], B = [w, h], A = [0, h], P = [t, 0];
      var sADP = 0.5 * h * t;
      var sBCP = 0.5 * h * (w - t);
      var sABP = w * h - sADP - sBCP;
      var facts = [
        { label: f('DP', 'DP'), value: f(fmt(t), fmt(t)) },
        { label: f('PC', 'PC'), value: f(fmt(w - t), fmt(w - t)) },
        { label: f('S△ADP', 'Area of △ADP'), value: f('½·AD·DP = ' + fmt(sADP), '½·AD·DP = ' + fmt(sADP)) },
        { label: f('S△BCP', 'Area of △BCP'), value: f('½·BC·PC = ' + fmt(sBCP), '½·BC·PC = ' + fmt(sBCP)) },
        { label: f('S△ABP（定值！）', 'Area of △ABP (constant!)'), value: f(fmt(sABP) + '（P 怎么动都不变）', fmt(sABP) + ' (it does not change as P moves)') },
        { label: f('S△ADP 的取值范围', 'Range of S△ADP'), value: f('0 < S < ' + fmt(0.5 * h * w) + '（P 从 D 走到 C）', '0 < S < ' + fmt(0.5 * h * w) + ' (as P goes from D to C)') }
      ];
      return {
        curves: [],
        shapes: [
          poly([D, C, B, A], { color: 'c3', dashed: true }),
          poly([A, D, P], { fill: true, color: 'c1' }),
          poly([B, C, P], { fill: true, color: 'c2' }),
          seg(A, P, { color: 'c4' }), seg(B, P, { color: 'c4' })
        ],
        markers: [{ x: A[0], y: A[1] }, { x: B[0], y: B[1] }, { x: C[0], y: C[1] }, { x: D[0], y: D[1] }, { x: P[0], y: P[1], color: 'c4' }],
        labels: [
          { x: A[0], y: A[1], label: f('A', 'A'), align: 'right', dx: -7, dy: -4 },
          { x: B[0], y: B[1], label: f('B', 'B'), dx: 6, dy: -4 },
          { x: C[0], y: C[1], label: f('C', 'C'), dx: 6, dy: 12 },
          { x: D[0], y: D[1], label: f('D', 'D'), align: 'right', dx: -7, dy: 12 },
          { x: P[0], y: P[1], label: f('P（动点）', 'P (moving point)'), align: 'center', dx: 0, dy: 16, color: 'c4' }
        ],
        facts: facts
      };
    }
  };

  /* ---------- 动点（二）：勾股定理与取值范围 ---------- */
  FAMILIES.movingRange = {
    params: [
      { key: 'w', min: 3, max: 9, step: 0.1, value: 6, label: f('AB', 'AB') },
      { key: 'h', min: 2, max: 7, step: 0.1, value: 4, label: f('BC（高）', 'BC (height)') },
      { key: 't', min: 0, max: 6, step: 0.1, value: 3, label: f('AP', 'AP') }
    ],
    view: { xMin: -2, xMax: 11, yMin: -2, yMax: 9, square: true },
    build: function (v) {
      var w = v.w, h = v.h;
      var t = Math.min(Math.max(v.t, 0), w);
      var A = [0, 0], B = [w, 0], C = [w, h], D = [0, h], P = [t, 0];
      var pc = Math.sqrt((w - t) * (w - t) + h * h);
      var minPC = h;
      var maxPC = Math.sqrt(w * w + h * h);
      var facts = [
        { label: f('PC²（用勾股定理）', 'PC² (by Pythagoras)'), value: f('(AB − AP)² + BC² = ' + fmt(w - t) + '² + ' + fmt(h) + '² = ' + fmt(pc * pc), '(AB − AP)² + BC² = ' + fmt(w - t) + '² + ' + fmt(h) + '² = ' + fmt(pc * pc)) },
        { label: f('PC', 'PC'), value: f(fmt(pc), fmt(pc)) },
        { label: f('PC 的取值范围', 'Range of PC'), value: f(fmt(minPC) + ' ≤ PC ≤ ' + fmt(maxPC), fmt(minPC) + ' ≤ PC ≤ ' + fmt(maxPC)) },
        { label: f('最小值', 'Minimum'), value: f('PC 最短是 BC = ' + fmt(minPC) + '（P 与 B 重合）', 'the shortest PC is BC = ' + fmt(minPC) + ' (P coincides with B)') },
        { label: f('最大值', 'Maximum'), value: f('PC 最长是 AC = ' + fmt(maxPC) + '（P 与 A 重合）', 'the longest PC is AC = ' + fmt(maxPC) + ' (P coincides with A)') },
        { label: f('看成二次函数', 'Seen as a quadratic'), value: f('令 x = AB − AP，则 PC² = x² + ' + fmt(h * h) + '，这是开口向上的抛物线，顶点在 x = 0 处', 'let x = AB − AP, then PC² = x² + ' + fmt(h * h) + ', an upward parabola whose vertex is at x = 0') }
      ];
      return {
        curves: [],
        shapes: [
          poly([A, B, C, D], { color: 'c3', dashed: true }),
          poly([P, B, C], { fill: true, color: 'c1' }),
          seg(P, C, { color: 'c2' })
        ],
        markers: [{ x: A[0], y: A[1] }, { x: B[0], y: B[1] }, { x: C[0], y: C[1] }, { x: D[0], y: D[1] }, { x: P[0], y: P[1], color: 'c4' }],
        labels: [
          { x: A[0], y: A[1], label: f('A', 'A'), align: 'right', dx: -7, dy: 12 },
          { x: B[0], y: B[1], label: f('B', 'B'), dx: 6, dy: 12 },
          { x: C[0], y: C[1], label: f('C', 'C'), dx: 6, dy: -4 },
          { x: D[0], y: D[1], label: f('D', 'D'), align: 'right', dx: -7, dy: -4 },
          { x: P[0], y: P[1], label: f('P（动点）', 'P (moving point)'), align: 'center', dx: 0, dy: 16, color: 'c4' },
          { x: (P[0] + C[0]) / 2, y: (P[1] + C[1]) / 2, label: f('PC = ' + fmt(pc), 'PC = ' + fmt(pc)), align: 'center', dx: 0, dy: -4, color: 'c2' }
        ],
        facts: facts
      };
    }
  };

  /* ---------- 动点（三）：圆上的动点与周长范围 ---------- */
  FAMILIES.movingCircle = {
    params: [
      { key: 'r', min: 1, max: 5, step: 0.1, value: 3, label: f('半径 r', 'radius r') },
      { key: 'theta', min: 5, max: 175, step: 1, value: 60, unit: 'deg', label: f('动点 C 的位置 θ（度）', 'position θ of the moving point C (deg)') }
    ],
    view: { xMin: -7, xMax: 7, yMin: -7, yMax: 7, square: true },
    build: function (v) {
      var r = v.r, th = rad(v.theta);
      var O = [0, 0], A = [-r, 0], B = [r, 0];
      var C = [r * Math.cos(th), r * Math.sin(th)];
      var ac = 2 * r * Math.cos(th / 2);
      var bc = 2 * r * Math.sin(th / 2);
      var peri = ac + bc + 2 * r;
      var facts = [
        { label: f('∠ACB', '∠ACB'), value: f('90°（AB 是直径，直径所对的圆周角是直角）', '90° (AB is a diameter, so the angle in a semicircle is right)') },
        { label: f('AC', 'AC'), value: f(fmt(ac), fmt(ac)) },
        { label: f('BC', 'BC'), value: f(fmt(bc), fmt(bc)) },
        { label: f('勾股验证', 'Pythagoras check'), value: f('AC² + BC² = ' + fmt(ac * ac) + ' + ' + fmt(bc * bc) + ' = ' + fmt(4 * r * r) + ' = AB²', 'AC² + BC² = ' + fmt(ac * ac) + ' + ' + fmt(bc * bc) + ' = ' + fmt(4 * r * r) + ' = AB²') },
        { label: f('周长范围', 'Range of the perimeter'), value: f(fmt(2 * r + 2 * r) + ' ≤ 周长 ≤ ' + fmt(2 * r + 2 * r * Math.SQRT2) + '（C 在 A、B 时最大）', fmt(2 * r + 2 * r) + ' ≤ perimeter ≤ ' + fmt(2 * r + 2 * r * Math.SQRT2) + ' (largest when C is at A or B)') },
        { label: f('当前周长', 'Perimeter now'), value: f(fmt(peri), fmt(peri)) }
      ];
      return {
        curves: [],
        shapes: [
          circ(0, 0, r, { color: 'c3' }),
          seg(A, B, { color: 'c2', dashed: true }),
          seg(A, C, { color: 'c1' }), seg(B, C, { color: 'c1' }),
          poly([A, C, B], { fill: true, color: 'c4' })
        ],
        markers: [{ x: A[0], y: A[1] }, { x: B[0], y: B[1] }, { x: O[0], y: O[1] }, { x: C[0], y: C[1], color: 'c4' }],
        labels: [
          { x: A[0], y: A[1], label: f('A', 'A'), align: 'right', dx: -7, dy: 12 },
          { x: B[0], y: B[1], label: f('B', 'B'), dx: 6, dy: 12 },
          { x: O[0], y: O[1], label: f('O', 'O'), align: 'right', dx: -7, dy: 12 },
          { x: C[0], y: C[1], label: f('C（动点）', 'C (moving point)'), dx: 6, dy: -4, color: 'c4' }
        ],
        facts: facts
      };
    }
  };

  /* ---------- 圆与三角形综合：扇形面积最值 ---------- */
  FAMILIES.arcArea = {
    params: [
      { key: 'r', min: 1, max: 5, step: 0.1, value: 3, label: f('半径 r', 'radius r') },
      { key: 'theta', min: 10, max: 170, step: 1, value: 60, unit: 'deg', label: f('∠AOP（度）', '∠AOP (deg)') }
    ],
    view: { xMin: -7, xMax: 7, yMin: -7, yMax: 7, square: true },
    build: function (v) {
      var r = v.r, th = rad(v.theta);
      var O = [0, 0], A = [r, 0], P = [r * Math.cos(th), r * Math.sin(th)];
      var area = 0.5 * r * r * Math.sin(th);
      var maxArea = 0.5 * r * r;
      var facts = [
        { label: f('S△AOP', 'Area of △AOP'), value: f('½·OA·OP·sin∠AOP = ½r²sinθ = ' + fmt(area), '½·OA·OP·sin∠AOP = ½r²sinθ = ' + fmt(area)) },
        { label: f('最大值', 'Maximum'), value: f(fmt(maxArea) + '（θ = 90° 时取到）', fmt(maxArea) + ' (reached at θ = 90°)') },
        { label: f('什么时候取到', 'When'), value: f('∠AOP = 90°，即 △AOP 是等腰直角三角形', 'when ∠AOP = 90°, i.e. △AOP is an isosceles right triangle') },
        { label: f('底边 AP', 'Base AP'), value: f('2r·sin(θ/2) = ' + fmt(2 * r * Math.sin(th / 2)), '2r·sin(θ/2) = ' + fmt(2 * r * Math.sin(th / 2))) },
        { label: f('思路', 'Idea'), value: f('等腰三角形的面积 = ½ 底 × 高，转成三角函数就是 sin θ 的最值问题', 'the area of an isosceles triangle is ½ base × height, which turns into a sine maximum') }
      ];
      return {
        curves: [],
        shapes: [
          circ(0, 0, r, { color: 'c3' }),
          seg(O, A, { color: 'c2' }), seg(O, P, { color: 'c2' }), seg(A, P, { color: 'c1' }),
          poly([O, A, P], { fill: true, color: 'c4' })
        ],
        markers: [{ x: O[0], y: O[1] }, { x: A[0], y: A[1] }, { x: P[0], y: P[1], color: 'c4' }],
        labels: [
          { x: O[0], y: O[1], label: f('O', 'O'), align: 'right', dx: -7, dy: 12 },
          { x: A[0], y: A[1], label: f('A', 'A'), dx: 6, dy: 4 },
          { x: P[0], y: P[1], label: f('P（动点）', 'P (moving point)'), dx: 6, dy: -4, color: 'c4' },
          { x: r / 2, y: 0, label: f('r = ' + fmt(r), 'r = ' + fmt(r)), align: 'center', dx: 0, dy: 16 }
        ],
        facts: facts
      };
    }
  };

  /* ---------- 椭圆 ---------- */
  FAMILIES.ellipse = {
    params: [
      { key: 'a', min: 2, max: 8, step: 0.1, value: 5, label: f('长半轴 a', 'semi-major axis a') },
      { key: 'b', min: 0.5, max: 7, step: 0.1, value: 3, label: f('短半轴 b', 'semi-minor axis b') }
    ],
    view: { xMin: -10, xMax: 10, yMin: -9, yMax: 9, square: true },
    build: function (v) {
      var a = Math.max(v.a, 0.6), b = Math.min(v.b, a - 0.1);
      var c = Math.sqrt(Math.max(0, a * a - b * b));
      var e = c / a;
      var facts = [
        { label: f('标准方程', 'Standard equation'), value: f('x²/' + fmt(a * a) + ' + y²/' + fmt(b * b) + ' = 1', 'x²/' + fmt(a * a) + ' + y²/' + fmt(b * b) + ' = 1') },
        { label: f('焦点', 'Foci'), value: f('(±' + fmt(c) + ', 0)', '(±' + fmt(c) + ', 0)') },
        { label: f('离心率 e', 'Eccentricity e'), value: f(fmt(e) + '（0 < e < 1，越大越扁）', fmt(e) + ' (0 < e < 1; the flatter it is, the larger e is)') },
        { label: f('a、b、c 的关系', 'Relation of a, b, c'), value: f('a² = b² + c²', 'a² = b² + c²') },
        { label: f('焦点定义', 'Focus definition'), value: f('到两个焦点的距离之和等于 2a = ' + fmt(2 * a), 'the sum of the distances to the two foci equals 2a = ' + fmt(2 * a)) }
      ];
      return {
        curves: [],
        shapes: [
          poly(ring(0, 0, a, b, 160), { color: 'c1' }),
          seg([-a, 0], [a, 0], { color: 'c3', dashed: true }),
          seg([-b, 0], [b, 0], { color: 'c3', dashed: true })
        ],
        markers: [{ x: -c, y: 0 }, { x: c, y: 0 }, { x: a, y: 0 }, { x: -a, y: 0 }],
        labels: [
          { x: -c, y: 0, label: f('F₁', 'F₁'), align: 'right', dx: -6, dy: 14 },
          { x: c, y: 0, label: f('F₂', 'F₂'), dx: 6, dy: 14 },
          { x: a, y: 0, label: f('a', 'a'), dx: 6, dy: 14 }
        ],
        facts: facts
      };
    }
  };

  /* ---------- 双曲线 ---------- */
  FAMILIES.hyperbola = {
    params: [
      { key: 'a', min: 1, max: 5, step: 0.1, value: 2.5, label: f('实半轴 a', 'semi-transverse axis a') },
      { key: 'b', min: 0.5, max: 5, step: 0.1, value: 2, label: f('虚半轴 b', 'semi-conjugate axis b') }
    ],
    view: { xMin: -10, xMax: 10, yMin: -9, yMax: 9, square: true },
    build: function (v) {
      var a = v.a, b = v.b;
      var c = Math.sqrt(a * a + b * b);
      var e = c / a;
      var branch = [];
      for (var i = 0; i <= 120; i++) {
        var t = -8 + 16 * i / 120;
        var y = b * Math.sqrt(Math.max(0, t * t / (a * a) - 1));
        branch.push([a * Math.sqrt(Math.max(0, 1 + y * y / (b * b))), y]);
      }
      var left = branch.map(function (p) { return [-p[0], p[1]]; });
      var facts = [
        { label: f('标准方程', 'Standard equation'), value: f('x²/' + fmt(a * a) + ' − y²/' + fmt(b * b) + ' = 1', 'x²/' + fmt(a * a) + ' − y²/' + fmt(b * b) + ' = 1') },
        { label: f('焦点', 'Foci'), value: f('(±' + fmt(c) + ', 0)', '(±' + fmt(c) + ', 0)') },
        { label: f('离心率 e', 'Eccentricity e'), value: f(fmt(e) + '（e > 1）', fmt(e) + ' (e > 1)') },
        { label: f('渐近线', 'Asymptotes'), value: f('y = ±' + fmt(b / a) + 'x', 'y = ±' + fmt(b / a) + 'x') },
        { label: f('顶点', 'Vertices'), value: f('(±' + fmt(a) + ', 0)', '(±' + fmt(a) + ', 0)') }
      ];
      return {
        curves: [],
        shapes: [
          poly(branch, { color: 'c1' }), poly(left, { color: 'c1' }),
          seg([-10, 10 * b / a], [10, 10 * b / a], { color: 'c3', dashed: true }),
          seg([-10, -10 * b / a], [10, -10 * b / a], { color: 'c3', dashed: true })
        ],
        markers: [{ x: -c, y: 0 }, { x: c, y: 0 }, { x: a, y: 0 }, { x: -a, y: 0 }],
        labels: [
          { x: -c, y: 0, label: f('F₁', 'F₁'), align: 'right', dx: -6, dy: 14 },
          { x: c, y: 0, label: f('F₂', 'F₂'), dx: 6, dy: 14 },
          { x: a, y: 0, label: f('a', 'a'), dx: 6, dy: 14 }
        ],
        facts: facts
      };
    }
  };

  /* ---------- 抛物线 ---------- */
  FAMILIES.parabola = {
    params: [
      { key: 'p', min: 0.5, max: 6, step: 0.1, value: 2, label: f('焦距参数 p', 'focal parameter p') }
    ],
    view: { xMin: -8, xMax: 10, yMin: -8, yMax: 8, square: true },
    build: function (v) {
      var p = v.p;
      var pts = [];
      for (var i = 0; i <= 120; i++) {
        var y = -7 + 14 * i / 120;
        pts.push([y * y / (2 * p), y]);
      }
      var facts = [
        { label: f('标准方程', 'Standard equation'), value: f('y² = 2px（p = ' + fmt(p) + '）', 'y² = 2px (p = ' + fmt(p) + ')') },
        { label: f('焦点', 'Focus'), value: f('(p/2, 0) = (' + fmt(p / 2) + ', 0)', '(p/2, 0) = (' + fmt(p / 2) + ', 0)') },
        { label: f('准线', 'Directrix'), value: f('x = −p/2 = ' + fmt(-p / 2), 'x = −p/2 = ' + fmt(-p / 2)) },
        { label: f('顶点', 'Vertex'), value: f('(0, 0)', '(0, 0)') },
        { label: f('焦点定义', 'Focus definition'), value: f('到焦点和准线的距离相等', 'the distance to the focus equals the distance to the directrix') }
      ];
      return {
        curves: [],
        shapes: [
          poly(pts, { color: 'c1' }),
          seg([-p / 2, -7], [-p / 2, 7], { color: 'c3', dashed: true }),
          seg([0, 0], [p / 2, 0], { color: 'c2', dashed: true })
        ],
        markers: [{ x: 0, y: 0 }, { x: p / 2, y: 0 }],
        labels: [
          { x: 0, y: 0, label: f('O（顶点）', 'O (vertex)'), align: 'right', dx: -7, dy: 12 },
          { x: p / 2, y: 0, label: f('F（焦点）', 'F (focus)'), dx: 6, dy: 14, color: 'c2' }
        ],
        facts: facts
      };
    }
  };

  /* ---------- 直线与圆的弦长 ---------- */
  FAMILIES.chord = {
    params: [
      { key: 'r', min: 2, max: 6, step: 0.1, value: 4, label: f('半径 r', 'radius r') },
      { key: 'k', min: -2, max: 2, step: 0.1, value: 0.5, label: f('直线斜率 k', 'slope k of the line') },
      { key: 'b', min: -6, max: 6, step: 0.1, value: 2, label: f('直线截距 b', 'intercept b of the line') }
    ],
    view: { xMin: -9, xMax: 9, yMin: -9, yMax: 9, square: true },
    build: function (v) {
      var r = v.r, k = v.k, b = v.b;
      var d = Math.abs(b) / Math.sqrt(1 + k * k);          /* 圆心到直线的距离 */
      var x0 = -k * b / (1 + k * k), y0 = b / (1 + k * k); /* 垂足 */
      var foot = [x0, y0];
      var half = Math.sqrt(Math.max(0, r * r - d * d));
      var dir = [-k, 1];
      var len = Math.sqrt(dir[0] * dir[0] + dir[1] * dir[1]);
      var P1 = [foot[0] - dir[0] / len * half, foot[1] - dir[1] / len * half];
      var P2 = [foot[0] + dir[0] / len * half, foot[1] + dir[1] / len * half];
      var cuts = d <= r;
      var facts = [
        { label: f('圆心到直线的距离', 'Distance from the centre to the line'), value: f('d = |b|/√(1+k²) = ' + fmt(d), 'd = |b|/√(1+k²) = ' + fmt(d)) },
        { label: f('与圆的关系', 'Relation to the circle'), value: f(!cuts ? '相离，没有交点' : (Math.abs(d - r) < 1e-9 ? '相切，弦长为 0' : '相交'), !cuts ? 'disjoint: no intersection' : (Math.abs(d - r) < 1e-9 ? 'tangent: the chord is 0' : 'secant')) },
        { label: f('弦长', 'Chord length'), value: f(cuts ? '2√(r² − d²) = ' + fmt(2 * half) : '—', cuts ? '2√(r² − d²) = ' + fmt(2 * half) : '—') },
        { label: f('弦中点', 'Midpoint of the chord'), value: f(cuts ? '(' + fmt(foot[0]) + ', ' + fmt(foot[1]) + ')，它到圆心的距离就是 d' : '—', cuts ? '(' + fmt(foot[0]) + ', ' + fmt(foot[1]) + '), its distance to the centre is d' : '—') },
        { label: f('联立方程', 'The system'), value: f('x² + y² = r² 与 y = kx + b 联立，消元得二次方程', 'x² + y² = r² together with y = kx + b, eliminating y gives a quadratic') }
      ];
      return {
        curves: [],
        shapes: [
          circ(0, 0, r, { color: 'c3' }),
          seg([-8, k * -8 + b], [8, k * 8 + b], { color: 'c1', width: 2.6 }),
          cuts ? seg(P1, P2, { color: 'c2', width: 3 }) : null,
          cuts ? seg([0, 0], foot, { color: 'c4', dashed: true }) : null
        ].filter(Boolean),
        markers: [{ x: 0, y: 0 }].concat(cuts ? [{ x: P1[0], y: P1[1], color: 'c2' }, { x: P2[0], y: P2[1], color: 'c2' }] : []),
        labels: [
          { x: 0, y: 0, label: f('O', 'O'), align: 'right', dx: -7, dy: 12 },
          { x: foot[0], y: foot[1], label: f('弦中点', 'midpoint'), align: 'center', dx: 0, dy: 16, color: 'c4' }
        ],
        facts: facts
      };
    }
  };

  /* ---------- 导数与面积变化率 ---------- */
  FAMILIES.areaRate = {
    params: [
      { key: 'x', min: 0.2, max: 6, step: 0.1, value: 3, label: f('面积上界 x', 'upper limit x of the area') }
    ],
    view: { xMin: -1, xMax: 7, yMin: -1, yMax: 8, square: true },
    build: function (v) {
      var x = v.x;
      var area = x * x * x / 3;
      var rate = x * x;
      var pts = [];
      for (var i = 0; i <= 200; i++) {
        var t = 7 * i / 200;
        pts.push([t, t * t]);
      }
      var facts = [
        { label: f('面积', 'Area'), value: f('S(x) = x³/3 = ' + fmt(area), 'S(x) = x³/3 = ' + fmt(area)) },
        { label: f('面积的变化率', 'Rate of change of the area'), value: f("S'(x) = x² = " + fmt(rate) + '，正好等于 f(x)', "S'(x) = x² = " + fmt(rate) + ', which is exactly f(x)') },
        { label: f('导数的意义', 'What a derivative means'), value: f('导数就是函数在该点的变化率（切线斜率）', 'the derivative is the rate of change at that point (the slope of the tangent)') },
        { label: f('几何意义', 'Geometric meaning'), value: f('曲边梯形以 x 为底的那条竖边，越往右增长越快', 'the vertical side of the curved trapezoid grows faster and faster') }
      ];
      return {
        curves: [{ points: pts, color: 'c1', label: f('y = x²', 'y = x²') }],
        shapes: [
          poly([[0, 0], [x, 0], [x, x * x]], { fill: true, color: 'c2' }),
          seg([0, 0], [x, 0], { color: 'c4' })
        ],
        markers: [{ x: x, y: x * x, color: 'c2' }],
        labels: [
          { x: x / 2, y: 0, label: f('x = ' + fmt(x), 'x = ' + fmt(x)), align: 'center', dx: 0, dy: 16, color: 'c4' },
          { x: x, y: x * x, label: f('S = ' + fmt(area), 'S = ' + fmt(area)), align: 'center', dx: 0, dy: -4, color: 'c2' }
        ],
        facts: facts
      };
    }
  };

  FAMILIES.linearTransform = {
    params: [
      { key: 'a', min: -2, max: 2, step: 0.1, value: 1, label: f('水平缩放 a', 'horizontal scale a') },
      { key: 'b', min: -2, max: 2, step: 0.1, value: 1, label: f('剪切 b', 'shear b') }
    ],
    view: { xMin: -5, xMax: 5, yMin: -3, yMax: 3, square: true },
    build: function (v) {
      var a = v.a, b = v.b;
      return {
        curves: [],
        shapes: [
          { type: 'poly', points: [[0, 0], [1, 0], [1, 1], [0, 1]], closed: true, color: 'c3' },
          { type: 'poly', points: [[0, 0], [a, 0], [a + b, 1], [b, 1]], closed: true, fill: true, color: 'c2' }
        ],
        vectors: (a === 0 ? [] : [{ from: [0, 0], to: [a, 0], color: 'c1' }]).concat([
          { from: [0, 0], to: [b, 1], color: 'c2' }
        ]),
        facts: [
          { label: f('变换', 'Transformation'), value: f('A(x, y) = (' + fmt(a) + 'x + ' + fmt(b) + 'y, y)', 'A(x, y) = (' + fmt(a) + 'x + ' + fmt(b) + 'y, y)') },
          { label: f('行列式', 'Determinant'), value: f('det A = ' + fmt(a), 'det A = ' + fmt(a)) },
          { label: f('面积倍率', 'Area scale'), value: f('|det A| = ' + fmt(Math.abs(a)), '|det A| = ' + fmt(Math.abs(a))) },
          { label: f('可逆性', 'Invertibility'), value: a === 0 ? f('不可逆：图形压到一条直线上', 'not invertible: the shape collapses onto a line') : f('可逆', 'invertible') }
        ]
      };
    }
  };

  FAMILIES.taylorExponential = {
    params: [
      { key: 'n', min: 0, max: 5, step: 1, unit: 'count', value: 3, label: f('多项式阶数 n', 'polynomial degree n') },
      { key: 'x', min: -2, max: 2, step: 0.1, value: 1, label: f('观察位置 x', 'position x') }
    ],
    view: { xMin: -2, xMax: 2, yMin: -1, yMax: 8 },
    build: function (v) {
      function polynomial(x) {
        var term = 1, sum = 1;
        for (var i = 1; i <= v.n; i++) { term *= x / i; sum += term; }
        return sum;
      }
      var exact = Math.exp(v.x), approx = polynomial(v.x);
      return {
        curves: [
          { points: sample(Math.exp, -2, 2, 200), color: 'c1', label: f('eˣ', 'eˣ') },
          { points: sample(polynomial, -2, 2, 200), color: 'c2', label: f('泰勒多项式', 'Taylor polynomial') }
        ],
        markers: [{ x: v.x, y: exact }, { x: v.x, y: approx, color: 'c2' }],
        facts: [
          { label: f('函数值', 'Function value'), value: f('eˣ ≈ ' + fmt(exact), 'eˣ ≈ ' + fmt(exact)) },
          { label: f('近似值', 'Approximation'), value: f('Pₙ(x) ≈ ' + fmt(approx), 'Pₙ(x) ≈ ' + fmt(approx)) },
          { label: f('绝对误差', 'Absolute error'), value: f('|eˣ − Pₙ(x)| ≈ ' + fmt(Math.abs(exact - approx)), '|eˣ − Pₙ(x)| ≈ ' + fmt(Math.abs(exact - approx))) },
          { label: f('展开中心', 'Expansion point'), value: f('x = 0；阶数增加时，对固定 x 的近似趋近 eˣ', 'x = 0; as degree increases, the approximation converges to eˣ for fixed x') }
        ]
      };
    }
  };

  FAMILIES.geometricSeries = {
    params: [
      { key: 'r', min: -0.9, max: 0.9, step: 0.1, value: 0.5, label: f('公比 r', 'common ratio r') },
      { key: 'n', min: 0, max: 15, step: 1, unit: 'count', value: 5, label: f('最高项指数 n', 'highest exponent n') }
    ],
    view: { xMin: 0, xMax: 15, yMin: -1, yMax: 11 },
    build: function (v) {
      var points = [], sum = 0, term = 1;
      for (var i = 0; i <= 15; i++) {
        sum += term;
        points.push([i, sum]);
        term *= v.r;
      }
      var partial = points[v.n][1], limit = 1 / (1 - v.r);
      return {
        curves: [{ points: points, color: 'c1', label: f('部分和（连线辅助观察）', 'partial sums (lines guide the eye)') }],
        markers: [{ x: v.n, y: partial }],
        guides: [{ kind: 'hline', at: limit, label: f('极限', 'limit') }],
        axisLabels: { x: 'n', y: 'Sₙ' },
        facts: [
          { label: f('部分和', 'Partial sum'), value: f('Sₙ = ' + fmt(partial), 'Sₙ = ' + fmt(partial)) },
          { label: f('无穷级数的和', 'Infinite sum'), value: f('1/(1 − r) = ' + fmt(limit), '1/(1 − r) = ' + fmt(limit)) },
          { label: f('收敛条件', 'Convergence'), value: f('|r| < 1，部分和趋于极限', '|r| < 1, so the partial sums approach the limit') }
        ]
      };
    }
  };

  function practiceQuestion(rng) {
    rng = rng || Math.random;
    function integer(min, max) { return min + Math.floor(rng() * (max - min + 1)); }
    var kind = integer(0, 4), a = integer(1, 5), b = integer(1, 5), c = integer(1, 5), d = integer(1, 5);
    var answer, choices, title, explanation;
    if (kind === 0) {
      answer = String(a * d - b * c);
      title = f('矩阵 [[' + a + ', ' + b + '], [' + c + ', ' + d + ']] 的行列式是多少？',
        'What is the determinant of [[' + a + ', ' + b + '], [' + c + ', ' + d + ']]?');
      explanation = f('行列式 = ' + a + ' × ' + d + ' − ' + b + ' × ' + c + ' = ' + answer,
        'Determinant = ' + a + ' × ' + d + ' − ' + b + ' × ' + c + ' = ' + answer);
    } else if (kind === 1) {
      answer = String(a + 1);
      title = f('f(x) = x^' + (a + 1) + '，求 f′(1)。', 'For f(x) = x^' + (a + 1) + ', find f′(1).');
      explanation = f('f′(x) = ' + (a + 1) + 'x^' + a + '，所以 f′(1) = ' + answer,
        'f′(x) = ' + (a + 1) + 'x^' + a + ', so f′(1) = ' + answer);
    } else if (kind === 2) {
      answer = '1/' + (a + 1);
      title = f('定积分 ∫₀¹ x^' + a + ' dx 的值是多少？', 'What is the definite integral ∫₀¹ x^' + a + ' dx?');
      explanation = f('原函数为 x^' + (a + 1) + '/' + (a + 1) + '，代入上下限得到 ' + answer,
        'An antiderivative is x^' + (a + 1) + '/' + (a + 1) + '; evaluating the limits gives ' + answer);
      choices = [answer, '1/' + (a + 2), '1/' + (a + 3), '1/' + (a + 4)];
    } else if (kind === 3) {
      answer = String(a * c + b * d);
      title = f('向量 (' + a + ', ' + b + ') 与 (' + c + ', ' + d + ') 的点积是多少？',
        'What is the dot product of (' + a + ', ' + b + ') and (' + c + ', ' + d + ')?');
      explanation = f('点积 = ' + a + ' × ' + c + ' + ' + b + ' × ' + d + ' = ' + answer,
        'Dot product = ' + a + ' × ' + c + ' + ' + b + ' × ' + d + ' = ' + answer);
    } else {
      var denominator = a + 1;
      answer = denominator + '/' + (denominator - 1);
      title = f('无穷级数 1 + 1/' + denominator + ' + 1/' + denominator + '² + ⋯ 的和是多少？',
        'What is the sum of the infinite series 1 + 1/' + denominator + ' + 1/' + denominator + '² + ⋯?');
      explanation = f('公比 r = 1/' + denominator + '，|r| < 1，因此和为 1/(1 − r) = ' + answer,
        'The ratio is r = 1/' + denominator + ', with |r| < 1, so the sum is 1/(1 − r) = ' + answer);
      choices = [answer, (denominator + 1) + '/' + (denominator - 1),
        (denominator + 2) + '/' + (denominator - 1), (denominator + 3) + '/' + (denominator - 1)];
    }
    if (!choices) choices = [answer, String(Number(answer) - 1), String(Number(answer) + 1), String(Number(answer) + 2)];
    for (var i = choices.length - 1; i > 0; i--) {
      var j = integer(0, i), tmp = choices[i]; choices[i] = choices[j]; choices[j] = tmp;
    }
    return { kind: kind, title: title, explanation: explanation, answer: answer, choices: choices };
  }

  root.MathCore = {
    FAMILIES: FAMILIES,
    fmt: fmt,
    sample: sample,
    rootsInRange: rootsInRange,
    quadraticRoots: quadraticRoots,
    practiceQuestion: practiceQuestion,
    /* 取某个函数族的参数表（滑块要用） */
    params: function (family) {
      var spec = FAMILIES[family];
      return spec ? spec.params : [];
    },
    /* 取某个函数族的默认参数 */
    defaults: function (family) {
      var spec = FAMILIES[family];
      if (!spec) return {};
      var out = {};
      spec.params.forEach(function (p) { out[p.key] = p.value; });
      return out;
    },
    /* 按函数族和参数值算出整个场景 */
    scene: function (family, values) {
      var spec = FAMILIES[family];
      if (!spec) return null;
      var v = {};
      spec.params.forEach(function (p) { v[p.key] = (values && values[p.key] !== undefined) ? values[p.key] : p.value; });
      var out = spec.build(v) || {};
      out.view = spec.view;
      out.family = family;
      return out;
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
