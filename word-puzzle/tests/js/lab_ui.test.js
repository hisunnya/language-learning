// 共享实验室的语言切换，包括加载中和加载失败。
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const repo = path.resolve(__dirname, '../../..');

class Element {
  constructor(tag) {
    this.tag = tag; this.children = []; this.dataset = {}; this.attrs = {}; this.listeners = {};
    this.textContent = ''; this.value = ''; this.hidden = false;
  }
  appendChild(child) { this.children.push(child); return child; }
  replaceChildren() { this.children = []; }
  setAttribute(name, value) { this.attrs[name] = String(value); }
  addEventListener(name, fn) { this.listeners[name] = fn; }
  querySelectorAll(selector) {
    return this.children.flatMap((child) =>
      (selector === 'button' && child.tag === 'button' ? [child] : []).concat(child.querySelectorAll(selector)));
  }
  querySelector(selector) {
    if (selector[0] === '.') {
      for (const child of this.children) {
        if (child.className === selector.slice(1)) return child;
        const found = child.querySelector(selector);
        if (found) return found;
      }
    }
    return null;
  }
}

async function check(initial, fail) {
  const listeners = {};
  const document = { documentElement: { lang: initial }, createElement: (tag) => new Element(tag) };
  const window = {
    LabRender: { draw() {} },
    addEventListener(name, fn) { (listeners[name] ||= []).push(fn); }
  };
  const storage = { getItem() { return null; }, setItem() {} };
  let resolveFetch;
  const fetch = () => new Promise((resolve) => { resolveFetch = resolve; });
  const context = vm.createContext({ window, document, localStorage: storage, fetch, setTimeout, clearTimeout,
    getComputedStyle: () => ({ getPropertyValue: () => '#888' }), console });
  vm.runInContext(fs.readFileSync(path.join(repo, 'hub/shared/lab.js'), 'utf8'), context);
  const copy = {
    zh: { stage: '学段', search: '搜索', searchPlaceholder: '搜索知识点', topics: '知识点', graph: '图示',
      facts: '观察结论', points: '要记住', loadFailed: '加载失败' },
    en: { stage: 'STAGE', search: 'SEARCH', searchPlaceholder: 'Search topics', topics: 'Topics', graph: 'Diagram',
      facts: 'Observations', points: 'Key points', loadFailed: 'Load failed' }
  };
  const explorer = window.LabExplorer({
    copy, stages: [{ id: 'junior', zh: '初中', en: 'Middle school' }, { id: 'high', zh: '高中', en: 'High school' }],
    params: () => [], scene: () => ({ facts: [] })
  });
  const loading = explorer.start(new Element('div'));
  function checkText(lang) {
    const c = copy[lang], n = explorer.nodes;
    assert.strictEqual(n.stageLabel.textContent, c.stage);
    assert.strictEqual(n.searchLabel.textContent, c.search);
    assert.strictEqual(n.stages.attrs['aria-label'], c.stage);
    assert.strictEqual(n.topicPanel.attrs['aria-label'], c.topics);
    assert.strictEqual(n.search.placeholder, c.searchPlaceholder);
    assert.strictEqual(n.factsLabel.textContent, c.facts);
    assert.strictEqual(n.pointsLabel.textContent, c.points);
    assert.strictEqual(n.stages.children[0].textContent, lang === 'en' ? 'Middle school' : '初中');
    assert.strictEqual(n.stages.children[1].textContent, lang === 'en' ? 'High school' : '高中');
  }
  function switchTo(lang) {
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
    listeners['portal-lang-change'].forEach((fn) => fn());
    checkText(lang);
  }
  checkText(initial === 'en' ? 'en' : 'zh');
  switchTo(initial === 'en' ? 'zh' : 'en');
  const topic = { id: 'one', stage: 'junior', family: 'x', title: { zh: '标题', en: 'Title' },
    formula: { zh: 'x', en: 'x' }, chapter: { zh: '章节', en: 'Chapter' },
    summary: { zh: '摘要', en: 'Summary' }, keyPoints: [{ zh: '重点', en: 'Point' }] };
  resolveFetch({ ok: !fail, json: async () => ({ topics: [topic] }) });
  await loading;
  switchTo('zh');
  if (fail) assert.strictEqual(explorer.nodes.title.textContent, '加载失败');
  else {
    assert.strictEqual(explorer.nodes.title.textContent, '标题');
    assert.strictEqual(explorer.nodes.stages.children[0].attrs['aria-pressed'], 'true');
  }
  switchTo('en');
  assert.strictEqual(explorer.nodes.title.textContent, fail ? 'Load failed' : 'Title');
}

(async () => {
  await check('zh-CN', false);
  await check('en', false);
  await check('en', true);
  console.log('lab UI 行为测试通过');
})().catch((error) => { console.error(error); process.exit(1); });
