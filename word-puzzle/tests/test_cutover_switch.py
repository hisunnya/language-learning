"""切换跳转页脚本（deploy/cutover/switch-site.sh）的行为用例。

用假的 id / nginx / systemctl / curl 在临时目录里真的跑一遍脚本，检查：

* 容器布局（只有 word-puzzle-family.conf 和内网入口）也能切走，两个入口都显示提示页；
* 撤销之后配置和 systemd 状态原样回来，切换时新建的入口配置不会留下；
* 宿主机布局（多一个 lingua-grove.conf）照旧可用；
* nginx -t 不过时什么都不改。

跑法::

    python3 -m unittest discover -s tests -v
"""
from __future__ import annotations

import json
import os
import shutil
import stat
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
REPO = ROOT.parent
SCRIPT = ROOT / "deploy" / "cutover" / "switch-site.sh"

FAKE_ID = """#!/usr/bin/env python3
import os, sys
if "-u" in sys.argv[1:]:
    print(0)
    sys.exit(0)
os.execv("/usr/bin/id", ["id"] + sys.argv[1:])
"""

FAKE_NGINX = """#!/usr/bin/env python3
import os, sys
with open(os.environ["FAKE_LOG"], "a", encoding="utf-8") as log:
    log.write("nginx " + " ".join(sys.argv[1:]) + "\\n")
if "-t" in sys.argv[1:] and os.environ.get("FAKE_NGINX_T_FAIL") == "1":
    sys.stderr.write("nginx: configuration file test failed\\n")
    sys.exit(1)
sys.exit(0)
"""

FAKE_SYSTEMCTL = """#!/usr/bin/env python3
import json, os, sys

path = os.environ["FAKE_STATE"]
state = json.load(open(path, encoding="utf-8"))
args = sys.argv[1:]
cmd, rest = args[0], args[1:]
now = "--now" in rest
units = [a for a in rest if not a.startswith("-")]
log = open(os.environ["FAKE_LOG"], "a", encoding="utf-8")
log.write("systemctl " + " ".join(args) + "\\n")
log.close()


def save():
    json.dump(state, open(path, "w", encoding="utf-8"))


if cmd == "cat":
    sys.exit(0 if all(u in state for u in units) else 1)
if cmd == "is-active":
    unit = units[0]
    if unit not in state:
        print("unknown")
        sys.exit(4)
    print("active" if state[unit]["active"] else "inactive")
    sys.exit(0 if state[unit]["active"] else 3)
if cmd == "is-enabled":
    unit = units[0]
    if unit not in state:
        print("unknown")
        sys.exit(4)
    print("enabled" if state[unit]["enabled"] else "disabled")
    sys.exit(0 if state[unit]["enabled"] else 1)
if cmd in ("enable", "disable", "start", "stop", "reload", "restart"):
    for unit in units:
        if unit not in state:
            continue
        if cmd in ("enable", "disable"):
            state[unit]["enabled"] = cmd == "enable"
            if now:
                state[unit]["active"] = cmd == "enable"
        if cmd in ("start", "stop", "restart"):
            state[unit]["active"] = cmd != "stop"
        if cmd == "disable" and now:
            state[unit]["active"] = False
    save()
    sys.exit(0)
sys.exit(1)
"""

FAKE_CURL = """#!/usr/bin/env python3
import sys

url = ""
want_code = False
for arg in sys.argv[1:]:
    if arg.startswith(("http://", "https://")):
        url = arg
    if arg == "%{http_code}":
        want_code = True
if "/api/" in url:
    print("503" if want_code else '{"ok":false,"error":"site_moved"}')
else:
    print("503" if want_code else '<html data-redirect-enabled="true"></html>')
"""

FAMILY_CONF = """map $arg_v $wp_family_static_cache { default "no-cache"; }

server {
    listen 127.0.0.1:8081;
    server_name _;

    root /srv/word-puzzle-family/site/hub;
    location ^~ /word-puzzle/api/ { proxy_pass http://127.0.0.1:8766/api/; }
}
"""

LAN_CONF = """server {
    listen 192.168.1.100:8082;
    server_name _;

    root /srv/word-puzzle-family/site/hub;
    location ^~ /word-puzzle/api/ { proxy_pass http://127.0.0.1:8766/api/; }
}
"""

HOST_CONF = """server {
    listen 80;
    listen [::]:80;
    server_name 192.168.1.93;

    location / { proxy_pass http://lexica_site; }
}
"""


class SwitchCase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        base = Path(self.tmp.name)
        self.conf_dir = base / "conf.d"
        self.conf_dir.mkdir()
        self.backups = base / "backups"
        self.backups.mkdir()
        self.page_dir = base / "page"
        self.bin = base / "bin"
        self.bin.mkdir()
        self.state_path = base / "units.json"
        self.log_path = base / "calls.log"
        self.state = {
            "word-puzzle-family": {"active": True, "enabled": True},
            "lexica-watchdog.timer": {"active": True, "enabled": True},
            "nginx": {"active": True, "enabled": True},
        }
        self.write_state()
        for name, body in (("id", FAKE_ID), ("nginx", FAKE_NGINX),
                           ("systemctl", FAKE_SYSTEMCTL), ("curl", FAKE_CURL)):
            path = self.bin / name
            path.write_text(body, encoding="utf-8")
            path.chmod(path.stat().st_mode | stat.S_IXUSR | stat.S_IXGRP | stat.S_IXOTH)

    def write_state(self):
        self.state_path.write_text(json.dumps(self.state), encoding="utf-8")

    def read_state(self):
        return json.loads(self.state_path.read_text(encoding="utf-8"))

    def run_script(self, *args, nginx_t_fails=False):
        env = dict(os.environ)
        env.update({
            "PATH": "%s:%s" % (self.bin, env.get("PATH", "")),
            "FAKE_STATE": str(self.state_path),
            "FAKE_LOG": str(self.log_path),
            "LEXICA_CUTOVER_CONF_DIR": str(self.conf_dir),
            "LEXICA_CUTOVER_BACKUP_ROOT": str(self.backups),
            "LEXICA_CUTOVER_PAGE_DIR": str(self.page_dir),
            "FAKE_NGINX_T_FAIL": "1" if nginx_t_fails else "",
        })
        return subprocess.run(["bash", str(SCRIPT), *args], env=env,
                              capture_output=True, text=True,
                              encoding="utf-8", errors="replace")

    def latest_backup(self):
        return sorted(self.backups.glob("lexica-cutover-*"))[-1]

    def test_container_layout_switches_every_entry_and_off_restores_it(self):
        (self.conf_dir / "word-puzzle-family.conf").write_text(FAMILY_CONF, encoding="utf-8")
        (self.conf_dir / "word-puzzle-family-lan.conf").write_text(LAN_CONF, encoding="utf-8")

        done = self.run_script("--url", "https://example.com/", "--on")
        self.assertEqual(done.returncode, 0, done.stderr)

        cutover = (self.conf_dir / "lingua-grove.conf").read_text(encoding="utf-8")
        self.assertIn("listen 127.0.0.1:8081;", cutover)
        self.assertIn("listen 192.168.1.100:8082;", cutover, "内网入口也要显示提示页")
        self.assertIn("return 503", cutover)
        self.assertIn("root %s;" % self.page_dir, cutover)
        self.assertFalse((self.conf_dir / "word-puzzle-family.conf").exists())
        self.assertFalse((self.conf_dir / "word-puzzle-family-lan.conf").exists())

        page = (self.page_dir / "index.html").read_text(encoding="utf-8")
        self.assertIn('data-redirect-enabled="true"', page)
        self.assertIn("https://example.com/", page)

        backup = self.latest_backup()
        self.assertEqual(sorted(p.name for p in backup.iterdir()),
                         sorted(["complete", "conf-names.txt", "units.txt",
                                 "word-puzzle-family.conf", "word-puzzle-family.conf.disabled",
                                 "word-puzzle-family-lan.conf", "word-puzzle-family-lan.conf.disabled"]))
        self.assertEqual((backup / "conf-names.txt").read_text(encoding="utf-8").split(),
                         ["word-puzzle-family.conf", "word-puzzle-family-lan.conf"])

        state = self.read_state()
        self.assertEqual((state["word-puzzle-family"]["active"], state["word-puzzle-family"]["enabled"]),
                         (False, False), "切走之后旧站不再处理请求")
        self.assertEqual((state["lexica-watchdog.timer"]["active"], state["lexica-watchdog.timer"]["enabled"]),
                         (False, False))

        back = self.run_script("--off")
        self.assertEqual(back.returncode, 0, back.stderr)
        self.assertEqual((self.conf_dir / "word-puzzle-family.conf").read_text(encoding="utf-8"), FAMILY_CONF)
        self.assertEqual((self.conf_dir / "word-puzzle-family-lan.conf").read_text(encoding="utf-8"), LAN_CONF)
        self.assertFalse((self.conf_dir / "lingua-grove.conf").exists(),
                         "切换时才建的入口配置不能留在 conf.d 里")
        state = self.read_state()
        self.assertEqual((state["word-puzzle-family"]["active"], state["word-puzzle-family"]["enabled"]),
                         (True, True))
        self.assertEqual((state["lexica-watchdog.timer"]["active"], state["lexica-watchdog.timer"]["enabled"]),
                         (True, True))

    def test_host_layout_with_lingua_grove_still_works(self):
        for name, body in (("lingua-grove.conf", HOST_CONF),
                           ("word-puzzle-family.conf", FAMILY_CONF),
                           ("word-puzzle-family-lan.conf", LAN_CONF)):
            (self.conf_dir / name).write_text(body, encoding="utf-8")

        done = self.run_script("--url", "https://example.com/", "--on")
        self.assertEqual(done.returncode, 0, done.stderr)
        cutover = (self.conf_dir / "lingua-grove.conf").read_text(encoding="utf-8")
        self.assertIn("listen 80;", cutover)
        self.assertIn("listen [::]:80;", cutover)
        self.assertIn("server_name 192.168.1.93;", cutover)

        back = self.run_script("--off")
        self.assertEqual(back.returncode, 0, back.stderr)
        for name, body in (("lingua-grove.conf", HOST_CONF),
                           ("word-puzzle-family.conf", FAMILY_CONF),
                           ("word-puzzle-family-lan.conf", LAN_CONF)):
            self.assertEqual((self.conf_dir / name).read_text(encoding="utf-8"), body, name)

    def test_a_failing_nginx_test_changes_nothing(self):
        (self.conf_dir / "word-puzzle-family.conf").write_text(FAMILY_CONF, encoding="utf-8")
        (self.conf_dir / "word-puzzle-family-lan.conf").write_text(LAN_CONF, encoding="utf-8")

        done = self.run_script("--url", "https://example.com/", "--on", nginx_t_fails=True)
        self.assertNotEqual(done.returncode, 0)
        self.assertEqual((self.conf_dir / "word-puzzle-family.conf").read_text(encoding="utf-8"), FAMILY_CONF)
        self.assertEqual((self.conf_dir / "word-puzzle-family-lan.conf").read_text(encoding="utf-8"), LAN_CONF)
        self.assertFalse((self.conf_dir / "lingua-grove.conf").exists())
        state = self.read_state()
        self.assertTrue(state["word-puzzle-family"]["active"], "配置没换成功就不能停服务")
        self.assertTrue(state["word-puzzle-family"]["enabled"])

    def test_it_refuses_without_a_target_url_or_any_site_config(self):
        (self.conf_dir / "word-puzzle-family.conf").write_text(FAMILY_CONF, encoding="utf-8")
        self.assertNotEqual(self.run_script("--on").returncode, 0)
        self.assertNotEqual(self.run_script("--url", "http://example.com/", "--on").returncode, 0)
        (self.conf_dir / "word-puzzle-family.conf").unlink()
        self.assertNotEqual(self.run_script("--url", "https://example.com/", "--on").returncode, 0)


if __name__ == "__main__":
    unittest.main()
