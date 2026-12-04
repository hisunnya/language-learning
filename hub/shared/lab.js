/* =============================================================
   lab.js —— 「可视化实验室」的公共引擎
   ------------------------------------------------------------
   数学探微、物理探秘、化学探秘共用这一套界面：
   左边知识点清单（可搜索、按学段分组），右边图形 + 滑块 + 结论。

   学科自己提供的只有三样：
     dataUrl     知识点数据（JSON）
     scene       function(family, values, t) → 场景
     copy        中英文案（结论表的标题等）

   用法：
     LabExplorer.mount({
       dataUrl: 'data/functions.json',
       scene: function (family, values, t) { return MathCore.scene(family, values, t); },
       copy: { zh: {...}, en: {...} },
       storageKey: 'math_seen_v1'
     });

   动画：场景里带 animate: {period: 秒} 的知识点会显示播放按钮，
   引擎按 requestAnimationFrame 推进时间 t 并重画。
   ============================================================= */
(function (root) {
  'use strict';

  var Render = root.LabRender;

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function language() {
    return (document.documentElement.lang || '').indexOf('en') === 0 ? 'en' : 'zh';
  }

  /* =============================================================
     LabExplorer
     ============================================================= */
  function LabExplorer(options) {
    this.opt = options || {};
    this.data = null;
    this.state = { stage: null, topicId: null, values: {}, query: '' };
    this.seen = {};
    this.playing = false;
    this.time = 0;
    this.lastFrame = 0;
    this.raf = null;
    this.root = null;
  }

  LabExplorer.prototype.storageKey = function () {
    return this.opt.storageKey || 'lab_seen_v1';
  };

  LabExplorer.prototype.copy = function () {
    var dict = this.opt.copy || {};
    return dict[language()] || dict.zh || {};
  };

  LabExplorer.prototype.pick = function (value) {
    if (value === undefined || value === null) return '';
    if (typeof value === 'string') return value;
    return value[language()] || value.zh || '';
  };

  LabExplorer.prototype.fmt = function (n) {
    if (n === null || n === undefined || !isFinite(n)) return '—';
    var r = Math.round(n * 100) / 100;
    return String(r === 0 ? 0 : r);
  };

  /* ---------- 颜色：从 CSS 变量读，跟随配色 ---------- */
  LabExplorer.prototype.colors = function () {
    function cssVar(name) {
      return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#888';
    }
    return {
      ink: cssVar('--lab-ink'),
      muted: cssVar('--lab-muted'),
      line: cssVar('--lab-line'),
      surface: cssVar('--lab-surface'),
      accent: cssVar('--lab-accent'),
      band: cssVar('--lab-band'),
      curves: [cssVar('--lab-c1'), cssVar('--lab-c2'), cssVar('--lab-c3'), cssVar('--lab-c4')]
    };
  };

  /* ---------- 骨架 ---------- */
  LabExplorer.prototype.build = function (host) {
    var self = this;
    this.root = el('div', 'lab-root');

    /* 顶部：学段 + 搜索 */
    var toolbar = el('div', 'lab-toolbar');
    var stageRow = el('div', 'lab-control-row');
    var stageLabel = stageRow.appendChild(el('span', 'lab-control-label', this.copy().stage || '学段'));
    var segmented = el('div', 'lab-segmented');
    segmented.id = 'labStages';
    segmented.setAttribute('role', 'group');
    segmented.setAttribute('aria-label', this.copy().stage || '学段');
    stageRow.appendChild(segmented);
    toolbar.appendChild(stageRow);

    var searchRow = el('div', 'lab-control-row');
    var searchLabel = searchRow.appendChild(el('span', 'lab-control-label', this.copy().search || '搜索'));
    var search = el('input', 'lab-search');
    search.type = 'search';
    search.id = 'labSearch';
    search.autocomplete = 'off';
    search.placeholder = this.copy().searchPlaceholder || '';
    search.setAttribute('aria-label', this.copy().searchPlaceholder || '');
    searchRow.appendChild(search);
    toolbar.appendChild(searchRow);
    this.root.appendChild(toolbar);

    /* 两栏 */
    var workspace = el('section', 'lab-workspace');
    var topicPanel = el('nav', 'lab-topic-panel');
    topicPanel.setAttribute('aria-label', this.copy().topics || '知识点');
    var topicList = el('div', 'lab-topic-list');
    topicList.id = 'labTopicList';
    topicPanel.appendChild(topicList);
    workspace.appendChild(topicPanel);

    var panel = el('div', 'lab-panel');
    var head = el('div', 'lab-head');
    head.appendChild(el('p', 'lab-chapter-mark', '')).id = 'labChapter';
    head.appendChild(el('h2', '', '')).id = 'labTitle';
    head.appendChild(el('p', 'lab-formula-strip', '')).id = 'labFormula';
    head.appendChild(el('p', 'lab-summary', '')).id = 'labSummary';
    panel.appendChild(head);

    var stage = el('div', 'lab-graph-stage');
    var canvas = el('canvas');
    canvas.id = 'labCanvas';
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', this.copy().graph || '图象');
    stage.appendChild(canvas);
    var play = el('button', 'lab-play');
    play.type = 'button';
    play.id = 'labPlay';
    play.hidden = true;
    play.setAttribute('aria-pressed', 'false');
    stage.appendChild(play);
    var playTime = el('span', 'lab-play-time', '');
    playTime.id = 'labPlayTime';
    playTime.hidden = true;
    stage.appendChild(playTime);
    panel.appendChild(stage);
    panel.appendChild(el('p', 'lab-graph-caption', '')).id = 'labCaption';

    var controls = el('div', 'lab-controls');
    controls.id = 'labControls';
    panel.appendChild(controls);

    var results = el('div', 'lab-results');
    var factsCard = el('section', 'lab-card');
    var factsLabel = factsCard.appendChild(el('h3', '', this.copy().facts || '观察结论'));
    var facts = el('dl', 'lab-facts');
    facts.id = 'labFacts';
    factsCard.appendChild(facts);
    results.appendChild(factsCard);

    var pointsCard = el('section', 'lab-card');
    var pointsLabel = pointsCard.appendChild(el('h3', '', this.copy().points || '要记住的'));
    var points = el('ul', 'lab-points');
    points.id = 'labPoints';
    pointsCard.appendChild(points);
    results.appendChild(pointsCard);
    panel.appendChild(results);

    workspace.appendChild(panel);
    this.root.appendChild(workspace);
    host.appendChild(this.root);

    this.nodes = {
      stages: segmented,
      stageLabel: stageLabel,
      searchLabel: searchLabel,
      search: search,
      topicPanel: topicPanel,
      topicList: topicList,
      chapter: head.children[0],
      title: head.children[1],
      formula: head.children[2],
      summary: head.children[3],
      canvas: canvas,
      play: play,
      playTime: playTime,
      caption: panel.querySelector('.lab-graph-caption'),
      controls: controls,
      facts: facts,
      factsLabel: factsLabel,
      points: points,
      pointsLabel: pointsLabel
    };

    /* 事件 */
    search.addEventListener('input', function (event) {
      self.state.query = event.target.value;
      self.renderTopics();
    });
    play.addEventListener('click', function () { self.togglePlay(); });
    /* 画布大小变了就重画：窗口缩放、从「做题」切到「图形演示」、字体加载完，都会变。
     * 用 ResizeObserver 比只听 window 的 resize 可靠——隐藏的画布没有宽度，
     * 切换显示后必须重新量一次。 */
    if (root.ResizeObserver) {
      var observer = new root.ResizeObserver(function () {
        if (self.resizeTimer) clearTimeout(self.resizeTimer);
        self.resizeTimer = setTimeout(function () { self.draw(); }, 60);
      });
      observer.observe(this.nodes.canvas);
      this.observer = observer;
    }
    root.addEventListener('resize', function () {
      if (self.resizeTimer) clearTimeout(self.resizeTimer);
      self.resizeTimer = setTimeout(function () { self.draw(); }, 120);
    });
    /* 切换语言 / 配色：跟着共享页眉重画（AGENTS.md §3.1、§3.2） */
    root.addEventListener('portal-lang-change', function () { self.rerender(); });
    root.addEventListener('portal-theme-change', function () { self.draw(); });
  };

  /* ---------- 知识点清单 ---------- */
  LabExplorer.prototype.visibleTopics = function () {
    var self = this;
    var q = this.state.query.trim().toLowerCase();
    return this.data.topics.filter(function (t) {
      if (self.state.stage && t.stage !== self.state.stage) return false;
      if (!q) return true;
      var hay = [t.title.zh, t.title.en, t.formula.zh, t.formula.en, t.chapter.zh, t.chapter.en]
        .join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  };

  LabExplorer.prototype.renderTopics = function () {
    var self = this;
    var list = this.nodes.topicList;
    list.replaceChildren();
    var topics = this.visibleTopics();
    if (!topics.length) {
      list.appendChild(el('p', 'lab-topic-empty', this.copy().noTopic || '没有匹配的知识点'));
      return;
    }
    var groups = [];
    var index = {};
    topics.forEach(function (t) {
      var key = t.chapter.zh + '||' + t.chapter.en;
      if (!index[key]) {
        index[key] = { zh: t.chapter.zh, en: t.chapter.en, items: [] };
        groups.push(index[key]);
      }
      index[key].items.push(t);
    });
    groups.forEach(function (group) {
      var box = el('div', 'lab-topic-group');
      box.appendChild(el('h3', '', self.pick(group)));
      group.items.forEach(function (t) {
        var button = el('button', 'lab-topic-item');
        button.type = 'button';
        button.dataset.topic = t.id;
        button.setAttribute('aria-current', String(t.id === self.state.topicId));
        button.appendChild(el('strong', '', self.pick(t.title)));
        button.appendChild(el('small', '', self.pick(t.formula)));
        button.addEventListener('click', function () { self.selectTopic(t.id); });
        box.appendChild(button);
      });
      list.appendChild(box);
    });
  };

  /* ---------- 选中一个知识点 ---------- */
  LabExplorer.prototype.selectTopic = function (id) {
    var topic = this.data.topics.filter(function (t) { return t.id === id; })[0];
    if (!topic) return;
    this.state.topicId = id;
    this.seen[id] = true;
    try { localStorage.setItem(this.storageKey(), JSON.stringify(Object.keys(this.seen))); } catch (e) { /* 隐私模式可能存不了 */ }
    this.state.values = this.defaultValues(topic);
    this.time = 0;
    this.stopPlay();
    this.renderTopics();
    this.renderLab(topic);
    if (this.opt.onProgress) this.opt.onProgress();
  };

  LabExplorer.prototype.defaultValues = function (topic) {
    var values = {};
    var params = this.opt.params ? this.opt.params(topic) : [];
    params.forEach(function (p) {
      values[p.key] = (topic.values && topic.values[p.key] !== undefined) ? topic.values[p.key] : p.value;
    });
    return values;
  };

  /* ---------- 右侧 ---------- */
  LabExplorer.prototype.renderLab = function (topic) {
    this.nodes.chapter.textContent = this.pick(topic.chapter);
    this.nodes.title.textContent = this.pick(topic.title);
    this.nodes.formula.textContent = this.pick(topic.formula);
    this.nodes.summary.textContent = this.pick(topic.summary);
    this.renderControls(topic);
    this.renderFacts(topic);
    this.renderPoints(topic);
    this.draw();
  };

  LabExplorer.prototype.renderControls = function (topic) {
    var self = this;
    var deck = this.nodes.controls;
    deck.replaceChildren();
    var params = this.opt.params ? this.opt.params(topic) : [];
    var shown = (topic.sliders && topic.sliders.length)
      ? topic.sliders
      : params.map(function (p) { return p.key; });
    params.forEach(function (p) {
      if (shown.indexOf(p.key) < 0) return;
      var card = el('div', 'lab-slider');
      var label = el('label');
      label.setAttribute('for', 'labSlider-' + p.key);
      label.appendChild(el('span', '', self.pick(p.label)));
      var out = el('output', '', self.fmt(self.state.values[p.key]));
      out.htmlFor = 'labSlider-' + p.key;
      label.appendChild(out);
      card.appendChild(label);

      var input = el('input');
      input.type = 'range';
      input.id = 'labSlider-' + p.key;
      if (p.options) {
        var index = p.options.indexOf(self.state.values[p.key]);
        input.min = '0';
        input.max = String(p.options.length - 1);
        input.step = '1';
        input.value = String(index < 0 ? 0 : index);
      } else {
        input.min = String(p.min);
        input.max = String(p.max);
        input.step = String(p.step);
        input.value = String(self.state.values[p.key]);
      }
      input.addEventListener('input', function () {
        var raw = parseFloat(input.value);
        self.state.values[p.key] = p.options ? p.options[raw] : raw;
        out.textContent = self.fmt(self.state.values[p.key]);
        self.renderFacts(self.currentTopic());
        self.draw();
      });
      card.appendChild(input);
      if (p.options) {
        var hint = el('p', 'lab-slider-hint',
          (language() === 'en' ? 'Discrete values: ' : '可取的值：') + p.options.join(language() === 'en' ? ', ' : '、'));
        card.appendChild(hint);
      }
      deck.appendChild(card);
    });
  };

  LabExplorer.prototype.renderFacts = function (topic) {
    var list = this.nodes.facts;
    list.replaceChildren();
    var scene = this.scene(topic);
    if (!scene) return;
    var facts = (scene.facts || []).slice();
    (topic.extraFacts || []).forEach(function (extra) { facts.push(extra); });
    var self = this;
    facts.forEach(function (fact) {
      var row = el('div');
      row.appendChild(el('dt', '', self.pick(fact.label)));
      row.appendChild(el('dd', '', self.pick(fact.value)));
      list.appendChild(row);
    });
  };

  LabExplorer.prototype.renderPoints = function (topic) {
    var list = this.nodes.points;
    list.replaceChildren();
    (topic.keyPoints || []).forEach(function (point) {
      list.appendChild(el('li', '', this.pick(point)));
    }, this);
  };

  /* ---------- 场景 ---------- */
  LabExplorer.prototype.currentTopic = function () {
    var id = this.state.topicId;
    return this.data.topics.filter(function (t) { return t.id === id; })[0];
  };

  LabExplorer.prototype.scene = function (topic) {
    topic = topic || this.currentTopic();
    if (!topic) return null;
    try {
      return this.opt.scene(topic.family, this.state.values, this.time, topic);
    } catch (e) {
      return null;
    }
  };

  /* ---------- 画 ---------- */
  LabExplorer.prototype.draw = function () {
    var topic = this.currentTopic();
    if (!topic) return;
    var scene = this.scene(topic);
    if (!scene) return;
    Render.draw(this.nodes.canvas, scene, {
      colors: this.colors(),
      pick: function (value) { return this.pick(value); }.bind(this)
    });
    this.nodes.canvas.setAttribute('aria-label', (this.copy().graph || '图象') + '：' + this.pick(topic.title));
    if (this.nodes.caption) {
      this.nodes.caption.textContent = scene.caption ? this.pick(scene.caption) : (this.copy().legend || '');
    }
    /* 动画按钮：只有场景声明了周期才出现 */
    var animate = scene.animate;
    if (animate && animate.period) {
      this.nodes.play.hidden = false;
      this.nodes.playTime.hidden = false;
      this.nodes.play.setAttribute('aria-pressed', String(this.playing));
      this.nodes.play.textContent = this.playing ? (this.copy().pause || '暂停') : (this.copy().play || '播放');
      this.nodes.playTime.textContent = 't = ' + this.fmt(this.time) + ' s';
    } else {
      this.nodes.play.hidden = true;
      this.nodes.playTime.hidden = true;
    }
  };

  /* ---------- 动画 ---------- */
  LabExplorer.prototype.togglePlay = function () {
    if (this.playing) this.stopPlay(); else this.startPlay();
  };

  LabExplorer.prototype.startPlay = function () {
    var self = this;
    if (this.playing) return;
    this.playing = true;
    this.lastFrame = 0;
    function frame(ts) {
      if (!self.playing) return;
      if (!self.lastFrame) self.lastFrame = ts;
      var dt = (ts - self.lastFrame) / 1000;
      self.lastFrame = ts;
      var scene = self.scene();
      var period = scene && scene.animate ? scene.animate.period : 2;
      self.time = (self.time + dt) % period;
      self.draw();
      self.raf = root.requestAnimationFrame(frame);
    }
    this.raf = root.requestAnimationFrame(frame);
  };

  LabExplorer.prototype.stopPlay = function () {
    this.playing = false;
    if (this.raf) { root.cancelAnimationFrame(this.raf); this.raf = null; }
  };

  /* ---------- 学段切换 ---------- */
  LabExplorer.prototype.setStage = function (stage) {
    this.state.stage = stage;
    this.state.query = '';
    this.nodes.search.value = '';
    var buttons = this.nodes.stages.querySelectorAll('button');
    Array.prototype.forEach.call(buttons, function (button) {
      button.setAttribute('aria-pressed', String(button.dataset.labStage === stage));
    });
    this.renderTopics();
    var first = this.visibleTopics()[0];
    if (first) this.selectTopic(first.id);
  };

  /* ---------- 重新渲染（换语言后） ---------- */
  LabExplorer.prototype.rerender = function () {
    var copy = this.copy();
    this.nodes.stageLabel.textContent = copy.stage || '学段';
    this.nodes.searchLabel.textContent = copy.search || '搜索';
    this.nodes.stages.setAttribute('aria-label', copy.stage || '学段');
    this.nodes.topicPanel.setAttribute('aria-label', copy.topics || '知识点');
    this.nodes.factsLabel.textContent = copy.facts || '观察结论';
    this.nodes.pointsLabel.textContent = copy.points || '要记住的';
    var self = this;
    Array.prototype.forEach.call(this.nodes.stages.querySelectorAll('button'), function (button) {
      var stage = (self.opt.stages || []).filter(function (item) { return item.id === button.dataset.labStage; })[0];
      if (stage) button.textContent = self.pick(stage);
    });
    this.nodes.search.placeholder = copy.searchPlaceholder || '';
    this.nodes.search.setAttribute('aria-label', copy.searchPlaceholder || '');
    if (!this.data) {
      this.nodes.canvas.setAttribute('aria-label', copy.graph || '图象');
      if (this.loadFailed) this.nodes.title.textContent = copy.loadFailed || '数据加载失败';
      return;
    }
    this.renderTopics();
    var topic = this.currentTopic();
    if (topic) this.renderLab(topic);
  };

  /* ---------- 启动 ---------- */
  LabExplorer.prototype.start = function (host) {
    var self = this;
    var target = typeof host === 'string' ? document.getElementById(host) : host;
    if (!target) return Promise.resolve(false);
    this.build(target);

    /* 学段按钮 */
    var stages = this.opt.stages || [];
    stages.forEach(function (stage) {
      var button = el('button', '', self.pick(stage));
      button.type = 'button';
      button.dataset.labStage = stage.id;   /* 不叫 data-stage：练习页里也有 data-stage，不能撞 */
      button.setAttribute('data-stage-value', stage.id);
      button.setAttribute('aria-pressed', 'false');
      button.addEventListener('click', function () { self.setStage(stage.id); });
      self.nodes.stages.appendChild(button);
    });

    return fetch(this.opt.dataUrl).then(function (response) {
      if (!response.ok) throw new Error('Lab data failed to load');
      return response.json();
    }).then(function (json) {
      self.data = json;
      try {
        var raw = JSON.parse(localStorage.getItem(self.storageKey()) || '[]');
        (raw || []).forEach(function (id) { self.seen[id] = true; });
      } catch (e) { /* 存不下就算了 */ }
      var first = stages.length ? stages[0].id : null;
      self.setStage(first);
    }).catch(function () {
      /* 只有数据真的没加载出来才算「加载失败」；场景画错了不该报成网络问题 */
      if (!self.data) {
        self.loadFailed = true;
        self.nodes.title.textContent = self.copy().loadFailed || '数据加载失败';
      }
    });
  };

  root.LabExplorer = function (options) {
    var explorer = new LabExplorer(options);
    return explorer;
  };
  root.LabExplorer.prototype = LabExplorer.prototype;
})(typeof window !== 'undefined' ? window : globalThis);
