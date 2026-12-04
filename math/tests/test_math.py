"""数学探秘（math/）的规范测试。

仓库根目录的 AGENTS.md §3 要求每个页面都做到：

* 中英双语可切换，文案全部走 ``data-module-zh`` / ``data-module-en``（或 JS 里的语言表）；
* 五套配色，每套都是**完整且相同**的 CSS 变量集；
* 配色选择器在页眉右上角，语言切换挨着它；
* 语言和配色都记在 localStorage 里。

另外校验知识点数据本身：每个知识点都要有中英标题、公式、要点，
引用的函数族必须存在，滑块参数必须在该函数族里。

跑法::

    python3 -m unittest discover -s math/tests -v
"""
from __future__ import annotations

import json
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
REPO = ROOT.parent

HTML = (ROOT / "index.html").read_text(encoding="utf-8")
CSS = (ROOT / "css" / "math.css").read_text(encoding="utf-8")
# 实验室的配色变量（--lab-*）住在共享文件里，页面外壳（.math-page 等）才是 math 自己的
LAB_CSS = (ROOT.parent / "hub" / "shared" / "lab.css").read_text(encoding="utf-8")
LAB_JS = (ROOT.parent / "hub" / "shared" / "lab.js").read_text(encoding="utf-8")
UI = (ROOT / "js" / "math.js").read_text(encoding="utf-8")
CORE = (ROOT / "js" / "math-core.js").read_text(encoding="utf-8")
DATA = json.loads((ROOT / "data" / "functions.json").read_text(encoding="utf-8"))
HEADER = (REPO / "hub" / "shared" / "module-header.js").read_text(encoding="utf-8")

HOUSE_PALETTES = ("indigo", "ink", "amber", "lotus", "obsidian")
STAGES = ("primary", "junior", "high", "university")

# CORE 里定义的函数族
FAMILIES = set(re.findall(r"FAMILIES\.(\w+)\s*=", CORE))


def _bilingual(value, where: str) -> None:
    """一个双语字段：zh / en 都要有内容。"""
    assert isinstance(value, dict), where
    for lang in ("zh", "en"):
        assert value.get(lang), "%s 缺少 %s" % (where, lang)


class TestKnowledgeData(unittest.TestCase):
    """知识点数据本身。"""

    def test_every_topic_is_bilingual_and_complete(self):
        self.assertGreaterEqual(len(DATA["topics"]), 20)
        seen = set()
        for topic in DATA["topics"]:
            where = topic.get("id", "?")
            self.assertNotIn(where, seen, "知识点 id 重复：%s" % where)
            seen.add(where)
            self.assertIn(topic["stage"], STAGES, where)
            _bilingual(topic["title"], "%s.title" % where)
            _bilingual(topic["formula"], "%s.formula" % where)
            _bilingual(topic["chapter"], "%s.chapter" % where)
            _bilingual(topic["summary"], "%s.summary" % where)
            self.assertTrue(topic.get("keyPoints"), "%s 缺少要点" % where)
            for i, point in enumerate(topic["keyPoints"]):
                _bilingual(point, "%s.keyPoints[%d]" % (where, i))

    def test_every_topic_uses_a_family_that_exists(self):
        for topic in DATA["topics"]:
            self.assertIn(topic["family"], FAMILIES,
                          "%s 引用了不存在的函数族 %s" % (topic["id"], topic["family"]))

    def test_the_stage_buttons_match_the_data(self):
        """学段按钮的 data-stage 必须和数据里的 stage 对得上，否则切过去一个知识点都没有。"""
        declared = {s["id"] for s in DATA["stages"]}
        self.assertEqual(declared, set(STAGES))
        # 引擎把按钮写成 data-lab-stage（不叫 data-stage：练习页里也有 data-stage）
        self.assertIn("labStage", LAB_JS)
        used = {t["stage"] for t in DATA["topics"]}
        self.assertEqual(used, set(STAGES), "有学段没有知识点")
        for stage in STAGES:
            self.assertTrue([t for t in DATA["topics"] if t["stage"] == stage],
                            "%s 下没有知识点" % stage)

    def test_sliders_belong_to_their_family(self):
        """滑块参数必须属于该函数族，否则页面上的滑块拖不动。"""
        for topic in DATA["topics"]:
            block = re.search(r"FAMILIES\.%s\s*=\s*\{(.*?)\n  \};?" % topic["family"], CORE, re.S)
            self.assertIsNotNone(block, topic["family"])
            params = set(re.findall(r"\{ key: '(\w+)'", block.group(1)))
            for key in topic.get("sliders", []):
                self.assertIn(key, params, "%s 的滑块 %s 不在 %s 里" % (topic["id"], key, topic["family"]))
            for key in topic.get("values", {}):
                self.assertIn(key, params, "%s 的取值 %s 不在 %s 里" % (topic["id"], key, topic["family"]))

    def test_both_stages_cover_the_whole_curriculum(self):
        """小学、初中、高中都要有足够多的知识点，且覆盖各章节。"""
        for stage in ("primary", "junior", "high"):
            topics = [t for t in DATA["topics"] if t["stage"] == stage]
            self.assertGreaterEqual(len(topics), 8, "%s 知识点太少" % stage)
            chapters = {t["chapter"]["zh"] for t in topics}
            self.assertGreaterEqual(len(chapters), 4, "%s 章节覆盖太少" % stage)

    def test_the_primary_stage_covers_the_core_curriculum(self):
        """小学要覆盖数与运算、比和比例、图形与几何、分数百分数、方程、统计。"""
        topics = [t for t in DATA["topics"] if t["stage"] == "primary"]
        self.assertGreaterEqual(len(topics), 12, "小学知识点太少")
        chapters = {t["chapter"]["zh"] for t in topics}
        self.assertGreaterEqual(len(chapters), 6, "小学章节覆盖太少")
        titles = " ".join(t["title"]["zh"] for t in topics)
        for key in ("乘", "除", "运算律", "比", "比例", "面积", "周长", "三角形",
                    "平行四边形", "梯形", "圆", "分数", "百分数", "小数", "方程",
                    "平均数", "单位"):
            self.assertIn(key, titles, "小学缺少「%s」相关的知识点" % key)

    def test_the_primary_topics_use_the_primary_families(self):
        """小学的图形演示要用小学自己的函数族，不能拿初中的函数凑数。"""
        families = {t["family"] for t in DATA["topics"] if t["stage"] == "primary"}
        self.assertTrue(families)
        for family in families:
            self.assertTrue(family.startswith("primary"), "%s 不是小学的函数族" % family)

    def test_the_data_set_covers_the_main_function_families(self):
        """正比例、一次、二次、反比例、幂、指数、对数这些主角都要在。"""
        formulas = " ".join(t["formula"]["zh"] for t in DATA["topics"])
        for key in ("kx", "ax²", "k/x", "x^α", "a^x", "log"):
            self.assertIn(key, formulas, "缺少 %s 相关的知识点" % key)

    def test_geometry_topics_are_covered(self):
        """圆、三角形、动点、取范围这些专题都要有学习示例。"""
        families = {t["family"] for t in DATA["topics"]}
        for key in ("pythagoras", "circleChord", "circleAngle", "circleLine",
                    "tangent", "movingPoint", "movingRange", "movingCircle"):
            self.assertIn(key, families, "缺少 %s 的演示" % key)
        titles = " ".join(t["title"]["zh"] for t in DATA["topics"])
        for key in ("动点", "取值范围"):
            self.assertIn(key, titles, "缺少讲「%s」的知识点" % key)

    def test_extra_facts_are_bilingual_too(self):
        for topic in DATA["topics"]:
            for i, fact in enumerate(topic.get("extraFacts", [])):
                _bilingual(fact["label"], "%s.extraFacts[%d].label" % (topic["id"], i))
                _bilingual(fact["value"], "%s.extraFacts[%d].value" % (topic["id"], i))


class TestBilingualPage(unittest.TestCase):
    """§3.1 中英双语。"""

    def test_static_markup_pairs_both_languages(self):
        nodes = re.findall(r"<[^>]+data-module-zh=\"[^\"]+\"[^>]*>", HTML)
        self.assertGreaterEqual(len(nodes), 10)
        for node in nodes:
            self.assertIn("data-module-en=", node, node)

    def test_every_markup_node_with_zh_also_has_en(self):
        for tag in re.findall(r"<[^>]+data-module-zh[^>]*>", HTML):
            self.assertIn("data-module-en=", tag, tag)

    def test_the_ui_has_a_language_table_with_matching_keys(self):
        block = re.search(r"var COPY = \{(.*?)\n  \};", UI, re.S)
        self.assertIsNotNone(block)
        sections = re.search(r"zh:\s*\{(.*?)\n    \},\s*en:\s*\{(.*?)\n    \}", block.group(1), re.S)
        self.assertIsNotNone(sections)
        keys = lambda s: set(re.findall(r"^\s{6}([A-Za-z][A-Za-z0-9]*):", s, re.M))
        self.assertEqual(keys(sections.group(1)), keys(sections.group(2)))

    def test_the_ui_switches_language_when_the_shared_header_asks(self):
        """共享页眉派发 portal-lang-change：界面必须跟着重画，否则切了语言还是旧文字。"""
        self.assertIn("portal-lang-change", LAB_JS)
        self.assertIn("rerender", LAB_JS)

    def test_no_hardcoded_user_visible_text_in_the_markup(self):
        """按钮、标题、段落里的字都必须走 data-module-zh/en。"""
        offenders = []
        for match in re.finditer(r"<(?:button|h1|h2|h3|p|label|li|span)\b([^>]*)>([^<]+)<", HTML):
            attrs, text = match.group(1), match.group(2).strip()
            if not re.search(r"[一-鿿A-Za-z]{2,}", text):
                continue
            if "data-module-zh=" in attrs and "data-module-en=" in attrs:
                continue
            offenders.append(text)
        self.assertEqual(offenders, [], "这些文字没有走双语属性：%s" % offenders)

    def test_load_failure_message_is_bilingual(self):
        self.assertIn("loadFailed", UI)
        self.assertNotIn("textContent = error.message", UI)


class TestSliders(unittest.TestCase):
    """滑块：步进要细，默认值必须落在步进格上（否则浏览器会把它吸附到别的位置）。"""

    def _params(self):
        """列出所有滑块：(函数族, 参数名, 最小, 最大, 步进, 默认值, 单位)。

        参数表里的字段顺序不固定（``value`` 可以在 ``unit`` 前，也可以在后），
        所以先切出每个 ``{ key: ... }`` 小块再逐个字段读。
        """
        for name, spec in re.findall(r"FAMILIES\.(\w+)\s*=\s*\{(.*?)\n  \};", CORE, re.S):
            for block in re.findall(r"\{ key: '\w+',[^{}]*\}", spec):
                if "options:" in block:
                    continue          # 离散取值另有一套检查
                def number(field):
                    found = re.search(field + r":\s*(-?[\d.]+)", block)
                    return float(found.group(1)) if found else None
                unit = re.search(r"unit:\s*'(\w+)'", block)
                yield (name, re.search(r"key: '(\w+)'", block).group(1),
                       number("min"), number("max"), number("step"), number("value"),
                       unit.group(1) if unit else None)

    def test_every_discrete_default_is_one_of_its_options(self):
        """离散取值的滑块，默认值必须在选项里，否则滑块停的位置对不上。"""
        for name, spec in re.findall(r"FAMILIES\.(\w+)\s*=\s*\{(.*?)\n  \};", CORE, re.S):
            for block in re.findall(r"\{ key: '\w+',[^{}]*\}", spec):
                options = re.search(r"options:\s*\[([^\]]*)\]", block)
                if not options:
                    continue
                value = re.search(r"value:\s*(-?[\d.]+)", block)
                self.assertIsNotNone(value, name)
                values = [item.strip() for item in options.group(1).split(",")]
                self.assertIn(value.group(1), values,
                              "%s 的默认值 %s 不在选项里" % (name, value.group(1)))

    def test_no_slider_uses_a_coarse_step(self):
        """代数参数的步进要细（拖起来才顺滑）；角度按度走，1° 已经够细了。"""
        for name, key, lo, hi, step, value, unit in self._params():
            limit = 1.0 if unit in ("deg", "count") else 0.1
            self.assertLessEqual(step, limit, "%s 的 %s 步进太粗（%s）" % (name, key, step))

    def test_angles_and_counts_step_by_whole_numbers(self):
        """角度和个数本来就是这个粒度（AGENTS.md §9.8）。"""
        for name, key, lo, hi, step, value, unit in self._params():
            if unit in ("deg", "count"):
                self.assertEqual(step, int(step), "%s 的 %s 步进应当是整数（%s）" % (name, key, step))

    def test_every_default_sits_on_its_step_grid(self):
        for name, key, lo, hi, step, value, unit in self._params():
            offset = (value - lo) / step
            self.assertAlmostEqual(offset, round(offset), places=6,
                                   msg="%s 的 %s 默认值 %s 不在步进格上" % (name, key, value))
            self.assertGreaterEqual(value, lo, name)
            self.assertLessEqual(value, hi, name)


class TestPalettes(unittest.TestCase):
    """§3.2 多套配色。"""

    def _theme_blocks(self) -> dict[str, str]:
        """实验室的配色住在共享文件里（--lab-*），页面外壳用不着自己的配色。"""
        return {m.group(1): m.group(2)
                for m in re.finditer(r'html\[data-theme="([a-z0-9_-]+)"\]\s*\{(.*?)\}', LAB_CSS, re.S)}

    def test_the_five_house_palettes(self):
        self.assertEqual(sorted(self._theme_blocks()), sorted(HOUSE_PALETTES))

    def test_every_palette_defines_the_same_variable_set(self):
        sets = [set(re.findall(r"(--[a-z0-9-]+):", body)) for body in self._theme_blocks().values()]
        self.assertTrue(sets)
        for variables in sets:
            self.assertEqual(variables, sets[0], "配色变量集不一致")

    def test_palettes_match_the_shared_header(self):
        """配色名要和 hub/shared/module-header.js 里的调色板一一对应。"""
        shared = set(re.findall(r"key: '([a-z]+)'", HEADER))
        self.assertEqual(shared, set(self._theme_blocks()))

    def test_no_hardcoded_colours_outside_the_theme_blocks(self):
        for name, source in (("math.css", CSS), ("lab.css", LAB_CSS)):
            body = re.sub(r'html\[data-theme="[a-z]+"\]\s*\{.*?\}', "", source, flags=re.S)
            self.assertEqual(re.findall(r"#[0-9a-fA-F]{3,8}\b", body), [],
                             "%s：颜色应该写在 [data-theme] 变量里" % name)


class TestPractice(unittest.TestCase):
    """练习题：按学段出题，标题和说明随学段变化。"""

    def _copy(self) -> str:
        block = re.search(r"var PRACTICE_COPY = \{(.*?)\n  \};", UI, re.S)
        self.assertIsNotNone(block, "math.js 里缺少 PRACTICE_COPY")
        return block.group(1)

    def test_every_stage_has_a_title_and_a_note_in_both_languages(self):
        copy = self._copy()
        for stage in STAGES:
            section = re.search(r"['\"]?%s['\"]?\s*:\s*\{(.*?)\n    \}" % stage, copy, re.S)
            self.assertIsNotNone(section, "缺少 %s 的练习文案" % stage)
            body = section.group(1)
            for lang in ("zh", "en"):
                pair = re.search(r"%s:\s*\{\s*title:\s*'([^']+)',\s*note:\s*'([^']+)'\s*\}" % lang, body)
                self.assertIsNotNone(pair, "%s 的 %s 文案不完整" % (stage, lang))
                self.assertTrue(pair.group(1).strip(), stage)
                self.assertTrue(pair.group(2).strip(), stage)

    def test_the_practice_follows_the_lab_stage(self):
        """练习区要按实验室当前的学段出题。"""
        # 参数顺序：第一个是随机源，第二个是学段。顺序写反会把学段字符串当函数调用，
        # 页面上直接报 "rng is not a function"，整个实验室都加载不出来。
        self.assertIn("Core.practiceQuestion(Math.random, practiceStage())", UI)
        self.assertIn("explorer.state", UI)
        self.assertIn("syncPracticeStage", UI)

    def test_the_heading_and_note_are_rewritten_when_the_language_changes(self):
        """切语言时标题和说明要跟着重画，否则还是另一种语言的学段名。"""
        self.assertIn("portal-lang-change", UI)
        self.assertIn("updatePracticeHeading", UI)
        self.assertIn("updatePracticeLanguage", UI)

    def test_the_page_has_the_heading_and_the_note(self):
        self.assertIn('id="mathPracticeHeading"', HTML)
        self.assertIn('id="mathPracticeNote"', HTML)


class TestPageStructure(unittest.TestCase):
    """页面结构与资源路径。"""

    def test_the_shared_header_controls_are_present(self):
        self.assertIn('id="portalHeaderControls"', HTML)
        self.assertIn("/shared/module-header.js", HTML)
        self.assertIn("/shared/module-header.css", HTML)

    def test_the_site_footer_is_loaded(self):
        self.assertIn("/shared/site-footer.js", HTML)

    def test_the_home_link_points_at_the_site_root(self):
        self.assertRegex(HTML, r'<a[^>]*href="/"[^>]*data-module-zh="返回主页"')

    def test_the_core_loads_before_the_ui(self):
        self.assertLess(HTML.index("math-core.js"), HTML.index("js/math.js"))

    def test_the_shared_lab_loads_before_the_module_script(self):
        """引擎先加载，模块脚本才能用它。"""
        self.assertLess(HTML.index("/shared/lab.js"), HTML.index("js/math.js"))
        self.assertLess(HTML.index("/shared/lab-render.js"), HTML.index("js/math.js"))

    def test_the_data_file_is_fetched_from_the_module_directory(self):
        self.assertIn("'data/functions.json'", UI)

    def test_every_element_the_script_uses_exists_in_the_markup(self):
        for element_id in set(re.findall(r"\$\('([A-Za-z][A-Za-z0-9]*)'\)", UI)):
            self.assertIn('id="%s"' % element_id, HTML, "脚本用了不存在的元素：%s" % element_id)

    def test_the_canvas_is_labelled_for_screen_readers(self):
        """画布由共享引擎创建，它要带 role 和 aria-label。"""
        self.assertIn("role", LAB_JS)
        self.assertIn("aria-label", LAB_JS)

    def test_progress_is_remembered_locally(self):
        """已浏览的知识点记在 localStorage 里（引擎负责），键名由本模块给出。"""
        self.assertIn("localStorage", LAB_JS)
        self.assertIn("math_seen_v1", UI)

    def test_the_module_loads_the_shared_lab(self):
        self.assertIn("/shared/lab.js", HTML)
        self.assertIn("/shared/lab-render.js", HTML)
        self.assertIn("/shared/lab.css", HTML)
        self.assertIn("LabExplorer", UI)

    def test_the_stage_buttons_match_the_data_order(self):
        """学段按钮的顺序要和数据里的 stages 一致（小学排在最前）。"""
        block = re.search(r"var STAGES = \[(.*?)\n  \];", UI, re.S)
        self.assertIsNotNone(block)
        ids = re.findall(r"id: '(\w+)'", block.group(1))
        self.assertEqual(ids, [s["id"] for s in DATA["stages"]])
        self.assertEqual(ids[0], "primary", "小学应该排在最前")


if __name__ == "__main__":
    unittest.main()
