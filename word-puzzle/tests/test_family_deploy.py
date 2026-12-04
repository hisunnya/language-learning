"""学生版部署文件的静态检查：只监听本机、请求头被覆盖、限速和请求体上限、
安装脚本的前置检查与自检；有 nginx 的机器上还会真的跑一遍 nginx -t。"""
from __future__ import annotations

import json
import os
import re
import shutil
import stat
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FAMILY = ROOT / "deploy" / "family"
UNIT = (FAMILY / "systemd" / "word-puzzle-family.service").read_text(encoding="utf-8")
CONF = (FAMILY / "nginx" / "word-puzzle-family.conf").read_text(encoding="utf-8")
PROXY = (FAMILY / "nginx" / "proxy.inc").read_text(encoding="utf-8")
SECURITY = (FAMILY / "nginx" / "security-headers.inc").read_text(encoding="utf-8")
INSTALL = (FAMILY / "install.sh").read_text(encoding="utf-8")
GUIDE = (FAMILY / "部署说明.md").read_text(encoding="utf-8")
PVE = (FAMILY / "PVE容器部署.md").read_text(encoding="utf-8")
NGINX = shutil.which("nginx")
CHECK_URL = FAMILY / "check-url.sh"


class TestPreDeploy(unittest.TestCase):
    SCRIPT = (ROOT.parent / "pre-deploy.sh").read_text(encoding="utf-8")

    def test_it_snapshots_backs_up_consistently_and_prints_the_rollback(self):
        self.assertIn('pct snapshot "$CTID" "$SNAP"', self.SCRIPT)
        self.assertIn("tar czf", self.SCRIPT, "容器有 bind mount 时不能快照，代码要另外打 tar")
        self.assertIn(".backup(", self.SCRIPT, "WAL 模式的库不能直接 cp，要用 SQLite 的 backup 接口")
        self.assertIn("integrity_check", self.SCRIPT)
        self.assertIn("pct rollback", self.SCRIPT)
        self.assertIn("exit 1", self.SCRIPT, "备份没做成就不该让人继续部署")
        self.assertIn("if pct snapshot", self.SCRIPT, "快照失败只是警告，不能让整个脚本退出")

    def test_it_takes_the_container_id_from_the_private_env_file_not_the_repo(self):
        self.assertIn("LEXICA_CTID", self.SCRIPT)
        self.assertNotRegex(self.SCRIPT, r"CTID=\"?\d")
        self.assertIn("LEXICA_CTID", (ROOT.parent / "deploy.local.env.example").read_text(encoding="utf-8"))

    def test_the_script_parses(self):
        done = subprocess.run(["bash", "-n", str(ROOT.parent / "pre-deploy.sh")], capture_output=True, text=True)
        self.assertEqual(done.returncode, 0, done.stderr)


class TestSystemdUnit(unittest.TestCase):
    def test_login_is_on_and_cookies_are_secure(self):
        for line in ("Environment=WP_AUTH=1", "Environment=WP_COOKIE_SECURE=1",
                     "Environment=WP_HOST=127.0.0.1", "Environment=WP_PUBLIC_HOME_URL=@PUBLIC_URL@"):
            self.assertIn(line, UNIT)

    def test_hardening_is_kept_and_the_service_cannot_write_its_code(self):
        for line in ("NoNewPrivileges=true", "ProtectSystem=strict", "PrivateTmp=true", "ProtectHome=true"):
            self.assertIn(line, UNIT)
        self.assertIn("ReadWritePaths=@DATA_DIR@ @INSTALL_DIR@/var", UNIT)


class TestNginx(unittest.TestCase):
    def test_listens_on_loopback_only(self):
        listens = re.findall(r"^\s*listen\s+([^;]+);", CONF, re.M)
        self.assertEqual(listens, ["127.0.0.1:@NGINX_PORT@"])

    def test_request_headers_from_the_client_are_overridden(self):
        self.assertIn("proxy_set_header X-Forwarded-Host $http_host;", PROXY)
        self.assertIn("proxy_set_header X-Forwarded-Proto https;", PROXY)
        self.assertIn("proxy_set_header Host $http_host;", PROXY)
        self.assertNotIn("$host;", PROXY)
        self.assertNotIn("$proxy_add_x_forwarded_for", PROXY, "转发链里不要带上客户端自己填的 X-Forwarded-For")

    def test_every_proxied_location_uses_the_shared_headers(self):
        proxied = re.findall(r"location [^{]+\{[^}]*proxy_pass[^}]*\}", CONF, re.S)
        self.assertGreaterEqual(len(proxied), 4)
        for block in proxied:
            self.assertIn("include @PROXY_INC@;", block)

    def test_small_bodies_by_default_and_large_only_where_admins_upload(self):
        self.assertRegex(CONF, r"server \{[^{}]*client_max_body_size 2m;")
        for path in ("/word-puzzle/api/materials", "/word-puzzle/api/admin/import"):
            block = re.search(r"location = %s \{(.*?)\n    \}" % re.escape(path), CONF, re.S)
            self.assertIsNotNone(block, path)
            self.assertIn("client_max_body_size 32m;", block.group(1))

    def test_login_is_rate_limited(self):
        self.assertIn("limit_req_zone $server_name zone=wp_family_login", CONF)
        block = re.search(r"location = /word-puzzle/api/auth/login \{(.*?)\n    \}", CONF, re.S).group(1)
        self.assertIn("limit_req zone=wp_family_login", block)
        self.assertIn("limit_req_status 429;", block)

    def test_scanner_targets_are_refused_and_root_is_the_homepage(self):
        for needle in (r"location ~ /\.(?!well-known/) { return 404; }", "AGENTS|CLAUDE|README", "env)$",
                       "root @INSTALL_DIR@/site/hub;", "location ^~ /chemistry/", "location ^~ /physics/",
                       "location ^~ /topics/", "location ^~ /ham/"):
            self.assertIn(needle, CONF)
        self.assertNotIn("return 302 /word-puzzle/", CONF, "根路径是主页，不再跳到要登录的词境")

    def test_no_regex_location_is_shadowed_by_a_caret_tilde_prefix(self):
        """有 ^~ 前缀的 location 会让同一路径下的正则 location 永远不生效，这类写法等于没写。"""
        for pattern in re.findall(r"location ~\*? (\S+) ", CONF):
            self.assertFalse(pattern.startswith("^/word-puzzle/") or pattern.startswith("^/shared/"), pattern)

    def test_pages_are_revalidated_and_versioned_files_are_cached_for_an_hour_at_most(self):
        self.assertNotIn("expires", CONF)
        cache_map = re.search(r"map \$arg_v.*?\n\}", CONF, re.S).group()
        ages = [int(n) for n in re.findall(r"max-age=(\d+)", cache_map)]
        self.assertEqual(ages, [3600], "只有带版本号的文件缓存一小时，没有任何东西缓存好几天（改了文件忘了改版本号时，最迟一小时后恢复）")
        self.assertGreaterEqual(CONF.count("add_header Cache-Control $wp_family_static_cache;"), 2)
        self.assertIn('default "no-cache";', CONF, "没有版本号的（页面本身）每次都要确认")
        self.assertIn('"~."    "public, max-age=3600";', CONF, "带 ?v= 的样式和脚本让浏览器留一个小时")

    def test_redirects_are_relative_because_funnel_sits_in_front(self):
        """nginx 默认把重定向拼成绝对地址，只知道自己的 http://主机:8081；
        前面还有 Funnel 的 https:443，学生就会被带到 https://…ts.net:8081/ 打不开。"""
        self.assertIn("absolute_redirect off;", CONF)

    @unittest.skipUnless(NGINX, "本机没有 nginx，跳过真实重定向测试")
    def test_a_running_nginx_redirects_without_adding_its_own_port(self):
        import http.server
        import socket
        import threading
        import time
        import urllib.error
        import urllib.request
        class Upstream(http.server.BaseHTTPRequestHandler):
            def do_GET(self):
                self.send_response(200)
                for name, value in (("X-Frame-Options", "DENY"), ("X-Content-Type-Options", "nosniff"),
                                    ("Referrer-Policy", "same-origin"), ("Strict-Transport-Security", "max-age=31536000"),
                                    ("Cache-Control", "no-store")):
                    self.send_header(name, value)
                self.end_headers()
                self.wfile.write(b'{"ok":true}')

            def log_message(self, *args):
                pass

        upstream = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Upstream)
        thread = threading.Thread(target=upstream.serve_forever, kwargs={"poll_interval": 0.05}, daemon=True)
        thread.start()
        self.addCleanup(upstream.server_close)
        self.addCleanup(thread.join, 5)
        self.addCleanup(upstream.shutdown)
        with socket.socket() as probe:
            probe.bind(("127.0.0.1", 0))
            port = probe.getsockname()[1]
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            install = tmp / "srv"
            (install / "web").mkdir(parents=True)
            (install / "shared").mkdir()
            security_dir = install / "deploy" / "family" / "nginx"
            security_dir.mkdir(parents=True)
            (security_dir / "security-headers.inc").write_text(SECURITY, encoding="utf-8")
            (install / "web" / "app.css").write_text("body{}", encoding="utf-8")
            (install / "site" / "hub").mkdir(parents=True)
            (install / "site" / "hub" / "index.html").write_text("<title>词境</title>", encoding="utf-8")
            (install / "site" / "hub" / "privacy.html").write_text("隐私说明", encoding="utf-8")
            (install / "site" / "hub" / ".env").write_text("SECRET", encoding="utf-8")
            (install / "site" / "chemistry").mkdir()
            (install / "site" / "chemistry" / "index.html").write_text("化学", encoding="utf-8")
            inc = tmp / "proxy.inc"
            inc.write_text(PROXY, encoding="utf-8")
            conf = (CONF.replace("@INSTALL_DIR@", str(install)).replace("@PORT@", str(upstream.server_port))
                    .replace("@NGINX_PORT@", str(port)).replace("@PROXY_INC@", str(inc))
                    .replace("/var/log/nginx/", str(tmp) + "/"))
            site = tmp / "site.conf"
            site.write_text(conf, encoding="utf-8")
            main = tmp / "nginx.conf"
            main.write_text("pid %s/n.pid;\nerror_log %s/e.log;\nevents {}\nhttp {\n"
                            "  client_body_temp_path %s/b; proxy_temp_path %s/p; fastcgi_temp_path %s/f;\n"
                            "  uwsgi_temp_path %s/u; scgi_temp_path %s/s;\n  include %s;\n}\n"
                            % ((tmp,) * 7 + (site,)), encoding="utf-8")
            started = subprocess.run([NGINX, "-c", str(main), "-p", str(tmp)], capture_output=True, text=True)
            self.assertEqual(started.returncode, 0, started.stderr)
            try:
                class NoFollow(urllib.request.HTTPRedirectHandler):
                    def redirect_request(self, *args, **kwargs):
                        return None
                opener = urllib.request.build_opener(NoFollow)
                for path, body in (("/", "词境"), ("/privacy.html", "隐私说明"), ("/chemistry/", "化学")):
                    for _ in range(20):
                        try:
                            with opener.open(urllib.request.Request("http://127.0.0.1:%d%s" % (port, path)), timeout=2) as res:
                                self.assertIn(body, res.read().decode("utf-8"), path)
                                self.assert_security_headers(res.headers, "SAMEORIGIN")
                            break
                        except urllib.error.URLError:
                            time.sleep(0.1)      # nginx 还没起来
                    else:
                        self.fail("nginx 没有响应")
                for path in ("/.env", "/AGENTS.md", "/nothing-here"):
                    with self.assertRaises(urllib.error.HTTPError, msg=path) as caught:
                        opener.open(urllib.request.Request("http://127.0.0.1:%d%s" % (port, path)), timeout=2)
                    self.assertEqual(caught.exception.code, 404, path)
                    self.assert_security_headers(caught.exception.headers, "SAMEORIGIN")
                for path, status in (("/word-puzzle", 301), ("/chemistry", 301)):
                    request = urllib.request.Request("http://127.0.0.1:%d%s" % (port, path),
                                                     headers={"Host": "lexica.example.ts.net"})
                    for _ in range(20):
                        try:
                            opener.open(request, timeout=2)
                            self.fail("应该是重定向")
                        except urllib.error.HTTPError as exc:
                            location = exc.headers.get("Location")
                            self.assertEqual((exc.code, location), (status, path + "/"), path)
                            self.assert_security_headers(exc.headers, "DENY" if path == "/word-puzzle" else "SAMEORIGIN")
                            break
                        except urllib.error.URLError:
                            time.sleep(0.1)      # nginx 还没起来
                    else:
                        self.fail("nginx 没有响应")
                for path, expected in (("/word-puzzle/app.css?v=20261118-x", "public, max-age=3600"),
                                       ("/word-puzzle/app.css", "no-cache"), ("/word-puzzle/app.css?v=", "no-cache")):
                    request = urllib.request.Request("http://127.0.0.1:%d%s" % (port, path))
                    with opener.open(request, timeout=3) as res:
                        self.assertEqual(res.headers.get("Cache-Control"), expected, path)
                        self.assertEqual(res.headers.get("X-Frame-Options"), "DENY", "别的安全头不能因此丢掉")
                        self.assert_security_headers(res.headers, "DENY")
                for path in ("/words/api/health", "/word-puzzle/api/health"):
                    with opener.open("http://127.0.0.1:%d%s" % (port, path), timeout=3) as res:
                        self.assertEqual(json.loads(res.read()), {"ok": True})
                        self.assertEqual(res.headers.get_all("Cache-Control"), ["no-store"])
                        self.assert_security_headers(res.headers, "DENY")
                site.write_text(conf.replace('set $wp_security_hsts "max-age=31536000";',
                                             'set $wp_security_hsts "";'), encoding="utf-8")
                reload = subprocess.run([NGINX, "-c", str(main), "-p", str(tmp), "-s", "reload"],
                                        capture_output=True, text=True)
                self.assertEqual(reload.returncode, 0, reload.stderr)
                for _ in range(30):
                    with opener.open("http://127.0.0.1:%d/" % port, timeout=3) as res:
                        if res.headers.get("Strict-Transport-Security") is None:
                            self.assertEqual(res.headers.get("X-Content-Type-Options"), "nosniff")
                            break
                    time.sleep(0.1)
                else:
                    self.fail("明文内网配置不能发送 HSTS")
                with opener.open("http://127.0.0.1:%d/words/api/health" % port, timeout=3) as res:
                    self.assertIsNone(res.headers.get("Strict-Transport-Security"), "不能把后端的 HSTS 透传到明文入口")
            finally:
                subprocess.run([NGINX, "-c", str(main), "-p", str(tmp), "-s", "stop"], capture_output=True)

    @unittest.skipUnless(NGINX, "本机没有 nginx，跳过 nginx -t")
    def test_the_rendered_config_passes_nginx_t(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            install = tmp / "srv"
            (install / "web").mkdir(parents=True)
            (install / "shared").mkdir()
            security_dir = install / "deploy" / "family" / "nginx"
            security_dir.mkdir(parents=True)
            (security_dir / "security-headers.inc").write_text(SECURITY, encoding="utf-8")
            inc = tmp / "proxy.inc"
            inc.write_text(PROXY, encoding="utf-8")
            conf = (CONF.replace("@INSTALL_DIR@", str(install)).replace("@PORT@", "8766")
                    .replace("@NGINX_PORT@", "18081").replace("@PROXY_INC@", str(inc))
                    .replace("/var/log/nginx/", str(tmp) + "/"))
            site = tmp / "site.conf"
            site.write_text(conf, encoding="utf-8")
            main = tmp / "nginx.conf"
            main.write_text("pid %s/n.pid;\nerror_log %s/e.log;\nevents {}\nhttp {\n"
                            "  client_body_temp_path %s/b; proxy_temp_path %s/p; fastcgi_temp_path %s/f;\n"
                            "  uwsgi_temp_path %s/u; scgi_temp_path %s/s;\n  include %s;\n}\n"
                            % ((tmp,) * 7 + (site,)), encoding="utf-8")
            proc = subprocess.run([NGINX, "-t", "-c", str(main), "-p", str(tmp)], capture_output=True, text=True)
            self.assertEqual(proc.returncode, 0, proc.stderr)

    def assert_security_headers(self, headers, frame):
        self.assertEqual(headers.get_all("X-Frame-Options"), [frame])
        self.assertEqual(headers.get_all("X-Content-Type-Options"), ["nosniff"])
        self.assertEqual(headers.get_all("Referrer-Policy"), ["same-origin"])
        self.assertEqual(headers.get_all("Strict-Transport-Security"), ["max-age=31536000"])
        self.assertIn("script-src 'self'", headers.get("Content-Security-Policy-Report-Only", ""))
        self.assertIsNone(headers.get("Content-Security-Policy"), "观察期不得阻断现有内联脚本")


class TestInstaller(unittest.TestCase):
    def test_script_is_valid_bash(self):
        proc = subprocess.run(["bash", "-n", str(FAMILY / "install.sh")], capture_output=True, text=True)
        self.assertEqual(proc.returncode, 0, proc.stderr)

    def test_public_url_is_mandatory_and_must_be_https(self):
        self.assertIn('[[ -n "$PUBLIC_URL" ]] || die', INSTALL)
        self.assertIn("^https://", INSTALL)

    def test_every_placeholder_in_the_templates_is_substituted(self):
        used = set(re.findall(r"@([A-Z_]+)@", UNIT + CONF))
        self.assertGreaterEqual(len(used), 6)
        for name in used:
            self.assertIn("@%s@" % name, INSTALL, "安装脚本没有替换 @%s@" % name)

    def test_the_installer_checks_that_anonymous_access_is_refused(self):
        self.assertIn('[[ "$code" == "401" ]]', INSTALL)
        self.assertIn("auth_enabled", INSTALL)

    def test_it_does_not_touch_tailscale_or_the_lan_edition(self):
        code = "\n".join(l for l in INSTALL.splitlines() if not l.lstrip().startswith("#"))
        self.assertNotIn("tailscale up", code)
        self.assertNotRegex(code, r"(?m)^\s*(sudo )?tailscale ")
        for lan in ("/srv/word-puzzle\n", "/srv/word-puzzle\"", "/var/lib/word-puzzle\n", "SITE_NAME=word-puzzle\n"):
            self.assertNotIn(lan, code)

    def test_dotfiles_are_never_copied_into_the_served_tree(self):
        self.assertIn("--exclude '.*'", INSTALL)
        self.assertIn("! -name '.*'", INSTALL)
        self.assertIn("--exclude 'var/'", INSTALL)

    def test_admin_wrapper_runs_as_the_service_user_not_root(self):
        self.assertIn("runuser -u $RUN_USER", INSTALL)
        self.assertIn("python3 -m server.admin", INSTALL)

    def test_existing_database_is_never_replaced(self):
        self.assertNotRegex(INSTALL, r"rm\s+-rf?\s+\S*DATA_DIR")
        self.assertIn("不会覆盖已有数据库", INSTALL)

    def test_self_check_waits_for_the_new_nginx_workers(self):
        """nginx reload 是异步的：旧 worker 还在应答时会按旧配置回答（根路径是 302，不是 200）。

        自检只问一次就会误判失败，把一次成功的部署报成失败（云服务器上就发生过一次：
        部署其实成功了，自检却报「主页 / 模块打不开：/（HTTP 302）」）。
        所以每个页面都要重试几次，等新 worker 接手。
        """
        block = re.search(r"for page in / /privacy\.html.*?done", INSTALL, re.S)
        self.assertIsNotNone(block, "找不到自检里检查页面的那段")
        page_check = block.group(0)
        self.assertIn('[[ "$code" == "200" ]] && break', page_check)
        self.assertIn("sleep 1", page_check)
        # 重试要够多次：旧 worker 收完手上的连接才退出
        attempts = re.search(r"for _ in ([\d\s]+); do", page_check)
        self.assertIsNotNone(attempts, "页面检查没有重试循环")
        self.assertGreaterEqual(len(attempts.group(1).split()), 5, "重试次数太少，等不到新 worker")
        # 根路径的内容也要重试（grep 不是状态码，要单独等）
        self.assertRegex(INSTALL, r"home_body=")

    def test_root_path_check_does_not_depend_on_a_pipe(self):
        """curl | grep -q 里 grep 一找到就退出，curl 会收到 SIGPIPE（退出码 23）。

        脚本开头是 set -euo pipefail，所以这样的管道会把「找到了正文」误判成失败：
        自检会报「根路径不是词境主页」，而部署其实已经成功。所以正文要先取下来再判断。
        """
        code = "\n".join(l for l in INSTALL.splitlines() if not l.lstrip().startswith("#"))
        self.assertNotRegex(code, r"curl[^\n]*\| *grep -q")
        self.assertIn('[[ "$home_body" == *词境* ]]', INSTALL)


class TestGuide(unittest.TestCase):
    def test_guide_covers_the_safety_points(self):
        for text in ("不要装在 PVE 宿主机上", "主机名别叫", "没装 Tailscale 的手机", "funnel reset",
                     "wp-family-admin", "/.env", "初始密码", "备份", "连续输错 5 次"):
            self.assertIn(text, GUIDE)


class TestPveContainerGuide(unittest.TestCase):
    def test_guide_is_linked_from_the_main_guide(self):
        self.assertIn("PVE容器部署.md", GUIDE)

    def test_the_container_is_unprivileged_and_has_the_tun_device(self):
        for text in ("--unprivileged 1", "nesting=1,keyctl=1", "pct set $CTID --dev0 /dev/net/tun",
                     "lxc.cgroup2.devices.allow: c 10:200 rwm",
                     "lxc.mount.entry: /dev/net/tun dev/net/tun none bind,create=file"):
            self.assertIn(text, PVE)

    def test_the_operational_traps_are_covered(self):
        for text in ("Disable key expiry", "180 天", "Rename tailnet", "HTTPS Certificates",
                     "tailscale funnel reset", "vzdump", "pct push", "pct enter",
                     "没装 Tailscale 的手机", "python3 -m http.server", "不要给容器开 SSH"):
            self.assertIn(text, PVE)

    def test_it_is_ordered_so_the_public_url_is_known_before_installing(self):
        self.assertLess(PVE.index("四、先装 Tailscale"), PVE.index("五、把代码放进容器并安装"))
        self.assertLess(PVE.index("五、把代码放进容器并安装"), PVE.index("六、上线前检查，然后开 Funnel"))
        # 开 Funnel 的命令只出现在「开 Funnel」那一节之后
        self.assertGreater(PVE.index("tailscale funnel --bg 8081"), PVE.index("六、上线前检查"))

    def test_the_commands_match_the_installer(self):
        for text in ("word-puzzle/deploy/family/install.sh", "WP_PUBLIC_URL=", "wp-family-admin create-admin",
                     "wp-family-admin import", "127.0.0.1:8081", "127.0.0.1:8766"):
            self.assertIn(text, PVE)
        self.assertIn("wp-family-admin", INSTALL)


def code_blocks(markdown: str) -> list[str]:
    return re.findall(r"```[a-z]*\n(.*?)```", markdown, re.S)


class TestPveCommandsCanBePasted(unittest.TestCase):
    """第一次实际使用时，有人把占位符 CTID 原样粘进了命令（报 vmid type check failed）：
    文档里所有命令都必须能直接复制，不能留需要手工替换的字样。"""

    def test_no_code_block_contains_a_bare_placeholder(self):
        for block in code_blocks(PVE):
            for line in block.splitlines():
                code = line.split("#", 1)[0]
                if code.startswith(': "${CTID:?'):       # 检查变量是否已设置的那一行，本身会写到 CTID
                    continue
                self.assertIsNone(re.search(r"(?<![$A-Za-z_])CTID(?![A-Za-z_=])", code), line)
                self.assertNotRegex(code, r"<[^>\n]*(模板|文件名|备份存储|你的)[^>\n]*>", line)

    def test_the_variable_is_defined_before_its_first_use_and_the_id_is_checked_for_conflicts(self):
        commands = "\n".join(code_blocks(PVE))
        self.assertLess(commands.index("qm list; pct list"), commands.index("CTID=120"))
        self.assertLess(commands.index("CTID=120"), commands.index("$CTID"))

    def test_every_block_using_the_variable_checks_that_it_is_set(self):
        """变量只在当前终端有效：重新登录后它是空的，命令会变成缺编号的 pct create（400 not enough arguments）。
        用到 $CTID 的块要么自己赋值，要么开头带检查，没设置时给出明确提示。"""
        guard = ': "${CTID:?先设置容器编号，例如 CTID=120}"'
        blocks = [b for b in code_blocks(PVE) if "$CTID" in b]
        self.assertGreaterEqual(len(blocks), 4)
        for block in blocks:
            self.assertTrue("CTID=" in block or block.lstrip().startswith(guard), block.splitlines()[0])

    def test_the_guard_really_stops_a_command_when_the_variable_is_empty(self):
        guard = ': "${CTID:?先设置容器编号，例如 CTID=120}"'
        script = guard + '\necho "should not run: pct create $CTID"\n'
        proc = subprocess.run(["bash", "-c", script], capture_output=True, text=True, env={"PATH": "/usr/bin:/bin"})
        self.assertNotEqual(proc.returncode, 0)
        self.assertIn("先设置容器编号", proc.stderr)
        self.assertNotIn("should not run", proc.stdout)
        proc = subprocess.run(["bash", "-c", script], capture_output=True, text=True,
                              env={"PATH": "/usr/bin:/bin", "CTID": "120"})
        self.assertEqual(proc.returncode, 0)
        self.assertIn("pct create 120", proc.stdout)

    def test_the_troubleshooting_table_has_the_empty_variable_case(self):
        self.assertIn("400 not enough arguments", PVE)
        self.assertIn("echo $CTID", PVE)

    def test_the_public_url_is_read_from_tailscale_instead_of_being_retyped(self):
        commands = "\n".join(code_blocks(PVE))
        self.assertIn('WP_PUBLIC_URL="https://$(tailscale status --json', commands)
        self.assertIn('env WP_PUBLIC_URL="$WP_PUBLIC_URL" bash word-puzzle/deploy/family/install.sh', commands)
        self.assertLess(commands.index('WP_PUBLIC_URL="https://$(tailscale'), commands.index('env WP_PUBLIC_URL="$WP_PUBLIC_URL"'))

    def test_the_static_network_for_this_house_is_written_out(self):
        self.assertIn("--net0 name=eth0,bridge=vmbr0,ip=<容器IP>/<前缀长度>,gw=<网关>", PVE)
        self.assertIn("pct config $CTID", PVE)
        self.assertIn("ping -c 2 <容器IP>", PVE)
        self.assertIn("DHCP 地址池", PVE)

    def test_the_template_and_storage_steps_come_before_creation(self):
        self.assertLess(PVE.index("pveam download local"), PVE.index("pct create"))
        self.assertLess(PVE.index("pvesm status"), PVE.index("pct create"))

    def test_the_errors_people_actually_hit_are_in_the_troubleshooting_table(self):
        table = PVE[PVE.index("## 十、常见问题"):PVE.index("## 十一、")]
        for text in ("type check ('integer') failed", "编号已存在", "存储不存在", "ping <网关>",
                     "--nameserver", "/dev/net/tun"):
            self.assertIn(text, table)

    def test_the_container_is_checked_for_network_before_tailscale(self):
        self.assertLess(PVE.index("ping -c 2 debian.org"), PVE.index("## 三、"))


class TestUrlStability(unittest.TestCase):
    """check-url.sh：用一个假的 tailscale 命令模拟各种情形。"""

    def run_check(self, dns_name, *args, env_extra=None, with_tailscale=True, status_json=None):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            if with_tailscale:
                payload = status_json if status_json is not None else json.dumps({"Self": {"DNSName": dns_name}})
                fake = tmp / "tailscale"
                fake.write_text("#!/bin/sh\ncat <<'JSON'\n%s\nJSON\n" % payload, encoding="utf-8")
                fake.chmod(fake.stat().st_mode | stat.S_IEXEC)
            env = {"PATH": "%s:%s:/usr/bin:/bin" % (tmp, os.path.dirname(sys.executable)),
                   "WP_FAMILY_PUBLIC_URL_FILE": str(tmp / "none")}
            env.update(env_extra or {})
            proc = subprocess.run(["bash", str(CHECK_URL), *args], capture_output=True, text=True, env=env)
            return proc.returncode, proc.stdout + proc.stderr

    def test_matching_url_passes_ignoring_case_trailing_dot_scheme_and_port(self):
        for expected in ("https://lexica.example-net.ts.net", "https://LEXICA.example-net.ts.net:8443/word-puzzle/",
                         "lexica.example-net.ts.net"):
            code, out = self.run_check("lexica.example-net.ts.net.", expected)
            self.assertEqual(code, 0, out)
            self.assertIn("OK 网址一致", out)

    def test_a_dash_one_suffix_is_diagnosed_as_a_leftover_machine_record(self):
        code, out = self.run_check("lexica-1.example-net.ts.net.", "https://lexica.example-net.ts.net")
        self.assertEqual(code, 1)
        self.assertIn("网址变了", out)
        self.assertIn("旧的「lexica」记录", out)
        self.assertIn("tailscale set --hostname=lexica", out)

    def test_a_renamed_machine_and_a_renamed_tailnet_are_told_apart(self):
        code, out = self.run_check("otherhost.example-net.ts.net.", "https://lexica.example-net.ts.net")
        self.assertEqual(code, 1)
        self.assertIn("机器名变了", out)
        code, out = self.run_check("lexica.cat-crocodile.ts.net.", "https://lexica.example-net.ts.net")
        self.assertEqual(code, 1)
        self.assertIn("tailnet 名变了", out)

    def test_the_recorded_url_is_used_when_no_argument_is_given(self):
        with tempfile.TemporaryDirectory() as tmp:
            record = Path(tmp) / "public-url"
            record.write_text("https://lexica.example-net.ts.net\n", encoding="utf-8")
            env = {"WP_FAMILY_PUBLIC_URL_FILE": str(record)}
            self.assertEqual(self.run_check("lexica.example-net.ts.net.", env_extra=env)[0], 0)
            self.assertEqual(self.run_check("other.example-net.ts.net.", env_extra=env)[0], 1)

    def test_it_says_so_when_it_cannot_find_out(self):
        code, out = self.run_check("", "https://lexica.x.ts.net", with_tailscale=False)
        self.assertEqual(code, 2)
        self.assertIn("没有 tailscale 命令", out)
        code, out = self.run_check("", "https://lexica.x.ts.net", status_json="not json at all")
        self.assertEqual(code, 2)
        code, out = self.run_check("", "https://lexica.x.ts.net", status_json=json.dumps({"BackendState": "NeedsLogin"}))
        self.assertEqual(code, 2)
        self.assertIn("查不到本机的 Tailscale 域名", out)
        code, out = self.run_check("lexica.x.ts.net.")                    # 既没参数也没有记录
        self.assertEqual(code, 2)

    def test_installer_records_the_url_and_runs_the_check_without_failing_the_install(self):
        self.assertIn('printf \'%s\\n\' "$PUBLIC_URL" > "$DATA_DIR/public-url"', INSTALL)
        self.assertIn('check-url.sh" "$PUBLIC_URL" \\', INSTALL)
        self.assertRegex(INSTALL, r'check-url\.sh" "\$PUBLIC_URL" \\\n\s+\|\| warn ')

    def test_script_is_valid_bash(self):
        self.assertEqual(subprocess.run(["bash", "-n", str(CHECK_URL)]).returncode, 0)


class TestUrlStabilityGuide(unittest.TestCase):
    def test_the_guide_explains_what_changes_the_url_and_how_to_avoid_it(self):
        for text in ("Auto-generate from OS hostname", "lexica-1", "check-url.sh", "tailscale funnel status",
                     "删除旧的 `lexica` 记录", "Rename tailnet", "/var/lib/tailscale", "不要先建新的",
                     "我没有实测", "重新登录"):
            self.assertIn(text, PVE)

    def test_rebuild_order_deletes_the_old_record_before_registering_the_new_node(self):
        order = PVE[PVE.index("**3. 必须重建容器时的顺序"):PVE.index("**4. 每次重启")]
        self.assertLess(order.index("删除旧的 `lexica` 记录"), order.index("tailscale up --hostname=lexica"))
        self.assertLess(order.index("tailscale up --hostname=lexica"), order.index("check-url.sh"))
        self.assertLess(order.index("check-url.sh"), order.index("销毁旧容器"))

    def test_the_checklist_before_opening_funnel_includes_the_url_record(self):
        checklist = PVE[PVE.index("## 六、上线前检查"):PVE.index("## 七、")]
        self.assertIn("check-url.sh", checklist)
        self.assertIn("Auto-generate from OS hostname", checklist)

    def test_section_numbers_are_in_order(self):
        numbers = re.findall(r"^## ([一二三四五六七八九十]+)、", PVE, re.M)
        self.assertEqual(numbers, ["一", "二", "三", "四", "五", "六", "七", "八", "九", "十", "十一"])



def _location_blocks(conf: str) -> list[tuple[str, str]]:
    """[(location 那一行, 它自己这一层的内容（不含嵌套的 location）)]。"""
    out = []
    for m in re.finditer(r"location\s+[^{;]*\{", conf):
        depth, j, own = 1, m.end(), []
        while depth and j < len(conf):
            ch = conf[j]
            if ch == "{":
                depth += 1
            elif ch == "}":
                depth -= 1
            elif depth == 1:
                own.append(ch)
            j += 1
        out.append((m.group(0), "".join(own)))
    return out


class TestNginxEveryLocation(unittest.TestCase):
    """nginx 的 add_header 不继承：一个 location 里只要写了一条 add_header，外层的安全头就全丢了。"""

    def test_every_location_with_its_own_headers_repeats_the_security_headers(self):
        checked = 0
        for head, own in _location_blocks(CONF):
            if "add_header" not in own:
                continue
            checked += 1
            self.assertIn("include @INSTALL_DIR@/deploy/family/nginx/security-headers.inc;", own, head)
        self.assertGreaterEqual(checked, 10)

    def test_every_static_directory_hides_dotfiles_and_data_files(self):
        """^~ 前缀会让外层的正则 location 失效：每个用 alias / root 发静态文件的前缀 location 里要再挡一遍。"""
        for m in re.finditer(r"location \^~ (\S+) \{", CONF):
            body = CONF[m.end():CONF.index("\n    }", m.end())]
            if "alias " not in body and "root " not in body:
                continue
            self.assertIn("location ~ /\\. { return 404; }", body, m.group(1))
            self.assertIn("db-wal", body, m.group(1))


if __name__ == "__main__":
    unittest.main()


class TestDeployAllUpdatesTheContainer(unittest.TestCase):
    """deploy-all 要连学生版容器一起更新：宿主机的 install.sh 碰不到容器里的词境。"""

    def test_script_pushes_the_repo_into_the_container_and_verifies(self):
        script = next(ROOT.parent.glob("deploy-all-*.sh")).read_text(encoding="utf-8")
        for needle in ("LEXICA_CTID", "LEXICA_PUBLIC_URL", "pct push", "family/install.sh", "sha256sum",
                       "WP_TRUSTED_PROXIES",
                       "word-puzzle hub topic-app/topic-app ham-exam chemistry physics math nvidia-exam backends"):
            self.assertIn(needle, script, needle)
        self.assertLess(script.index("pct push"), script.index("部署词境后端"), "先更新容器")
        env = (ROOT.parent / "deploy.local.env.example").read_text(encoding="utf-8")
        self.assertIn("LEXICA_PUBLIC_URL", env)
        self.assertNotRegex(script, r"\b10\.\d+\.\d+\.\d+\b", "私有地址不能写进脚本")

    def test_source_swap_preserves_old_copy_and_refuses_a_git_worktree(self):
        script = next(ROOT.parent.glob("deploy-all-*.sh")).read_text(encoding="utf-8")
        block = script.split("<<'CONTAINER_SWAP'\n", 1)[1].split("\nCONTAINER_SWAP", 1)[0]
        for worktree in (False, True):
            with self.subTest(worktree=worktree), tempfile.TemporaryDirectory() as tmp:
                root = Path(tmp)
                current = root / "language-learning"
                current.mkdir()
                (current / "old.txt").write_text("old", encoding="utf-8")
                if worktree:
                    (current / ".git").mkdir()
                source = root / "source"
                source.mkdir()
                (source / "new.txt").write_text("new", encoding="utf-8")
                subprocess.run(["tar", "czf", str(root / "lexica-src.tgz"), "-C", str(source), "."], check=True)
                done = subprocess.run(["bash"], input=block.replace("/root/", str(root) + "/"),
                                      capture_output=True, text=True)
                if worktree:
                    self.assertNotEqual(done.returncode, 0)
                    self.assertTrue((current / "old.txt").exists())
                    self.assertFalse((current / "new.txt").exists())
                else:
                    self.assertEqual(done.returncode, 0, done.stderr)
                    self.assertTrue((current / "new.txt").exists())
                    self.assertFalse((current / "old.txt").exists())
                    previous = list(root.glob("lexica-release.*.previous"))
                    self.assertEqual(len(previous), 1)
                    self.assertEqual((previous[0] / "old.txt").read_text(encoding="utf-8"), "old")


class TestSiteFooterAndPrivacy(unittest.TestCase):
    """备案要求：每个对外页面最下面都有备案号；页脚里有隐私说明链接；隐私说明页本身符合页面规范（双语、配色、页眉）。"""

    PAGES = (sorted((ROOT / "web").glob("*.html")) +
             [ROOT.parent / p for p in ("hub/index.html", "hub/privacy.html", "chemistry/index.html", "physics/index.html",
                                        "topic-app/topic-app/index.html", "ham-exam/index.html", "nvidia-exam/index.html")])

    def test_every_page_loads_the_footer(self):
        for page in self.PAGES:
            self.assertRegex(page.read_text(encoding="utf-8"), r'<script src="/shared/site-footer\.js\?v=[0-9a-f]{8}"></script>', page.name)

    def test_footer_has_the_filing_number_its_link_and_the_privacy_link(self):
        js = (ROOT.parent / "hub" / "shared" / "site-footer.js").read_text(encoding="utf-8")
        self.assertRegex(js, r"icp: '[^']*ICP备[^']+号'")
        self.assertIn("https://beian.miit.gov.cn/", js)
        self.assertIn("privacy: '/privacy.html'", js)
        self.assertIn("lx_notice_ok", js, "第一次来访的提示点「知道了」后不再出现")
        self.assertIn("attributeFilter: ['lang']", js, "跟着页面语言切换")
        for word in ("隐私说明", "Privacy", "知道了", "OK"):
            self.assertIn(word, js)

    def test_privacy_page_follows_the_page_rules(self):
        html = (ROOT.parent / "hub" / "privacy.html").read_text(encoding="utf-8")
        self.assertIn('id="portalHeaderControls"', html, "语言切换和配色在页眉右上角")
        self.assertIn("/shared/module-header.js", html)
        self.assertIn("/shared/module-header.css", html)
        for tag in re.findall(r"<(?:h1|h2|p|li)\b[^>]*>", html):
            self.assertIn("data-module-en", tag, tag)
        for topic in ("IP 地址", "设备编号", "Cookie", "第三方"):
            self.assertIn(topic, html)
        self.assertNotRegex(html, r"[\w.+-]+@[\w-]+\.[\w.]+", "公开仓库里不放邮箱")
