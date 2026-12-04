(function () {
  'use strict';
  var host = document.getElementById('cutover');
  var urlNode = document.getElementById('cutoverUrl');
  var status = document.getElementById('cutoverStatus');
  var go = document.getElementById('cutoverGo');
  var cancel = document.getElementById('cutoverCancel');
  var target = host.getAttribute('data-target-url');
  var enabled = host.getAttribute('data-redirect-enabled') === 'true';
  var delay = Number(host.getAttribute('data-delay'));
  var valid = false;
  if (target) {
    try {
      var parsed = new URL(target);
      valid = parsed.protocol === 'https:' && !parsed.username && !parsed.password &&
        parsed.pathname === '/' && !parsed.search && !parsed.hash;
    } catch (e) { valid = false; }
  }
  valid = valid && Number.isInteger(delay) && delay >= 1 && delay <= 60;
  var deadline = Date.now() + delay * 1000;
  var cancelled = false;
  var timer;
  function en() { return document.documentElement.lang.indexOf('en') === 0; }
  function render() {
    urlNode.textContent = target || (en() ? 'New address not configured' : '尚未配置新网址');
    var seconds = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
    if (!valid) {
      status.textContent = en() ? 'The new HTTPS address is missing or invalid. No redirection will occur.' :
        '新 HTTPS 网址尚未配置或无效，不会跳转。';
    } else if (cancelled) {
      status.textContent = en() ? 'Countdown cancelled.' : '倒计时已取消。';
    } else if (!enabled) {
      status.textContent = en() ? 'Preview only — no navigation. Countdown: ' + seconds + ' s.' :
        '仅预览，不会跳转。倒计时：' + seconds + ' 秒。';
    } else {
      status.textContent = en() ? 'Moving to the new website in ' + seconds + ' s.' :
        seconds + ' 秒后前往新网站。';
    }
    if (valid && !cancelled && seconds === 0) {
      clearInterval(timer);
      if (enabled) window.location.replace(target);
    }
  }
  go.setAttribute('aria-disabled', String(!valid || !enabled));
  if (valid && enabled) go.href = target;
  go.addEventListener('click', function (event) {
    if (!valid || !enabled) event.preventDefault();
  });
  cancel.addEventListener('click', function () {
    cancelled = true;
    clearInterval(timer);
    cancel.disabled = true;
    render();
  });
  window.addEventListener('portal-lang-change', render);
  render();
  if (valid) timer = setInterval(render, 250);
})();
