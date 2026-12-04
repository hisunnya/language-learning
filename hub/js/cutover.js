/* ============================================================
   cutover.js —— 搬家提示页：倒计时结束自动跳到新网站。

   这一页只有一个任务：把还在用旧网址的人送到新网址去。
   所以没有让用户留下的按钮，倒计时走完必定跳转；
   页面也不提供语言切换和配色选择（固定靛蓝 · 雪白）。

   跳转地址怎么算：
     data-target-url        新网站根地址，例如 https://lexica.cn/
     data-redirect-enabled  只有明确写成 true 才真正跳转（预览用 false）
     data-delay             倒计时秒数
   最终地址 = 新网站根地址 + 旧路径（去掉查询串和锚点）：
     旧站 /                → https://lexica.cn/
     旧站 /word-puzzle/    → https://lexica.cn/word-puzzle/
     旧站 /word-puzzle/x.html → https://lexica.cn/word-puzzle/x.html
   所以「同一个 location」在���站上是同一个 location：/word-puzzle 过去还是 /word-puzzle。
   ============================================================ */
(function () {
  'use strict';

  var host = document.getElementById('cutover');
  if (!host) return;

  var urlNode = document.getElementById('cutoverUrl');
  var status = document.getElementById('cutoverStatus');
  var go = document.getElementById('cutoverGo');

  var base = host.getAttribute('data-target-url') || '';
  var enabled = host.getAttribute('data-redirect-enabled') === 'true';
  var delay = Number(host.getAttribute('data-delay'));

  /* 新网站地址只认 https 的根地址：不含账号密码、不含查询串和锚点。 */
  function baseIsValid(value) {
    if (!value) return false;
    var parsed;
    try { parsed = new URL(value); } catch (e) { return false; }
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password &&
      (parsed.pathname === '/' || parsed.pathname === '') && !parsed.search && !parsed.hash;
  }

  /* 旧路径接到新网站地址后面；查询串和锚点不带过去（登录回跳参数不该跨站传）。 */
  function buildTarget() {
    if (!baseIsValid(base)) return '';
    var path = location.pathname || '/';
    if (path.charAt(0) !== '/') path = '/' + path;
    return base.replace(/\/+$/, '') + path;
  }

  var target = buildTarget();
  var valid = target !== '' && Number.isInteger(delay) && delay >= 1 && delay <= 60;
  var deadline = Date.now() + delay * 1000;
  var timer;

  function remaining() {
    return Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
  }

  function render() {
    urlNode.textContent = target || '（尚未配置新网址）/ (New address not configured)';
    if (!valid) {
      status.textContent = '新 HTTPS 网址尚未配置或无效，不会跳转。 / The new HTTPS address is missing or invalid, so no navigation will occur.';
      return;
    }
    if (!enabled) {
      status.textContent = '仅预览，不会跳转。倒计时：' + remaining() + ' 秒。 / Preview only, no navigation. Countdown: ' + remaining() + ' s.';
      return;
    }
    status.textContent = remaining() + ' 秒后前往新网站。 / Moving to the new website in ' + remaining() + ' s.';
  }

  /* 链接一开始就是真的可用：不用等倒计时走完，点一下立刻过去。 */
  if (valid) {
    go.setAttribute('aria-disabled', 'false');
    go.setAttribute('href', target);
  } else {
    go.setAttribute('aria-disabled', 'true');
    go.removeAttribute('href');
    go.addEventListener('click', function (event) { event.preventDefault(); });
  }

  function tick() {
    render();
    if (!valid || !enabled) return;
    if (remaining() === 0) {
      clearInterval(timer);
      location.replace(target);          /* replace：不在旧网站的地址栏里留一条返回记录 */
    }
  }

  render();
  if (valid) timer = setInterval(tick, 250);
})();
