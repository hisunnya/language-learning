/* 数学探微：把共享的实验室引擎接到数学的运算层上。
 *
 * 界面（清单、滑块、结论、画布）全在 /shared/lab.js 里，
 * 这里只说明三件事：数据在哪儿、场景怎么算、文案是什么。
 * 运算本身在 js/math-core.js（纯计算，可在 node 里测）。
 */
(function () {
  'use strict';

  var Core = window.MathCore;

  var COPY = {
    zh: {
      stage: '学段',
      search: '搜索',
      searchPlaceholder: '按名称或公式搜索知识点',
      topics: '知识点',
      graph: '图象',
      facts: '观察结论',
      points: '这个知识点要记住',
      noTopic: '没有匹配的知识点，换个词试试。',
      legend: '实线是当前函数；虚线是原函数或辅助线；圆点是关键点。',
      loadFailed: '知识点数据加载失败，请检查网络后刷新页面。'
    },
    en: {
      stage: 'STAGE',
      search: 'SEARCH',
      searchPlaceholder: 'Search topics by name or formula',
      topics: 'Topics',
      graph: 'Graph',
      facts: 'What you observe',
      points: 'Key points',
      noTopic: 'No topic matches that. Try another word.',
      legend: 'Solid lines are the current function; dashed lines are the original curve or a guide; dots are the key points.',
      loadFailed: 'Could not load the topic data. Check your connection and reload the page.'
    }
  };

  var STAGES = [
    { id: 'primary', zh: '小学', en: 'Primary school' },
    { id: 'junior', zh: '初中', en: 'Middle school' },
    { id: 'high', zh: '高中', en: 'High school' },
    { id: 'university', zh: '大学', en: 'University' }
  ];

  /* 练习区的标题和说明随学段变化（中英文各一套）。
   * 页面里写死的那一份只是默认值，切学段时由脚本改写。 */
  var PRACTICE_COPY = {
    primary: {
      zh: { title: '小学基础练习', note: '数与运算 · 图形与测量 · 每题 10 分' },
      en: { title: 'Primary school practice', note: 'Numbers · Shapes and measurement · 10 points per question' }
    },
    junior: {
      zh: { title: '初中基础练习', note: '函数与方程 · 比例与几何 · 每题 10 分' },
      en: { title: 'Middle school practice', note: 'Functions and equations · Ratio and geometry · 10 points per question' }
    },
    high: {
      zh: { title: '高中基础练习', note: '函数与图像 · 指数对数与数列 · 每题 10 分' },
      en: { title: 'High school practice', note: 'Functions and graphs · Exponents, logs and sequences · 10 points per question' }
    },
    university: {
      zh: { title: '大学基础练习', note: '微积分与线性代数 · 每题 10 分' },
      en: { title: 'University fundamentals practice', note: 'Calculus and linear algebra · 10 points per question' }
    }
  };

  var explorer = window.LabExplorer({
    dataUrl: 'data/functions.json',
    storageKey: 'math_seen_v1',
    copy: COPY,
    stages: STAGES,
    /* 这个知识点用哪些滑块（来决定滑块的范围和步进） */
    params: function (topic) {
      return Core.params(topic.family);
    },
    /* 算场景：数学的函数和几何图形都在 math-core 里 */
    scene: function (family, values, t) {
      return Core.scene(family, values, t);
    },
    onProgress: function () {
      updateStats();
      syncPracticeStage();
      maybeReport();
    }
  });

  var practice = { question: null, answered: false, correct: false, score: 0, questions: 0 };
  function practiceLanguage() { return document.documentElement.lang.indexOf('en') === 0 ? 'en' : 'zh'; }
  function practiceText(zh, en) { return practiceLanguage() === 'en' ? en : zh; }

  /* 练习跟着实验室当前的学段走 */
  function practiceStage() {
    return (explorer.state && explorer.state.stage) || 'university';
  }
  function practiceCopy() {
    return PRACTICE_COPY[practiceStage()] || PRACTICE_COPY.university;
  }
  /* 标题和说明随学段改写（语言切换时也要跟着重写） */
  function updatePracticeHeading() {
    var copy = practiceCopy()[practiceLanguage()];
    var heading = document.getElementById('mathPracticeHeading');
    var note = document.getElementById('mathPracticeNote');
    if (heading) heading.textContent = copy.title;
    if (note) note.textContent = copy.note;
  }
  function updatePracticeLanguage() {
    updatePracticeHeading();
    var q = practice.question;
    if (!q) return;
    document.getElementById('mathPracticeQuestion').textContent = q.title[practiceLanguage()];
    if (practice.answered) {
      document.getElementById('mathPracticeFeedback').textContent = practice.correct ?
        practiceText('正确！+10 分', 'Correct! +10 points') :
        practiceText('正确答案：', 'Correct answer: ') + q.answer;
      document.getElementById('mathPracticeExplanation').textContent = q.explanation[practiceLanguage()];
    }
  }
  function nextPracticeQuestion() {
    practice.question = Core.practiceQuestion(Math.random, practiceStage());
    practice.answered = false;
    document.getElementById('mathPracticeFeedback').textContent = '';
    document.getElementById('mathPracticeExplanation').textContent = '';
    document.getElementById('mathPracticeNext').disabled = true;
    var choices = document.getElementById('mathPracticeChoices');
    choices.replaceChildren();
    practice.question.choices.forEach(function (choice) {
      var button = document.createElement('button');
      button.type = 'button';
      button.textContent = choice;
      button.addEventListener('click', function () {
        if (practice.answered) return;
        practice.answered = true;
        practice.correct = choice === practice.question.answer;
        practice.questions++;
        if (practice.correct) practice.score += 10;
        choices.querySelectorAll('button').forEach(function (option) {
          option.disabled = true;
          if (option.textContent === practice.question.answer) option.classList.add('correct');
        });
        document.getElementById('mathPracticeScore').textContent = practice.score;
        document.getElementById('mathPracticeNext').disabled = false;
        updatePracticeLanguage();
        if (practice.questions % 10 === 0) maybeReport();
      });
      choices.appendChild(button);
    });
    updatePracticeLanguage();
  }
  /* 学段变了就换一套题（引擎在切学段、选知识点时都会回调 onProgress） */
  var practiceStageId = null;
  function syncPracticeStage() {
    var stage = practiceStage();
    if (stage === practiceStageId) return;
    practiceStageId = stage;
    nextPracticeQuestion();
  }
  document.getElementById('mathPracticeNext').addEventListener('click', nextPracticeQuestion);
  window.addEventListener('portal-lang-change', updatePracticeLanguage);
  nextPracticeQuestion();

  function updateStats() {
    var count = document.getElementById('topicCount');
    var seen = document.getElementById('seenCount');
    if (count) count.textContent = explorer.data ? explorer.data.topics.length : 0;
    if (seen) seen.textContent = Object.keys(explorer.seen).length;
  }

  /* 把浏览小结报给总后台（发送由 /shared/module-progress.js 负责）。
   * 没登录就不报：这个模块不要求登录，报不上去也不该影响学习。 */
  function practiceSummary() {
    return {
      topics: explorer.data ? explorer.data.topics.length : 0,
      explored: Object.keys(explorer.seen).length,
      stage: explorer.state.stage,
      score: practice.score,
      questions: practice.questions
    };
  }

  function maybeReport() {
    if (!window.WPModule) return;
    window.WPModule.setSummary(practiceSummary);
    window.WPModule.reportNow();
  }

  explorer.start('mathLab').then(function () {
    updateStats();
    maybeReport();
  });
})();
