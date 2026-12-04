// physics-lab-core.js 与 chemistry-lab-core.js 的行为测试：用 vm 在 node 里直接跑。
// 服务器上没有 node（见 AGENTS.md §4），由 tests/test_lab_js.py 在缺 node 时跳过。
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..', '..');
const REPO = path.resolve(ROOT, '..');

function load(file) {
  const window = {};
  vm.runInContext(fs.readFileSync(file, 'utf8'), vm.createContext({ window, Math, Number, String, Object, Array, isFinite }));
  return window;
}

const Phys = load(path.join(REPO, 'physics', 'js', 'physics-lab-core.js')).PhysicsLabCore;
const Chem = load(path.join(REPO, 'chemistry', 'js', 'chemistry-lab-core.js')).ChemistryLabCore;
const MathCore = load(path.join(REPO, 'math', 'js', 'math-core.js')).MathCore;
const PhysData = JSON.parse(fs.readFileSync(path.join(REPO, 'physics', 'data', 'physics-lab.json'), 'utf8'));
const ChemData = JSON.parse(fs.readFileSync(path.join(REPO, 'chemistry', 'data', 'chemistry-lab.json'), 'utf8'));
const MathData = JSON.parse(fs.readFileSync(path.join(REPO, 'math', 'data', 'functions.json'), 'utf8'));

// ---------- 每个知识点都要能算出场景 ----------
function checkTopics(core, data, label) {
  const families = new Set(Object.keys(core.FAMILIES));
  for (const topic of data.topics) {
    assert.ok(families.has(topic.family), `${label} ${topic.id} 用了不存在的函数族 ${topic.family}`);
    const values = Object.assign(core.defaults(topic.family), topic.values || {});
    const scene = core.scene(topic.family, values, 0);
    assert.ok(scene, `${label} ${topic.id} 算不出场景`);
    const hasCurves = Array.isArray(scene.curves) && scene.curves.length;
    const hasShapes = Array.isArray(scene.shapes) && scene.shapes.length;
    const hasVectors = Array.isArray(scene.vectors) && scene.vectors.length;
    const hasMarkers = Array.isArray(scene.markers) && scene.markers.length;
    const hasWaves = Array.isArray(scene.waves) && scene.waves.length;
    assert.ok(hasCurves || hasShapes || hasVectors || hasMarkers || hasWaves,
      `${label} ${topic.id} 既没有曲线也没有图形`);

    // 结论必须双语
    assert.ok(scene.facts && scene.facts.length, `${label} ${topic.id} 没有观察结论`);
    for (const fact of scene.facts) {
      assert.ok(fact.label && fact.label.zh && fact.label.en, `${label} ${topic.id} 结论缺标签`);
      assert.ok(fact.value && fact.value.zh && fact.value.en, `${label} ${topic.id} 结论缺数值`);
    }
    // 图形的坐标必须有限
    for (const shape of scene.shapes || []) {
      for (const point of shape.points || []) {
        assert.ok(Number.isFinite(point[0]) && Number.isFinite(point[1]), `${label} ${topic.id} 图形有非法点`);
      }
      if (shape.type === 'circle' || shape.type === 'arc') {
        assert.ok(Number.isFinite(shape.radius) && shape.radius > 0, `${label} ${topic.id} 半径非法`);
      }
    }
    for (const marker of scene.markers || []) {
      assert.ok(Number.isFinite(marker.x) && Number.isFinite(marker.y), `${label} ${topic.id} 关键点非法`);
    }
    for (const vec of scene.vectors || []) {
      assert.ok(Number.isFinite(vec.from[0]) && Number.isFinite(vec.to[0]), `${label} ${topic.id} 矢量非法`);
    }
    // 点旁的名字要双语
    for (const l of scene.labels || []) {
      assert.ok(l.label && l.label.zh && l.label.en, `${label} ${topic.id} 点的名字缺一种语言`);
    }
    // 视图范围要能画
    assert.ok(scene.view && Number.isFinite(scene.view.xMin) && Number.isFinite(scene.view.yMax),
      `${label} ${topic.id} 缺视图范围`);
  }
}
checkTopics(Phys, PhysData, '物理');
checkTopics(Chem, ChemData, '化学');
checkTopics(MathCore, MathData, '数学');

// ---------- 数学：小学的函数族在边界值上也要画得出来 ----------
{
  const primary = MathData.topics.filter((topic) => topic.stage === 'primary');
  assert.ok(primary.length >= 12, '小学知识点太少');
  for (const topic of primary) {
    assert.ok(String(topic.family).startsWith('primary'),
      `${topic.id} 应该用小学自己的函数族，而不是 ${topic.family}`);
    for (const p of MathCore.params(topic.family)) {
      for (const value of [p.min, p.max]) {
        const scene = MathCore.scene(topic.family, { ...MathCore.defaults(topic.family), [p.key]: value }, 0);
        assert.ok(scene, `${topic.id} 在 ${p.key}=${value} 时算不出场景`);
        for (const shape of scene.shapes || []) {
          for (const point of shape.points || []) {
            assert.ok(point.every(Number.isFinite), `${topic.family}.${p.key} 边界值产生非法图形点`);
          }
          if (shape.type === 'circle' || shape.type === 'arc') {
            assert.ok(Number.isFinite(shape.radius) && shape.radius > 0, `${topic.family}.${p.key} 半径非法`);
          }
        }
        for (const marker of scene.markers || []) {
          assert.ok(Number.isFinite(marker.x) && Number.isFinite(marker.y), `${topic.family}.${p.key} 边界值产生非法点`);
        }
        for (const label of scene.labels || []) {
          assert.ok(label.label && label.label.zh && label.label.en, `${topic.family}.${p.key} 点的名字缺一种语言`);
        }
      }
    }
  }
}

for (const [core, data, families] of [
  [Phys, PhysData, ['rcCharging', 'quantumWell', 'isothermalGas']],
  [Chem, ChemData, ['weakAcid', 'firstOrderKinetics', 'bufferEquilibrium']]
]) {
  assert.ok(data.stages.some((stage) => stage.id === 'university'));
  for (const family of families) {
    const topic = data.topics.find((item) => item.stage === 'university' && item.family === family);
    assert.ok(topic, `${family} 缺少大学知识点`);
    for (const p of core.params(family)) {
      for (const value of [p.min, p.max]) {
        const scene = core.scene(family, { ...core.defaults(family), [p.key]: value }, 0);
        for (const curve of scene.curves || []) {
          for (const point of curve.points) {
            if (point) assert.ok(point.every(Number.isFinite), `${family}.${p.key} 边界值产生非法曲线`);
          }
        }
        for (const marker of scene.markers || []) {
          assert.ok(Number.isFinite(marker.x) && Number.isFinite(marker.y), `${family}.${p.key} 边界值产生非法点`);
        }
      }
    }
  }
}

// 大学图形：关键数值和模型边界。
{
  const rc = Phys.scene('rcCharging', { R: 5, C: 400, V: 6, t: 2 });
  assert.ok(Math.abs(rc.markers[0].y - 6 * (1 - Math.exp(-1))) < 1e-12);
  assert.strictEqual(Phys.scene('rcCharging', { R: 5, C: 400, V: 6, t: 0 }).markers[0].y, 0);
  const well = Phys.scene('quantumWell', { n: 2, L: 0.5 });
  assert.ok(well.facts.find((fact) => fact.label.zh === '能量').value.zh.includes('6.02'));
  assert.strictEqual(well.facts.find((fact) => fact.label.zh === '内部节点').value.zh, '1');
  assert.ok(Math.abs(well.curves[0].points[120][1]) < 1e-12);

  const acid = Chem.scene('weakAcid', { pKa: 4, c: 0.1 });
  const ka = 1e-4;
  const h = (Math.sqrt(ka * ka + 4 * ka * 0.1) - ka) / 2;
  assert.ok(Math.abs(acid.markers[0].y + Math.log10(h)) < 1e-10);
  const dilute = Chem.scene('weakAcid', { pKa: 4, c: 0.01 });
  assert.ok(dilute.markers[0].y > acid.markers[0].y, '稀释后 pH 应升高');
  const kinetics = Chem.scene('firstOrderKinetics', { k: 0.5, c0: 1.4, t: Math.log(2) / 0.5 });
  assert.ok(Math.abs(kinetics.markers[0].y - 0.7) < 1e-12);
  const buffer = Chem.scene('bufferEquilibrium', { pKa: 5, logRatio: 1 });
  assert.strictEqual(buffer.markers[0].y, 6);
  assert.strictEqual(Chem.scene('bufferEquilibrium', { pKa: 5, logRatio: 0 }).markers[0].y, 5);
  const gas = Phys.scene('isothermalGas', { n: 0.5, T: 300, V: 10 });
  const gasDouble = Phys.scene('isothermalGas', { n: 0.5, T: 300, V: 20 });
  assert.ok(Math.abs(gas.markers[0].y - 124.71) < 1e-10);
  assert.ok(Math.abs(gasDouble.markers[0].y * 2 - gas.markers[0].y) < 1e-10);
}

// ---------- 滑块：步进不能太粗，默认值要落在格子上 ----------
function checkSliders(core, label) {
  for (const [name, spec] of Object.entries(core.FAMILIES)) {
    for (const p of spec.params) {
      if (p.options) continue;
      // 度（1°）和计数（整数）本来就是这个粒度；
      // 其余参数：步进要么 0.1，要么不超过该量程度的 1/50（20 N 的力用 0.5 N 一步是合理的）
      if (p.unit === 'deg' || p.unit === 'count') {
        assert.ok(Number.isInteger(p.step), `${label} ${name}.${p.key} 步进应当是整数：${p.step}`);
      } else {
        // 步进要么 0.1（拖着最顺滑），要么不超过量程的 1/18
        // （密度 300 量程用 10 一步、焓变 180 量程用 10 一步，对学生来说都是合适的粒度）
        const span = p.max - p.min;
        assert.ok(p.step <= 0.1 || p.step <= span / 18,
          `${label} ${name}.${p.key} 步进太粗：${p.step}（量程 ${span}）`);
      }
      const offset = (p.value - p.min) / p.step;
      assert.ok(Math.abs(offset - Math.round(offset)) < 1e-6,
        `${label} ${name}.${p.key} 默认值 ${p.value} 不在步进格上`);
      assert.ok(p.value >= p.min && p.value <= p.max, `${label} ${name}.${p.key} 默认值越界`);
    }
  }
}
checkSliders(Phys, '物理');
checkSliders(Chem, '化学');
checkSliders(MathCore, '数学');

// ---------- 物理：数值要算对 ----------
{
  const factsOf = (family, values) => Object.fromEntries(
    Phys.scene(family, values, 0).facts.map((f) => [f.label.zh, f.value.zh]));

  // 匀速运动：s = vt
  assert.ok(factsOf('uniformMotion', { v: 5, t: 10 })['路程'].includes('50'), 's = vt 算错');

  // 浮力：F = ρgV = 1000×10×0.002 = 20 N
  assert.ok(factsOf('buoyancy', { V: 0.002, rho: 1000 })['浮力'].includes('20'), '浮力算错');

  // 压强：p = F/S = 50/0.25 = 200 Pa
  assert.ok(factsOf('pressure', { F: 50, S: 0.25 })['压强'].includes('200'), '压强算错');

  // 欧姆定律：I = U/R = 12/6 = 2 A
  assert.ok(factsOf('ohm', { U: 12, R: 6 })['电流'].includes('2'), '欧姆定律算错');

  // 闭合电路：I = E/(R+r) = 6/12 = 0.5 A
  assert.ok(factsOf('closedCircuit', { E: 6, r: 2, R: 10 })['电流'].includes('0.5'), '闭合电路算错');

  // 凸透镜：u = 18, f = 6 → 1/v = 1/6 − 1/18 = 1/9 → v = 9（缩小实像）
  const lens = factsOf('lens', { f: 6, u: 18 });
  assert.ok(lens['像距'].includes('9'), '透镜像距算错');
  assert.ok(lens['像的性质'].includes('缩小') && lens['像的性质'].includes('实像'), '透镜成像性质判断错');

  // u < f 时是放大的虚像
  const lens2 = factsOf('lens', { f: 6, u: 4 });
  assert.ok(lens2['像的性质'].includes('放大') && lens2['像的性质'].includes('虚像'), '透镜虚像判断错');

  // 反射定律：入射角等于反射角
  assert.ok(factsOf('reflection', { theta: 35 })['反射定律'].includes('35'), '反射角算错');

  // 声波：λ = v/f = 340/440 m
  assert.ok(factsOf('sound', { f: 440, A: 2 })['波长'].includes('772.73'), '声波波长算错');

  // 动能定理：W = Fs = 20×8 = 160 J
  assert.ok(factsOf('workEnergy', { F: 20, s: 8, m: 4, v0: 2 })['做功'].includes('160'), '做功算错');
}

// ---------- 物理：动画场景随时间变 ----------
{
  const t0 = Phys.scene('projectile', { v0: 20, g: 10, h: 15 }, 0);
  const t1 = Phys.scene('projectile', { v0: 20, g: 10, h: 15 }, 0.8);
  assert.ok(t0.animate && t0.animate.period > 0, '平抛没有声明动画周期');
  assert.notDeepStrictEqual(t0.markers[0].x, t1.markers[0].x, '平抛的小球位置没有随时间变');

  const shm0 = Phys.scene('shm', { A: 3, w: 2 }, 0);
  const shm1 = Phys.scene('shm', { A: 3, w: 2 }, 1);
  assert.ok(shm0.animate, '简谐运动没有声明动画');
  assert.notStrictEqual(shm0.markers[0].x, shm1.markers[0].x, '简谐运动的质点没有动');

  // 单摆周期要符合 T = 2π√(L/g)
  const pend = Phys.scene('pendulum', { L: 2, theta0: 40 }, 0);
  assert.ok(pend.facts.find((f) => f.label.zh === '周期').value.zh.includes('2.81'), '单摆周期算错');
}

// ---------- 化学：数值要算对 ----------
{
  const factsOf = (family, values) => Object.fromEntries(
    Chem.scene(family, values, 0).facts.map((f) => [f.label.zh, f.value.zh]));

  // 摩尔质量：M = m/n = 54/1.5 = 36 g/mol
  assert.ok(factsOf('mole', { n: 1.5, mass: 54 })['摩尔质量'].includes('36'), '摩尔质量算错');

  // 溶解度曲线：S = 13 + 0.28T + 0.0035T²，T=40 → 13 + 11.2 + 5.6 = 29.8
  assert.ok(factsOf('solubility', { T: 40 })['溶解度'].includes('29.8'), '溶解度算错');

  // 滴定：等量点 pH = 7；V=20 时正好在等量点
  assert.strictEqual(factsOf('titration', { V: 20 })['当前 pH'], '7', '等量点 pH 不是 7');
  assert.ok(factsOf('titration', { V: 10 })['当前 pH'] !== '7', '等量点前 pH 不该是 7');

  // 原电池：E = E1 − E2 = 0.8 − (−0.3) = 1.1 V
  assert.ok(factsOf('galvanicCell', { E1: 0.8, E2: -0.3, salt: 'NaCl' })['电动势'].includes('1.1'), '电动势算错');

  // 焓变：ΔH = −150（放热）
  assert.ok(factsOf('enthalpy', { dH: -150, Ea: 120 })['反应热'].includes('放热'), '放热反应判断错');
  assert.ok(factsOf('enthalpy', { dH: 150, Ea: 120 })['反应热'].includes('吸热'), '吸热反应判断错');
  // 逆反应活化能 Ea′ = Ea − ΔH = 120 − (−150) = 270
  assert.ok(factsOf('enthalpy', { dH: -150, Ea: 120 })['逆反应活化能'].includes('270'), '逆反应活化能算错');

  // 金属活动性：Mg 放进 CuSO₄ 不反应（Mg 在 Cu 前面 → 能反应）
  assert.ok(factsOf('metalActivity', { metal: 0 })['能否反应'].includes('能'), 'Mg 与 CuSO₄ 应能反应');
  // Cu 放进 CuSO₄ 不反应
  assert.ok(factsOf('metalActivity', { metal: 3 })['能否反应'].includes('不能'), 'Cu 与 CuSO₄ 不应反应');

  // pH：3 是酸性
  assert.ok(factsOf('phScale', { pH: 3 })['溶液酸碱性'].includes('酸'), 'pH 判断错');
  assert.ok(factsOf('phScale', { pH: 7 })['溶液酸碱性'].includes('中性'), 'pH=7 应是中性');

  // 原子结构：O（Z=8）→ 2、8 两层
  const atom = factsOf('atomShell', { Z: 8 });
  assert.ok(atom['电子层排布'].includes('第一层 2') && atom['电子层排布'].includes('第二层 6'), '电子层排布算错');
  assert.ok(atom['最外层电子数'].includes('6'), '最外层电子数算错');
}

// ---------- 化学：动画场景随时间变 ----------
{
  const i0 = Chem.scene('ionization', { solute: 'NaCl' }, 0);
  const i1 = Chem.scene('ionization', { solute: 'NaCl' }, 1.2);
  assert.ok(i0.animate, '电离没有声明动画');
  assert.notDeepStrictEqual(i0.markers[0].x, i1.markers[0].x, '离子没有动');
}

console.log('lab 行为测试通过（物理 ' + PhysData.topics.length + ' 个、化学 ' + ChemData.topics.length +
  ' 个、数学 ' + MathData.topics.length + ' 个知识点）');
