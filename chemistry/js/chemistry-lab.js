/* 化学探秘「图形演示」：把共享的实验室引擎接到化学的运算层上。
 *
 * 界面（清单、滑块、结论、画布）在 /shared/lab.js 里，
 * 这里只说明三件事：数据在哪儿、场景怎么算、文案是什么。
 * 运算本身在 js/chemistry-lab-core.js（纯计算，可在 node 里测）。
 */
(function () {
  'use strict';

  var Core = window.ChemistryLabCore;

  var COPY = {
    zh: {
      stage: '学段',
      search: '搜索',
      searchPlaceholder: '按名称或公式搜索知识点',
      topics: '知识点',
      graph: '化学图示',
      facts: '观察结论',
      points: '这个知识点要记住',
      noTopic: '没有匹配的知识点，换个词试试。',
      legend: '实线是当前情形；虚线是辅助线；箭头表示电子或粒子的移动方向。',
      loadFailed: '知识点数据加载失败，请检查网络后刷新页面。',
      play: '播放',
      pause: '暂停'
    },
    en: {
      stage: 'STAGE',
      search: 'SEARCH',
      searchPlaceholder: 'Search topics by name or formula',
      topics: 'Topics',
      graph: 'Chemistry diagram',
      facts: 'What you observe',
      points: 'Key points',
      noTopic: 'No topic matches that. Try another word.',
      legend: 'Solid lines are the current situation; dashed lines are guides; arrows show how electrons or particles move.',
      loadFailed: 'Could not load the topic data. Check your connection and reload the page.',
      play: 'Play',
      pause: 'Pause'
    }
  };

  var STAGES = [
    { id: 'junior', zh: '初中', en: 'Middle school' },
    { id: 'high', zh: '高中', en: 'High school' },
    { id: 'university', zh: '大学', en: 'University' }
  ];

  var explorer = window.LabExplorer({
    dataUrl: 'data/chemistry-lab.json',
    storageKey: 'chem_lab_seen_v1',
    copy: COPY,
    stages: STAGES,
    params: function (topic) {
      return Core.params(topic.family);
    },
    scene: function (family, values, t) {
      return Core.scene(family, values, t);
    },
    onProgress: function () {
      maybeReport();
    }
  });

  /* 把浏览小结报给总后台（发送由 /shared/module-progress.js 负责）。
   * 没登录就不报：这个模块不要求登录，报不上去也不该影响练习。 */
  function practiceSummary() {
    return {
      lab: true,
      topics: explorer.data ? explorer.data.topics.length : 0,
      explored: Object.keys(explorer.seen).length,
      stage: explorer.state.stage
    };
  }

  function maybeReport() {
    if (!window.WPModule) return;
    window.WPModule.setSummary(practiceSummary);
    window.WPModule.reportNow();
  }

  explorer.start('chemLab').then(function () {
    maybeReport();
  });
})();
