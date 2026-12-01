/* bank_workbench.test.js —— 题库工作台：生成什么样的请求、什么时候不让生成、网址里的标签页
   用最小的假 DOM 跑真实的 page-bank.js */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const code = fs.readFileSync(path.join(__dirname, '..', '..', 'web', 'js', 'page-bank.js'), 'utf8');
let passed = 0; const failures = [];
function check(name, ok, detail) { if (ok) passed++; else failures.push(name + (detail ? '：' + detail : '')); }

function makePage(opts) {
  opts = opts || {};
  const els = {};
  const el = (id) => (els[id] = els[id] || { id, value: '', checked: false, hidden: false, disabled: false, textContent: '', innerHTML: '', dataset: {}, classList: { toggle() {}, add() {}, remove() {} }, setAttribute() {}, events: {}, addEventListener(n, f) { this.events[n] = f; }, querySelectorAll() { return []; }, focus() {}, style: {} });
  const radios = { seed: { value: 'seed', checked: true }, upload: { value: 'upload', checked: false }, material: { value: 'material', checked: false } };
  const gameRadios = { match: { value: 'match', checked: true }, spell: { value: 'spell', checked: false },
                       order: { value: 'order', checked: false }, verb: { value: 'verb', checked: false } };
  let hash = opts.hash || '';
  const sandbox = {
    document: { getElementById: el,
      querySelector: (q) => q.indexOf('gameType') >= 0 ? Object.values(gameRadios).filter((r) => r.checked)[0]
        : q.indexOf('source') >= 0 ? Object.values(radios).filter((r) => r.checked)[0] : null,
      querySelectorAll: (q) => q.indexOf('gameType') >= 0 ? Object.values(gameRadios)
        : q.indexOf('source') >= 0 ? Object.values(radios) : [],
      addEventListener: (n, f) => { if (n === 'DOMContentLoaded') sandbox.__ready = f; } },
    location: { get hash() { return hash; }, set hash(v) { hash = v; } },
    history: { replaceState: () => {} }, confirm: () => true, window: null,
    API: { esc: (s) => String(s), get: (url) => {
      if (url.startsWith('/api/materials/')) return opts.preview(url);
      return Promise.resolve({ banks: opts.banks || [], materials: opts.materials || [], files: [], tags: [] });
    }, post: () => Promise.resolve({}), del: () => Promise.resolve({}), toast() {}, path: (p) => p, fmtTime: () => 'now', templateLinks() {} },
    WPI18N: { t: (k, params) => k === 'bank_filterPreview' ? params.n + '/' + params.total : k, onChange() {} },
    AuthUI: { info: () => ({ enabled: opts.accounts !== false }), isAdmin: () => true, ready: Promise.resolve() },
    BankPanels: { set() {}, tagPills: () => '', groupByCategory: (list) => {
      const groups = {};
      list.forEach((b) => { const n = b.category || ''; (groups[n] = groups[n] || []).push(b); });
      return Object.keys(groups).map((n) => ({ name: n, banks: groups[n] }));
    } },
    Selector: function () { this.init = () => Promise.resolve(); this.get = () => ({ level1: '初中', level2: '九年级', level3: 'all', level4: 'all', custom: {}, unit_mode: 'all', unit_from: 1, unit_to: 14 }); this.summary = () => ({ path: 'x', units: opts.seedUnits === undefined ? 14 : opts.seedUnits, words: 400 }); },
    FormData: function () { this.append = () => {}; },
    addEventListener() {}, Promise, RegExp, parseInt, String, JSON, Math, Object, Array, setTimeout,
  };
  sandbox.window = sandbox; sandbox.global = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox);
  sandbox.__ready();
  return { els, el, radios, gameRadios, page: sandbox.WPBankWorkbench, setHash: (h) => { hash = h; } };
}
const choose = (p, which) => { Object.keys(p.radios).forEach((k) => { p.radios[k].checked = k === which; }); };
/* 切玩法：单选组是假 DOM 里的 gameRadios，改完触发 onchange（页面里就是这么绑的） */
const chooseGame = (p, which) => {
  Object.keys(p.gameRadios).forEach((k) => { p.gameRadios[k].checked = k === which; });
  p.page.onGameTypeChange();
};

(async () => {
  // 网址里的标签页
  let p = makePage({ hash: '#new' });
  check('#new 直接打开「新建题库」', p.page.tabFromHash() === 'new');
  p.setHash('#offline?bank=3'); check('#offline 带参数也认', p.page.tabFromHash() === 'offline');
  p.setHash('#nonsense'); check('不认识的锚点回到「当前题库」', p.page.tabFromHash() === 'banks');
  p.setHash(''); check('没有锚点默认「当前题库」', p.page.tabFromHash() === 'banks');

  // 内置词库
  p = makePage();
  p.el('pairsPerLevel').value = '9';
  check('内置词库有内容就能生成', p.page.problem() === '');
  let body = p.page.buildPayload();
  check('内置词库：来源 seed，层级取自选择器，每关 9 词，不拆分', body.source === 'seed' && body.level1 === '初中' && body.pairs_per_level === 9 && !body.split_units && !('tags' in body) && !('category' in body));
  p.el('pairsPerLevel').value = '999'; check('每关词数超范围回到 9', p.page.buildPayload().pairs_per_level === 9);
  p.el('pairsPerLevel').value = 'abc'; check('每关词数乱写回到 9', p.page.buildPayload().pairs_per_level === 9);
  p.el('pairsPerLevel').value = '12'; check('老师想要 12 就是 12', p.page.buildPayload().pairs_per_level === 12);
  p = makePage({ seedUnits: 0 }); check('内置词库选了没有内容的范围：不让生成并说明', p.page.problem() === 'bank_noContent');

  // 上传 / 以前的词表：没选好之前不让生成，并说明缺什么
  p = makePage(); choose(p, 'upload');
  check('选了「上传新词表」但还没上传：提示先上传', p.page.problem() === 'bank_needUpload');
  choose(p, 'material'); check('选了「以前的词表」但没有可选的：提示', p.page.problem() === 'bank_needMaterial');

  // 开放给谁：分类和标签
  p = makePage(); p.el('newCategory').value = ' 测试书 '; p.el('newTags').value = '学前2601, 大学英语BI'; p.el('splitNew').checked = true;
  body = p.page.buildPayload();
  check('分类、标签、按单元拆分都带进请求', body.category === '测试书' && body.tags === '学前2601, 大学英语BI' && body.split_units === true);
  p = makePage({ accounts: false }); p.el('newTags').value = '班'; body = p.page.buildPayload();
  check('没有账号体系的站点不发标签（标签没有意义）', !('tags' in body));

  const flush = () => new Promise(setImmediate);
  const pending = [];
  p = makePage({ materials: [{ id: 8, name: 'Book', word_count: 7, unit_count: 2 }],
    preview: (url) => new Promise((resolve, reject) => pending.push({ url, resolve, reject })) });
  await flush();
  choose(p, 'material'); p.el('matSel').value = '8'; p.radios.material.onchange();
  check('核对完成前禁止生成，避免把全词表数量当筛选数量', p.page.problem() === 'bank_filterLoading');
  p.el('textSection').value = 'a'; p.el('entryType').value = 'new_word';
  p.el('textSection').events.change();
  check('筛选请求同时带课文和类型', pending[1].url === '/api/materials/8?text_section=a&entry_type=new_word');
  pending[1].resolve({ total: 7, summary: { word_count: 2, unit_count: 1 }, preview: [{ unit: 'Unit 2', en: 'word' }] });
  await flush();
  pending[0].resolve({ total: 7, summary: { word_count: 7, unit_count: 2 }, preview: [] });
  await flush();
  check('旧请求晚回来不覆盖当前筛选数量', p.el('wordPreview').textContent === '2/7' && p.page.problem() === '');
  body = p.page.buildPayload();
  check('生成请求保留课文类型筛选，默认无标签', body.text_section === 'a' && body.entry_type === 'new_word' && !body.tags);
  p.el('entryType').value = 'phrase'; p.el('entryType').events.change();
  pending[2].resolve({ total: 7, summary: { word_count: 0, unit_count: 0 }, preview: [] }); await flush();
  check('筛选无结果时不能生成', p.page.problem() === 'bank_filterEmpty');
  p.el('entryType').events.change(); pending[3].reject(new Error('preview unavailable')); await flush();
  check('预览失败明确显示错误，不退回全词表继续生成', p.page.problem() === 'preview unavailable');

  // 题型：先选玩法，玩法决定题目从哪来
  p = makePage();
  check('默认玩法是中英配对', p.page.currentGameType() === 'match');
  check('中英配对：来源还是词表那三选一', p.page.source() === 'seed');
  check('中英配对：能生成', p.page.problem() === '');
  check('中英配对：每关词数和按单元拆分照常显示', p.el('matchExtra').hidden === false);
  check('中英配对：词表来源那三个选项照常显示', p.el('sourceBox').hidden === false);

  chooseGame(p, 'spell');
  check('选了单词大比拼：玩法记住了', p.page.currentGameType() === 'spell');
  check('新题型：来源区换成上传 Word 题目文件', p.el('srcItems').hidden === false && p.el('srcUpload').hidden === true);
  check('新题型：定义区换成题库名称和单元', p.el('itemFields').hidden === false && p.el('materialFields').hidden === true);
  check('新题型：每关词数和按单元拆分不显示（由玩法决定）', p.el('matchExtra').hidden === true);
  check('新题型：词表来源那三个选项收起来', p.el('sourceBox').hidden === true);
  check('新题型：Step 2 的说明换成「题目来自 Word 文件」', p.el('srcIntroItems').hidden === false && p.el('srcIntroList').hidden === true);
  check('新题型：还没上传题目文件时不让生成', p.page.problem() === 'bank_itemsNoFile');

  chooseGame(p, 'match');
  check('换回中英配对：又走词表那套', p.el('srcItems').hidden === true && p.el('seedFields').hidden === false);
  check('换回中英配对：定义区也换回来', p.el('itemFields').hidden === true && p.el('seedFields').hidden === false);

  // 试玩标签页
  p = makePage();
  p.setHash('#trial');
  check('#trial 直接打开「游戏试玩」', p.page.tabFromHash() === 'trial');

  // 列表：每行标出题型，筛选条按题型过滤
  const BANKS = [
    { id: 1, title: '配对题库', game_type: 'match', category: '', word_count: 20, unit_count: 1, pairs_per_level: 9 },
    { id: 2, title: '拼写题库', game_type: 'spell', category: '', word_count: 5, unit_count: 1 },
    { id: 3, title: '排排坐题库', game_type: 'order', category: '', word_count: 2, unit_count: 1 },
    { id: 4, title: '上传的题库', game_type: 'spell', category: '', word_count: 3, unit_count: 1, source: 'import' },
  ];
  p = makePage({ banks: BANKS });
  await flush();
  p.el('bankList').innerHTML = '';
  p.page.renderBanks();
  const rows = p.el('bankList').innerHTML;
  check('每行都标出题型（配对也标）', (rows.match(/pill type/g) || []).length === 4);
  check('题型筛选条列出四种玩法', (p.el('typeFilter').innerHTML.match(/data-type="/g) || []).length === 5);
  /* 假 DOM 里 WPI18N.t 直接回显 key，所以看 key */
  const importRow = rows.slice(rows.indexOf('上传的题库'));
  check('老师上传的题库标成「上传题目」', importRow.indexOf('bank_srcItems') >= 0);
  check('内置题库还是标「内置词库」', rows.indexOf('home_srcSeed') >= 0);

  p.el('typeFilter').events.click({ target: { closest: () => ({ getAttribute: () => 'spell' }) } });
  const filtered = p.el('bankList').innerHTML;
  check('按题型筛选后只剩这一种题型', filtered.indexOf('拼写题库') >= 0 && filtered.indexOf('排排坐题库') < 0 && filtered.indexOf('配对题库') < 0);

  // 试玩：先选玩法再选题库，读音练习只有配对有
  p = makePage({ banks: BANKS });
  await flush();
  p.el('trialList').innerHTML = '';
  p.page.renderTrial();
  check('试玩页画了四张玩法卡片', (p.el('trialTypes').innerHTML.match(/trial-card/g) || []).length === 4);
  const trialMatch = p.el('trialList').innerHTML;
  check('配对题库有读音练习和开始试玩', trialMatch.indexOf('/practice.html?bank=1') >= 0 && trialMatch.indexOf('/play.html?bank=1') >= 0);
  check('读音练习排在开始试玩前面', trialMatch.indexOf('/practice.html?bank=1') < trialMatch.indexOf('/play.html?bank=1'));
  p.el('trialTypes').events.click({ target: { closest: () => ({ getAttribute: () => 'spell' }) } });
  const trialSpell = p.el('trialList').innerHTML;
  check('拼写题库只有开始试玩（没有读音练习）', trialSpell.indexOf('/spell.html?bank=2') >= 0 && trialSpell.indexOf('/practice.html?bank=') < 0);

  console.log(failures.length ? 'FAIL\n' + failures.join('\n') : '题库工作台行为：' + passed + ' 项通过');
  process.exit(failures.length ? 1 : 0);
})();
