"""新网址提示页：预览不能导航，正式模式倒计时与取消、中英及配色都能用。"""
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
        self.assertIn("portalHeaderControls", page)
        self.assertIn("冀ICP备", page)

    def test_only_explicit_enable_allows_navigation_and_bad_urls_are_rejected(self):
        self.assertIn('data-redirect-enabled="true"', MODULE.render(ROOT, URL, enabled=True))
        for bad in ("", "http://cloud.example.test/", "javascript:alert(1)", "https://user:pass" + "@" + "cloud.example.test/",
                    "https://cloud.example.test/?next=evil", "https://cloud.example.test/a", URL + "\n"):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                MODULE.render(ROOT, bad)

    @unittest.skipUnless(shutil.which("node"), "本机没有 node")
    def test_countdown_preview_activation_cancel_and_language_change(self):
        harness = r"""
const fs = require('fs'), vm = require('vm'), assert = require('assert');
const source = fs.readFileSync(process.argv[1], 'utf8');
function run(enabled, target, cancel, query) {
  let time = 0, timer, redirects = [], languageListener, clicks = {};
  const attrs = {'data-target-url': target, 'data-redirect-enabled': String(enabled), 'data-delay': '10'};
  const nodes = {};
  for (const id of ['cutover', 'cutoverUrl', 'cutoverStatus', 'cutoverGo', 'cutoverCancel']) {
    nodes[id] = {textContent: '', getAttribute: key => attrs[key],
      setAttribute: (key, value) => { nodes[id][key] = value; },
      addEventListener: (name, fn) => { clicks[id] = fn; }};
  }
  const document = {documentElement: {lang: 'zh-CN'}, getElementById: id => nodes[id]};
  const context = {document, URL, Date: {now: () => time},
    setInterval: fn => { timer = fn; return 1; }, clearInterval: () => { timer = null; },
    window: {location: {search: query, replace: url => redirects.push(url)},
      addEventListener: (name, fn) => { languageListener = fn; }}};
  vm.runInNewContext(source, context);
  if (cancel) clicks.cutoverCancel();
  time = 9500; if (timer) timer();
  assert.equal(redirects.length, 0);
  time = 10000; if (timer) timer();
  document.documentElement.lang = 'en'; languageListener();
  return {redirects, nodes, clicks};
}
let preview = run(false, 'https://cloud.example.test/', false, '?enable=true');
assert.equal(preview.redirects.length, 0);
assert.match(preview.nodes.cutoverStatus.textContent, /Preview only/);
let prevented = false;
preview.clicks.cutoverGo({preventDefault: () => { prevented = true; }});
assert(prevented);
let live = run(true, 'https://cloud.example.test/', false, '');
assert(live.redirects.length >= 1);
assert.equal(live.redirects[0], 'https://cloud.example.test/');
assert.equal(live.nodes.cutoverGo.href, 'https://cloud.example.test/');
assert.equal(run(true, 'https://cloud.example.test/', true, '').redirects.length, 0);
assert.equal(run(true, 'javascript:alert(1)', false, '').redirects.length, 0);
"""
        done = subprocess.run(["node", "-e", harness, str(ROOT / "hub/js/cutover.js")],
                              capture_output=True, text=True)
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
