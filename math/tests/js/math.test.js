// math-core.js 的行为测试：用 vm 在 node 里直接跑。
// 服务器上没有 node（见 AGENTS.md §4），由 tests/test_math_js.py 在缺 node 时跳过。
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..', '..');
const DATA = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'functions.json'), 'utf8'));
const CORE = fs.readFileSync(path.join(ROOT, 'js', 'math-core.js'), 'utf8');

const window = {};
vm.runInContext(CORE, vm.createContext({ window, Math, Number, String, Object, Array, isFinite }));
const Core = window.MathCore;

// ---------- 基本工具 ----------
assert.ok(Core, 'MathCore 没有挂到 window 上');
assert.strictEqual(Core.fmt(2), '2');
assert.strictEqual(Core.fmt(2.5), '2.5');
assert.strictEqual(Core.fmt(1 / 3), '0.33');
assert.strictEqual(Core.fmt(-0), '0');

// 二次方程的根：独立重算，不用被测代码里的同一份
// （vm 里的数组原型和外面不同，比较前先摊成外面的普通数组）
const local = (list) => Array.from(list);
assert.deepStrictEqual(local(Core.quadraticRoots(1, -3, 2)).sort((a, b) => a - b), [1, 2]);
assert.deepStrictEqual(local(Core.quadraticRoots(1, 0, 1)), [], 'Δ<0 没有实根');
assert.deepStrictEqual(local(Core.quadraticRoots(1, -2, 1)), [1], 'Δ=0 只有一个根');

// 固定随机序列，独立检查大学练习的答案与双语内容。
for (const [kind, expected] of [[0, '0'], [1, '2'], [2, '1/2'], [3, '2'], [4, '2/1']]) {
  let first = true;
  const question = Core.practiceQuestion(() => {
    if (first) { first = false; return (kind + 0.1) / 5; }
    return 0;
  });
  assert.strictEqual(question.kind, kind);
  assert.strictEqual(question.answer, expected);
  assert.strictEqual(new Set(question.choices).size, 4);
  assert.strictEqual(question.choices.filter(choice => choice === expected).length, 1);
  assert.ok(question.title.zh && question.title.en);
  assert.ok(question.explanation.zh && question.explanation.en);
}

// 部分和在负公比时交替，零公比时不再变化。
{
  const series = Core.scene('geometricSeries', { r: -0.5, n: 3 });
  assert.ok(Math.abs(series.markers[0].y - (1 - 0.5 + 0.25 - 0.125)) < 1e-12);
  assert.ok(Math.abs(series.guides[0].at - 2 / 3) < 1e-12);
  assert.strictEqual(Core.scene('geometricSeries', { r: 0, n: 15 }).markers[0].y, 1);
  assert.ok(DATA.topics.some((topic) => topic.stage === 'university' && topic.family === 'geometricSeries'));
}

// ---------- 小学：函数族 ----------
{
  const factsOf = (family, values) => Object.fromEntries(
    Core.scene(family, values).facts.map((f) => [f.label.zh, f.value.zh]));

  // 分数条：3/4 = 3 ÷ 4，分成 4 份涂 3 份
  const fraction = Core.scene('primaryFraction', { num: 3, den: 4 });
  const ff = Object.fromEntries(fraction.facts.map((f) => [f.label.zh, f.value.zh]));
  assert.strictEqual(ff['这个分数'], '3/4');
  assert.strictEqual(ff['分数与除法'], '3 ÷ 4 = 3/4');
  assert.strictEqual(ff['带分数'], '3/4 = 0 又 3/4');
  assert.strictEqual(fraction.shapes.length, 4, '分数条要分成 4 份');
  assert.strictEqual(fraction.shapes.filter((s) => s.fill).length, 3, '要涂 3 份');
  // 分子大于分母时是假分数
  const improper = Object.fromEntries(
    Core.scene('primaryFraction', { num: 7, den: 4 }).facts.map((f) => [f.label.zh, f.value.zh]));
  assert.strictEqual(improper['带分数'], '7/4 = 1 又 3/4');
  assert.ok(improper['与 1 比'].includes('大'));

  // 小数：3.6 的整数部分是 3，十分位是 6
  const df = factsOf('primaryDecimal', { x: 3.6 });
  assert.strictEqual(df['整数部分'], '3');
  assert.strictEqual(df['小数部分'], '0.6');
  assert.strictEqual(df['十分位上的数'], '6');
  assert.ok(df['化成分数'].includes('36/10'));
  assert.strictEqual(df['扩大 10 倍'], '36');

  // 百分数：200 的 25% 是 50
  const pf = factsOf('primaryPercent', { p: 25, base: 200 });
  assert.ok(pf['求部分量'].includes('50'), pf['求部分量']);
  assert.strictEqual(pf['写成小数'], '25% = 0.25');
  assert.ok(pf['写成分数'].includes('25/100'));

  // 比：同时扩大 k 倍，比值不变
  const rf = factsOf('primaryRatio', { a: 3, b: 4, k: 2 });
  assert.strictEqual(rf['比'], '3 : 4');
  assert.ok(rf['比值'].includes('0.75'));
  assert.strictEqual(rf['最简整数比'], '3 : 4');

  // 面积与周长
  assert.ok(factsOf('primaryRectangle', { w: 6, h: 4 })['面积'].includes('24'));
  assert.ok(factsOf('primaryRectangle', { w: 6, h: 4 })['周长'].includes('20'));
  assert.ok(factsOf('primarySquare', { s: 5 })['面积'].includes('25'));
  assert.ok(factsOf('primarySquare', { s: 5 })['周长'].includes('20'));
  assert.ok(factsOf('primaryTriangleArea', { base: 8, height: 5 })['面积'].includes('20'));
  assert.ok(factsOf('primaryParallelogram', { base: 6, height: 4 })['面积'].includes('24'));
  assert.ok(factsOf('primaryTrapezoid', { a: 4, b: 8, h: 5 })['面积'].includes('30'));

  // 圆：周长 2πr，面积 πr²（取 π ≈ 3.14）
  const cf = factsOf('primaryCircle', { r: 3 });
  assert.ok(cf['周长'].includes('18.84'), cf['周长']);
  assert.ok(cf['面积'].includes('28.26'), cf['面积']);
  assert.strictEqual(cf['直径'], 'd = 2r = 6');

  // 简易方程：2 × 6 + 5 = 17
  const ef = factsOf('primaryEquation', { a: 2, b: 5, x: 6 });
  assert.strictEqual(ef['方程'], '2 × x + 5 = 17');
  assert.strictEqual(ef['解'], 'x = 6');
  assert.ok(ef['检验'].includes('等式成立'));

  // 统计与平均数
  const af = factsOf('primaryAverage', { h1: 80, h2: 60, h3: 90, h4: 70 });
  assert.ok(af['平均数'].includes('= 75'), af['平均数']);
  assert.strictEqual(af['最高'], '90');
  assert.strictEqual(af['最低'], '60');
  assert.ok(af['极差'].includes('30'));
  assert.ok(af['中位数'].includes('= 75'));

  // 运算律：(3 + 4) × 5 = 35 = 15 + 20
  const of = factsOf('primaryOperation', { a: 3, b: 4, c: 5 });
  assert.ok(of['乘法分配律'].includes('35'), of['乘法分配律']);
  assert.ok(of['乘法分配律'].includes('15 + 20'));

  // 单位换算：3.5 米 = 350 厘米
  assert.ok(factsOf('primaryUnit', { m: 3.5 })['换成厘米'].includes('350'));
}

// ---------- 练习题：按学段出题 ----------
{
  const stages = ['primary', 'junior', 'high', 'university'];
  for (const stage of stages) {
    const kinds = new Set();
    for (let i = 0; i < 400; i++) {
      const question = Core.practiceQuestion(() => Math.random(), stage);
      assert.strictEqual(question.stage, stage, `${stage} 的题标错了学段`);
      assert.ok(question.title.zh && question.title.en, `${stage} 缺中文题干或英文题干`);
      assert.ok(question.explanation.zh && question.explanation.en, `${stage} 缺中文解析或英文解析`);
      assert.strictEqual(question.choices.length, 4, `${stage} 的选项不是四个`);
      assert.strictEqual(new Set(question.choices).size, 4, `${stage} 的选项有重复`);
      assert.strictEqual(question.choices.filter((c) => c === question.answer).length, 1,
        `${stage} 的选项里只有一个正确答案`);
      assert.ok(question.choices.includes(question.answer), `${stage} 的选项里没有正确答案`);
      kinds.add(question.kind);
    }
    assert.ok(kinds.size >= 5, `${stage} 的题型太少：${[...kinds]}`);
  }

  // 不给学段时还是大学题（向后兼容）
  const legacy = Core.practiceQuestion(() => 0.1);
  assert.strictEqual(legacy.stage, 'university');
  assert.ok(legacy.kind >= 0 && legacy.kind <= 4);

  // 小学题和大学题不是一回事：题干风格不同
  const primary = Core.practiceQuestion(() => Math.random(), 'primary');
  assert.ok(primary.explanation.zh.length > 0);
  assert.notStrictEqual(primary.stage, 'university');

  // 小学：整数四则运算、分数比较、面积与周长、百分数、方程、比例、单位换算都要能出到
  const primaryKinds = new Set();
  for (let i = 0; i < 600; i++) {
    primaryKinds.add(Core.practiceQuestion(() => Math.random(), 'primary').kind);
  }
  assert.strictEqual(primaryKinds.size, 7, '小学的七种题型都要能出到');
}

// ---------- 每个知识点都能算出场景 ----------
const families = new Set(Object.keys(Core.FAMILIES));

for (const topic of DATA.topics) {
  assert.ok(families.has(topic.family), `${topic.id} 用了不存在的函数族 ${topic.family}`);
  const values = Object.assign(Core.defaults(topic.family), topic.values || {});
  const scene = Core.scene(topic.family, values);
  assert.ok(scene, `${topic.id} 算不出场景`);
  // 函数画曲线（curves），几何画图形（shapes），至少要有一样
  const hasCurves = Array.isArray(scene.curves) && scene.curves.length;
  const hasShapes = Array.isArray(scene.shapes) && scene.shapes.length;
  assert.ok(hasCurves || hasShapes, `${topic.id} 既没有曲线也没有图形`);
  assert.ok(Array.isArray(scene.facts) && scene.facts.length, `${topic.id} 没有观察结论`);

  // 结论必须双语
  for (const fact of scene.facts) {
    assert.ok(fact.label && fact.label.zh && fact.label.en, `${topic.id} 结论缺标签：${JSON.stringify(fact.label)}`);
    assert.ok(fact.value && fact.value.zh && fact.value.en, `${topic.id} 结论缺数值：${JSON.stringify(fact.value)}`);
  }

  // 曲线的点必须是有限的坐标，或者显式的断点 null
  for (const curve of scene.curves) {
    assert.ok(Array.isArray(curve.points) && curve.points.length, `${topic.id} 曲线没有点`);
    for (const point of curve.points) {
      if (point === null) continue;
      assert.ok(Number.isFinite(point[0]) && Number.isFinite(point[1]), `${topic.id} 曲线有非法点：${JSON.stringify(point)}`);
    }
  }

  // 关键点落在可画范围内
  for (const marker of scene.markers || []) {
    assert.ok(Number.isFinite(marker.x) && Number.isFinite(marker.y), `${topic.id} 关键点非法`);
  }

  // 几何图形的点必须有限，名字要双语
  for (const shape of scene.shapes || []) {
    for (const point of shape.points || []) {
      assert.ok(Number.isFinite(point[0]) && Number.isFinite(point[1]), `${topic.id} 图形有非法点`);
    }
    if (shape.type === 'circle' || shape.type === 'arc') {
      assert.ok(Number.isFinite(shape.radius) && shape.radius > 0, `${topic.id} 半径非法`);
    }
  }
  for (const label of scene.labels || []) {
    assert.ok(label.label && label.label.zh && label.label.en, `${topic.id} 点的名字缺一种语言`);
  }
}

// ---------- 大学：线性变换和泰勒近似 ----------
{
  const singular = Core.scene('linearTransform', { a: 0, b: 2 });
  const facts = Object.fromEntries(singular.facts.map((fact) => [fact.label.zh, fact.value.zh]));
  assert.ok(facts['可逆性'].includes('不可逆'));
  assert.ok(facts['面积倍率'].endsWith('0'));
  assert.strictEqual(singular.vectors.length, 1, '零向量不应画箭头');
  const reversed = Core.scene('linearTransform', { a: -2, b: 1 });
  assert.ok(reversed.facts.find((fact) => fact.label.zh === '面积倍率').value.zh.endsWith('2'));
  const taylor = Core.scene('taylorExponential', { n: 3, x: 1 });
  assert.ok(Math.abs(taylor.markers[0].y - Math.E) < 1e-12);
  assert.ok(Math.abs(taylor.markers[1].y - (1 + 1 + 1 / 2 + 1 / 6)) < 1e-12);
  assert.strictEqual(Core.scene('taylorExponential', { n: 0, x: -2 }).markers[1].y, 1);
}

// ---------- 一次函数：斜率、截距、交点 ----------
{
  const scene = Core.scene('linear', { k: 3, b: -6 });
  const facts = Object.fromEntries(scene.facts.map((f) => [f.label.zh, f.value.zh]));
  assert.strictEqual(facts['斜率'], '3');
  assert.strictEqual(facts['与 x 轴交点'], '2');
  assert.strictEqual(facts['与 y 轴交点'], '(0, -6)');
  assert.ok(facts['增减性'].includes('增大'), 'k>0 应该递增');

  const down = Core.scene('linear', { k: -2, b: 0 });
  const downFacts = Object.fromEntries(down.facts.map((f) => [f.label.zh, f.value.zh]));
  assert.ok(downFacts['增减性'].includes('减小'), 'k<0 应该递减');
  assert.strictEqual(downFacts['特殊位置'], '经过原点');
}

// ---------- 二次函数：顶点、对称轴、判别式、零点 ----------
{
  const scene = Core.scene('quadratic', { a: 1, b: -4, c: 3 });
  const facts = Object.fromEntries(scene.facts.map((f) => [f.label.zh, f.value.zh]));
  assert.strictEqual(facts['对称轴'], 'x = 2');
  assert.strictEqual(facts['顶点'], '(2, -1)');
  assert.strictEqual(facts['判别式 Δ'], '4');
  assert.strictEqual(facts['与 x 轴交点'], '1，3');
  assert.ok(facts['最值'].includes('最小值'), 'a>0 应有最小值');
  assert.ok(facts['开口方向'].includes('向上'));

  // a<0 时有最大值：y = -x² + 2 与 x 轴交于 ±√2
  const down = Core.scene('quadratic', { a: -1, b: 0, c: 2 });
  const downFacts = Object.fromEntries(down.facts.map((f) => [f.label.zh, f.value.zh]));
  assert.ok(downFacts['最值'].includes('最大值'), 'a<0 应有最大值');
  assert.ok(downFacts['与 x 轴交点'].includes('1.41'), 'x²=2 的根是 ±√2≈1.41');
  assert.ok(downFacts['顶点'].includes('2'), 'y = -x² + 2 的顶点纵坐标是 2');

  // 无交点的情形：a=1,b=0,c=1 → x²+1=0
  const none = Core.scene('quadratic', { a: 1, b: 0, c: 1 });
  const noneFacts = Object.fromEntries(none.facts.map((f) => [f.label.zh, f.value.zh]));
  assert.strictEqual(noneFacts['与 x 轴交点'], '无交点');
}

// ---------- 反比例函数：象限与渐近线 ----------
{
  const pos = Core.scene('inverse', { k: 2 });
  const posFacts = Object.fromEntries(pos.facts.map((f) => [f.label.zh, f.value.zh]));
  assert.ok(posFacts['两支所在象限'].includes('第一'), 'k>0 应在第一、三象限');
  assert.strictEqual(posFacts['定义域'], 'x ≠ 0');

  const neg = Core.scene('inverse', { k: -3 });
  const negFacts = Object.fromEntries(neg.facts.map((f) => [f.label.zh, f.value.zh]));
  assert.ok(negFacts['两支所在象限'].includes('第二'), 'k<0 应在第二、四象限');

  // 两支之间要断开：x=0 附近不能连起来
  const points = pos.curves.flatMap((c) => c.points).filter(Boolean);
  assert.ok(points.length, '反比例函数应有采样点');
  assert.ok(Math.min(...points.map((p) => Math.abs(p[0]))) > 0.1, 'x=0 附近不该有采样点');
}

// ---------- 指数与对数：定点与定义域 ----------
{
  const exp = Core.scene('exponential', { a: 2 });
  const expFacts = Object.fromEntries(exp.facts.map((f) => [f.label.zh, f.value.zh]));
  assert.strictEqual(expFacts['定点'], '恒过 (0, 1)');
  assert.strictEqual(expFacts['定义域'], '全体实数');

  const log = Core.scene('log', { a: 2 });
  const logFacts = Object.fromEntries(log.facts.map((f) => [f.label.zh, f.value.zh]));
  assert.strictEqual(logFacts['定点'], '恒过 (1, 0)');
  assert.strictEqual(logFacts['定义域'], 'x > 0');

  // 对数曲线不能出现在 x ≤ 0
  const points = log.curves[0].points.filter(Boolean);
  assert.ok(Math.min(...points.map((p) => p[0])) > 0, '对数函数的 x 必须为正');
}

// ---------- 一次函数与反比例函数的交点：判别式决定个数 ----------
{
  // kx² + bx - m = 0：Δ = b² + 4km
  const two = Core.scene('compareLinearInverse', { k: 1, b: 2, m: 3 });
  const twoFacts = Object.fromEntries(two.facts.map((f) => [f.label.zh, f.value.zh]));
  assert.strictEqual(twoFacts['两个图象的交点个数'], '2 个交点');
  assert.strictEqual(twoFacts['判别式'], 'Δ = b² + 4km = 16');

  // 没有交点：k=1, b=0, m=-1 → x² = -1
  const none = Core.scene('compareLinearInverse', { k: 1, b: 0, m: -1 });
  const noneFacts = Object.fromEntries(none.facts.map((f) => [f.label.zh, f.value.zh]));
  assert.strictEqual(noneFacts['两个图象的交点个数'], '没有交点');

  // 一个交点：Δ = 0 → b² + 4km = 0，k=1, b=2, m=-1
  const one = Core.scene('compareLinearInverse', { k: 1, b: 2, m: -1 });
  const oneFacts = Object.fromEntries(one.facts.map((f) => [f.label.zh, f.value.zh]));
  assert.strictEqual(oneFacts['两个图象的交点个数'], '1 个交点');
}

// ---------- 幂函数：指数决定奇偶与单调 ----------
{
  const even = Core.scene('power', { a: 1, n: 2 });
  const evenFacts = Object.fromEntries(even.facts.map((f) => [f.label.zh, f.value.zh]));
  assert.strictEqual(evenFacts['奇偶性'], '偶函数');
  assert.strictEqual(evenFacts['定义域'], '全体实数');

  const odd = Core.scene('power', { a: 1, n: 3 });
  const oddFacts = Object.fromEntries(odd.facts.map((f) => [f.label.zh, f.value.zh]));
  assert.strictEqual(oddFacts['奇偶性'], '奇函数');

  const half = Core.scene('power', { a: 1, n: 0.5 });
  const halfFacts = Object.fromEntries(half.facts.map((f) => [f.label.zh, f.value.zh]));
  assert.strictEqual(halfFacts['定义域'], '[0, +∞)');
  const halfPoints = half.curves[0].points.filter(Boolean);
  assert.ok(Math.min(...halfPoints.map((p) => p[0])) >= 0, 'x^(1/2) 只能取 x ≥ 0');
}

// ---------- 分段函数：分界点连续 ----------
{
  const scene = Core.scene('piecewise', { c: 1, k1: 2, k2: -1 });
  const facts = Object.fromEntries(scene.facts.map((f) => [f.label.zh, f.value.zh]));
  assert.strictEqual(facts['分段点'], 'x = 1');
  assert.ok(facts['连续性'].includes('连续'));

  const same = Core.scene('piecewise', { c: 1, k1: 2, k2: 2 });
  const sameFacts = Object.fromEntries(same.facts.map((f) => [f.label.zh, f.value.zh]));
  assert.ok(sameFacts['整体形状'].includes('直线'), '两段斜率相同应是一条直线');
}

// ---------- 三角函数：振幅与周期 ----------
{
  const scene = Core.scene('trig', { A: 2, w: 1, phi: 0, k: 1 });
  const facts = Object.fromEntries(scene.facts.map((f) => [f.label.zh, f.value.zh]));
  assert.strictEqual(facts['振幅'], '2');
  assert.ok(facts['周期'].includes('6.28'), 'ω=1 时周期应为 2π≈6.28');
  assert.ok(facts['最大值与最小值'].includes('3') && facts['最大值与最小值'].includes('-1'));

  // 采样点的值应当落在 [k-A, k+A] 之内
  const points = scene.curves[0].points.filter(Boolean).map((p) => p[1]);
  assert.ok(Math.max(...points) <= 3.001, '最大值不能超过 k+A');
  assert.ok(Math.min(...points) >= -1.001, '最小值不能低于 k-A');
}

// ---------- 一元二次不等式的阴影：区块要和曲线真实的正负号一致 ----------
{
  // 每条 band 都标着「这一段里曲线在 x 轴的上方还是下方」，
  // 拿曲线自己去验一遍，防止符号弄反了（弄反了图上就讲反了）。
  const checkBands = (a, b, c, label) => {
    const scene = Core.scene('quadratic', { a, b, c });
    const f = (x) => a * x * x + b * x + c;
    for (const band of scene.bands || []) {
      const mid = (band.from + band.to) / 2;
      const y = f(mid);
      // 恰好在根上（y≈0）时跳过
      if (Math.abs(y) < 1e-9) continue;
      const expected = y > 0 ? 'above' : 'below';
      assert.strictEqual(band.side, expected,
        `${label}: x=${mid} 处曲线值 ${y}，区块却标成 ${band.side}`);
    }
    // 每个 band 的区间不能重叠（重叠会把颜色叠深）
    const sorted = (scene.bands || []).slice().sort((p, q) => p.from - q.from);
    for (let i = 1; i < sorted.length; i++) {
      assert.ok(sorted[i].from >= sorted[i - 1].to - 1e-9,
        `${label}: 区块区间重叠了`);
    }
  };

  checkBands(1, -2, -3, 'y = x² - 2x - 3');    // 两个根：中间在上，两端在下
  checkBands(-1, 0, 2, 'y = -x² + 2');          // 开口向下：两端在下，中间在上
  checkBands(1, 0, 1, 'y = x² + 1');            // 没有根：一直在上
  checkBands(-1, 0, -1, 'y = -x² - 1');         // 没有根：一直在下
  checkBands(1, -2, 1, 'y = (x-1)²');           // 相切：一直在上
  checkBands(-1, 2, -1, 'y = -(x-1)²');         // 相切：一直在下
}

// ---------- 复合函数：顶点在内层取 -b/k ----------
{
  const scene = Core.scene('compose', { k: 2, b: 4, c: 1 });
  const facts = Object.fromEntries(scene.facts.map((f) => [f.label.zh, f.value.zh]));
  assert.strictEqual(facts['顶点'], '(-2, 1)');
}

// ---------- 数值求根：能找出符号变化的位置 ----------
{
  const roots = Core.rootsInRange((x) => x * x - 4, -5, 5, 400);
  assert.strictEqual(roots.length, 2);
  roots.forEach((r) => assert.ok(Math.abs(Math.abs(r) - 2) < 1e-6, `根不对：${r}`));
}

// ---------- 几何：勾股定理、垂径定理、圆周角、动点范围 ----------
{
  const factsOf = (family, values) => Object.fromEntries(
    Core.scene(family, values).facts.map((f) => [f.label.zh, f.value.zh]));

  // 勾股定理：3-4-5
  const pyth = factsOf('pythagoras', { a: 3, b: 4 });
  assert.strictEqual(pyth['斜边 c'], '5');   // 勾股定理：3² + 4² = 5²
  assert.strictEqual(pyth['面积'], '6');

  // 垂径定理：r=5, d=3 → 弦长 8（半弦 4）
  const chordFacts = factsOf('circleChord', { r: 5, d: 3 });
  assert.ok(chordFacts['弦长 AB'].endsWith('8'), chordFacts['弦长 AB']);
  assert.strictEqual(chordFacts['半弦'], '4');

  // 圆周角 = 圆心角的一半
  const angleFacts = factsOf('circleAngle', { r: 3, alpha: 80 });
  assert.strictEqual(angleFacts['圆心角 ∠AOB'], '80°');
  assert.strictEqual(angleFacts['圆周角 ∠ACB'], '40°');

  // 直线与圆：d < r 相交、d = r 相切、d > r 相离
  assert.ok(factsOf('circleLine', { r: 3, d: 1.5 })['位置关系'].includes('相交'));
  assert.ok(factsOf('circleLine', { r: 3, d: 3 })['位置关系'].includes('相切'));
  assert.ok(factsOf('circleLine', { r: 3, d: 5 })['位置关系'].includes('相离'));

  // 切线长：OP=5, r=3 → PT=4
  assert.ok(factsOf('tangent', { r: 3, d: 5 })['切线长 PT'].endsWith('4'));

  // 动点范围：PC 的范围是 [BC, AC]
  const rangeFacts = factsOf('movingRange', { w: 6, h: 4, t: 2 });
  assert.strictEqual(rangeFacts['PC 的取值范围'], '4 ≤ PC ≤ 7.21');   // BC=4，AC=√(6²+4²)

  // 动点：△ABP 面积是定值 ½·AB·AD
  const mp = factsOf('movingPoint', { w: 6, h: 4, t: 2 });
  assert.ok(mp['S△ADP'].endsWith('4'), mp['S△ADP']);
  assert.ok(mp['S△BCP'].endsWith('8'), mp['S△BCP']);
  assert.ok(mp['S△ABP（定值！）'].startsWith('12'), mp['S△ABP（定值！）']);
  // P 动一动，△ABP 的面积不能变
  const moved = factsOf('movingPoint', { w: 6, h: 4, t: 5 });
  assert.ok(moved['S△ABP（定值！）'].startsWith('12'), moved['S△ABP（定值！）']);

  // 圆上动点：∠ACB 恒为 90°，AC² + BC² = AB²
  const mc = factsOf('movingCircle', { r: 3, theta: 60 });
  assert.ok(mc['∠ACB'].includes('90°'));
  assert.ok(mc['勾股验证'].includes('36'), mc['勾股验证']);

  // 等腰三角形：面积、顶角随高变化
  const iso = factsOf('isosceles', { w: 2, h: 5 });
  assert.strictEqual(iso['腰'], '5.39');
  assert.strictEqual(iso['底'], '4');

  // 椭圆：a² = b² + c²，e = c/a
  const ell = factsOf('ellipse', { a: 5, b: 3 });
  assert.strictEqual(ell['焦点'], '(±4, 0)');
  assert.ok(ell['离心率 e'].startsWith('0.8'), ell['离心率 e']);

  // 抛物线：焦点 (p/2, 0)
  assert.ok(factsOf('parabola', { p: 4 })['焦点'].includes('(2, 0)'));

  // 直线与圆：d = |b|/√(1+k²)
  assert.ok(factsOf('chord', { r: 4, k: 0.5, b: 2 })['圆心到直线的距离'].includes('1.79'));
}

console.log('math 行为测试通过（' + DATA.topics.length + ' 个知识点）');
