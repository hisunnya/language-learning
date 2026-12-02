/* 数学探秘的界面层：画图、滑块、清单。
 *
 * 运算全在 math-core.js（纯计算，可在 node 里测）；这里只做三件事：
 *   1. 把知识清单画出来（按学段分组，可搜索）；
 *   2. 按当前参数把图象画到 canvas 上；
 *   3. 滑块一动，立刻重算并重画。
 * 配色只用 CSS 变量（--math-*），换配色时重画一次即可。
 */
(function () {
  'use strict';

  var Core = window.MathCore;
  var COPY = {
    zh: {
      searchPlaceholder: '按名称或公式搜索知识点',
      noTopic: '没有匹配的知识点，换个词试试。',
      graphLabel: '函数图象',
      legend: '实线是当前函数；虚线是原函数或辅助线；圆点是关键点。',
      seen: '已浏览',
      topics: '知识点',
      loadFailed: '知识点数据加载失败，请检查网络后刷新页面。'
    },
    en: {
      searchPlaceholder: 'Search topics by name or formula',
      noTopic: 'No topic matches that. Try another word.',
      graphLabel: 'Graph of the function',
      legend: 'Solid lines are the current function; dashed lines are the original curve or a guide; dots are the key points.',
      seen: 'Explored',
      topics: 'Topics',
      loadFailed: 'Could not load the topic data. Check your connection and reload the page.'
    }
  };

  var state = { stage: 'junior', topicId: null, values: {}, query: '' };
  var data = null;
  var seen = {};
  var SEEN_KEY = 'math_seen_v1';

  function $(id) { return document.getElementById(id); }
  function language() { return document.documentElement.lang.indexOf('en') === 0 ? 'en' : 'zh'; }
  function copy() { return COPY[language()]; }
  function pick(obj) { return obj && obj[language()] ? obj[language()] : ''; }

  /* ---------- 颜色：全部从 CSS 变量读，跟随配色 ---------- */
  function cssVar(name) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#888';
  }
  function palette() {
    return {
      ink: cssVar('--math-ink'),
      muted: cssVar('--math-muted'),
      line: cssVar('--math-line'),
      surface: cssVar('--math-surface'),
      accent: cssVar('--math-accent'),
      curves: [cssVar('--math-c1'), cssVar('--math-c2'), cssVar('--math-c3'), cssVar('--math-c4')],
      band: cssVar('--math-band')
    };
  }

  /* ---------- 清单 ---------- */
  function currentTopics() {
    var q = state.query.trim().toLowerCase();
    return data.topics.filter(function (t) {
      if (t.stage !== state.stage) return false;
      if (!q) return true;
      var hay = [t.title.zh, t.title.en, t.formula.zh, t.formula.en, t.chapter.zh, t.chapter.en]
        .join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }

  function renderTopicList() {
    var list = $('topicList');
    list.replaceChildren();
    var topics = currentTopics();
    if (!topics.length) {
      var empty = document.createElement('p');
      empty.className = 'topic-empty';
      empty.textContent = copy().noTopic;
      list.appendChild(empty);
      return;
    }
    /* 按章节分组：同一章的知识点排在一起 */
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
      var box = document.createElement('div');
      box.className = 'topic-group';
      var heading = document.createElement('h3');
      heading.textContent = pick(group);
      box.appendChild(heading);
      group.items.forEach(function (t) {
        var button = document.createElement('button');
        button.type = 'button';
        button.className = 'topic-item';
        button.dataset.topic = t.id;
        button.setAttribute('aria-current', String(t.id === state.topicId));
        var name = document.createElement('strong');
        name.textContent = pick(t.title);
        var formula = document.createElement('small');
        formula.textContent = pick(t.formula);
        button.append(name, formula);
        button.addEventListener('click', function () { selectTopic(t.id); });
        box.appendChild(button);
      });
      list.appendChild(box);
    });
  }

  /* ---------- 选中知识点 ---------- */
  function selectTopic(id) {
    var topic = data.topics.filter(function (t) { return t.id === id; })[0];
    if (!topic) return;
    state.topicId = id;
    seen[id] = true;
    try { localStorage.setItem(SEEN_KEY, JSON.stringify(Object.keys(seen))); } catch (e) { /* 隐私模式可能存不了 */ }
    var values = {};
    var spec = Core.FAMILIES[topic.family];
    if (spec) {
      spec.params.forEach(function (p) {
        values[p.key] = (topic.values && topic.values[p.key] !== undefined) ? topic.values[p.key] : p.value;
      });
    }
    state.values = values;
    renderTopicList();
    renderLab(topic);
    updateStats();
    maybeReport();
  }

  /* ---------- 右侧实验台 ---------- */
  function renderLab(topic) {
    var lang = language();
    $('chapterMark').textContent = pick(topic.chapter);
    $('topicTitle').textContent = pick(topic.title);
    $('formulaStrip').textContent = pick(topic.formula);
    $('topicSummary').textContent = pick(topic.summary);
    renderControls(topic);
    renderFacts(topic);
    renderPoints(topic);
    draw(topic);
  }

  function renderControls(topic) {
    var deck = $('controlDeck');
    deck.replaceChildren();
    var spec = Core.FAMILIES[topic.family];
    if (!spec) return;
    var lang = language();
    /* 只画这个知识点用到的滑块：同一个函数族下，别的知识点可能只用其中一两个参数 */
    var shown = (topic.sliders && topic.sliders.length) ? topic.sliders : spec.params.map(function (p) { return p.key; });
    spec.params.forEach(function (p) {
      if (shown.indexOf(p.key) < 0) return;
      var card = document.createElement('div');
      card.className = 'slider-card';
      var label = document.createElement('label');
      label.setAttribute('for', 'slider-' + p.key);
      var text = document.createElement('span');
      text.textContent = pick(p.label);
      var out = document.createElement('output');
      out.htmlFor = 'slider-' + p.key;
      out.textContent = Core.fmt(state.values[p.key]);
      label.append(text, out);
      var input = document.createElement('input');
      input.type = 'range';
      input.id = 'slider-' + p.key;
      if (p.options) {
        /* 离散参数（比如底数、指数）：滑块按序号走，落在 option 上 */
        var index = p.options.indexOf(state.values[p.key]);
        input.min = '0';
        input.max = String(p.options.length - 1);
        input.step = '1';
        input.value = String(index < 0 ? 0 : index);
      } else {
        input.min = String(p.min);
        input.max = String(p.max);
        input.step = String(p.step);
        input.value = String(state.values[p.key]);
      }
      input.addEventListener('input', function () {
        var raw = parseFloat(input.value);
        state.values[p.key] = p.options ? p.options[raw] : raw;
        out.textContent = Core.fmt(state.values[p.key]);
        renderFacts(topic);
        draw(topic);
      });
      card.append(label, input);
      if (p.options) {
        var hint = document.createElement('p');
        hint.className = 'slider-hint';
        hint.textContent = lang === 'en' ? 'Discrete values: ' + p.options.join(', ') : '可取的值：' + p.options.join('、');
        card.appendChild(hint);
      }
      deck.appendChild(card);
    });
  }

  function renderFacts(topic) {
    var list = $('factList');
    list.replaceChildren();
    var scene = Core.scene(topic.family, state.values);
    if (!scene) return;
    var facts = (scene.facts || []).slice();
    (topic.extraFacts || []).forEach(function (extra) { facts.push(extra); });
    facts.forEach(function (fact) {
      var row = document.createElement('div');
      var dt = document.createElement('dt');
      dt.textContent = pick(fact.label);
      var dd = document.createElement('dd');
      dd.textContent = pick(fact.value);
      row.append(dt, dd);
      list.appendChild(row);
    });
  }

  function renderPoints(topic) {
    var list = $('pointList');
    list.replaceChildren();
    (topic.keyPoints || []).forEach(function (point) {
      var li = document.createElement('li');
      li.textContent = pick(point);
      list.appendChild(li);
    });
  }

  /* ---------- 画图 ---------- */
  function draw(topic) {
    var canvas = $('graphCanvas');
    var scene = Core.scene(topic.family, state.values);
    if (!scene) return;
    var view = scene.view || { xMin: -8, xMax: 8, yMin: -8, yMax: 8 };
    var width = canvas.clientWidth || 720;
    var height = Math.max(320, Math.min(560, Math.round(width * 0.62)));
    var ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    canvas.style.height = height + 'px';
    var ctx = canvas.getContext('2d');
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);

    var pad = { left: 44, right: 18, top: 18, bottom: 30 };
    var plotW = width - pad.left - pad.right;
    var plotH = height - pad.top - pad.bottom;
    var colors = palette();

    /* 几何图形要「一个单位一样长」，不然圆会被拉成椭圆：
       view.square 为真时，把范围按像素比例撑开，让 x、y 的单位长度相等。 */
    if (view.square) {
      var unitX = plotW / (view.xMax - view.xMin);
      var unitY = plotH / (view.yMax - view.yMin);
      if (unitX > unitY) {
        var spanY = plotH / unitX;
        var midY = (view.yMin + view.yMax) / 2;
        view = { xMin: view.xMin, xMax: view.xMax, yMin: midY - spanY / 2, yMax: midY + spanY / 2 };
      } else if (unitY > unitX) {
        var spanX = plotW / unitY;
        var midX = (view.xMin + view.xMax) / 2;
        view = { xMin: midX - spanX / 2, xMax: midX + spanX / 2, yMin: view.yMin, yMax: view.yMax };
      }
    }

    function sx(x) { return pad.left + (x - view.xMin) / (view.xMax - view.xMin) * plotW; }
    function sy(y) { return pad.top + (view.yMax - y) / (view.yMax - view.yMin) * plotH; }
    /* 一个单位在屏幕上的长度（几何图形按它画半径，保证圆是圆的） */
    function unit() { return Math.min(plotW / (view.xMax - view.xMin), plotH / (view.yMax - view.yMin)); }

    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = colors.surface;
    ctx.fillRect(0, 0, width, height);

    /* 网格 */
    ctx.strokeStyle = colors.line;
    ctx.lineWidth = 1;
    ctx.globalAlpha = 0.55;
    ctx.beginPath();
    for (var gx = Math.ceil(view.xMin); gx <= view.xMax; gx++) {
      if (gx === 0) continue;
      ctx.moveTo(Math.round(sx(gx)) + 0.5, pad.top);
      ctx.lineTo(Math.round(sx(gx)) + 0.5, pad.top + plotH);
    }
    for (var gy = Math.ceil(view.yMin); gy <= view.yMax; gy++) {
      if (gy === 0) continue;
      ctx.moveTo(pad.left, Math.round(sy(gy)) + 0.5);
      ctx.lineTo(pad.left + plotW, Math.round(sy(gy)) + 0.5);
    }
    ctx.stroke();
    ctx.globalAlpha = 1;

    /* 坐标轴 */
    ctx.strokeStyle = colors.muted;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(pad.left, Math.round(sy(0)) + 0.5);
    ctx.lineTo(pad.left + plotW, Math.round(sy(0)) + 0.5);
    ctx.moveTo(Math.round(sx(0)) + 0.5, pad.top);
    ctx.lineTo(Math.round(sx(0)) + 0.5, pad.top + plotH);
    ctx.stroke();

    /* 刻度数字 */
    ctx.fillStyle = colors.muted;
    ctx.font = '11px -apple-system, "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (var tx = Math.ceil(view.xMin); tx <= view.xMax; tx++) {
      if (tx === 0) continue;
      ctx.fillText(String(tx), sx(tx), pad.top + plotH + 7);
    }
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (var ty = Math.ceil(view.yMin); ty <= view.yMax; ty++) {
      if (ty === 0) continue;
      ctx.fillText(String(ty), pad.left - 7, sy(ty));
    }
    ctx.fillText('0', pad.left - 7, sy(0));

    /* 辅助线（对称轴、渐近线、中线） */
    (scene.guides || []).forEach(function (guide) {
      ctx.save();
      ctx.strokeStyle = colors.muted;
      ctx.globalAlpha = 0.65;
      ctx.lineWidth = 1.2;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      if (guide.kind === 'vline') {
        ctx.moveTo(Math.round(sx(guide.at)) + 0.5, pad.top);
        ctx.lineTo(Math.round(sx(guide.at)) + 0.5, pad.top + plotH);
      } else {
        ctx.moveTo(pad.left, Math.round(sy(guide.at)) + 0.5);
        ctx.lineTo(pad.left + plotW, Math.round(sy(guide.at)) + 0.5);
      }
      ctx.stroke();
      ctx.restore();
    });

    /* 浅色区间（抛物线在 x 轴上下的部分） */
    (scene.bands || []).forEach(function (band) {
      var x0 = Math.max(view.xMin, band.from);
      var x1 = Math.min(view.xMax, band.to);
      if (x1 <= x0) return;
      var top = band.side === 'above' ? pad.top : sy(0);
      var bottom = band.side === 'above' ? sy(0) : pad.top + plotH;
      ctx.save();
      ctx.fillStyle = colors.band;
      ctx.globalAlpha = 0.07;
      ctx.fillRect(sx(x0), top, sx(x1) - sx(x0), bottom - top);
      ctx.restore();
    });

    /* 几何图形：线段、多边形、圆、弧（函数图象之外的形状） */
    var shapeColors = { c1: 0, c2: 1, c3: 2, c4: 3 };
    (scene.shapes || []).forEach(function (shape) {
      var stroke = colors.curves[shapeColors[shape.color] || 0];
      ctx.save();
      ctx.strokeStyle = stroke;
      ctx.fillStyle = stroke;
      ctx.lineWidth = shape.width || 2.2;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      if (shape.dashed) ctx.setLineDash([6, 4]);
      ctx.beginPath();
      if (shape.type === 'circle' || shape.type === 'arc') {
        var u = unit();
        ctx.arc(sx(shape.center[0]), sy(shape.center[1]), shape.radius * u,
                shape.a0 === undefined ? 0 : shape.a0,
                shape.a1 === undefined ? Math.PI * 2 : shape.a1,
                shape.counterclockwise ? true : false);
        if (shape.type === 'arc') { ctx.stroke(); ctx.restore(); return; }
        if (shape.fill) { ctx.globalAlpha = 0.08; ctx.fill(); ctx.globalAlpha = 1; }
        ctx.stroke();
      } else {
        var pts = shape.points || [];
        pts.forEach(function (point, index) {
          var px = sx(point[0]);
          var py = sy(point[1]);
          if (index === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        });
        if (shape.closed) ctx.closePath();
        if (shape.fill) { ctx.globalAlpha = 0.10; ctx.fill(); ctx.globalAlpha = 1; }
        ctx.stroke();
      }
      ctx.restore();
    });

    /* 曲线 */
    (scene.curves || []).forEach(function (curve) {
      var stroke = colors.curves[{ c1: 0, c2: 1, c3: 2 }[curve.color] || 0];
      ctx.save();
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 2.6;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      if (curve.dashed) ctx.setLineDash([7, 5]);
      ctx.beginPath();
      var pen = false;
      (curve.points || []).forEach(function (point) {
        if (!point) { pen = false; return; }   /* null = 断点，抬笔再画 */
        var px = sx(point[0]);
        var py = sy(point[1]);
        if (!pen) { ctx.moveTo(px, py); pen = true; } else { ctx.lineTo(px, py); }
      });
      ctx.stroke();
      ctx.restore();
    });

    /* 关键点 */
    (scene.markers || []).forEach(function (marker) {
      var px = sx(marker.x);
      var py = sy(marker.y);
      ctx.save();
      ctx.fillStyle = marker.color ? colors.curves[shapeColors[marker.color] || 0] : colors.accent;
      ctx.strokeStyle = colors.surface;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(px, py, marker.r || 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    });

    /* 点的名字（A、B、O、P…）：画在点旁边，字清楚最重要 */
    (scene.labels || []).forEach(function (label) {
      var px = sx(label.x);
      var py = sy(label.y);
      ctx.save();
      ctx.font = (label.bold ? '600 ' : '') + '13px -apple-system, "PingFang SC", sans-serif';
      ctx.textAlign = label.align || 'left';
      ctx.textBaseline = label.baseline || 'bottom';
      var dx = label.dx === undefined ? 6 : label.dx;
      var dy = label.dy === undefined ? 4 : label.dy;
      var text = pick(label.label);
      var tw = ctx.measureText(text).width;
      var tx = px + dx;
      if (ctx.textAlign === 'center') tx = px + dx - tw / 2;
      if (ctx.textAlign === 'right') tx = px + dx - tw;
      /* 垫一层底色，线条穿过时字也认得出 */
      ctx.fillStyle = colors.surface;
      ctx.globalAlpha = 0.85;
      ctx.fillRect(tx - 2, py + dy - 12, tw + 4, 14);
      ctx.globalAlpha = 1;
      ctx.fillStyle = label.color ? colors.curves[shapeColors[label.color] || 0] : colors.ink;
      ctx.fillText(text, tx, py + dy);
      ctx.restore();
    });

    /* 图例：哪条线是什么（同一函数的两支只写一次） */
    var seenLabels = {};
    var legend = (scene.curves || []).filter(function (c) {
      if (!c.label) return false;
      var key = pick(c.label) + '|' + c.color;
      if (seenLabels[key]) return false;
      seenLabels[key] = true;
      return true;
    }).slice(0, 3);
    if (legend.length) {
      ctx.font = '11px -apple-system, "PingFang SC", sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      var lx = pad.left + 6;
      legend.forEach(function (curve) {
        var stroke = colors.curves[{ c1: 0, c2: 1, c3: 2 }[curve.color] || 0];
        ctx.save();
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 2.4;
        if (curve.dashed) ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.moveTo(lx, pad.top + 10);
        ctx.lineTo(lx + 20, pad.top + 10);
        ctx.stroke();
        ctx.restore();
        ctx.fillStyle = colors.ink;
        ctx.fillText(pick(curve.label), lx + 26, pad.top + 15);
        lx += 30 + ctx.measureText(pick(curve.label)).width;
      });
    }

    $('graphCaption').textContent = copy().legend;
    canvas.setAttribute('aria-label', copy().graphLabel + '：' + pick(topic.title));
  }

  /* ---------- 杂项 ---------- */
  function updateStats() {
    $('topicCount').textContent = data.topics.length;
    $('seenCount').textContent = Object.keys(seen).length;
  }

  /* 把浏览小结报给总后台（发送由 /shared/module-progress.js 负责）。
   * 没登录就不报：这个模块不要求登录，报不上去也不该影响学习。 */
  function practiceSummary() {
    return { topics: data.topics.length, explored: Object.keys(seen).length, stage: state.stage };
  }

  function maybeReport() {
    if (!window.WPModule) return;
    window.WPModule.setSummary(practiceSummary);
    window.WPModule.reportNow();
  }

  function setStage(stage) {
    state.stage = stage;
    state.query = '';
    $('topicSearch').value = '';
    document.querySelectorAll('[data-stage]').forEach(function (button) {
      button.setAttribute('aria-pressed', String(button.dataset.stage === stage));
    });
    renderTopicList();
    var first = currentTopics()[0];
    if (first) selectTopic(first.id);
  }

  function applyDynamicLanguage() {
    $('topicSearch').placeholder = copy().searchPlaceholder;
    $('topicSearch').setAttribute('aria-label', copy().searchPlaceholder);
    renderTopicList();
    var topic = data.topics.filter(function (t) { return t.id === state.topicId; })[0];
    if (topic) renderLab(topic);
  }

  /* 共享页眉切换语言后会派发 portal-lang-change：跟着它重画一遍（AGENTS.md §3.1） */
  window.addEventListener('portal-lang-change', function () {
    if (!data) return;
    applyDynamicLanguage();
  });

  /* 换配色后画布要重画，否则曲线还留着上一套配色（AGENTS.md §3.2：配色跟着走） */
  window.addEventListener('portal-theme-change', function () {
    var topic = data && data.topics.filter(function (t) { return t.id === state.topicId; })[0];
    if (topic) draw(topic);
  });

  function readSeen() {
    try {
      var raw = JSON.parse(localStorage.getItem(SEEN_KEY) || '[]');
      (raw || []).forEach(function (id) { seen[id] = true; });
    } catch (e) { /* 存不下就算了 */ }
  }

  /* 画布要跟着窗口大小重画 */
  var resizeTimer = null;
  window.addEventListener('resize', function () {
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () {
      var topic = data && data.topics.filter(function (t) { return t.id === state.topicId; })[0];
      if (topic) draw(topic);
    }, 120);
  });

  fetch('data/functions.json').then(function (response) {
    if (!response.ok) throw new Error('Math data failed to load');
    return response.json();
  }).then(function (json) {
    data = json;
    readSeen();
    $('topicSearch').addEventListener('input', function (event) {
      state.query = event.target.value;
      renderTopicList();
    });
    document.querySelectorAll('[data-stage]').forEach(function (button) {
      button.addEventListener('click', function () { setStage(button.dataset.stage); });
    });
    applyDynamicLanguage();
    setStage('junior');
    updateStats();
  }).catch(function () {
    $('topicTitle').textContent = copy().loadFailed;
    $('topicSummary').textContent = '';
  });
})();
