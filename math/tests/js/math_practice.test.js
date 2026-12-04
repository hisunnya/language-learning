// 大学练习切换语言时保留同题、答案、反馈和得分。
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
  'mathPracticeFeedback', 'mathPracticeExplanation', 'mathPracticeNext', 'topicCount', 'seenCount']) {
  ids[id] = new Element();
}
const events = {};
const question = {
  title: { zh: '中文问题', en: 'English question' },
  explanation: { zh: '中文解析', en: 'English explanation' },
  answer: '2', choices: ['1', '2', '3', '4']
};
let generated = 0;
let savedSummary;
let reports = 0;
const window = {
  MathCore: { practiceQuestion: () => { generated++; return question; } },
  WPModule: {
    setSummary: fn => { savedSummary = fn; },
    reportNow: () => { reports++; }
  },
  LabExplorer: () => ({
    data: { topics: [] }, seen: {}, state: {},
    start: () => Promise.resolve()
  }),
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
console.log('大学练习行为测试通过');
