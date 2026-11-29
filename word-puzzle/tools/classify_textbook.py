#!/usr/bin/env python3
"""核对并补齐新视野第一册已有词条的分类。默认只读；应用前必须指定独立备份。"""
from __future__ import annotations

import argparse
from collections import Counter
from contextlib import closing
import hashlib
import json
from pathlib import Path
import sqlite3
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from server.db import Database  # noqa: E402
from tools.recalculate_scores import make_backup, open_readonly  # noqa: E402

MANIFEST = ROOT / "data" / "nhce4-book1-classification.json"
GROUPS = [(section, kind) for section in ("a", "b")
          for kind in ("new_word", "phrase", "proper_name")]


def plan(conn: sqlite3.Connection, material_id: int) -> tuple[dict, list[tuple]]:
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    rows = list(conn.execute("SELECT * FROM material_words WHERE material_id=? ORDER BY ord,id", (material_id,)))
    expected_units = [u["unit"] for u in manifest["units"]]
    if list(dict.fromkeys(r["unit"] for r in rows)) != expected_units:
        raise ValueError("资料的单元或顺序与已核对的第一册不同，拒绝猜测分类")
    labels = {}
    updates = []
    summary = []
    for spec in manifest["units"]:
        unit = [r for r in rows if r["unit"] == spec["unit"]]
        digest = hashlib.sha256(json.dumps([r["en"] for r in unit], ensure_ascii=False,
                                          separators=(",", ":")).encode()).hexdigest()
        if digest != spec["sha256"] or len(unit) != sum(spec["counts"]):
            raise ValueError("%s 的词序指纹不匹配，未修改任何词条" % spec["unit"])
        offset = 0
        for (section, kind), count in zip(GROUPS, spec["counts"]):
            for row in unit[offset:offset + count]:
                key = (row["unit"], row["en"], row["cn"])
                if key in labels and labels[key] != (section, kind):
                    raise ValueError("同一词条存在多种归属，需人工核对")
                labels[key] = (section, kind)
                updates.append(("material_words", row, section, kind))
            offset += count
        summary.append({"unit": spec["unit"], "counts": dict(
            (section + ":" + kind, count) for (section, kind), count in zip(GROUPS, spec["counts"]))})
    linked = list(conn.execute(
        "SELECT w.* FROM bank_words w JOIN banks b ON b.id=w.bank_id WHERE b.material_id=?", (material_id,)))
    for row in linked:
        key = (row["unit"], row["en"], row["cn"])
        if key not in labels:
            raise ValueError("关联题库含有来源资料中不存在的词条，需人工核对")
        updates.append(("bank_words", row, *labels[key]))
    changed = []
    for table, row, section, kind in updates:
        for key, value in (("text_section", section), ("entry_type", kind)):
            old = row[key] if key in row.keys() else ""
            if old and old != value:
                raise ValueError("词条已有不同分类，拒绝覆盖：%s id=%s" % (table, row["id"]))
        if any(key not in row.keys() or row[key] != value for key, value in
               (("text_section", section), ("entry_type", kind))):
            changed.append((table, row["id"], section, kind))
    return {"material_id": material_id, "material_words": len(rows),
            "linked_bank_words": len(linked), "changes": dict(Counter(x[0] for x in changed)),
            "units": summary}, changed


def classify(db_path: Path, material_id: int, backup: Path | None = None) -> dict:
    with closing(open_readonly(db_path)) as conn:
        report, _ = plan(conn, material_id)
    if backup is None:
        return dict(report, applied=False)
    make_backup(db_path, backup)
    db = Database(db_path)
    try:
        with db._tx() as conn:
            report, changes = plan(conn, material_id)
            for table, rid, section, kind in changes:
                conn.execute("UPDATE %s SET text_section=?,entry_type=? WHERE id=?" % table,
                             (section, kind, rid))
        return dict(report, applied=True, backup=str(backup))
    finally:
        db.close()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--db", type=Path, required=True)
    parser.add_argument("--material", type=int, required=True)
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--backup", type=Path)
    args = parser.parse_args(argv)
    if args.apply and args.backup is None:
        parser.error("--apply 必须配合 --backup 指定未使用过的备份路径")
    if args.backup and not args.apply:
        parser.error("--backup 只用于 --apply")
    try:
        print(json.dumps(classify(args.db, args.material, args.backup), ensure_ascii=False, indent=2))
        return 0
    except (OSError, sqlite3.Error, ValueError) as exc:
        print(json.dumps({"ok": False, "error": str(exc)}, ensure_ascii=False), file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
