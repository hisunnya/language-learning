// 练习跟着实验室的学段走：换学段要换标题、说明和题目。
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const root = path.resolve(__dirname, '../..');

class Element {
  constructor() {
    this.textContent = '';
    this.disabled = false;
    this.children = [];
    this.events = {};
    this.classList = { add: () => {} };
  }
  addEventListener(name, callback) { this.events[name] = callback; }
  appendChild(child) { this.children.push(child); }
  replaceChildren() { this.children = []; }
  querySelectorAll() { return this.children; }
  click() { if (!this.disabled) this.events.click(); }
}
const ids = {};
for (const id of ['mathPracticeScore', 'mathPracticeQuestion', 'mathPracticeChoices',
  'mathPracticeFeedback', 'mathPracticeExplanation', 'mathPracticeNext', 'topicCount', 'seenCount',
  'mathPracticeHeading', 'mathPracticeNote']) {
  ids[id] = new Element();
}
const events = {};
const question = {
  title: { zh: '中文问题', en: 'English question' },
  explanation: { zh: '中文解析', en: 'English explanation' },
  answer: '2', choices: ['1', '2', '3', '4']
};
let generated = 0;
const stagesUsed = [];
let savedSummary;
let reports = 0;
const labState = { stage: null };
let labOptions = null;
const window = {
  MathCore: {
    // 和 math-core.js 的真实签名一致：第一个参数是随机源，第二个是学段
    practiceQuestion: (rng, stage) => {
      assert.strictEqual(typeof rng, 'function', '随机源必须是函数');
      generated++;
      stagesUsed.push(stage);
      return question;
    }
  },
  WPModule: {
    setSummary: fn => { savedSummary = fn; },
    reportNow: () => { reports++; }
  },
  LabExplorer: (options) => {
    labOptions = options;
    return {
      data: { topics: [] }, seen: {}, state: labState,
      start: () => Promise.resolve()
    };
  },
  addEventListener: (name, callback) => { events[name] = callback; }
};
const document = {
  documentElement: { lang: 'zh-CN' },
  getElementById: id => ids[id],
  createElement: () => new Element()
};
vm.runInNewContext(fs.readFileSync(path.join(root, 'js/math.js'), 'utf8'), { window, document });
const choices = ids.mathPracticeChoices.children;
assert.strictEqual(generated, 1);
document.documentElement.lang = 'en';
events['portal-lang-change']();
assert.strictEqual(ids.mathPracticeQuestion.textContent, 'English question');
assert.strictEqual(ids.mathPracticeChoices.children, choices);
assert.strictEqual(generated, 1);
choices[1].click();
assert.strictEqual(ids.mathPracticeScore.textContent, 10);
assert.strictEqual(ids.mathPracticeFeedback.textContent, 'Correct! +10 points');
document.documentElement.lang = 'zh-CN';
events['portal-lang-change']();
assert.strictEqual(ids.mathPracticeFeedback.textContent, '正确！+10 分');
assert.strictEqual(ids.mathPracticeExplanation.textContent, '中文解析');
assert.strictEqual(ids.mathPracticeScore.textContent, 10);
assert.ok(choices.every(choice => choice.disabled));
ids.mathPracticeNext.click();
assert.strictEqual(generated, 2);
ids.mathPracticeChoices.children[0].click();
assert.strictEqual(ids.mathPracticeScore.textContent, 10);
document.documentElement.lang = 'en';
events['portal-lang-change']();
assert.strictEqual(ids.mathPracticeFeedback.textContent, 'Correct answer: 2');
assert.strictEqual(ids.mathPracticeExplanation.textContent, 'English explanation');
for (let i = 0; i < 8; i++) {
  ids.mathPracticeNext.click();
  ids.mathPracticeChoices.children[0].click();
}
assert.strictEqual(reports, 1);
assert.strictEqual(savedSummary().score, 10);
assert.strictEqual(savedSummary().questions, 10);

// ---------- 学段变了，练习区要跟着变 ----------
const before = generated;
document.documentElement.lang = 'zh-CN';
labState.stage = 'primary';
labOptions.onProgress();
assert.strictEqual(generated, before + 1, '换学段要换一题');
assert.strictEqual(stagesUsed[stagesUsed.length - 1], 'primary', '出题要用当前的学段');
assert.strictEqual(ids.mathPracticeHeading.textContent, '小学基础练习');
assert.strictEqual(ids.mathPracticeNote.textContent, '数与运算 · 图形与测量 · 每题 10 分');

document.documentElement.lang = 'en';
events['portal-lang-change']();
assert.strictEqual(ids.mathPracticeHeading.textContent, 'Primary school practice');
assert.strictEqual(ids.mathPracticeNote.textContent, 'Numbers · Shapes and measurement · 10 points per question');

labState.stage = 'university';
labOptions.onProgress();
assert.strictEqual(ids.mathPracticeHeading.textContent, 'University fundamentals practice');
assert.strictEqual(ids.mathPracticeNote.textContent, 'Calculus and linear algebra · 10 points per question');
assert.strictEqual(stagesUsed[stagesUsed.length - 1], 'university');

console.log('分学段练习行为测试通过');
