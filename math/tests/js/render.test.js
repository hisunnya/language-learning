// 把每个知识点都交给共享渲染层画一遍：场景词汇用错了（比如写了渲染层不认识的图形），
// 在这里就会露出来，而不是等到浏览器里。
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

const Core = load(path.join(ROOT, 'js', 'math-core.js')).MathCore;
const Render = load(path.join(REPO, 'hub', 'shared', 'lab-render.js')).LabRender;
const DATA = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'functions.json'), 'utf8'));

const COLORS = {
  ink: '#222', muted: '#888', line: '#ddd', surface: '#fff',
  accent: '#4F46E5', band: '#4F46E5',
  curves: ['#4F46E5', '#0F766E', '#B45309', '#BE123C']
};

/* 假画布：只记录「画了没有」，不真的画 */
function fakeCanvas() {
  const calls = { stroke: 0, fill: 0, fillText: 0 };
  const ctx = {
    setTransform() {}, clearRect() {}, fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {},
    closePath() {}, stroke() { calls.stroke++; }, fill() { calls.fill++; }, arc() {},
    fillText() { calls.fillText++; }, save() {}, restore() {}, translate() {}, rotate() {}, scale() {},
    setLineDash() {}, measureText(text) { return { width: String(text).length * 7 }; }
  };
  return {
    canvas: { clientWidth: 720, style: {}, width: 0, height: 0, getContext: () => ctx },
    calls
  };
}

const pick = (value) => (value && (value.zh || value.en)) || String(value);

for (const topic of DATA.topics) {
  const values = Object.assign(Core.defaults(topic.family), topic.values || {});
  const scene = Core.scene(topic.family, values, 0);
  assert.ok(scene, `${topic.id} 算不出场景`);
  const fake = fakeCanvas();
  Render.draw(fake.canvas, scene, { colors: COLORS, pick });
  assert.ok(fake.calls.stroke > 0, `${topic.id} 什么都没画出来`);
  assert.ok(fake.calls.fillText > 0, `${topic.id} 连文字都没画`);
}

// 小学的图形演示要真的画出图形（不能只有一条曲线）
for (const topic of DATA.topics.filter((item) => item.stage === 'primary')) {
  const values = Object.assign(Core.defaults(topic.family), topic.values || {});
  const scene = Core.scene(topic.family, values, 0);
  assert.ok((scene.shapes || []).length > 0, `${topic.id} 没有图形`);
}

console.log('渲染冒烟测试通过（' + DATA.topics.length + ' 个知识点都能画出来）');
