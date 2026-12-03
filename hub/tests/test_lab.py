"""共享的「可视化实验室」（hub/shared/lab.*）的规范测试。

仓库根目录的 AGENTS.md §3 要求每个页面都做到：

* 中英双语可切换，文案全部走 ``data-module-zh`` / ``data-module-en``（或 JS 里的语言表）；
* 五套配色，每套都是**完整且相同**的 CSS 变量集；
* 语言和配色都记在 localStorage 里。

这里守的是实验室这一层：三个学科共用同一套界面和渲染器，所以

* 配色变量（``--lab-*``）必须五套齐全且完全一致；
* 三个学科的图形演示页都要挂上共享的 lab.js / lab-render.js；
* 实验室的类名必须带 ``lab-`` 前缀（物理和化学的练习页已经有 .workspace、.segmented，
  不加前缀会互相覆盖）。

跑法::

    cd hub && python3 -m unittest discover -s tests -v
"""
from __future__ import annotations

import json
import re
import unittest
from pathlib import Path

HUB = Path(__file__).resolve().parent.parent
ROOT = HUB.parent

LAB_JS = (HUB / "shared" / "lab.js").read_text(encoding="utf-8")
LAB_RENDER = (HUB / "shared" / "lab-render.js").read_text(encoding="utf-8")
LAB_CSS = (HUB / "shared" / "lab.css").read_text(encoding="utf-8")
HEADER = (HUB / "shared" / "module-header.js").read_text(encoding="utf-8")

HOUSE_PALETTES = ("indigo", "ink", "amber", "lotus", "obsidian")

# 用到实验室的三个学科
MODULES = {
    "math": ROOT / "math",
    "physics": ROOT / "physics",
    "chemistry": ROOT / "chemistry",
}


class TestLabPalettes(unittest.TestCase):
    """§3.2 多套配色。"""

    def _theme_blocks(self) -> dict[str, str]:
        return {m.group(1): m.group(2)
                for m in re.finditer(r'html\[data-theme="([a-z0-9_-]+)"\]\s*\{(.*?)\}', LAB_CSS, re.S)}

    def test_the_five_house_palettes(self):
        self.assertEqual(sorted(self._theme_blocks()), sorted(HOUSE_PALETTES))

    def test_every_palette_defines_the_same_variable_set(self):
        sets = [set(re.findall(r"(--[a-z0-9-]+):", body)) for body in self._theme_blocks().values()]
        self.assertTrue(sets)
        for variables in sets:
            self.assertEqual(variables, sets[0], "实验室的配色变量集不一致")

    def test_palettes_match_the_shared_header(self):
        """配色名要和共享页眉的调色板一一对应，否则选了没有效果。"""
        shared = set(re.findall(r"key: '([a-z]+)'", HEADER))
        self.assertEqual(shared, set(self._theme_blocks()))

    def test_no_hardcoded_colours_outside_the_theme_blocks(self):
        body = re.sub(r'html\[data-theme="[a-z]+"\]\s*\{.*?\}', "", LAB_CSS, flags=re.S)
        self.assertEqual(re.findall(r"#[0-9a-fA-F]{3,8}\b", body), [],
                         "颜色应该写在 [data-theme] 变量里")


class TestLabPrefix(unittest.TestCase):
    """实验室的类名必须带 lab- 前缀。"""

    def test_lab_css_only_styles_lab_prefixed_classes(self):
        """带 lab- 前缀之外，只允许通用选择器（元素、属性、伪类）。

        媒体查询里的规则也要一起查：窄屏的覆盖同样会撞车。
        """
        # 把媒体查询摊平成普通规则，再一起查
        flat = re.sub(r"@media[^{]*\{", "", LAB_CSS)
        # 去掉注释，免得把说明里的字当成选择器
        flat = re.sub(r"/\*.*?\*/", "", flat, flags=re.S)
        selectors = re.findall(r"(?m)([^{}]+)\{", flat)
        bad = []
        for selector in selectors:
            # 一条规则里的每个逗号分段都要单独看
            for rule in selector.split(","):
                rule = rule.strip()
                if not rule:
                    continue
                # 规则里只要有一个 .lab- 前缀的类，整条就都限定在这个模块里
                if ".lab-" in rule:
                    continue
                # 去掉伪类和伪元素
                core = re.sub(r"::?[a-z-]+(\([^)]*\))?$", "", rule).strip()
                if not core:
                    continue
                if core.startswith("html[data-theme") or core in ("*", "html", "body"):
                    continue
                bad.append(rule)
        self.assertEqual(bad, [], "这些选择器没有 lab- 前缀，会和练习页撞车：%s" % sorted(set(bad))[:10])

    def test_lab_js_uses_lab_prefixed_ids(self):
        """引擎里用到的元素 id 都要带 lab 前缀。"""
        ids = set(re.findall(r"\.id = '([A-Za-z][A-Za-z0-9]*)'", LAB_JS))
        self.assertTrue(ids)
        for element_id in ids:
            self.assertTrue(element_id.startswith("lab"), "id 不该和练习页撞车：%s" % element_id)


class TestLabEngine(unittest.TestCase):
    """引擎本身的行为约定。"""

    def test_the_engine_is_reusable_by_three_modules(self):
        """引擎要能接三份数据：提供 dataUrl、scene、params 就行。"""
        for key in ("dataUrl", "storageKey", "copy", "stages", "params", "scene"):
            self.assertIn(key, LAB_JS, "引擎少了 %s" % key)

    def test_it_keeps_the_language_and_palette_in_step(self):
        """换语言、换配色都要重画（AGENTS.md §3.1、§3.2）。"""
        self.assertIn("portal-lang-change", LAB_JS)
        self.assertIn("portal-theme-change", LAB_JS)
        self.assertIn("ResizeObserver", LAB_JS)

    def test_the_renderer_knows_every_primitive_the_modules_use(self):
        """渲染器要认得模块用的那几种图元。"""
        for kind in ("curves", "shapes", "vectors", "waves", "markers", "labels", "bands", "guides"):
            self.assertIn(kind, LAB_RENDER, "渲染器不认得 %s" % kind)
        for kind in ("circle", "arc"):
            self.assertIn("'%s'" % kind, LAB_RENDER, "渲染器不认得 %s 这种图形" % kind)
        # 线段和多边形共用 points + closed
        self.assertIn("shape.closed", LAB_RENDER, "渲染器不认得多边形")
        self.assertIn("shape.points", LAB_RENDER, "渲染器不认得线段")

    def test_a_broken_scene_does_not_report_a_network_failure(self):
        """场景画错时不该说成「加载失败」——那是另一回事。"""
        block = re.search(r"\.catch\(function \(\) \{(.*?)\}\);", LAB_JS, re.S)
        self.assertIsNotNone(block)
        self.assertIn("if (!self.data)", block.group(1),
                      "只有数据没加载出来才该显示加载失败")


class TestModuleLabPages(unittest.TestCase):
    """三个学科的图形演示页。"""

    def _html(self, module: str) -> str:
        return (MODULES[module] / "index.html").read_text(encoding="utf-8")

    def test_every_module_loads_the_shared_lab(self):
        for module in MODULES:
            html = self._html(module)
            self.assertIn("/shared/lab.js", html, "%s 没加载共享实验室" % module)
            self.assertIn("/shared/lab-render.js", html, "%s 没加载共享渲染器" % module)
            self.assertIn("/shared/lab.css", html, "%s 没加载共享样式" % module)

    def test_the_quiz_modules_have_a_view_switch(self):
        """物理和化学既有练习又有图形演示，要能来回切。

        数学探微整个模块就是实验室（它本来就是图形演示），所以不需要切换。
        """
        for module in ("physics", "chemistry"):
            html = self._html(module)
            self.assertIn('id="viewSwitch"', html, "%s 没有视图切换" % module)
            self.assertIn('data-view="lab"', html, "%s 的视图切换里没有图形演示" % module)
            self.assertIn('data-view="quiz"', html, "%s 的视图切换里没有做题" % module)

    def test_math_is_a_lab_only_module(self):
        html = self._html("math")
        self.assertNotIn('id="viewSwitch"', html, "数学探微整个模块就是实验室")
        self.assertIn('id="mathLab"', html)

    def test_the_lab_mount_point_exists(self):
        for module, host in (("math", "mathLab"), ("physics", "physLab"), ("chemistry", "chemLab")):
            html = self._html(module)
            self.assertIn('id="%s"' % host, html, "%s 缺少实验室的挂载点" % module)

    def test_the_lab_data_file_exists_and_is_valid(self):
        for module, name in (("math", "functions.json"),
                             ("physics", "physics-lab.json"),
                             ("chemistry", "chemistry-lab.json")):
            path = MODULES[module] / "data" / name
            self.assertTrue(path.exists(), "%s 缺 %s" % (module, name))
            data = json.loads(path.read_text(encoding="utf-8"))
            self.assertGreaterEqual(len(data["topics"]), 15, "%s 的知识点太少" % module)

    def test_the_lab_script_is_loaded_on_every_page(self):
        for module, script in (("math", "js/math.js"),
                               ("physics", "js/physics-lab.js"),
                               ("chemistry", "js/chemistry-lab.js")):
            html = self._html(module)
            self.assertIn(script, html, "%s 没加载 %s" % (module, script))
            self.assertTrue((MODULES[module] / script).exists(), "%s 缺 %s" % (module, script))

    def test_the_lab_data_is_fetched_from_the_module_directory(self):
        for module, script, url in (("math", "js/math.js", "data/functions.json"),
                                    ("physics", "js/physics-lab.js", "data/physics-lab.json"),
                                    ("chemistry", "js/chemistry-lab.js", "data/chemistry-lab.json")):
            body = (MODULES[module] / script).read_text(encoding="utf-8")
            self.assertIn("'%s'" % url, body, "%s 的数据地址不对" % module)


if __name__ == "__main__":
    unittest.main()
