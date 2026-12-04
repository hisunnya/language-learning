#!/usr/bin/env python3
"""把 data/raw/ 下的原始词表整理成 data/pep_curriculum.json（内置题库种子）。

原始数据来源
------------
* 小学：``DennisGuo/ps-english`` 的 ``public/data/words/vocabulary.json``
  （整理自人教版 PEP 小学英语课本，词条含 grade / semester / unit / english / chinese /
  partOfSpeech）
* 初中：``henry1786580051-lang/english-test`` 的 ``src/data/grade{7a,7b,8a,8b,9}.json``
  （整理自人教版 PEP 初中英语课本，词条含 unit / english / chinese / partOfSpeech）
* 高中：``lfcypo/pep-senior-eng-vocab-json`` 的 ``vocabulary.json``
  （人教版普通高中英语新教材七册词表，词条含 book / unit / english / meanings）

三者都已随仓库放进 ``data/raw/``，本脚本只做整理，不联网。

> 小学来源里也有一个 ``phonetic`` 字段，但那是英式 / 混合音标，本仓库**不用**，
> 收录进 ``data/raw/pep_primary.json`` 时已经去掉。音标一律用下面的美式音标表。

可选：音标
----------
脚本会从 **美式音标表** ``data/raw/us_ipa.tsv`` 补齐音标。
该表由 CMU Pronouncing Dictionary（美式发音）生成，见
``tools/build_ipa_table.py``。

> 注意：这里**不用** ECDICT 的 ``phonetic`` 字段——那个是英式音标
> （``/ˈɒrɪndʒ/``、``/ˈdɔː/``），跟本项目要求的「美语」不符。

用法::

    python3 tools/build_seed_data.py                # 生成 data/pep_curriculum.json
    python3 tools/build_ipa_table.py --cmudict PATH # 重新生成美式音标表
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from server import ipa as ipa_mod  # noqa: E402

RAW = ROOT / "data" / "raw"
OUT = ROOT / "data" / "pep_curriculum.json"

# ---------------------------------------------------------------- 小学

# 人教版 PEP 小学英语三～六年级，共 8 册（每年级上下册）。
# 来源数据里 semester 是 1 / 2，这里对上册 / 下册。
PRIMARY_BOOKS = [
    ("3a", 3, "三年级", "上册", 1),
    ("3b", 3, "三年级", "下册", 2),
    ("4a", 4, "四年级", "上册", 1),
    ("4b", 4, "四年级", "下册", 2),
    ("5a", 5, "五年级", "上册", 1),
    ("5b", 5, "五年级", "下册", 2),
    ("6a", 6, "六年级", "上册", 1),
    ("6b", 6, "六年级", "下册", 2),
]

# ---------------------------------------------------------------- 初中

# 人教版 PEP 初中英语共 5 册。来源数据里九年级是「全一册」，
# 这里按 Unit 1–7 / Unit 8–14 拆成上下册（该划分写进 JSON 的 split_note 字段，
# 需要改成别的划分只改这个常量即可）。
JUNIOR_BOOKS = [
    ("7a", "七年级", "上册", "七年级上册"),
    ("7b", "七年级", "下册", "七年级下册"),
    ("8a", "八年级", "上册", "八年级上册"),
    ("8b", "八年级", "下册", "八年级下册"),
]

GRADE9_SPLIT = (7, 7)  # 上册 Unit 1–7，下册 Unit 8–14

# ---------------------------------------------------------------- 高中

# 人教版普通高中英语新教材七册 → 年级 / 学期
SENIOR_BOOKS = [
    ("必修第一册", "高一", "上册"),
    ("必修第二册", "高一", "下册"),
    ("必修第三册", "高二", "上册"),
    ("选必修第一册", "高二", "下册"),
    ("选必修第二册", "高三", "上册"),
    ("选必修第三册", "高三", "下册"),
    ("选必修第四册", "高三", "下册"),
]


def slug(text: str) -> str:
    out = []
    for ch in text.strip().lower():
        if ch.isalnum() and ch.isascii():
            out.append(ch)
        elif ch in " -_":
            out.append("-")
    s = "".join(out)
    while "--" in s:
        s = s.replace("--", "-")
    return s.strip("-")


def unit_sort_key(name: str):
    """Unit 10 要排在 Unit 2 后面；非 Unit 开头的（Welcome Unit 等）排在最前。"""
    digits = ""
    for ch in name:
        if ch.isdigit():
            digits += ch
        elif digits:
            break
    if not digits:
        return (0, 0, name)
    return (1, int(digits), name)


def clean_cn(text: str) -> str:
    return " ".join(str(text).split()).strip()


def norm_primary() -> list[dict]:
    """人教版 PEP 小学英语三～六年级，上下册共 8 册。

    来源是一张平表（每条带 grade / semester / unit），这里按册分组：
    * 缺英文或缺中文释义的条目丢掉；
    * 同一册里英文重复（小写比较）的只留第一次出现的；
    * 单元名上游只有数字，这里统一写成 ``Unit N``。
    """
    path = RAW / "pep_primary.json"
    if not path.exists():
        sys.stderr.write(f"!! 缺少 {path}\n")
        return []

    raw = json.loads(path.read_text(encoding="utf-8"))
    buckets: dict[tuple[int, int], dict[int, list[dict]]] = {}
    for item in raw.get("words", []):
        try:
            grade = int(item.get("grade"))
            semester = int(item.get("semester"))
            unit = int(item.get("unit"))
        except (TypeError, ValueError):
            continue
        en = str(item.get("english", "")).strip()
        cn = clean_cn(item.get("chinese", ""))
        if not en or not cn:
            continue
        buckets.setdefault((grade, semester), {}).setdefault(unit, []).append({
            "en": en,
            "cn": cn,
            "pos": str(item.get("partOfSpeech") or "").strip(),
            "ipa": "",
        })

    volumes = []
    for key, grade_no, grade, term, semester in PRIMARY_BOOKS:
        unit_map = buckets.get((grade_no, semester), {})
        units = []
        seen: set[str] = set()
        for unit_no in sorted(unit_map):
            words = []
            for w in unit_map[unit_no]:
                low = w["en"].lower()
                if low in seen:          # 同一册里同一个英文只留第一次出现的
                    continue
                seen.add(low)
                words.append(w)
            if words:
                units.append({"name": f"Unit {unit_no}", "words": words})
        if not units:
            continue
        volumes.append({
            "key": f"primary-{key}",
            "name": f"{grade}{term}",
            "stage": "小学",
            "grade": grade,
            "grade_key": f"p{grade_no}",   # 和初中九年级的 "j9" 一个路子：中文年级名 slug 出来是空的
            "term": term,
            "book": f"{grade}{term}",
            "split_note": "",
            "units": units,
        })
    return volumes


def norm_junior() -> list[dict]:
    volumes = []
    for key, grade, term, display in JUNIOR_BOOKS:
        path = RAW / f"pep_junior_{key}.json"
        if not path.exists():
            sys.stderr.write(f"!! 缺少 {path}\n")
            continue
        raw = json.loads(path.read_text(encoding="utf-8"))
        units = []
        for unit in raw.get("units", []):
            words = []
            for w in unit.get("words", []):
                en = str(w.get("english", "")).strip()
                cn = clean_cn(w.get("chinese", ""))
                if not en or not cn:
                    continue
                words.append({
                    "en": en,
                    "cn": cn,
                    "pos": (w.get("partOfSpeech") or "").strip(),
                    "ipa": "",
                })
            if words:
                units.append({
                    "name": unit.get("unit", "").strip() or "Unit",
                    "words": words,
                })
        units.sort(key=lambda u: unit_sort_key(u["name"]))
        volumes.append({
            "key": f"junior-{key}",
            "name": display,
            "stage": "初中",
            "grade": grade,
            "grade_key": slug(grade),
            "term": term,
            "book": display,
            "split_note": "",
            "units": units,
        })

    # 九年级全一册 → 上册 / 下册
    path = RAW / "pep_junior_9.json"
    if path.exists():
        raw = json.loads(path.read_text(encoding="utf-8"))
        all_units = []
        for unit in raw.get("units", []):
            words = []
            for w in unit.get("words", []):
                en = str(w.get("english", "")).strip()
                cn = clean_cn(w.get("chinese", ""))
                if not en or not cn:
                    continue
                words.append({
                    "en": en,
                    "cn": cn,
                    "pos": (w.get("partOfSpeech") or "").strip(),
                    "ipa": "",
                })
            if words:
                all_units.append({
                    "name": unit.get("unit", "").strip() or "Unit",
                    "words": words,
                })
        all_units.sort(key=lambda u: unit_sort_key(u["name"]))
        n_up = GRADE9_SPLIT[0]
        note = ("来源教材为「人教版九年级全一册」，本仓库按 Unit 1–{} / Unit {}–{} "
                "拆为上、下两册。".format(n_up, n_up + 1, len(all_units)))
        for term, units in (("上册", all_units[:n_up]), ("下册", all_units[n_up:])):
            volumes.append({
                "key": f"junior-9{term[0]}",
                "name": f"九年级{term}",
                "stage": "初中",
                "grade": "九年级",
                "grade_key": "j9",
                "term": term,
                "book": "九年级全一册",
                "split_note": note,
                "units": units,
            })
    return volumes


def norm_senior() -> list[dict]:
    path = RAW / "pep_senior.json"
    if not path.exists():
        sys.stderr.write(f"!! 缺少 {path}\n")
        return []
    raw = json.loads(path.read_text(encoding="utf-8"))
    buckets: dict[tuple[str, str], dict] = {}
    for item in raw:
        book = str(item.get("book", "")).strip()
        unit = str(item.get("unit", "")).strip() or "Unit"
        en = str(item.get("english", "")).strip()
        meanings = item.get("meanings") or []
        cn = "；".join(clean_cn(m.get("chinese", "")) for m in meanings
                       if clean_cn(m.get("chinese", "")))
        pos = " ".join(sorted({str(m.get("pos", "")).strip()
                               for m in meanings if m.get("pos")}))
        if not en or not cn:
            continue
        for book_name, grade, term in SENIOR_BOOKS:
            if book_name == book:
                break
        else:
            sys.stderr.write(f"!! 未映射的册次: {book}\n")
            continue
        bucket = buckets.setdefault((book_name, grade, term), {
            "units": {},
            "order": [],
        })
        if unit not in bucket["units"]:
            bucket["units"][unit] = []
            bucket["order"].append(unit)
        bucket["units"][unit].append({
            "en": en,
            "cn": cn,
            "pos": pos,
            "ipa": "",
        })

    volumes = []
    for book_name, grade, term in SENIOR_BOOKS:
        bucket = buckets.get((book_name, grade, term))
        if not bucket:
            continue
        units = [{"name": u, "words": bucket["units"][u]} for u in bucket["order"]]
        units.sort(key=lambda u: unit_sort_key(u["name"]))
        volumes.append({
            "key": f"senior-{slug(book_name)}",
            "name": book_name,
            "stage": "高中",
            "grade": grade,
            "grade_key": slug(grade),
            "term": term,
            "book": book_name,
            "split_note": "",
            "units": units,
        })
    return volumes


# ---------------------------------------------------------------- 音标

def load_ipa(path: Path) -> dict:
    """载入美式音标表，形如 ``/ˈtrɪʌmf/``。

    表由 ``tools/build_ipa_table.py`` 从 CMUdict 生成。
    """
    if not path.exists():
        return {}
    table: dict = {}
    with path.open(encoding="utf-8") as fh:
        for line in fh:
            line = line.rstrip("\n")
            if not line or "\t" not in line:
                continue
            word, ph = line.split("\t", 1)
            word = word.strip().lower()
            ph = ph.strip()
            if word and ph:
                table.setdefault(word, ph)
    return table


def apply_ipa(volumes: list[dict], ipa: dict) -> int:
    """给词条补音标。查不到就留空（游戏里不显示音标也能玩）。"""
    hit = 0
    total = 0
    for vol in volumes:
        for unit in vol["units"]:
            for w in unit["words"]:
                total += 1
                ph = ipa_mod.lookup(w["en"], ipa)
                if ph:
                    w["ipa"] = ph
                    hit += 1
    return hit, total


# ---------------------------------------------------------------- main

def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--ipa", default="",
                    help="美式音标表路径（默认 data/raw/us_ipa.tsv）")
    args = ap.parse_args()

    volumes = norm_primary() + norm_junior() + norm_senior()
    if not volumes:
        sys.stderr.write("没有解析到任何词表\n")
        return 1

    table_path = Path(args.ipa) if args.ipa else (RAW / "us_ipa.tsv")
    ipa = load_ipa(table_path)
    hit, total = apply_ipa(volumes, ipa)

    doc = {
        "meta": {
            "title": "人教版 PEP 英语词汇（小学 + 初中 + 高中）",
            "generated": "2026-11-04",
            "word_total": sum(len(u["words"]) for v in volumes for u in v["units"]),
            "unit_total": sum(len(v["units"]) for v in volumes),
            "ipa_coverage": f"{hit}/{total}",
            "sources": [
                {
                    "name": "人教版 PEP 小学英语课本词汇（三～六年级）",
                    "repo": "DennisGuo/ps-english",
                    "path": "public/data/words/vocabulary.json",
                    "license": "见原仓库",
                    "note": "整理自人教版课本，词条含 grade/semester/unit/english/chinese/partOfSpeech",
                },
                {
                    "name": "人教版 PEP 初中英语课本词汇",
                    "repo": "henry1786580051-lang/english-test",
                    "path": "src/data/grade{7a,7b,8a,8b,9}.json",
                    "license": "见原仓库",
                    "note": "整理自人教版课本，参考 TapXWorld/ChinaTextbook 的教材数据",
                },
                {
                    "name": "人教版普通高中英语新教材词汇总表（七册）",
                    "repo": "lfcypo/pep-senior-eng-vocab-json",
                    "path": "vocabulary.json",
                    "license": "见原仓库",
                    "note": "必修一~三、选择性必修一~四",
                },
                {
                    "name": "CMU Pronouncing Dictionary（美式音标）",
                    "repo": "cmusphinx/cmudict",
                    "path": "data/raw/us_ipa.tsv",
                    "license": "BSD 风格 / 见原仓库",
                    "note": "ARPAbet 转国际音标；全部为美式发音",
                },
            ],
            "copyright": "课本原始内容版权归人民教育出版社所有；本仓库仅用于个人学习。",
        },
        "volumes": volumes,
    }

    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")),
                   encoding="utf-8")

    print(f"已写出 {OUT}")
    print(f"  册数 {len(volumes)}  单元 {doc['meta']['unit_total']}  "
          f"词条 {doc['meta']['word_total']}  音标覆盖 {doc['meta']['ipa_coverage']}")
    for v in volumes:
        n = sum(len(u["words"]) for u in v["units"])
        print(f"    {v['stage']:>4} {v['grade']} {v['term']:>3} {v['name']:<12} "
              f"{len(v['units']):>2} 单元 {n:>4} 词")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
