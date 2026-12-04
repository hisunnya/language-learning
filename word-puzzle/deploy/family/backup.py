#!/usr/bin/env python3
"""备份数据库和排排坐的朗读录音。

* 数据库：用 SQLite 在线备份接口（不锁库、不会拷出半截的文件），备份完做完整性检查，只保留最近 N 份（app-日期.db）。
* 录音：数据库旁边的 recordings/ 目录，镜像到备份目录的 recordings/ 下。录音文件写好后不再改，所以只拷新的（备份里已有
  同名同大小的就跳过）；录音不按天轮换，也不删（数据库里的记录一直指着它们）。

    python3 backup.py <数据库文件> <备份目录> [保留份数，默认 30]
    python3 backup.py <数据库文件> <备份目录> --keep-days 30

只用标准库。出错一律以非 0 退出，让 systemd 记成失败。
"""
from __future__ import annotations

import argparse
import re
import shutil
import sqlite3
import sys
import time
from pathlib import Path

PREFIX = "app-"
SUFFIX = ".db"


def backup(db_path: Path, out_dir: Path, keep: int = 30, now: float | None = None,
           keep_days: int | None = None) -> Path:
    if keep_days is not None and keep_days <= 0:
        raise ValueError("保留天数必须大于 0")
    if not db_path.is_file():
        raise SystemExit("数据库不存在：%s" % db_path)
    out_dir.mkdir(parents=True, exist_ok=True)
    now = time.time() if now is None else now
    stamp = time.strftime("%Y%m%d_%H%M%S", time.localtime(now))
    target = out_dir / (PREFIX + stamp + SUFFIX)
    partial = out_dir / (target.name + ".partial")
    src = sqlite3.connect("file:%s?mode=ro" % db_path, uri=True, timeout=30)
    try:
        dst = sqlite3.connect(str(partial))
        try:
            src.backup(dst)
            dst.execute("PRAGMA journal_mode=DELETE")      # 备份是一个单独的文件，不带 -wal / -shm（否则复制、检查时会冒出旁路文件）
        finally:
            dst.close()
    finally:
        src.close()
    check = sqlite3.connect("file:%s?mode=ro" % partial, uri=True)
    try:
        result = check.execute("PRAGMA integrity_check").fetchone()[0]
    finally:
        check.close()
    if result != "ok":
        partial.unlink(missing_ok=True)
        raise SystemExit("备份没通过完整性检查：%s" % result)
    partial.replace(target)
    if keep_days is None:
        prune(out_dir, keep)
    else:
        prune_days(out_dir, keep_days, now)
    return target


def prune(out_dir: Path, keep: int) -> list[Path]:
    """只删我们自己命名规则的备份（app-日期.db），别的文件不碰；最近的 keep 份留下。"""
    files = sorted(p for p in out_dir.iterdir() if p.is_file() and p.name.startswith(PREFIX) and p.name.endswith(SUFFIX))
    doomed = files[:-keep] if keep > 0 else []
    for p in doomed:
        p.unlink()
    return doomed


def prune_days(out_dir: Path, days: int, now: float) -> None:
    if days <= 0:
        raise ValueError("保留天数必须大于 0")
    cutoff = now - days * 86400
    for path in out_dir.iterdir():
        if not path.is_file() or not re.fullmatch(r"app-\d{8}_\d{6}\.db", path.name):
            continue
        try:
            created = time.mktime(time.strptime(path.name[4:-3], "%Y%m%d_%H%M%S"))
        except ValueError:
            continue
        if created < cutoff:
            path.unlink()


def mirror_recordings(data_dir: Path, out_dir: Path) -> int:
    """把 data_dir/recordings 下的录音拷到 out_dir/recordings（只拷新的），返回这次拷了几个文件。"""
    src = data_dir / "recordings"
    if not src.is_dir():
        return 0
    copied = 0
    for path in sorted(src.rglob("*")):
        if not path.is_file() or path.name.startswith("."):
            continue
        target = out_dir / "recordings" / path.relative_to(src)
        if target.exists() and target.stat().st_size == path.stat().st_size:
            continue
        target.parent.mkdir(parents=True, exist_ok=True)
        partial = target.with_name(target.name + ".partial")
        shutil.copyfile(path, partial)
        partial.replace(target)
        copied += 1
    return copied


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("database", type=Path)
    parser.add_argument("directory", type=Path)
    group = parser.add_mutually_exclusive_group()
    group.add_argument("keep", nargs="?", type=int, default=30)
    group.add_argument("--keep-days", type=int)
    args = parser.parse_args(argv[1:])
    if args.keep_days is not None and args.keep_days <= 0:
        parser.error("--keep-days 必须大于 0")
    target = backup(args.database, args.directory, args.keep, keep_days=args.keep_days)
    print("备份完成：%s（%d 字节）" % (target, target.stat().st_size))
    copied = mirror_recordings(Path(argv[1]).parent, Path(argv[2]))
    print("录音：新拷了 %d 个文件" % copied)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
