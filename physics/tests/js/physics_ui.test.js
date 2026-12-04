// 真实题目在切换语言时保留作答过程和结果。
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.resolve(__dirname, '../..');

class Element {
  constructor(tag) {
    this.tag = tag;
    this.children = [];
    this.attrs = {};
    this.listeners = {};
    this.dataset = new Proxy({}, { set: (obj, key, value) => { obj[key] = String(value); return true; } });
    this.className = '';
    this.textContent = '';
    this.value = '';
    this.disabled = false;
    this.classList = {
      contains: (name) => this.className.split(/\s+/).includes(name),
      add: (name) => { if (!this.classList.contains(name)) this.className += ' ' + name; },
      remove: (name) => { this.className = this.className.split(/\s+/).filter((c) => c !== name).join(' '); },
      toggle: (name, force) => {
        const enabled = force === undefined ? !this.classList.contains(name) : force;
        if (enabled) this.classList.add(name); else this.classList.remove(name);
      }
    };
  }
  appendChild(child) { this.children.push(child); return child; }
  append(...children) { children.forEach((child) => this.appendChild(child)); }
  replaceChildren(...children) { this.children = children; }
  setAttribute(name, value) { this.attrs[name] = String(value); }
  addEventListener(name, fn) { (this.listeners[name] ||= []).push(fn); }
  click() { if (!this.disabled) (this.listeners.click || []).forEach((fn) => fn({ target: this })); }
  querySelectorAll(selector) {
    const names = selector.split(',').map((part) => part.trim().slice(1));
    return this.children.flatMap((child) =>
      (names.some((name) => child.classList.contains(name)) ? [child] : []).concat(child.querySelectorAll(selector)));
  }
}

async function main() {
  const ids = {};
  ['modeMark', 'roundValue', 'questionKicker', 'questionTitle', 'formulaStage', 'answerFeedback',
    'answerExplain', 'nextQuestion', 'answerOptions', 'scoreValue', 'streakValue', 'refCount',
    'refList', 'portalLangBtn'].forEach((id) => { ids[id] = new Element('div'); });
  const modes = ['units', 'calc', 'input', 'match', 'order', 'mistake', 'concepts'].map((mode) => {
    const button = new Element('button'); button.dataset.mode = mode; return button;
  });
  const stages = ['junior', 'high', 'university'].map((stage) => {
    const button = new Element('button'); button.dataset.stage = stage; return button;
  });
  function descendants(root) {
    return root.children.flatMap((child) => [child].concat(descendants(child)));
  }
  const document = {
    documentElement: { lang: 'zh-CN' },
    createElement: (tag) => new Element(tag),
    getElementById(id) {
      return ids[id] || descendants(ids.answerOptions).find((el) => el.id === id) || null;
    },
    querySelectorAll(selector) {
      if (selector === '[data-mode]') return modes;
      if (selector === '[data-stage]') return stages;
      return ids.answerOptions.querySelectorAll(selector);
    }
  };
  const window = {};
  const context = vm.createContext({ window, document, console, Math,
    fetch: async () => ({ ok: true, json: async () => JSON.parse(fs.readFileSync(path.join(ROOT, 'data/physics.json'))) }),
    setTimeout: (fn) => fn() });
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/physics-core.js'), 'utf8'), context);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/physics.js'), 'utf8'), context);
  await new Promise((resolve) => setImmediate(resolve));
  const question = () => window.PhysicsQuiz.current();
  const elements = (selector) => document.querySelectorAll(selector);
  function setMode(name) { modes.find((button) => button.dataset.mode === name).click(); }
  function switchTo(lang) {
    document.documentElement.lang = lang === 'en' ? 'en' : 'zh-CN';
    ids.portalLangBtn.click();
  }

  stages[1].click();
  const choice = question();
  const optionOrder = elements('.answer-option').map((button) => button.dataset.key).join(',');
  switchTo('en');
  assert.strictEqual(question(), choice);
  assert.strictEqual(ids.questionTitle.textContent, choice.en);
  assert.strictEqual(elements('.answer-option').map((button) => button.dataset.key).join(','), optionOrder);
  elements('.answer-option').find((button) => button.dataset.key !== choice.answer).click();
  const score = window.PhysicsQuiz.summary().score;
  switchTo('zh');
  assert.strictEqual(question(), choice);
  assert.strictEqual(ids.questionTitle.textContent, choice.zh);
  assert.ok(ids.answerFeedback.textContent.includes(choice.choices.find((c) => c.key === choice.answer).zh));
  assert.strictEqual(window.PhysicsQuiz.summary().score, score);

  setMode('input');
  const numeric = question();
  const input = document.getElementById('numericInput');
  input.value = '123';
  switchTo('en');
  assert.strictEqual(question(), numeric);
  assert.strictEqual(input.value, '123');
  assert.strictEqual(input.attrs['aria-label'], 'Your answer');

  setMode('match');
  const match = question();
  const left = elements('.match-left')[0];
  left.click();
  switchTo('zh');
  assert.strictEqual(question(), match);
  assert.ok(left.classList.contains('is-selected'));
  elements('.match-right').find((button) => button.dataset.key === left.dataset.key).click();
  assert.ok(left.disabled);
  switchTo('en');
  assert.ok(left.disabled);
  assert.strictEqual(left.textContent, match.pairs.find((pair) => pair.key === left.dataset.key).left.en);

  setMode('order');
  const order = question();
  elements('.order-item')[0].click();
  switchTo('zh');
  assert.strictEqual(question(), order);
  assert.strictEqual(elements('.order-placed').length, 1);
  while (elements('.order-item').length) elements('.order-item')[0].click();
  const answered = window.PhysicsQuiz.summary();
  switchTo('en');
  assert.strictEqual(question(), order);
  assert.strictEqual(elements('.order-placed').length, order.items.length);
  assert.ok(elements('.order-placed').every((button) => button.disabled));
  assert.strictEqual(window.PhysicsQuiz.summary().rounds, answered.rounds);
  assert.strictEqual(window.PhysicsQuiz.summary().score, answered.score);
  assert.strictEqual(ids.answerExplain.textContent, order.explainEn);
  console.log('物理界面语言切换通过');
}
main().catch((error) => { console.error(error); process.exit(1); });
