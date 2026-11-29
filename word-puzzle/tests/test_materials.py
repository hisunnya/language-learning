"""音标 / 发音 / Word / PDF / 词表解析的测试。

跑法::

    python3 -m unittest discover -s tests -v

依赖外部工具的用例（poppler / tesseract / espeak-ng）在工具缺失时自动跳过。
"""
from __future__ import annotations

import io
import shutil
import struct
import sys
import tempfile
import unittest
import wave
import zipfile
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from server import docx, ipa, materials, pdf, tts, wordlist   # noqa: E402


class TestVocabularyMetadata(unittest.TestCase):
    def test_import_preserves_same_word_in_different_units_and_sections(self):
        rows = materials.parse_json('[{"unit":"Unit 1","en":"apple","cn":"苹果","text_section":"Text A","entry_type":"生词"},'
                                    '{"unit":"Unit 1","en":"apple","cn":"苹果","text_section":"Text B","entry_type":"new_word"},'
                                    '{"unit":"Unit 2","en":"apple","cn":"苹果"},'
                                    '{"unit":"Unit 2","en":"apple","cn":"苹果"}]')
        self.assertEqual(len(rows), 3)
        self.assertEqual([r.get("text_section", "") for r in rows], ["a", "b", ""])
        self.assertNotIn("entry_type", rows[-1])

    def test_optional_csv_columns_are_explicit_not_inherited_or_guessed(self):
        rows = materials.parse_csv("单元,英文,中文,课文,词条类型\nUnit 1,grass roots,基层,Text A,生词\n"
                                   ",New York,纽约,Text B,专有名词\n,go on,继续,,\n")
        self.assertEqual(rows[0]["entry_type"], "new_word")
        self.assertEqual(rows[1]["entry_type"], "proper_name")
        self.assertEqual(rows[2]["unit"], "Unit 1")
        self.assertNotIn("text_section", rows[2])
        self.assertEqual(materials.filter_words(rows, {"entry_type": "unclassified"}), [rows[2]])
        self.assertEqual(materials.filter_words(rows, {"text_section": "a", "entry_type": "new_word"}), [rows[0]])
        with self.assertRaises(materials.ParseError):
            materials.parse_csv("en,cn,text_section\napple,苹果,Text C\n")
        for value in (["a"], None, "A", "not-a-filter"):
            with self.assertRaises(materials.ParseError):
                materials.word_filters({"text_section": value})


# ---------------------------------------------------------------- 音标

class TestIPA(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.table = ipa.load_table()

    def test_table_loaded(self):
        self.assertGreater(len(self.table), 100_000)

    def test_arpabet_to_ipa(self):
        # 重音标记
        self.assertEqual(ipa.arpabet_to_ipa("HH AH0 L OW1"), "həlˈoʊ")
        # r 音
        self.assertEqual(ipa.arpabet_to_ipa("T IY1 CH ER0"), "tˈitʃɚ")
        # 长元音不写成英式的 ɑː
        self.assertEqual(ipa.arpabet_to_ipa("B AA1 R"), "bˈɑɹ")

    def test_british_to_american(self):
        self.assertEqual(ipa.to_american_spelling("colour"), "color")
        self.assertEqual(ipa.to_american_spelling("organise"), "organize")
        self.assertEqual(ipa.to_american_spelling("centre"), "center")
        # 已经是美式的词不受影响
        self.assertEqual(ipa.to_american_spelling("color"), "color")

    def test_lookup_american_discriminators(self):
        """典型英美分歧词必须是美式读音。"""
        cases = {
            "ask": "ˈæsk",         # 英式 /ɑːsk/
            "schedule": "skˈɛdʒʊl",  # 英式 /ˈʃɛdjuːl/
            "teacher": "tˈitʃɚ",   # 美式 r 音，英式 /ˈtiːtʃə/
            "orange": "ˈɔɹəndʒ",   # 英式 /ˈɒrɪndʒ/
            "class": "klˈæs",
            "water": "wˈɔtɚ",
            "hello": "həlˈoʊ",
            "bird": "bˈɝd",
            "want": "wˈɑnt",
        }
        for word, expected in cases.items():
            got = ipa.lookup(word, self.table)
            self.assertTrue(got, f"{word} 没有查到音标")
            self.assertEqual(got, f"/{expected}/", f"{word} 的音标不是美式")

    def test_lookup_no_british_length_marks(self):
        """生成的音标里不应出现英式的长音符号 ``:``。"""
        for word in ("ask", "teacher", "class", "water", "schedule", "about"):
            got = ipa.lookup(word, self.table)
            self.assertNotIn(":", got, f"{word} 的音标里有英式长音符号")

    def test_lookup_compound(self):
        got = ipa.lookup("schoolbag", self.table)
        self.assertTrue(got.startswith("/") and got.endswith("/"))

    def test_lookup_placeholder(self):
        got = ipa.lookup("sb", self.table)
        self.assertTrue(got, "占位符 sb 应该有音标")
        got = ipa.lookup("sth", self.table)
        self.assertTrue(got, "占位符 sth 应该有音标")

    def test_lookup_manual_proper_noun(self):
        got = ipa.lookup("Mount Huangshan", self.table)
        self.assertTrue(got, "专有名词应该有音标")

    def test_lookup_unknown_returns_empty(self):
        self.assertEqual(ipa.lookup("zzzqqqxxx", self.table), "")


# ---------------------------------------------------------------- 发音

class TestTTS(unittest.TestCase):
    def test_voice_is_american_neural_female(self):
        self.assertEqual(tts.voice(), "en-US-AriaNeural")

    def test_invalid_voice_falls_back(self):
        """配置被改坏时必须退回美式女声，不能读成别的语言。"""
        original = tts.DEFAULT_VOICE
        try:
            for bad in ("zh", "en-gb", "en-gb+f2", "en-us+f3", "de", ""):
                tts.DEFAULT_VOICE = bad
                self.assertEqual(tts.voice(), "en-US-AriaNeural")
        finally:
            tts.DEFAULT_VOICE = original

    def test_describe(self):
        d = tts.describe()
        self.assertIn("tts_voice", d)
        self.assertIn("tts_available", d)
        self.assertIn("tts_error", d)
        self.assertIn("tts_remote", d)

    def test_audio_content_type_detects_mp3_and_wav(self):
        self.assertEqual(tts.content_type(b"RIFF....WAVE"), "audio/wav")
        self.assertEqual(tts.content_type(b"ID3...."), "audio/mpeg")

    def test_synth_does_not_mix_edge_with_espeak_on_failure(self):
        with (mock.patch.object(tts, "find_edge_tts", return_value="edge-tts"),
              mock.patch.object(tts, "_synth_edge", return_value=None),
              mock.patch.object(tts, "_synth_espeak", return_value=b"RIFF local")
              as espeak):
            self.assertIsNone(tts.synth("apple"))
            espeak.assert_not_called()

    def test_batch_synth_uses_one_engine_and_fails_without_mixing(self):
        with (mock.patch.object(tts, "find_edge_tts", return_value="edge-tts"),
              mock.patch.object(tts, "_synth_edge", side_effect=[b"ID3 a", b"ID3 b"]),
              mock.patch.object(tts, "_synth_espeak") as espeak):
            got = tts.synth_many(["apple", "banana", "apple"])
            self.assertEqual(got, {"apple": b"ID3 a", "banana": b"ID3 b"})
            espeak.assert_not_called()

        with (mock.patch.object(tts, "find_edge_tts", return_value="edge-tts"),
              mock.patch.object(tts, "_synth_edge", side_effect=[b"ID3 a", None]),
              mock.patch.object(tts, "_synth_espeak") as espeak):
            with self.assertRaises(tts.SynthesisError):
                tts.synth_many(["apple", "banana"])
            espeak.assert_not_called()

    def test_batch_synth_uses_espeak_only_when_edge_is_absent(self):
        with (mock.patch.object(tts, "find_edge_tts", return_value=None),
              mock.patch.object(tts, "find_espeak", return_value="espeak-ng"),
              mock.patch.object(tts, "_synth_espeak",
                                side_effect=[b"RIFF a", b"RIFF b"]) as espeak):
            got = tts.synth_many(["apple", "banana"])
            self.assertEqual(got, {"apple": b"RIFF a", "banana": b"RIFF b"})
            self.assertEqual(espeak.call_count, 2)

    @unittest.skipUnless(tts.find_espeak(), "没装 espeak-ng")
    def test_espeak_fallback_returns_wav(self):
        data = tts._synth_espeak("apple")
        self.assertTrue(data, "espeak-ng 应该能合成音频")
        self.assertEqual(data[:4], b"RIFF")
        self.assertEqual(data[8:12], b"WAVE")

    @unittest.skipUnless(tts.find_espeak(), "没装 espeak-ng")
    def test_espeak_fallback_is_female_by_pitch(self):
        f0 = _measure_f0(tts._synth_espeak(
            "the quick brown fox jumps over the lazy dog"))
        self.assertIsNotNone(f0, "测不出基频")
        # 女声通常在 160~250 Hz，男声在 80~130 Hz
        self.assertGreater(f0, 145, f"基频 {f0:.0f} Hz 偏低，可能不是女声")


def _measure_f0(wav_bytes: bytes) -> float | None:
    """粗略测一下 WAV 的基频（自相关法），只用来判断高/低。"""
    if not wav_bytes:
        return None
    with wave.open(io.BytesIO(wav_bytes)) as w:
        sr = w.getframerate()
        raw = w.readframes(w.getnframes())
        channels = w.getnchannels()
    samples = struct.unpack("<%dh" % (len(raw) // 2), raw)
    if channels > 1:
        samples = samples[::channels]
    frame = int(sr * 0.04)
    values = []
    for off in range(0, len(samples) - frame, frame):
        seg = samples[off:off + frame]
        rms = (sum(x * x for x in seg) / len(seg)) ** 0.5
        if rms < 1200:
            continue
        best, best_lag = 0.0, 0
        for lag in range(int(sr / 350), int(sr / 70)):
            acc = 0
            for i in range(0, frame - lag, 2):
                acc += seg[i] * seg[i + lag]
            if acc > best:
                best, best_lag = acc, lag
        if best_lag:
            values.append(sr / best_lag)
    if not values:
        return None
    values.sort()
    return values[len(values) // 2]


# ---------------------------------------------------------------- 词表解析

class TestWordlist(unittest.TestCase):
    def test_tab_separated(self):
        entries = wordlist.parse_lines(["apple\t苹果", "banana\t香蕉"])
        self.assertEqual([e["en"] for e in entries], ["apple", "banana"])
        self.assertEqual([e["cn"] for e in entries], ["苹果", "香蕉"])

    def test_unit_header(self):
        entries = wordlist.parse_lines([
            "Unit 1",
            "apple\t苹果",
            "Unit 2",
            "banana\t香蕉",
        ])
        self.assertEqual(entries[0]["unit"], "Unit 1")
        self.assertEqual(entries[1]["unit"], "Unit 2")

    def test_chinese_unit_header(self):
        entries = wordlist.parse_lines([
            "第一单元",
            "apple 苹果",
            "第二单元",
            "banana 香蕉",
        ])
        self.assertEqual(entries[0]["unit"], "第一单元")
        self.assertEqual(entries[1]["unit"], "第二单元")

    def test_ipa_and_pos(self):
        entries = wordlist.parse_lines(["apple /ˈæpl/ n. 苹果"])
        self.assertEqual(entries[0]["en"], "apple")
        self.assertEqual(entries[0]["ipa"], "/ˈæpl/")
        self.assertEqual(entries[0]["pos"], "n.")
        self.assertEqual(entries[0]["cn"], "苹果")

    def test_bracket_ipa(self):
        entries = wordlist.parse_lines(["apple [ˈæpl] 苹果"])
        self.assertEqual(entries[0]["ipa"], "/ˈæpl/")

    def test_no_english_leak_into_chinese(self):
        """``苹果apple`` 这种写法中文里不能混进英文。"""
        entries = wordlist.parse_lines(["苹果apple", "香蕉banana"])
        self.assertEqual(entries[0]["cn"], "苹果")
        self.assertEqual(entries[0]["en"], "apple")

    def test_pos_not_treated_as_english(self):
        """``n.`` / ``v.`` 是词性，不是单词。"""
        entries = wordlist.parse_lines(["apple n. 苹果", "run v. 跑"])
        self.assertEqual([e["en"] for e in entries], ["apple", "run"])

    def test_two_column_fallback(self):
        """英文列和中文列分开时按顺序配对。"""
        entries = wordlist.parse_lines([
            "apple", "banana", "orange",
            "苹果", "香蕉", "橙子",
        ])
        self.assertEqual([e["en"] for e in entries], ["apple", "banana", "orange"])
        self.assertEqual([e["cn"] for e in entries], ["苹果", "香蕉", "橙子"])

    def test_empty_input(self):
        self.assertEqual(wordlist.parse_lines([]), [])
        self.assertEqual(wordlist.parse_lines(["", "   "]), [])

    def test_scanned_glossary_headwords_and_multiline_chinese(self):
        text = (
            "▲ triumph /traɪəmf/ n. [C] an important victory\t"
            "▲ comprehensive /kəmprɪˈhensɪv/ a. complete and necessary\n"
            "or success after a difficult struggle（尤指苦战后\t"
            "全面的；综合的；包罗万象的\n"
            "获得的）胜利，成功，成就\t"
        )
        words = wordlist.parse_glossary_text(text)
        self.assertEqual([word["en"] for word in words],
                         ["triumph", "comprehensive"])
        self.assertIn("胜利", words[0]["cn"])
        self.assertIn("全面的", words[1]["cn"])

    def test_scanned_glossary_handles_missing_bullet_and_poppler_columns(self):
        text = (
            "triumph /traɪəmf/ n. [C] important victory    "
            "comprehensive /kəmprɪˈhensɪv/ a. complete\n"
            "（尤指苦战后获得的）胜利    全面的；综合的"
        )
        words = wordlist.parse_glossary_text(text)
        self.assertEqual([word["en"] for word in words],
                         ["triumph", "comprehensive"])
        self.assertIn("苦战后获得的", words[0]["cn"])
        self.assertIn("胜利", words[0]["cn"])
        self.assertIn("全面的", words[1]["cn"])
        self.assertIn("综合的", words[1]["cn"])


# ---------------------------------------------------------------- Word

# 老师第一次真正上传的 Word（10 个词）：括号、省略号、英文逗号、「 / 」备选以前都会把中文截掉
TEACHER_LINES = [
    "domesticated （动物）驯化的，(植物)人工培养的",
    "sterile (生物)不育的，(土地)贫瘠的",
    " nutritious (食物)有营养的，营养丰富的",
    " tolerant 能耐...的",
    "work on sth. 从事；致力于",
    "lift...out of... 使...摆脱，免受...",
    "turn one’s attention to sth. / sb. 开始关注",
    "as well as （除...之外）也，还",
    "talk of . 谈到...",
    "speak for itself / themselves 不言而喻；不辩自明",
]
TEACHER_EXPECTED = [
    ("domesticated", "（动物）驯化的，(植物)人工培养的"),
    ("sterile", "(生物)不育的，(土地)贫瘠的"),
    ("nutritious", "(食物)有营养的，营养丰富的"),
    ("tolerant", "能耐…的"),
    ("work on sth", "从事；致力于"),
    ("lift … out of …", "使…摆脱，免受…"),
    ("turn one’s attention to sth / sb", "开始关注"),
    ("as well as", "（除…之外）也，还"),
    ("talk of", "谈到…"),
    ("speak for itself / themselves", "不言而喻；不辩自明"),
]


class TestMeaningsKeepTheirPunctuation(unittest.TestCase):
    def pairs(self, lines):
        return [(e["en"], e["cn"]) for e in wordlist.parse_lines(lines)]

    def test_the_teachers_ten_words_come_out_whole(self):
        self.assertEqual(self.pairs(TEACHER_LINES), TEACHER_EXPECTED)

    def test_the_same_through_a_real_docx(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "t.docx"
            _make_docx(path, TEACHER_LINES, [])
            fmt, words = materials.parse_material("词表.docx", path.read_bytes())
        self.assertEqual(fmt, "docx")
        self.assertEqual([(w["en"], w["cn"]) for w in words], TEACHER_EXPECTED)

    def test_brackets_are_kept_when_paired_and_dropped_when_not(self):
        self.assertEqual(self.pairs(["apple （水果）苹果"]), [("apple", "（水果）苹果")])
        self.assertEqual(self.pairs(["apple (苹果)"]), [("apple", "苹果")], "整条被一对括号包住：去掉这一层")
        self.assertEqual(self.pairs(["apple 苹果）"]), [("apple", "苹果")], "没有配对的闭括号去掉")
        self.assertEqual(self.pairs(["apple （苹果"]), [("apple", "苹果")], "没有配对的开括号去掉")

    def test_a_meaning_split_by_a_space_is_joined_not_cut(self):
        self.assertEqual(self.pairs(["apple 苹果 一种水果"]), [("apple", "苹果 一种水果")])

    def test_english_ascii_punctuation_inside_a_meaning_stays(self):
        self.assertEqual(self.pairs(["apple 苹果,水果;食品"]), [("apple", "苹果,水果;食品")])

    def test_older_layouts_still_split_correctly(self):
        self.assertEqual(self.pairs(["apple 苹果 orange 橙子"]), [("apple", "苹果"), ("orange", "橙子")])    # 一行两组
        self.assertEqual(self.pairs(["苹果 apple"]), [("apple", "苹果")])                                      # 中文在前
        self.assertEqual(self.pairs(["苹果apple"]), [("apple", "苹果")])
        self.assertEqual(self.pairs(["1. apple 苹果"]), [("apple", "苹果")])                                   # 序号
        self.assertEqual([e["ipa"] for e in wordlist.parse_lines(["apple /ˈæpl/ n. 苹果"])], ["/ˈæpl/"])       # 音标、词性

    def test_trailing_noise_is_still_trimmed(self):
        self.assertEqual(self.pairs(["apple 苹果。"]), [("apple", "苹果")])
        self.assertEqual(self.pairs(["apple 苹果 ,"]), [("apple", "苹果")])


def _make_docx(path: Path, paragraphs: list[str], tables: list[list[list[str]]]) -> None:
    """造一个最小可用的 .docx（OOXML 是 zip + xml）。"""
    W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
    body = []
    for p in paragraphs:
        body.append(
            f"<w:p><w:r><w:t xml:space=\"preserve\">{p}</w:t></w:r></w:p>"
        )
    for rows in tables:
        cells = []
        for row in rows:
            tcs = "".join(
                f"<w:tc><w:p><w:r><w:t>{c}</w:t></w:r></w:p></w:tc>"
                for c in row
            )
            cells.append(f"<w:tr>{tcs}</w:tr>")
        body.append(f"<w:tbl>{''.join(cells)}</w:tbl>")
    document = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        f"<w:document {W}><w:body>{''.join(body)}</w:body></w:document>"
    )
    content_types = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/>'
        '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
        "</Types>"
    )
    rels = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" '
        'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" '
        'Target="word/document.xml"/>'
        "</Relationships>"
    )
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", content_types)
        z.writestr("_rels/.rels", rels)
        z.writestr("word/document.xml", document)


class TestDocx(unittest.TestCase):
    def setUp(self) -> None:
        import tempfile
        self.tmp = tempfile.TemporaryDirectory()
        self.path = Path(self.tmp.name) / "test.docx"

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_paragraphs(self):
        _make_docx(self.path, ["Unit 1", "apple\t苹果", "banana\t香蕉"], [])
        self.assertTrue(docx.is_docx(self.path.read_bytes()))
        lines = docx.docx_to_lines(self.path.read_bytes())
        self.assertIn("apple\t苹果", lines)

    def test_tables(self):
        _make_docx(self.path, [], [[["apple", "苹果"], ["banana", "香蕉"]]])
        lines = docx.docx_to_lines(self.path.read_bytes())
        self.assertIn("apple\t苹果", lines)
        self.assertIn("banana\t香蕉", lines)

    def test_parse_to_entries(self):
        _make_docx(self.path, ["Unit 1", "apple\t苹果"], [])
        entries = wordlist.parse_lines(docx.docx_to_lines(self.path.read_bytes()))
        self.assertEqual(entries[0]["en"], "apple")
        self.assertEqual(entries[0]["cn"], "苹果")
        self.assertEqual(entries[0]["unit"], "Unit 1")

    def test_legacy_doc_rejected(self):
        """老式 .doc 是 OLE2 复合文档，要明确提示另存为 .docx。"""
        self.assertTrue(docx.is_legacy_doc(b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1" + b"\x00" * 64))
        with self.assertRaises(Exception) as ctx:
            docx.doc_magic_check(b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1" + b"\x00" * 64)
        self.assertIn("docx", str(ctx.exception).lower())


# ---------------------------------------------------------------- PDF

class TestPDF(unittest.TestCase):
    def test_describe(self):
        d = pdf.describe()
        self.assertIn("pdf_text_tool", d)
        self.assertIn("pdf_ocr_available", d)

    def test_too_large_rejected(self):
        with self.assertRaises(Exception):
            pdf.pdf_to_text(b"%PDF-1.7\n" + b"0" * (pdf.MAX_BYTES + 1))

    def test_scanned_pdf_retries_ocr_when_text_has_no_entries(self):
        raw = b"%PDF-1.4 fake scan"
        with (mock.patch.object(pdf, "pdf_candidates", side_effect=[
                  [("page heading only", "builtin")],
                  [("dignity 尊严", "ocr-psm6")],
              ]) as candidates,
              mock.patch.object(pdf, "has_ocr", return_value=True)):
            words = materials.parse_pdf(raw)
        self.assertEqual(words[0]["en"], "dignity")
        self.assertEqual(words[0]["cn"], "尊严")
        self.assertTrue(candidates.call_args_list[1].kwargs["force_ocr"])

    def test_force_ocr_tries_dense_and_sparse_layout_modes(self):
        with mock.patch.object(pdf, "_ocr",
                               return_value=[(6, "dignity 尊严"),
                                             (11, "dignity 尊严")]) as ocr:
            candidates = pdf.pdf_candidates(b"%PDF-1.4 fake scan", force_ocr=True)
        self.assertEqual(candidates, [
            ("dignity 尊严", "ocr-psm6"),
            ("dignity 尊严", "ocr-psm11"),
        ])
        self.assertEqual(ocr.call_args.args[1], (6, 11))

    def test_garbage_does_not_hang(self):
        """坏文件不能把解析线程卡死（以前正则回溯是平方级）。"""
        import time
        data = b"%PDF-1.7\n" + b"0" * 800_000
        t0 = time.time()
        try:
            pdf.pdf_to_text(data)
        except Exception:
            pass
        self.assertLess(time.time() - t0, 10, "解析坏 PDF 太慢了")

    def test_reconstruct_rows_pairs_columns(self):
        """OCR 的词 + 坐标 → 同一行的英文和中文要配成一对。"""
        #            top, bottom, left, right, text
        rows = [
            [(100, 140, 200, 260, "apple"), (104, 144, 700, 760, "苹果")],
            [(200, 240, 200, 300, "banana"), (204, 244, 700, 760, "香蕉")],
        ]
        out = pdf._reconstruct_rows(rows, tol=40.0)
        self.assertEqual(out[0], "apple\t苹果")
        self.assertEqual(out[1], "banana\t香蕉")

    def test_reconstruct_rows_keeps_same_line_together(self):
        """同一行里挨得近的词用空格隔开，不拆列。"""
        rows = [
            [(100, 140, 200, 260, "Unit"), (100, 140, 270, 300, "1")],
        ]
        out = pdf._reconstruct_rows(rows, tol=40.0)
        self.assertEqual(out[0], "Unit 1")


@unittest.skipUnless(shutil.which("pdftotext"), "没装 poppler-utils")
class TestPDFWithPoppler(unittest.TestCase):
    def test_text_pdf(self):
        """用 poppler 抽取文字版 PDF。"""
        import subprocess
        import tempfile
        tmp = Path(tempfile.mkdtemp())
        try:
            # 用 python 生成一个最小 PDF（内容流未压缩）
            content = b"BT /F1 12 Tf 72 720 Td (Unit 1) Tj ET"
            objs = []
            objs.append(b"<< /Type /Catalog /Pages 2 0 R >>")
            objs.append(b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>")
            objs.append(
                b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
                b"/Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>"
            )
            objs.append(b"<< /Length " + str(len(content)).encode() + b" >>\nstream\n"
                        + content + b"\nendstream")
            objs.append(
                b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"
            )
            out = bytearray(b"%PDF-1.4\n")
            offsets = []
            for i, body in enumerate(objs, start=1):
                offsets.append(len(out))
                out += f"{i} 0 obj\n".encode() + body + b"\nendobj\n"
            xref = len(out)
            out += f"xref\n0 {len(objs) + 1}\n".encode()
            out += b"0000000000 65535 f \n"
            for off in offsets:
                out += f"{off:010d} 00000 n \n".encode()
            out += (f"trailer\n<< /Size {len(objs) + 1} /Root 1 0 R >>\n"
                    f"startxref\n{xref}\n%%EOF\n").encode()
            pdf_path = tmp / "t.pdf"
            pdf_path.write_bytes(bytes(out))

            data = pdf_path.read_bytes()
            text, engine = pdf.pdf_to_text(data)
            self.assertIn("Unit 1", text)
            self.assertIn(engine, ("pdftotext", "builtin", "ocr"))
        finally:
            shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    unittest.main()
