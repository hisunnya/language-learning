#!/usr/bin/env python3
"""生成独立的新网址提示页；默认预览，只有 --enable 才允许导航。不安装、不改 nginx。"""
from __future__ import annotations

import argparse
import html
import os
import re
from pathlib import Path
from urllib.parse import urlsplit


def render(repo: Path, url: str, enabled: bool = False) -> str:
    parts = urlsplit(url)
    if (parts.scheme != "https" or not parts.hostname or parts.username or parts.password
            or parts.path not in ("", "/") or parts.query or parts.fragment
            or parts.port not in (None, 443)
            or not re.fullmatch(r"[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?", parts.hostname)
            or any(c.isspace() or ord(c) < 32 for c in url)):
        raise ValueError("目标必须是无账号、无查询参数的 HTTPS 网站根网址")
    page = (repo / "hub/cutover.html").read_text(encoding="utf-8")
    page = page.replace('data-target-url=""', 'data-target-url="%s"' % html.escape(url, quote=True))
    page = page.replace('<strong class="cutover-url" id="cutoverUrl"></strong>',
                        '<strong class="cutover-url" id="cutoverUrl">%s</strong>' % html.escape(url))
    if enabled:
        page = page.replace('data-redirect-enabled="false"', 'data-redirect-enabled="true"')
    assets = {
        "/shared/module-header.css": repo / "hub/shared/module-header.css",
        "/shared/module-header.js": repo / "hub/shared/module-header.js",
        "js/cutover.js": repo / "hub/js/cutover.js",
        "/shared/site-footer.js": repo / "hub/shared/site-footer.js",
    }
    for url_path, path in assets.items():
        text = path.read_text(encoding="utf-8")
        if path.suffix == ".css":
            page = re.sub(r'<link rel="stylesheet" href="' + re.escape(url_path) + r'\?v=[^"]+">',
                          lambda _: "<style>%s</style>" % text, page)
        else:
            if path.name == "module-header.js":
                text = text.replace("if (/MicroMessenger/i.test(navigator.userAgent || '')) {", "if (false) {")
            page = re.sub(r'<script src="' + re.escape(url_path) + r'\?v=[^"]+"></script>',
                          lambda _: "<script>%s</script>" % text, page)
    wechat = (repo / "hub/shared/wechat.js").read_text(encoding="utf-8")
    page = page.replace("</body>", "<script>if (/MicroMessenger/i.test(navigator.userAgent || '')) {\n%s\n}</script>\n</body>" % wechat)
    return page


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("--url", default=os.environ.get("LEXICA_CLOUD_URL", ""))
    parser.add_argument("--enable", action="store_true", help="允许真实导航；仅供以后明确切换时使用")
    args = parser.parse_args()
    repo = Path(__file__).resolve().parents[3]
    try:
        page = render(repo, args.url, args.enable)
    except ValueError as exc:
        parser.error(str(exc))
    with args.output.open("x", encoding="utf-8") as stream:
        stream.write(page)
    print("已生成%s页面：%s（没有安装或修改任何访问入口）" %
          ("可跳转" if args.enable else "仅预览、不跳转", args.output))


if __name__ == "__main__":
    main()
