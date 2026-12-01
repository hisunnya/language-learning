/* ============================================================
   page-bank.js —— 题库工作台
   ------------------------------------------------------------
   四个标签页（网址 #banks #trial #new #offline 可以收藏和直接打开）：
     当前题库 —— 看、分类、标签、批量开放、删除；按题型筛选；
     游戏试玩 —— 先选题型再选题库，试玩一下（不影响学生成绩）；
     新建题库 —— 四步：Step 1 选玩法 → Step 2 题目从哪来 → Step 3 定义题库 → Step 4 开放给谁（可以稍后再设）；
     离线测试 —— 把已有题库导出成单个 HTML 文件，只导出，不新建题库。
   「词表文件」是上传后保存的原始词表；「题库」是按单元和关卡切好、可以玩的内容。
   玩法（game_type）：match 中英配对（题目来自词表）/ spell 单词大比拼 / order 翻译排排坐 /
   verb 动词猎手（题目来自老师写的 Word 文件）。每个题库只属于一种玩法。
   ============================================================ */
(function () {
  'use strict';

  var TABS = ['banks', 'trial', 'new', 'offline'];
  var SUFFIX = { banks: 'Banks', trial: 'Trial', 'new': 'New', offline: 'Offline' };
  var TYPES = ['match', 'spell', 'order', 'verb'];       /* 四种玩法，顺序和首页一致 */
  var ITEM_TYPES = ['spell', 'order', 'verb'];             /* 题目来自 Word 文件的三种 */
  var DEFAULT_LEVEL1 = '我的词表';      /* 上传的词表没写学段 / 年级 / 册别时存进去的默认名（是数据，不翻译） */
  var DEFAULT_LEVEL3 = '全部';
  var DEFAULT_LEVEL4 = '全部单元';

  var sel = null;
  var materials = [];
  var banks = [];
  var files = [];
  var allTags = [];
  var loaded = { materials: false, banks: false, files: false };   /* 取回来之前别把「加载中」换成「没有」 */
  var uploaded = null;           /* 刚上传的词表（Step 1 里「上传新词表」的结果） */
  var highlight = {};            /* 刚生成的题库编号：在「当前题库」里高亮 */
  var notice = null;             /* 「当前题库」顶部的提示：{ ids, category } */
  var current = 'banks';
  var gameType = 'match';          /* 新建题库时选的玩法 */
  var typeFilter = '';             /* 当前题库列表的题型筛选：'' = 全部 */
  var trialType = 'match';         /* 游戏试玩里选的玩法 */
  var itemsFile = null;            /* 老师上传的 Word 题目文件 */
  var itemsChecked = null;         /* 检查结果：{count, problems, title} */
  var materialPreview = null;
  var previewRequest = 0;
  var previewError = '';
  var previewLoading = false;

  function esc(s) { return API.esc(s); }
  function t(key, params) { return WPI18N.t(key, params); }
  function $(id) { return document.getElementById(id); }
  function tagsEnabled() { return !!(AuthUI.info() && AuthUI.info().enabled); }

  /* ---------------- 玩法 ---------------- */

  function typeOf(bank) { return TYPES.indexOf(bank.game_type) >= 0 ? bank.game_type : 'match'; }
  function typeName(type) { return t('type_' + type); }

  /* 题型筛选条：全部 + 四种玩法，后面跟各有多少个题库 */
  function renderTypeFilter() {
    var box = $('typeFilter');
    if (!box) return;
    var counts = {};
    TYPES.forEach(function (type) { counts[type] = 0; });
    banks.forEach(function (b) { counts[typeOf(b)] += 1; });
    var html = '<button type="button" class="chip' + (typeFilter === '' ? ' on' : '') + '" data-type="" aria-pressed="' +
      (typeFilter === '') + '">' + esc(t('bank_typeAll')) + '</button>';
    TYPES.forEach(function (type) {
      var on = typeFilter === type;
      html += '<button type="button" class="chip' + (on ? ' on' : '') + '" data-type="' + type + '" aria-pressed="' + on + '">' +
        esc(typeName(type)) + ' <span class="pill gray">' + counts[type] + '</span></button>';
    });
    box.innerHTML = html;
  }

  /* ---------------- 标签页 ---------------- */

  function tabFromHash() {
    var name = (location.hash || '').replace('#', '').split(new RegExp('[?&]'))[0];
    return TABS.indexOf(name) >= 0 ? name : 'banks';
  }

  function showTab(name, setHash) {
    if (TABS.indexOf(name) < 0) name = 'banks';
    if (name !== 'banks' && current === 'banks') { notice = null; highlight = {}; }     /* 离开「当前题库」就不再显示刚生成的提示和高亮 */
    current = name;
    TABS.forEach(function (n) {
      var on = n === name;
      var tab = $('tab' + SUFFIX[n]), panel = $('panel' + SUFFIX[n]);
      tab.classList.toggle('active', on);
      tab.setAttribute('aria-selected', String(on));
      tab.tabIndex = on ? 0 : -1;
      panel.hidden = !on;
    });
    if (setHash !== false && location.hash !== '#' + name) {
      try { history.replaceState(null, '', '#' + name); } catch (e) { location.hash = '#' + name; }
    }
    if (name === 'banks' && loaded.banks) renderBanks();
    if (name === 'trial' && loaded.banks) renderTrial();
    if (name === 'offline') { fillOfflineSelect(); loadFiles(); }
    if (name === 'new') updateInfo();
  }

  /* ---------------- 当前题库 ---------------- */

  function matchesFilter(b) {
    if (typeFilter && typeOf(b) !== typeFilter) return false;
    var q = $('bankFilter').value.trim().toLowerCase();
    if ($('onlyClosed').checked && tagsEnabled() && (b.tags || []).length) return false;
    if (!q) return true;
    var hay = [b.title, b.category || '', (b.tags || []).join(' ')].join(' ').toLowerCase();
    return hay.indexOf(q) >= 0;
  }

  function counts(b) {
    return t('bank_bankCounts', { words: b.word_count, units: b.unit_count,
                                  per: b.pairs_per_level ? t('bank_perLevel', { n: b.pairs_per_level }) : '',
                                  time: API.fmtTime(b.created_at) });
  }

  function bankItem(b) {
    var src = b.source === 'material' ? '<span class="pill gray">' + esc(t('home_srcMaterial')) + '</span>'
                : b.source === 'import' ? '<span class="pill gray">' + esc(t('bank_srcItems')) + '</span>'
                                      : '<span class="pill">' + esc(t('home_srcSeed')) + '</span>';
    var tagPart = '';
    if (tagsEnabled()) {
      tagPart = ' ' + (BankPanels.tagPills(b) || '<span class="pill warn">' + esc(t('home_noTags')) + '</span>');
    }
    /* 老师看到的题库有三种来历：自己建的、别人共享给他的、所有老师共用的内置题库（超管什么都管，不标） */
    var rel = b.relation || 'owner';
    if (rel === 'shared') src += ' <span class="pill good">' + esc(t('bank_relShared')) + '</span>';
    var canEdit = rel === 'owner', canDelete = rel !== 'system';
    var type = typeOf(b);
    src += ' <span class="pill type">' + esc(typeName(type)) + '</span>';
    var sectionKeys = { a: 'bank_section_a', b: 'bank_section_b', unclassified: 'bank_section_unclassified' };
    var entryKeys = { new_word: 'bank_entry_new_word', phrase: 'bank_entry_phrase', proper_name: 'bank_entry_proper_name', unclassified: 'bank_entry_unclassified' };
    if (b.text_section) src += ' <span class="pill gray">' + esc(t(sectionKeys[b.text_section])) + '</span>';
    if (b.entry_type) src += ' <span class="pill gray">' + esc(t(entryKeys[b.entry_type])) + '</span>';
    var ops = '';
    if (tagsEnabled()) {
      ops += (canEdit ? '<button class="btn sm ghost" data-cat="' + b.id + '">' + esc(t('home_catBtn')) + '</button>' : '') +
             '<button class="btn sm ghost" data-tags="' + b.id + '">' + esc(t('home_tagsBtn')) + '</button>';
    }
    ops += '<button class="btn sm ghost" data-offline="' + b.id + '">' + esc(t('bank_toOffline')) + '</button>';
    if (canDelete) {
      ops += '<button class="btn sm danger" data-del="' + b.id + '" data-rel="' + rel + '">' +
             esc(t(rel === 'shared' ? 'bank_removeShared' : 'bank_delete')) + '</button>';
    }
    return '<div class="item' + (highlight[b.id] ? ' flash' : '') + '" data-bank-row="' + b.id + '">' +
      '  <div class="main"><b>' + esc(b.title) + '</b> ' + src + tagPart +
      '    <small>' + esc(type === 'match' ? counts(b) : t('home_itemCounts', { n: b.word_count, time: API.fmtTime(b.created_at) })) + '</small></div>' +
      '  <div class="ops">' + ops + '</div></div>';
  }

  function renderNotice() {
    var box = $('bankNotice');
    if (!notice) { box.className = 'msg info'; box.innerHTML = ''; return; }
    var made = notice.ids.length > 1 ? t('bank_madeMany', { n: notice.ids.length }) : t('bank_madeBank', { title: notice.title });
    var html = '<span>' + esc(made) + '</span>';
    if (tagsEnabled() && notice.noTags) {
      html += ' <span>' + esc(t('bank_noTagsNotice')) + '</span> ';
      if (notice.ids.length > 1 && notice.category) {
        html += '<button class="btn sm gold" type="button" data-notice-release="' + esc(notice.category) + '">' + esc(t('rel_button')) + '</button>';
      } else {
        html += '<button class="btn sm gold" type="button" data-notice-tags="' + notice.ids[0] + '">' + esc(t('home_tagsBtn')) + '</button>';
      }
    }
    box.className = 'msg on ok';
    box.innerHTML = html;
  }

  function renderBanks() {
    var box = $('bankList');
    var pill = $('bankCount');
    pill.hidden = !banks.length;
    pill.textContent = banks.length;
    renderNotice();
    renderTypeFilter();
    if (!banks.length) {
      box.innerHTML = '<div class="empty">' + esc(t('bank_bankEmpty')) +
        '<br><button class="btn gold" type="button" data-go-new style="margin-top:10px">' + esc(t('bank_emptyCta')) + '</button></div>';
      return;
    }
    var shown = banks.filter(matchesFilter);
    if (!shown.length) { box.innerHTML = '<div class="empty">' + esc(t('bank_noMatch')) + '</div>'; return; }
    box.innerHTML = BankPanels.groupByCategory(shown).map(function (g) {
      var canRelease = tagsEnabled() && g.name && g.banks.length > 1;
      var head = '<div class="sub" style="margin:14px 0 4px;display:flex;align-items:center;gap:10px"><b>' +
        esc(g.name || t('home_catNone')) + '</b>' +
        (canRelease ? '<button class="btn sm ghost" data-release="' + esc(g.name) + '">' + esc(t('rel_button')) + '</button>' : '') + '</div>';
      return head + g.banks.map(bankItem).join('');
    }).join('');
  }

  function bindBankList() {
    var box = $('bankList');
    box.addEventListener('click', function (ev) {
      var el = ev.target.closest('button');
      if (!el) return;
      if (el.hasAttribute('data-go-new')) { showTab('new'); return; }
      if (el.dataset.cat) { BankPanels.editField('category', parseInt(el.dataset.cat, 10)); return; }
      if (el.dataset.tags) { BankPanels.editField('tags', parseInt(el.dataset.tags, 10)); return; }
      if (el.dataset.release) { BankPanels.editRelease(el.dataset.release); return; }
      if (el.dataset.offline) { goOffline(parseInt(el.dataset.offline, 10)); return; }
      if (el.dataset.del) {
        if (!confirm(t(el.dataset.rel === 'shared' ? 'bank_confirmRemoveShared' : 'bank_confirmDelBank'))) return;
        API.del('/api/banks/' + el.dataset.del).then(function (res) {
          API.toast(t(res.done === 'unshared' ? 'bank_removedShared' : 'bank_deletedSoft'));
          return loadBanks();
        }).catch(function (e) { API.toast(e.message); });
      }
    });
    $('bankNotice').addEventListener('click', function (ev) {
      var el = ev.target.closest('button');
      if (!el) return;
      if (el.dataset.noticeTags) BankPanels.editField('tags', parseInt(el.dataset.noticeTags, 10));
      if (el.dataset.noticeRelease) BankPanels.editRelease(el.dataset.noticeRelease);
    });
    $('bankFilter').addEventListener('input', renderBanks);
    $('onlyClosed').addEventListener('change', renderBanks);
    $('typeFilter').addEventListener('click', function (ev) {
      var el = ev.target.closest('[data-type]');
      if (!el) return;
      typeFilter = el.getAttribute('data-type');
      renderBanks();
    });
  }

  /* ---------------- 游戏试玩 ---------------- */

  /* 四种玩法各一张卡片，下面列出这种玩法的题库：点「开始试玩」进游戏，点「读音练习」听发音。
     只有中英配对有读音练习（别的玩法的题库没有词表）。 */
  function renderTrial() {
    var cards = $('trialTypes');
    var list = $('trialList');
    var typeCounts = {};
    TYPES.forEach(function (type) { typeCounts[type] = 0; });
    banks.forEach(function (b) { typeCounts[typeOf(b)] += 1; });
    cards.innerHTML = TYPES.map(function (type) {
      var on = type === trialType;
      return '<button type="button" class="trial-card t-' + type + (on ? ' on' : '') + '" data-type="' + type +
        '" aria-pressed="' + on + '"><b>' + esc(typeName(type)) + '</b><small>' + esc(t('type_' + type + 'Desc')) + '</small>' +
        '<span class="tc-foot"><span class="pill gray">' + esc(t('type_count', { n: typeCounts[type] })) + '</span></span></button>';
    }).join('');

    var shown = banks.filter(function (b) { return typeOf(b) === trialType; });
    if (!shown.length) { list.innerHTML = '<div class="empty">' + esc(t('bank_trialEmpty')) + '</div>'; return; }
    list.innerHTML = shown.map(function (b) {
      var type = typeOf(b);
      var ops = type === 'match'
        ? '<a class="btn sm ghost" href="' + esc(API.path('/practice.html?bank=' + b.id)) + '">' + esc(t('bank_practice')) + '</a>' +
          '<a class="btn sm" href="' + esc(API.path('/play.html?bank=' + b.id)) + '">' + esc(t('bank_trialStart')) + '</a>'
        : '<a class="btn sm" href="' + esc(API.path('/' + type + '.html?bank=' + b.id)) + '">' + esc(t('bank_trialStart')) + '</a>';
      return '<div class="item"><div class="main"><span class="pill type">' + esc(typeName(type)) + '</span> ' +
        '<b>' + esc(b.title) + '</b>' +
        '<small>' + esc(type === 'match' ? counts(b) : t('home_itemCounts', { n: b.word_count, time: API.fmtTime(b.created_at) })) + '</small></div>' +
        '<div class="ops">' + ops + '</div></div>';
    }).join('');
  }

  function bindTrial() {
    $('trialTypes').addEventListener('click', function (ev) {
      var el = ev.target.closest('[data-type]');
      if (!el) return;
      trialType = el.getAttribute('data-type');
      renderTrial();
    });
  }

  /* ---------------- 离线测试 ---------------- */

  function fillOfflineSelect() {
    var box = $('offBank');
    var keep = box.value;
    box.innerHTML = banks.map(function (b) { return '<option value="' + b.id + '">' + esc(b.title) + '</option>'; }).join('');
    if (keep) box.value = keep;
    $('btnOfflineMake').disabled = !banks.length;
  }

  function goOffline(id) {
    fillOfflineSelect();
    $('offBank').value = String(id);
    showTab('offline');
  }

  function renderFiles() {
    var box = $('fileList');
    if (!files.length) {
      box.innerHTML = '<div class="empty">' + esc(t('bank_filesEmpty')) + '</div>';
      return;
    }
    box.innerHTML = files.map(function (f) {
      return '<div class="item">' +
        '  <div class="main"><b>' + esc(f.name) + '</b>' +
        '    <small>' + esc(t('bank_fileMeta', { size: f.size, time: f.created_at })) + '</small></div>' +
        '  <div class="ops">' +
        '    <button class="btn sm" data-download="' + esc(f.url) + '" data-name="' + esc(f.name) + '">' + esc(t('bank_download')) + '</button>' +
        '    <a class="btn sm ghost" href="' + esc(API.path(f.url + '?inline=1')) + '" target="_blank" rel="noopener">' + esc(t('bank_open')) + '</a>' +
        '  </div></div>';
    }).join('');
    box.querySelectorAll('[data-download]').forEach(function (b) {
      b.onclick = function () {
        API.download(b.dataset.download, b.dataset.name).catch(function () { API.toast(t('bank_dlBlocked'), 6000); });
      };
    });
  }

  function offlineKind() {
    var r = document.querySelector('input[name="offKind"]:checked');
    return r && r.value === 'practice' ? 'practice' : 'game';
  }

  function makeOffline(bankId, button) {
    if (button) { button.disabled = true; button.textContent = t('bank_synthesizing'); }
    API.toast(t('bank_synthToast'), 600000);
    return API.post('/api/banks/' + bankId + '/offline', { kind: offlineKind() }).then(function (res) {
      API.toast(t('bank_generated', { name: res.filename }));
      API.download(res.url, res.filename).catch(function () { API.toast(t('bank_dlBlocked2'), 6000); });
      loadFiles();
      return res;
    }).catch(function (e) {
      API.toast(e.message, 12000);
    }).finally(function () {
      if (button) { button.disabled = false; button.textContent = t('bank_offlineMake'); }
    });
  }

  /* ---------------- 新建题库：Step 1 词表从哪来 ---------------- */

  function source() {
    var r = document.querySelector('input[name="source"]:checked');
    return r ? r.value : 'seed';
  }

  function materialById(id) {
    return materials.filter(function (m) { return m.id === id; })[0] || null;
  }

  /* 当前选中的词表（上传的或以前传过的）；内置词库返回 null */
  function chosenMaterial() {
    if (source() === 'upload') return uploaded;
    if (source() === 'material') return materialById(parseInt($('matSel').value, 10));
    return null;
  }

  function onSourceChange() {
    var s = source();
    var items = ITEM_TYPES.indexOf(gameType) >= 0;      /* 新题型：题目来自 Word 文件 */
    $('srcUpload').hidden = items || s !== 'upload';
    $('srcMaterial').hidden = items || s !== 'material';
    $('srcItems').hidden = !items;
    $('seedFields').hidden = items || s !== 'seed';
    $('materialFields').hidden = items || s === 'seed';
    $('itemFields').hidden = !items;
    /* 每关词数和按单元拆分只对词表题库有意义：新题型的每关题数由玩法定死，一个文件就是一个题库 */
    $('matchExtra').hidden = items;
    var m = chosenMaterial();
    if (m && !$('bankTitle').value) $('bankTitle').value = m.name;
    loadMaterialPreview();
    updateInfo();
  }

  /* 玩法变了：换掉来源区，换掉定义区，之前的 Word 文件也不再作数 */
  function onGameTypeChange() {
    var r = document.querySelector('input[name="gameType"]:checked');
    gameType = r && TYPES.indexOf(r.value) >= 0 ? r.value : 'match';
    itemsFile = null;
    itemsChecked = null;
    var msg = $('itemsMsg');
    msg.className = 'msg';
    msg.textContent = '';
    onSourceChange();
  }

  /* 上传 Word 题目文件：先让服务器检查一遍（dry_run），有问题就列出来，不写库 */
  function uploadItems(file) {
    if (!file) return Promise.resolve(null);
    var fd = new FormData();
    fd.append('file', file, file.name);
    fd.append('game_type', gameType);
    fd.append('dry_run', '1');
    var msg = $('itemsMsg');
    msg.className = 'msg on info';
    msg.textContent = t('bank_itemsChecking');
    return API.upload('/api/item-banks', fd).then(function (res) {
      itemsFile = file;
      itemsChecked = { count: res.items || 0, problems: res.problems || [], title: res.title || '' };
      if (itemsChecked.problems.length) {
        msg.className = 'msg on err';
        msg.textContent = t('bank_itemsProblems') + '\n' + itemsChecked.problems.join('\n');
      } else {
        msg.className = 'msg on ok';
        msg.textContent = t('bank_itemsOk', { n: itemsChecked.count });
        if (!$('itemTitle').value && itemsChecked.title) $('itemTitle').value = itemsChecked.title;
      }
      updateInfo();
      return itemsChecked;
    }).catch(function (e) {
      itemsFile = null;
      itemsChecked = null;
      msg.className = 'msg on err';
      msg.textContent = e.message;
      updateInfo();
      return null;
    });
  }

  function loadMaterialPreview() {
    var m = chosenMaterial(), request = ++previewRequest;
    materialPreview = null;
    previewError = '';
    previewLoading = !!m;
    $('wordPreview').textContent = m ? t('bank_filterLoading') : '';
    if (!m) { updateInfo(); return Promise.resolve(); }
    return API.get('/api/materials/' + m.id + '?text_section=' + encodeURIComponent($('textSection').value) +
      '&entry_type=' + encodeURIComponent($('entryType').value)).then(function (res) {
      if (request !== previewRequest) return;
      materialPreview = res;
    }).catch(function (e) {
      if (request !== previewRequest) return;
      previewError = e.message;
      API.toast(e.message);
    }).finally(function () {
      if (request !== previewRequest) return;
      previewLoading = false;
      updateInfo();
    });
  }

  function renderMaterials() {
    var box = $('matList');
    if (!materials.length) { box.innerHTML = '<div class="empty">' + esc(t('bank_matEmpty')) + '</div>'; return; }
    box.innerHTML = materials.map(function (m) {
      return '<div class="item">' +
        '  <div class="main"><b>' + esc(m.name) + '</b>' +
        '    <small>' + esc(t('bank_matCounts', { file: m.filename, words: m.word_count, units: m.unit_count,
                                              time: API.fmtTime(m.created_at) })) + '</small></div>' +
        '  <div class="ops"><button class="btn sm danger" data-del="' + m.id + '">' + esc(t('bank_delete')) + '</button></div></div>';
    }).join('');
    box.querySelectorAll('[data-del]').forEach(function (b) {
      b.onclick = function () {
        if (!confirm(t('bank_confirmDelMat'))) return;
        API.del('/api/materials/' + b.dataset.del).then(loadMaterials).catch(function (e) { API.toast(e.message); });
      };
    });
  }

  function fillMaterialSelect() {
    var box = $('matSel');
    var keep = box.value;
    box.innerHTML = materials.map(function (m) {
      return '<option value="' + m.id + '">' + esc(t('bank_matOption', { name: m.name, words: m.word_count })) + '</option>';
    }).join('');
    if (keep) box.value = keep;
  }

  function upload(file, quick) {
    if (!file) return Promise.resolve(null);
    var fd = new FormData();
    fd.append('file', file, file.name);
    var msg = $('upMsg');
    msg.className = 'msg on info';
    msg.textContent = t('bank_uploading', { name: file.name });
    return API.upload('/api/materials', fd).then(function (res) {
      var s = res.summary || {};
      var fmtName = { docx: 'Word', pdf: 'PDF', csv: 'CSV', tsv: 'TSV', txt: 'TXT', json: 'JSON', md: 'Markdown' };
      uploaded = { id: res.material.id, name: res.material.name, word_count: s.word_count, unit_count: s.unit_count };
      msg.className = 'msg on ok';
      msg.textContent = t('bank_uploaded', {
        name: res.material.name, words: s.word_count, units: s.unit_count,
        fmt: fmtName[res.material.fmt] ? ' (' + fmtName[res.material.fmt] + ')' : ''
      });
      if (s.units && s.units.length) {
        var preview = s.units.slice(0, 3).map(function (u) { return u.name + '(' + u.count + ')'; }).join(', ');
        msg.textContent += t('bank_uploadedMore', { preview: preview, more: s.units.length > 3 ? t('bank_etc') : '' });
      }
      $('bankTitle').value = res.material.name;
      loadMaterials();
      loadMaterialPreview();
      updateInfo();
      return uploaded;
    }).catch(function (e) {
      msg.className = 'msg on err';
      msg.textContent = t('bank_uploadFailed', { error: e.message });
      return null;
    });
  }

  /* ---------------- 新建题库：Step 2 / Step 3 和生成 ---------------- */

  function pairsPerLevel() {
    var input = $('pairsPerLevel');
    var value = input ? parseInt(input.value, 10) : 9;
    if (!value || value < 4 || value > 40) return 9;
    return value;
  }

  /* 现在这些设置能不能生成；不能就返回原因（给「生成题库」旁边的提示用） */
  function problem() {
    if (ITEM_TYPES.indexOf(gameType) >= 0) {
      if (!itemsFile) return t('bank_itemsNoFile');
      if (itemsChecked && itemsChecked.problems.length) return t('bank_itemsProblems');
      if (!$('itemTitle').value.trim()) return t('bank_needTitle');
      return '';
    }
    var s = source();
    if (s === 'seed') {
      return sel && sel.summary().units ? '' : t('bank_noContent');
    }
    if (!chosenMaterial()) return t(s === 'upload' ? 'bank_needUpload' : 'bank_needMaterial');
    if (previewLoading) return t('bank_filterLoading');
    if (previewError) return previewError;
    if (!materialPreview) return t('bank_filterUnavailable');
    if (!materialPreview.summary.word_count) return t('bank_filterEmpty');
    if (!$('bankTitle').value.trim()) return t('bank_needTitle');
    return '';
  }

  function updateInfo() {
    var box = $('selInfo');
    if (ITEM_TYPES.indexOf(gameType) >= 0) {
      box.textContent = '';
      $('wordPreview').textContent = '';
      var why = problem();
      $('btnMake').disabled = !!why;
      $('makeHint').textContent = why;
      return;
    }
    if (!sel) return;
    var per = pairsPerLevel(), split = $('splitNew').checked;
    var m = chosenMaterial();
    if (source() === 'seed') {
      var s = sel.summary();
      box.textContent = s.units ? t('bank_range', { path: s.path, units: s.units, words: s.words, per: per,
                                                    levels: Math.ceil(s.words / per) }) +
        (split ? t('bank_willMake', { n: s.units }) : '') : t('bank_noContent');
    } else if (m && materialPreview) {
      var stats = materialPreview.summary;
      box.textContent = t('bank_matRange', { name: m.name, units: stats.unit_count, words: stats.word_count, per: per,
                                             levels: Math.ceil(stats.word_count / per) }) +
        (split ? t('bank_willMake', { n: stats.unit_count }) : '');
    } else {
      box.textContent = '';
    }
    if (source() !== 'seed') {
      $('wordPreview').textContent = previewLoading ? t('bank_filterLoading') : previewError ||
        (materialPreview ? t('bank_filterPreview', {
          n: materialPreview.summary.word_count, total: materialPreview.total,
          words: materialPreview.preview.map(function (w) { return w.unit + ': ' + w.en; }).join(' · ')
        }) : '');
    }
    var why = problem();
    $('btnMake').disabled = !!why;
    $('makeHint').textContent = why;
  }

  /* 新题型（题目来自 Word 文件）的表单字段：单独一套，不和词表那套混 */
  function buildItemPayload() {
    return {
      game_type: gameType,
      title: $('itemTitle').value.trim(),
      level1: $('itemLv1').value.trim(), level2: $('itemLv2').value.trim(),
      level3: $('itemLv3').value.trim(), level4: $('itemUnit').value.trim(),
      category: $('newCategory').value.trim(),
      tags: tagsEnabled() ? $('newTags').value.trim() : ''
    };
  }

  function buildPayload() {
    var p, m = chosenMaterial();
    if (source() === 'seed') {
      p = sel.get();
      p.source = 'seed';
    } else {
      p = {
        source: 'material', material_id: m.id, title: $('bankTitle').value.trim() || m.name,
        level1: $('lv1').value.trim() || DEFAULT_LEVEL1, level2: $('lv2').value.trim() || m.name,
        level3: $('lv3').value.trim() || DEFAULT_LEVEL3, level4: DEFAULT_LEVEL4, unit_mode: 'all'
      };
      p.text_section = $('textSection').value;
      p.entry_type = $('entryType').value;
    }
    p.pairs_per_level = pairsPerLevel();
    if ($('splitNew').checked) p.split_units = true;
    var cat = $('newCategory').value.trim();
    if (cat) p.category = cat;
    var tags = $('newTags').value.trim();
    if (tags && tagsEnabled()) p.tags = tags;
    return p;
  }

  /* 生成成功之后：回到「当前题库」，高亮新题库，没设标签就提醒 */
  function afterMade(res, payload) {
    var made = res.banks && res.banks.length ? res.banks : [res.bank];
    highlight = {};
    made.forEach(function (b) { highlight[b.id] = true; });
    notice = { ids: made.map(function (b) { return b.id; }), title: made[0].title, category: made[0].category || '',
               noTags: !(payload.tags || '').trim() };
    $('newTags').value = '';
    return loadBanks().then(function () {
      showTab('banks');
      var row = document.querySelector('[data-bank-row="' + made[0].id + '"]');
      if (row && row.scrollIntoView) row.scrollIntoView({ block: 'center', behavior: 'smooth' });
    });
  }

  function make() {
    var why = problem();
    if (why) { $('makeHint').textContent = why; return; }
    var btn = $('btnMake'), msg = $('makeMsg');
    btn.disabled = true;
    msg.className = 'msg';
    if (ITEM_TYPES.indexOf(gameType) >= 0) return makeItems();
    var payload = buildPayload();
    API.post('/api/banks', payload).then(function (res) { return afterMade(res, payload); })
      .catch(function (e) {
        msg.className = 'msg on err';
        msg.textContent = e.message;
      }).finally(function () { updateInfo(); });
  }

  /* 新题型：把 Word 题目文件和元数据一起发给服务器，服务器检查后建库 */
  function makeItems() {
    var payload = buildItemPayload();
    var fd = new FormData();
    fd.append('file', itemsFile, itemsFile.name);
    fd.append('game_type', payload.game_type);
    fd.append('title', payload.title);
    fd.append('level1', payload.level1);
    fd.append('level2', payload.level2);
    fd.append('level3', payload.level3);
    fd.append('level4', payload.level4);
    if (payload.category) fd.append('category', payload.category);
    if (payload.tags) fd.append('tags', payload.tags);
    var msg = $('makeMsg');
    return API.upload('/api/item-banks', fd).then(function (res) { return afterMade(res, payload); })
      .catch(function (e) {
        msg.className = 'msg on err';
        msg.textContent = e.message;
      }).finally(function () { updateInfo(); });
  }

  /* 快速上传并生成：上传后按默认设置直接生成（识别出的单元、每关 9 词、先不开放） */
  function quick(file) {
    upload(file, true).then(function (m) {
      if (!m) return;
      var payload = {
        source: 'material', material_id: m.id, title: m.name, level1: DEFAULT_LEVEL1, level2: m.name,
        level3: DEFAULT_LEVEL3, level4: DEFAULT_LEVEL4, unit_mode: 'all', pairs_per_level: pairsPerLevel(),
        split_units: m.unit_count > 1
      };
      return API.post('/api/banks', payload).then(function (res) { return afterMade(res, payload); })
        .catch(function (e) {
          var msg = $('upMsg');
          msg.className = 'msg on err';
          msg.textContent = e.message;
        });
    });
  }

  /* ---------------- 数据加载 ---------------- */

  function loadMaterials() {
    return API.get('/api/materials').then(function (res) {
      materials = res.materials || [];
      loaded.materials = true;
      renderMaterials();
      fillMaterialSelect();
      if (source() === 'material') loadMaterialPreview();
      updateInfo();
    }).catch(function (e) { API.toast(e.message); });
  }

  function loadBanks() {
    return API.get('/api/banks').then(function (res) {
      banks = res.banks || [];
      loaded.banks = true;
      BankPanels.set(banks, loadBanks);
      renderBanks();
      if (current === 'trial') renderTrial();
      if (current === 'offline') fillOfflineSelect();
    }).catch(function (e) { API.toast(e.message); });
  }

  function loadFiles() {
    return API.get('/api/offline').then(function (res) {
      files = res.files || [];
      loaded.files = true;
      renderFiles();
    }).catch(function () { });
  }

  function loadTags() {
    if (!tagsEnabled()) { $('tagsField').hidden = true; return; }
    API.get('/api/admin/tags').then(function (res) {
      allTags = res.tags || [];
      $('tagChips').innerHTML = allTags.map(function (x) {
        return '<button class="chip" type="button" data-chip="' + esc(x.tag) + '">' + esc(x.tag) + '</button>';
      }).join('');
    }).catch(function () { });
  }

  /* 切换语言：列表和说明是脚本画的，要重画（静态文字由页眉换） */
  WPI18N.onChange(function () {
    if (loaded.materials) { renderMaterials(); fillMaterialSelect(); }
    if (loaded.banks) renderBanks();
    if (loaded.banks) renderTrial();
    if (loaded.files) renderFiles();
    updateInfo();
  });

  /* ---------------- 启动 ---------------- */

  document.addEventListener('DOMContentLoaded', function () {
    API.templateLinks();                       /* 模板下载链接 */
    TABS.forEach(function (n) {
      $('tab' + SUFFIX[n]).addEventListener('click', function () { showTab(n); });
    });
    $('bankTabs').addEventListener('keydown', function (ev) {
      if (ev.key !== 'ArrowRight' && ev.key !== 'ArrowLeft') return;
      var i = TABS.indexOf(current) + (ev.key === 'ArrowRight' ? 1 : -1);
      var next = TABS[(i + TABS.length) % TABS.length];
      showTab(next);
      $('tab' + SUFFIX[next]).focus();
    });
    window.addEventListener('hashchange', function () { var n = tabFromHash(); if (n !== current) showTab(n, false); });

    bindBankList();
    bindTrial();

    sel = new Selector('#levelBox', { onChange: updateInfo });
    sel.init().then(updateInfo).catch(function (e) { API.toast(e.message); });

    Array.prototype.forEach.call(document.querySelectorAll('input[name="source"]'), function (r) { r.onchange = onSourceChange; });
    Array.prototype.forEach.call(document.querySelectorAll('input[name="gameType"]'), function (r) { r.onchange = onGameTypeChange; });
    $('matSel').onchange = function () { var m = chosenMaterial(); if (m) $('bankTitle').value = m.name; loadMaterialPreview(); updateInfo(); };
    ['textSection', 'entryType'].forEach(function (id) {
      $(id).addEventListener('change', function () { loadMaterialPreview(); updateInfo(); });
    });
    ['pairsPerLevel', 'splitNew', 'bankTitle', 'itemTitle', 'itemUnit', 'itemLv1', 'itemLv2', 'itemLv3'].forEach(function (id) {
      $(id).addEventListener(id === 'splitNew' ? 'change' : 'input', updateInfo);
    });
    $('btnItemsPick').onclick = function () { $('itemsInput').click(); };
    $('itemsInput').onchange = function () {
      var f = this.files && this.files[0];
      this.value = '';
      uploadItems(f);
    };
    $('btnPick').onclick = function () { $('fileInput').dataset.mode = 'pick'; $('fileInput').click(); };
    $('btnQuick').onclick = function () { $('fileInput').dataset.mode = 'quick'; $('fileInput').click(); };
    $('fileInput').onchange = function () {
      var f = this.files && this.files[0];
      var mode = this.dataset.mode;
      this.value = '';
      if (mode === 'quick') quick(f); else upload(f);
    };
    $('tagChips').addEventListener('click', function (ev) {
      var chip = ev.target.closest('[data-chip]');
      if (!chip) return;
      var cur = $('newTags').value.split(new RegExp('[,，、;；\\n]+')).map(function (x) { return x.trim(); }).filter(Boolean);
      if (cur.indexOf(chip.getAttribute('data-chip')) < 0) cur.push(chip.getAttribute('data-chip'));
      $('newTags').value = cur.join(', ');
    });
    $('btnMake').onclick = make;
    $('btnOfflineMake').onclick = function () {
      var id = parseInt($('offBank').value, 10);
      if (id) makeOffline(id, this);
    };

    loadBanks();
    // 词表文件、离线页和标签只有管理员能用；学生的账号调这些接口会被拒绝，所以不去调
    AuthUI.ready.then(function () {
      if (AuthUI.isAdmin()) { loadMaterials(); loadFiles(); loadTags(); }
      renderBanks();
    });
    showTab(tabFromHash(), false);
    onSourceChange();
  });

  /* 给行为测试用（tests/js/bank_workbench.test.js）；页面本身不用 */
  window.WPBankWorkbench = { buildPayload: buildPayload, problem: problem, tabFromHash: tabFromHash,
                              source: source, currentGameType: function () { return gameType; },
                              onGameTypeChange: onGameTypeChange,
                              renderBanks: renderBanks, renderTrial: renderTrial };
})();
