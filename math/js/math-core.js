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
      { key: 'k', min: -5, max: 5, step: 0.5, value: 2, label: f('斜率 k', 'slope k') },
      { key: 'b', min: -6, max: 6, step: 0.5, value: 1, label: f('纵截距 b', 'y-intercept b') }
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
      { key: 'a', min: -3, max: 3, step: 0.5, value: 1, label: f('二次项系数 a', 'quadratic coefficient a') },
      { key: 'b', min: -6, max: 6, step: 0.5, value: -2, label: f('一次项系数 b', 'linear coefficient b') },
      { key: 'c', min: -8, max: 8, step: 0.5, value: 0, label: f('常数项 c', 'constant c') }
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
      { key: 'a', min: -3, max: 3, step: 0.5, value: 1, label: f('开口 a', 'opening a') },
      { key: 'h', min: -6, max: 6, step: 0.5, value: 2, label: f('左右平移 h', 'horizontal shift h') },
      { key: 'k', min: -8, max: 8, step: 0.5, value: 1, label: f('上下平移 k', 'vertical shift k') }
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
      { key: 'k', min: -6, max: 6, step: 0.5, value: 2, label: f('比例常数 k', 'constant k') }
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
      { key: 'a', min: -3, max: 3, step: 0.5, value: 1, label: f('系数 a', 'coefficient a') },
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
      { key: 'k', min: -4, max: 4, step: 0.5, value: 1, label: f('直线的斜率 k', 'slope k of the line') },
      { key: 'b', min: -6, max: 6, step: 0.5, value: 2, label: f('直线的截距 b', 'intercept b of the line') },
      { key: 'm', min: -6, max: 6, step: 0.5, value: 3, label: f('反比例函数的 k', 'constant k of the hyperbola') }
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
      { key: 'a', min: -2, max: 2, step: 0.5, value: 1, label: f('二次项系数 a', 'quadratic coefficient a') },
      { key: 'b', min: -4, max: 4, step: 0.5, value: 0, label: f('一次项系数 b', 'linear coefficient b') },
      { key: 'c', min: -6, max: 6, step: 0.5, value: -2, label: f('常数项 c', 'constant c') },
      { key: 'm', min: -6, max: 6, step: 0.5, value: 2, label: f('反比例函数的 k', 'constant k of the hyperbola') }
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
      { key: 'c', min: -5, max: 5, step: 0.5, value: 1, label: f('分界点 c', 'break point c') },
      { key: 'k1', min: -4, max: 4, step: 0.5, value: 2, label: f('左边斜率', 'slope on the left') },
      { key: 'k2', min: -4, max: 4, step: 0.5, value: -1, label: f('右边斜率', 'slope on the right') }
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
      { key: 'A', min: 0.5, max: 4, step: 0.5, value: 2, label: f('振幅 A', 'amplitude A') },
      { key: 'w', min: 0.5, max: 3, step: 0.5, value: 1, label: f('角频率 ω', 'angular frequency ω') },
      { key: 'phi', min: -3.14, max: 3.14, step: 0.26, value: 0, label: f('初相 φ（弧度）', 'phase φ (radians)') },
      { key: 'k', min: -4, max: 4, step: 0.5, value: 0, label: f('上下平移 k', 'vertical shift k') }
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
      { key: 'a', min: -3, max: 3, step: 0.5, value: 1, label: f('分子常数 a', 'numerator constant a') },
      { key: 'b', min: -6, max: 6, step: 0.5, value: 2, label: f('分子常数 b', 'numerator constant b') },
      { key: 'c', min: -3, max: 3, step: 0.5, value: 1, label: f('分母常数 c', 'denominator constant c') },
      { key: 'd', min: -6, max: 6, step: 0.5, value: 3, label: f('分母常数 d', 'denominator constant d') }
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
      { key: 'k', min: -3, max: 3, step: 0.5, value: 1, label: f('内层斜率 k', 'inner slope k') },
      { key: 'b', min: -5, max: 5, step: 0.5, value: 1, label: f('内层常数 b', 'inner constant b') },
      { key: 'c', min: -6, max: 6, step: 0.5, value: 2, label: f('外层常数 c', 'outer constant c') }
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
      { key: 'a', min: -2, max: 2, step: 0.5, value: 1, label: f('三次项系数 a', 'cubic coefficient a') },
      { key: 'b', min: -6, max: 6, step: 0.5, value: -3, label: f('一次项系数 b', 'linear coefficient b') }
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
      { key: 'k', min: -5, max: 5, step: 0.5, value: 2, label: f('斜率 k', 'slope k') },
      { key: 'b', min: -6, max: 6, step: 0.5, value: 1, label: f('纵截距 b', 'y-intercept b') }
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

  root.MathCore = {
    FAMILIES: FAMILIES,
    fmt: fmt,
    sample: sample,
    rootsInRange: rootsInRange,
    quadraticRoots: quadraticRoots,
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
