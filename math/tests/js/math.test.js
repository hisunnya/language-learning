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

// ---------- 每个知识点都能算出场景 ----------
const families = new Set(Object.keys(Core.FAMILIES));

for (const topic of DATA.topics) {
  assert.ok(families.has(topic.family), `${topic.id} 用了不存在的函数族 ${topic.family}`);
  const values = Object.assign(Core.defaults(topic.family), topic.values || {});
  const scene = Core.scene(topic.family, values);
  assert.ok(scene, `${topic.id} 算不出场景`);
  assert.ok(Array.isArray(scene.curves) && scene.curves.length, `${topic.id} 没有曲线`);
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

console.log('math 行为测试通过（' + DATA.topics.length + ' 个知识点）');
