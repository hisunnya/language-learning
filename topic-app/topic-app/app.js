// 主应用逻辑
import { EN_TOPICS, EN_CATEGORIES } from './topics-en.js';

const COPY = {
  zh: {
    all: '全部', hint: '查看方向 (-2积分)', hintShown: '已查看方向',
    noTopics: '太棒了！所有话题都讨论过啦 🎉', noCategory: '这个分类下没有新话题了，换一个分类试试',
    drawFirst: '先抽一个话题吧', noPoints: '积分不够啦，先去完成讨论赚积分吧～',
    noCurrent: '还没有正在讨论的话题', restored: '已放回话题库，下次抽到它的概率会更高',
    points: '积分', viewed: '看过方向', restore: '放回话题库', completed: '讨论完成！',
    pointsInfo: '积分说明', pointsTitle: '点击查看积分说明', audience: '话题集',
    finishedNoHint: '完成一次讨论（未看方向）', finishedHint: '完成一次讨论（看过方向）',
    seeHint: '查看参考方向', startBonus: '初始赠送', current: '当前',
    loadFailed: '数据加载失败：', missing: '英文翻译尚未提供',
  },
  en: {
    all: 'All', hint: 'View prompts (-2 points)', hintShown: 'Prompts viewed',
    noTopics: 'Wonderful! You have discussed every topic 🎉', noCategory: 'No new topics in this category. Try another.',
    drawFirst: 'Draw a topic first.', noPoints: 'Not enough points. Finish a discussion to earn more.',
    noCurrent: 'There is no active discussion.', restored: 'Returned to the pool. It is more likely to be drawn next time.',
    points: 'points', viewed: 'Prompts viewed', restore: 'Return to pool', completed: 'Discussion complete!',
    pointsInfo: 'About points', pointsTitle: 'View points information', audience: 'Topic sets',
    finishedNoHint: 'Finish a discussion without prompts', finishedHint: 'Finish a discussion after viewing prompts',
    seeHint: 'View prompts', startBonus: 'Starting bonus', current: 'Current total',
    loadFailed: 'Failed to load data: ', missing: 'English translation not yet available',
  },
};

function isEnglish() { return document.documentElement.lang === 'en'; }
function t(key) { return COPY[isEnglish() ? 'en' : 'zh'][key]; }
function categoryText(category) {
  return isEnglish() ? (EN_CATEGORIES[category] || t('missing')) : category;
}
function topicText(topic) {
  if (!isEnglish()) return { text: topic.topic, hints: parseHint(topic.hint) };
  const translation = EN_TOPICS[topic.id];
  return translation ? { text: translation[0], hints: translation.slice(1) } : { text: t('missing'), hints: [] };
}

// ====== 状态 ======
const STORAGE_KEYS = {
  level: 'tp_level',
  usedIds: 'tp_used_ids',
  restoredIds: 'tp_restored_ids',
  history: 'tp_history',
  points: 'tp_points',
  theme: 'lg_theme',
};

const POINTS = {
  endDiscussion: 10,
  viewHint: 2,
  startBonus: 30,
};

// 可选的学段（按年龄从小到大）；默认仍是初中。
const AUDIENCES = ['primary', 'middle', 'high', 'university'];

const state = {
  topics: [],
  categories: [],
  level: 'middle',
  currentTopic: null,
  hintShown: false,
  currentCategory: '__all__',
  theme: 'indigo',
  modal: null,
};

// ====== 存储 ======
const storage = {
  get(key, fallback) {
    try {
      const v = localStorage.getItem(key);
      return v === null ? fallback : JSON.parse(v);
    } catch { return fallback; }
  },
  set(key, value) {
    localStorage.setItem(key, JSON.stringify(value));
  },
};

// ====== 工具：将 hint 字符串拆成列表 ======
function parseHint(hint) {
  // hint 格式："参考方向：\n- xxx\n- xxx\n- xxx"
  const lines = hint.split('\n').map(s => s.trim()).filter(Boolean);
  // 找到第一个"参考方向："行，后面以 "- " 开头的是列表项
  const items = [];
  let inList = false;
  for (const line of lines) {
    if (line.startsWith('参考方向')) {
      inList = true;
      continue;
    }
    if (inList && (line.startsWith('- ') || line.startsWith('• ') || line.startsWith('· '))) {
      items.push(line.slice(2).trim());
    }
  }
  return items;
}

// ====== 初始化 ======
async function init() {
  // 加载数据
  const [mod, supplemental] = await Promise.all([
    import('./topics.js'),
    import('./supplemental_topics.js'),
  ]);
  state.topics = [
    ...mod.TOPICS.map(topic => ({ ...topic, level: topic.level || 'middle' })),
    ...supplemental.SUPPLEMENTAL_TOPICS,
  ];
  const savedLevel = storage.get(STORAGE_KEYS.level, 'middle');
  state.level = AUDIENCES.includes(savedLevel) ? savedLevel : 'middle';

  // 初始化积分
  if (storage.get(STORAGE_KEYS.points, null) === null) {
    storage.set(STORAGE_KEYS.points, POINTS.startBonus);
  }

  // 初始化主题
  state.theme = localStorage.getItem(STORAGE_KEYS.theme) || 'indigo';
  applyTheme(state.theme);

  // 渲染
  renderAudienceTabs();
  renderCategoryChips();
  renderPoints();
  bindEvents();
  renderHistory();
  showEmptyState();
  refreshLanguage();
  reportToBackoffice();
}

/* 把练习小结报给总后台（发送由 /shared/module-progress.js 负责）。
 * 没登录就不报：这个模块不要求登录，报不上去也不该影响练习。 */
function reportToBackoffice() {
  if (!window.WPModule) return;
  window.WPModule.setSummary(() => {
    const history = storage.get(STORAGE_KEYS.history, []);
    return {
      points: storage.get(STORAGE_KEYS.points, 0),
      discussions: history.length,
      level: state.level,
    };
  });
  window.WPModule.reportNow();
}

function topicsForLevel() {
  return state.topics.filter(topic => topic.level === state.level);
}

function renderAudienceTabs() {
  document.querySelectorAll('[data-audience]').forEach(button => {
    const active = button.dataset.audience === state.level;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });
}

function selectAudience(level) {
  if (!AUDIENCES.includes(level) || state.level === level) return;
  state.level = level;
  storage.set(STORAGE_KEYS.level, level);
  state.currentCategory = '__all__';
  state.currentTopic = null;
  state.hintShown = false;
  showEmptyState();
  renderAudienceTabs();
  renderCategoryChips();
  renderHistory();
}

function showEmptyState() {
  document.getElementById('topicEmpty').style.display = 'flex';
  document.getElementById('topicResult').style.display = 'none';
  document.getElementById('btnViewHint').disabled = false;
  document.getElementById('btnViewHint').textContent = t('hint');
}

// ====== 主题切换 ======
function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  state.theme = theme;
}

window.addEventListener('portal-theme-change', event => {
  applyTheme(event.detail.theme);
});

window.addEventListener('portal-lang-change', () => {
  if (state.topics.length) refreshLanguage();
});

function refreshLanguage() {
  document.title = isEnglish() ? 'Daily Topics · Discussion' : '每日话题 · 分龄讨论';
  document.getElementById('pointsCard').title = t('pointsTitle');
  document.getElementById('audienceTabs').setAttribute('aria-label', t('audience'));
  renderCategoryChips();
  if (state.currentTopic) renderCurrentTopic();
  else document.getElementById('btnViewHint').textContent = t('hint');
  renderHistory();
  if (state.modal === 'info') renderPointsInfo();
  if (typeof state.modal === 'number') renderPointsAward(state.modal);
}

// ====== 分类 chips ======
function renderCategoryChips() {
  const wrap = document.getElementById('categoryChips');
  const categories = [...new Set(topicsForLevel().map(topic => topic.category))].sort();
  const all = ['__all__', ...categories];
  wrap.innerHTML = '';
  all.forEach(cat => {
    const btn = document.createElement('button');
    btn.className = 'chip' + (cat === state.currentCategory ? ' active' : '');
    btn.textContent = cat === '__all__' ? t('all') : categoryText(cat);
    btn.dataset.cat = cat;
    btn.addEventListener('click', () => {
      state.currentCategory = cat;
      renderCategoryChips();
    });
    wrap.appendChild(btn);
  });
}

// ====== 积分 ======
function getPoints() { return storage.get(STORAGE_KEYS.points, 0); }
function addPoints(n) {
  const cur = getPoints();
  storage.set(STORAGE_KEYS.points, cur + n);
  renderPoints();
  showPointsModal(n);
}
function spendPoints(n) {
  if (getPoints() < n) return false;
  storage.set(STORAGE_KEYS.points, getPoints() - n);
  renderPoints();
  return true;
}
function renderPoints() {
  document.getElementById('pointsValue').textContent = getPoints();
}

// ====== 抽话题 ======
function pickTopic() {
  const usedIds = new Set(storage.get(STORAGE_KEYS.usedIds, []));
  const restoredIds = new Set(storage.get(STORAGE_KEYS.restoredIds, []));

  const pool = state.topics.filter(t => {
    if (t.level !== state.level) return false;
    if (state.currentCategory !== '__all__' && t.category !== state.currentCategory) return false;
    if (usedIds.has(t.id) && !restoredIds.has(t.id)) return false;
    return true;
  });

  if (pool.length === 0) {
    showToast(state.currentCategory === '__all__'
      ? t('noTopics')
      : t('noCategory'));
    return;
  }

  const restoredPool = pool.filter(t => restoredIds.has(t.id));
  const finalPool = restoredPool.length > 0 ? restoredPool : pool;
  const picked = finalPool[Math.floor(Math.random() * finalPool.length)];

  usedIds.add(picked.id);
  restoredIds.delete(picked.id);
  storage.set(STORAGE_KEYS.usedIds, [...usedIds]);
  storage.set(STORAGE_KEYS.restoredIds, [...restoredIds]);

  state.currentTopic = picked;
  state.hintShown = false;
  renderCurrentTopic();
}

function renderCurrentTopic() {
  const empty = document.getElementById('topicEmpty');
  const result = document.getElementById('topicResult');

  empty.style.display = 'none';
  result.style.display = 'flex';

  document.getElementById('topicCategory').textContent = categoryText(state.currentTopic.category);
  const display = topicText(state.currentTopic);
  document.getElementById('topicText').textContent = display.text;

  // 用列表渲染参考方向
  const list = document.getElementById('topicHintList');
  list.innerHTML = display.hints.map(s => `<li>${escapeHtml(s)}</li>`).join('');

  // 重置 hint 状态
  document.getElementById('topicHint').classList.toggle('show', state.hintShown);
  document.getElementById('btnViewHint').disabled = state.hintShown;
  document.getElementById('btnViewHint').textContent = t(state.hintShown ? 'hintShown' : 'hint');

  // 动画
  const card = document.getElementById('topicResult');
  card.classList.remove('show-result');
  void card.offsetWidth;
  card.classList.add('show-result');
}

function viewHint() {
  if (state.hintShown) return;
  if (state.currentTopic === null) {
    showToast(t('drawFirst'));
    return;
  }
  if (!spendPoints(POINTS.viewHint)) {
    showToast(t('noPoints'));
    return;
  }
  state.hintShown = true;
  document.getElementById('topicHint').classList.add('show');
  document.getElementById('btnViewHint').disabled = true;
  document.getElementById('btnViewHint').textContent = t('hintShown');
}

function skipTopic() {
  if (!state.currentTopic) return pickTopic();
  const usedIds = new Set(storage.get(STORAGE_KEYS.usedIds, []));
  usedIds.delete(state.currentTopic.id);
  storage.set(STORAGE_KEYS.usedIds, [...usedIds]);
  pickTopic();
}

function endDiscussion() {
  if (!state.currentTopic) {
    showToast(t('noCurrent'));
    return;
  }
  const history = storage.get(STORAGE_KEYS.history, []);
  const viewedHint = state.hintShown;
  let pointsEarned = POINTS.endDiscussion;
  if (viewedHint) {
    pointsEarned = Math.max(2, POINTS.endDiscussion - POINTS.viewHint);
  }
  history.unshift({
    id: state.currentTopic.id,
    level: state.level,
    topic: state.currentTopic.topic,
    category: state.currentTopic.category,
    hint: state.currentTopic.hint,
    hintViewed: viewedHint,
    pointsEarned,
    date: new Date().toISOString(),
  });
  storage.set(STORAGE_KEYS.history, history);
  addPoints(pointsEarned);
  renderHistory();
  reportToBackoffice();
}

// ====== 历史页面 ======
function renderHistory() {
  const history = storage.get(STORAGE_KEYS.history, []);
  const visibleHistory = history.map((item, index) => ({ item, index }))
    .filter(({ item }) => (item.level || 'middle') === state.level);
  const usedIds = storage.get(STORAGE_KEYS.usedIds, []);
  const used = new Set(usedIds);
  const remaining = topicsForLevel().filter(topic => !used.has(topic.id)).length;
  const list = document.getElementById('historyList');
  const empty = document.getElementById('historyEmpty');

  document.getElementById('statTotal').textContent = visibleHistory.length;
  document.getElementById('statRemaining').textContent = remaining;
  document.getElementById('statTotalPoints').textContent = visibleHistory.reduce((s, row) => s + row.item.pointsEarned, 0);

  if (visibleHistory.length === 0) {
    list.innerHTML = '';
    empty.style.display = 'block';
    return;
  }
  empty.style.display = 'none';

  list.innerHTML = visibleHistory.map(({ item: h, index: i }) => {
    const display = topicText(h);
    return `
    <div class="history-item" data-idx="${i}">
      <div class="history-content">
        <div class="history-meta">
          <span class="history-date">${formatDate(h.date)}</span>
          <span class="history-cat">${escapeHtml(categoryText(h.category))}</span>
          <span class="history-points">+${h.pointsEarned} ${t('points')}</span>
          ${h.hintViewed ? `<span class="history-cat viewed">${t('viewed')}</span>` : ''}
        </div>
        <div class="history-topic">${escapeHtml(display.text)}</div>
        <div class="history-hint"><ul>${display.hints.map(s => `<li>${escapeHtml(s)}</li>`).join('')}</ul></div>
      </div>
      <div class="history-actions">
        <button class="btn btn-ghost btn-sm" data-action="restore" data-idx="${i}">${t('restore')}</button>
      </div>
    </div>
  `;
  }).join('');

  list.querySelectorAll('[data-action="restore"]').forEach(btn => {
    btn.addEventListener('click', () => {
      const idx = parseInt(btn.dataset.idx);
      restoreTopic(idx);
    });
  });
}

function restoreTopic(idx) {
  const history = storage.get(STORAGE_KEYS.history, []);
  const item = history[idx];
  if (!item) return;
  const usedIds = new Set(storage.get(STORAGE_KEYS.usedIds, []));
  usedIds.delete(item.id);
  storage.set(STORAGE_KEYS.usedIds, [...usedIds]);
  const restoredIds = new Set(storage.get(STORAGE_KEYS.restoredIds, []));
  restoredIds.add(item.id);
  storage.set(STORAGE_KEYS.restoredIds, [...restoredIds]);
  history.splice(idx, 1);
  storage.set(STORAGE_KEYS.history, history);
  renderHistory();
  showToast(t('restored'));
}

// ====== 工具 ======
function formatDate(iso) {
  const d = new Date(iso);
  const pad = n => n.toString().padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[c]);
}

let toastTimer;
function showToast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2400);
}

function showPointsModal(n) {
  const modal = document.getElementById('pointsModal');
  state.modal = n;
  renderPointsAward(n);
  modal.classList.add('show');
  setTimeout(() => {
    if (state.modal === n) {
      state.modal = null;
      modal.classList.remove('show');
    }
  }, 1800);
}

function renderPointsAward(n) {
  document.getElementById('pointsModalTitle').textContent = t('completed');
  document.getElementById('pointsModalBody').innerHTML = `
    <div class="modal-points">+${n}</div>
    <div>${t('points')}</div>
    <div style="margin-top:14px;font-size:13px;">${t('current')}: <b>${getPoints()}</b> ${t('points')}</div>
  `;
}

function renderPointsInfo() {
  document.getElementById('pointsModalTitle').textContent = t('pointsInfo');
  document.getElementById('pointsModalBody').innerHTML = `
    <div style="text-align:left;line-height:2;">
      <div>✓ ${t('finishedNoHint')}: <b>+${POINTS.endDiscussion} ${t('points')}</b></div>
      <div>✓ ${t('finishedHint')}: <b>+${Math.max(2, POINTS.endDiscussion - POINTS.viewHint)} ${t('points')}</b></div>
      <div>💡 ${t('seeHint')}: <b>-${POINTS.viewHint} ${t('points')}</b></div>
      <div>🎁 ${t('startBonus')}: <b>${POINTS.startBonus} ${t('points')}</b></div>
      <hr style="margin:14px 0;border:none;border-top:1px solid var(--border);">
      <div style="text-align:center;font-size:13px;color:var(--ink-soft);">${t('current')}: <b style="color:var(--primary-dark);">${getPoints()}</b> ${t('points')}</div>
    </div>
  `;
}

// ====== 事件绑定 ======
function bindEvents() {
  document.querySelectorAll('[data-audience]').forEach(button => {
    button.addEventListener('click', () => selectAudience(button.dataset.audience));
  });
  document.getElementById('btnDraw').addEventListener('click', pickTopic);
  document.getElementById('btnViewHint').addEventListener('click', viewHint);
  document.getElementById('btnSkip').addEventListener('click', skipTopic);
  document.getElementById('btnEnd').addEventListener('click', endDiscussion);

  // Tab 切换
  document.querySelectorAll('.tab').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
      document.getElementById('view' + capitalize(tab.dataset.view)).classList.add('active');
    });
  });

  // 点击积分卡：弹出积分说明
  document.getElementById('pointsCard').addEventListener('click', () => {
    state.modal = 'info';
    renderPointsInfo();
    document.getElementById('pointsModal').classList.add('show');
  });

  // 关闭 modal
  document.querySelectorAll('[data-close]').forEach(el => {
    el.addEventListener('click', () => {
      state.modal = null;
      el.closest('.modal-mask').classList.remove('show');
    });
  });

  // 键盘快捷键：空格抽话题
  document.addEventListener('keydown', e => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
    if (e.code === 'Space') {
      e.preventDefault();
      pickTopic();
    }
  });
}

function capitalize(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

// ====== 启动 ======
init().catch(err => {
  console.error(err);
  showToast(t('loadFailed') + err.message);
});
