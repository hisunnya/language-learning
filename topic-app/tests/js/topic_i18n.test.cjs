'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { pathToFileURL } = require('url');
const appDir = path.resolve(__dirname, '../../topic-app');

class Element {
  constructor() {
    this.dataset = {};
    this.style = {};
    this.children = [];
    this.listeners = {};
    this.disabled = false;
    this.textContent = '';
    this.innerHTML = '';
    this.classes = new Set();
    this.classList = {
      add: name => this.classes.add(name),
      remove: name => this.classes.delete(name),
      contains: name => this.classes.has(name),
      toggle: (name, force) => {
        if (force === undefined ? !this.classes.has(name) : force) this.classes.add(name);
        else this.classes.delete(name);
      },
    };
  }
  appendChild(child) { this.children.push(child); }
  setAttribute(name, value) { this[name] = value; }
  addEventListener(name, fn) { (this.listeners[name] ||= []).push(fn); }
  click() { if (!this.disabled) (this.listeners.click || []).forEach(fn => fn({ target: this })); }
  querySelectorAll() { return []; }
}

async function main() {
  const { EN_TOPICS, EN_CATEGORIES } = await import(pathToFileURL(path.join(appDir, 'topics-en.js')));
  const { TOPICS } = await import(pathToFileURL(path.join(appDir, 'topics.js')));
  const { SUPPLEMENTAL_TOPICS } = await import(pathToFileURL(path.join(appDir, 'supplemental_topics.js')));
  const ids = {};
  const document = {
    documentElement: { lang: 'zh-CN', dataset: {} },
    getElementById(id) { return ids[id] ||= new Element(); },
    createElement() { return new Element(); },
    querySelectorAll() { return []; },
    addEventListener() {},
  };
  const values = new Map();
  const localStorage = {
    getItem: key => values.has(key) ? values.get(key) : null,
    setItem: (key, value) => values.set(key, String(value)),
  };
  const listeners = {};
  const window = {
    addEventListener: (name, fn) => { listeners[name] = fn; },
  };
  const context = vm.createContext({
    EN_TOPICS, EN_CATEGORIES, TOPICS, SUPPLEMENTAL_TOPICS, document, window, localStorage,
    console, Math, Date, setTimeout: () => 1, clearTimeout() {},
  });
  let source = fs.readFileSync(path.join(appDir, 'app.js'), 'utf8');
  source = source.replace("import { EN_TOPICS, EN_CATEGORIES } from './topics-en.js';", '')
    .replace("import('./topics.js')", 'Promise.resolve({ TOPICS })')
    .replace("import('./supplemental_topics.js')", 'Promise.resolve({ SUPPLEMENTAL_TOPICS })');
  vm.runInContext(source, context);
  await new Promise(resolve => setImmediate(resolve));

  vm.runInContext('state.currentTopic = state.topics.find(topic => topic.id === 1); renderCurrentTopic(); viewHint();', context);
  const before = values.get('tp_points');
  assert.strictEqual(ids.topicText.textContent, TOPICS[0].topic);
  assert.strictEqual(ids.topicHint.classList.contains('show'), true);

  document.documentElement.lang = 'en';
  listeners['portal-lang-change']();
  assert.strictEqual(ids.topicText.textContent, EN_TOPICS[1][0]);
  assert.strictEqual(ids.topicHint.classList.contains('show'), true);
  assert.strictEqual(ids.btnViewHint.disabled, true);
  assert.strictEqual(values.get('tp_points'), before);
  assert.ok(ids.topicHintList.innerHTML.includes(EN_TOPICS[1][1]));

  vm.runInContext('endDiscussion()', context);
  assert.ok(ids.historyList.innerHTML.includes(EN_TOPICS[1][0]));
  const earned = values.get('tp_points');
  document.documentElement.lang = 'zh-CN';
  listeners['portal-lang-change']();
  assert.ok(ids.historyList.innerHTML.includes(TOPICS[0].topic));
  assert.strictEqual(values.get('tp_points'), earned);

  vm.runInContext("selectAudience('university')", context);
  assert.strictEqual(ids.btnViewHint.disabled, false);
  document.documentElement.lang = 'en';
  listeners['portal-lang-change']();
  vm.runInContext('pickTopic()', context);
  assert.ok(!ids.topicText.textContent.includes('not yet available'));
  console.log('每日话题语言切换通过');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
