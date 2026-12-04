"""每日话题分龄话题集的结构和覆盖范围。"""
from __future__ import annotations

import ast
import json
import re
import shutil
import subprocess
import unittest
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
APP = ROOT / "topic-app"


def export_array(path: Path, export_name: str) -> list[dict]:
    source = path.read_text(encoding="utf-8")
    marker = f"export const {export_name} ="
    start = source.index(marker) + len(marker)
    while source[start].isspace():
        start += 1
    payload = source[start:source.index("];", start) + 1]
    payload = re.sub(r'([,{]\s*)(id|level|category|topic|hint)(\s*:)',
                     r'\1"\2"\3', payload)
    value = json.loads(payload)
    return value


class TestTopicSets(unittest.TestCase):
    def test_existing_and_supplemental_ids_are_unique(self):
        original = export_array(APP / "topics.js", "TOPICS")
        added = export_array(APP / "supplemental_topics.js", "SUPPLEMENTAL_TOPICS")
        ids = [topic["id"] for topic in original + added]
        self.assertEqual(len(ids), len(set(ids)))

    def test_supplemental_sets_cover_all_audiences(self):
        added = export_array(APP / "supplemental_topics.js", "SUPPLEMENTAL_TOPICS")
        counts = Counter(topic["level"] for topic in added)
        self.assertEqual(counts, {"primary": 30, "middle": 30, "high": 30, "university": 30})

    def test_every_audience_has_topics_and_owns_its_id_range(self):
        original = export_array(APP / "topics.js", "TOPICS")
        added = export_array(APP / "supplemental_topics.js", "SUPPLEMENTAL_TOPICS")
        by_level = Counter(topic["level"] for topic in added)
        for level in ("primary", "middle", "high", "university"):
            self.assertGreater(by_level[level], 0, f"学段 {level} 没有补充话题")
        # 各学段（补充集 + 基础集按默认初中计算）的 id 不能互相撞车
        seen = {}
        for topic in original + added:
            level = topic.get("level", "middle")
            self.assertNotIn(topic["id"], seen,
                             f"id {topic['id']} 同时出现在 {seen.get(topic['id'])} 和 {level}")
            seen[topic["id"]] = level
        # 小学生话题用独立的 id 段，和另外三个学段不重叠
        primary_ids = {topic["id"] for topic in added if topic["level"] == "primary"}
        other_ids = {topic["id"] for topic in added if topic["level"] != "primary"}
        self.assertFalse(primary_ids & other_ids, "小学生话题的 id 和其它学段撞了")

    def test_audience_tabs_cover_every_level(self):
        html = (APP / "index.html").read_text(encoding="utf-8")
        js = (APP / "app.js").read_text(encoding="utf-8")
        for level in ("primary", "middle", "high", "university"):
            self.assertIn(f'data-audience="{level}"', html, f"页面上缺少学段按钮 {level}")
        self.assertIn("'primary'", js, "app.js 的学段白名单里没有 primary")

    def test_every_topic_has_a_category_and_useful_hints(self):
        original = export_array(APP / "topics.js", "TOPICS")
        added = export_array(APP / "supplemental_topics.js", "SUPPLEMENTAL_TOPICS")
        for topic in original + added:
            self.assertTrue(topic["category"].strip())
            self.assertTrue(topic["topic"].strip())
            self.assertTrue(topic["hint"].startswith("参考方向："))
            self.assertGreaterEqual(len(re.findall(r"(?m)^- ", topic["hint"])), 3)

    def test_middle_school_is_the_default_audience(self):
        html = (APP / "index.html").read_text(encoding="utf-8")
        js = (APP / "app.js").read_text(encoding="utf-8")
        self.assertIn('data-audience="middle" aria-pressed="true"', html)
        self.assertIn("storage.get(STORAGE_KEYS.level, 'middle')", js)

    def test_every_topic_and_prompt_has_an_english_translation(self):
        topics = (export_array(APP / "topics.js", "TOPICS")
                  + export_array(APP / "supplemental_topics.js", "SUPPLEMENTAL_TOPICS"))
        source = (APP / "topics-en.js").read_text(encoding="utf-8")
        categories = ast.literal_eval("{" + source.split("export const EN_CATEGORIES = {", 1)[1].split("};", 1)[0] + "}")
        translations = {
            int(match.group(1)): ast.literal_eval(match.group(2))
            for match in re.finditer(r"(?m)^\s+(\d+): (\[.*\]),$", source)
        }
        self.assertEqual(set(translations), {topic["id"] for topic in topics})
        self.assertEqual(set(categories), {topic["category"] for topic in topics})
        for topic in topics:
            values = translations[topic["id"]]
            self.assertEqual(len(values), 1 + len(re.findall(r"(?m)^- ", topic["hint"])),
                             f"话题 {topic['id']} 参考方向数量不一致")
            for value in values + [categories[topic["category"]]]:
                self.assertTrue(value.strip())
                self.assertNotRegex(value, r"[\u4e00-\u9fff]")

    @unittest.skipUnless(shutil.which("node"), "本机没有 node，跳过页面行为测试")
    def test_switching_language_preserves_topic_hints_and_points(self):
        result = subprocess.run(
            [shutil.which("node"), str(ROOT / "tests/js/topic_i18n.test.cjs")],
            capture_output=True, text=True, timeout=30,
        )
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)


if __name__ == "__main__":
    unittest.main()
