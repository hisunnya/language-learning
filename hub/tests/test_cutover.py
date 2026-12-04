"""新网址提示页：预览不能导航，正式模式到点必跳、路径保持，没有取消按钮。

这一页是搬家提示：用户不该被留在旧网站，所以
* 倒计时走完一定跳转，页面上没有「取消倒计时」；
* 旧路径原样带到新网站（/word-puzzle/ 过去还是 /word-puzzle/）；
* 不做中英切换和配色选择，固定靛蓝 · 雪白，中英文并排显示。
"""
from __future__ import annotations

import importlib.util
import shutil
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SPEC = importlib.util.spec_from_file_location("cutover_page", ROOT / "word-puzzle/deploy/cloud/prepare-cutover-page.py")
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)
URL = "https://cloud.example.test/"
TEMPLATE = (ROOT / "hub/cutover.html").read_text(encoding="utf-8")


class TestCutoverPage(unittest.TestCase):
    def test_installers_ship_the_inert_template_without_changing_the_homepage(self):
        for name in ("hub/deploy/install.sh", "word-puzzle/deploy/family/install.sh"):
            self.assertIn('"$REPO_DIR/hub/cutover.html"', (ROOT / name).read_text(encoding="utf-8"))
        for name in ("hub/index.html", "word-puzzle/web/index.html"):
            self.assertNotIn('href="/cutover.html"', (ROOT / name).read_text(encoding="utf-8"))

    def test_preview_is_standalone_and_not_enabled(self):
        page = MODULE.render(ROOT, URL)
        self.assertIn('data-target-url="%s"' % URL, page)
        self.assertIn('data-redirect-enabled="false"', page)
        self.assertNotIn('<script src=', page)
        self.assertNotIn('<link rel="stylesheet"', page)
        self.assertNotIn('http-equiv="refresh"', page)
        self.assertIn("冀ICP备", page)

    def test_only_explicit_enable_allows_navigation_and_bad_urls_are_rejected(self):
        self.assertIn('data-redirect-enabled="true"', MODULE.render(ROOT, URL, enabled=True))
        for bad in ("", "http://cloud.example.test/", "javascript:alert(1)", "https://user:pass" + "@" + "cloud.example.test/",
                    "https://cloud.example.test/?next=evil", "https://cloud.example.test/a", URL + "\n"):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                MODULE.render(ROOT, bad)

    def test_the_page_has_no_cancel_button(self):
        """不许用户留在旧网站：没有「取消倒计时」，脚本里也不能有取消逻辑。"""
        for name in ("hub/cutover.html", "hub/js/cutover.js"):
            text = (ROOT / name).read_text(encoding="utf-8")
            self.assertNotIn("cutoverCancel", text, name)
            self.assertNotIn("取消倒计时", text, name)

    def test_the_page_offers_no_language_switch_and_no_palette_picker(self):
        """两个跳转页固定用第一套配色：中英同时显示，不做切换。"""
        self.assertNotIn("portalHeaderControls", TEMPLATE)
        self.assertNotIn("module-header.js", TEMPLATE)
        self.assertNotIn("data-module-zh", TEMPLATE)
        self.assertNotIn("data-module-en", TEMPLATE)
        self.assertIn('data-theme="indigo"', TEMPLATE)
        # 中英文两行在同一个元素里，样式上字号一样（共用一条 font-size 规则）
        self.assertIn("cutover-shout-zh", TEMPLATE)
        self.assertIn("cutover-shout-en", TEMPLATE)
        self.assertIn("我们搬家啦", TEMPLATE)
        self.assertIn("We&#39;ve moved to faster home!", TEMPLATE)

    @unittest.skipUnless(shutil.which("node"), "本机没有 node")
    def test_countdown_navigates_at_the_end_and_keeps_the_path(self):
        harness = r"""
const fs = require('fs'), vm = require('vm'), assert = require('assert');
const source = fs.readFileSync(process.argv[1], 'utf8');
function run(enabled, target, path) {
  let time = 0, timer, redirects = [], attrs = {};
  const nodes = {};
  for (const id of ['cutover', 'cutoverUrl', 'cutoverStatus', 'cutoverGo']) {
    nodes[id] = {textContent: '', href: '',
      getAttribute: key => (key === 'data-target-url' ? target : attrs[key]),
      setAttribute: (key, value) => { attrs[key] = value; if (id === 'cutoverGo' && key === 'href') nodes[id].href = value; },
      removeAttribute: key => { delete attrs[key]; },
      addEventListener: () => {}};
  }
  attrs['data-redirect-enabled'] = String(enabled);
  attrs['data-delay'] = '10';
  const document = {documentElement: {lang: 'zh-CN'}, getElementById: id => nodes[id]};
  const context = {document, URL, Date: {now: () => time},
    setInterval: fn => { timer = fn; return 1; }, clearInterval: () => { timer = null; },
    location: {pathname: path, replace: url => redirects.push(url)}};
  vm.runInNewContext(source, context);
  return {redirects, nodes, tick: () => { time += 1000; if (timer) timer(); },
    advance: ms => { time += ms; if (timer) timer(); }};
}
// 预览：倒计时走完也不跳转
let preview = run(false, 'https://cloud.example.test/', '/');
preview.advance(10000); preview.advance(10000);
assert.equal(preview.redirects.length, 0);
assert.match(preview.nodes.cutoverStatus.textContent, /Preview only/);
// 正式：到点必跳，不给取消的机会
let live = run(true, 'https://cloud.example.test/', '/');
live.advance(10000);
assert.equal(live.redirects.length, 1);
assert.equal(live.redirects[0], 'https://cloud.example.test/');
assert.equal(live.nodes.cutoverGo.href, 'https://cloud.example.test/');
// 路径保持：/word-puzzle/ 过去还是 /word-puzzle/
let wp = run(true, 'https://cloud.example.test/', '/word-puzzle/');
wp.advance(10000);
assert.equal(wp.redirects[0], 'https://cloud.example.test/word-puzzle/');
let deep = run(true, 'https://cloud.example.test/', '/word-puzzle/play.html');
deep.advance(10000);
assert.equal(deep.redirects[0], 'https://cloud.example.test/word-puzzle/play.html');
// 目标无效：不跳，也不报错
let bad = run(true, 'javascript:alert(1)', '/');
bad.advance(10000);
assert.equal(bad.redirects.length, 0);
assert.match(bad.nodes.cutoverStatus.textContent, /missing or invalid/);
"""
        done = subprocess.run(["node", "-e", harness, str(ROOT / "hub/js/cutover.js")],
                              capture_output=True, text=True)
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)


if __name__ == "__main__":
    unittest.main()
