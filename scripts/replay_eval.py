"""
独立历史榜单回放验证命令（与线上数据库严格隔离）。
支持读取本地历史 JSON 或 TrendRadar 兼容 SQLite 归档，输出提前量与固定时点命中率对比。

用法示例:
  backend/.venv/Scripts/python.exe scripts/replay_eval.py --input path/to/archive.json
  backend/.venv/Scripts/python.exe scripts/replay_eval.py --sqlite path/to/history.sqlite
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from app.services.replay import (  # noqa: E402
    evaluate_fixed_timepoint_comparison,
    evaluate_lead_times,
    load_history_from_json,
    load_history_from_sqlite,
)


def main() -> int:
    parser = argparse.ArgumentParser(description="KernelStudio 历史榜单回放评测（隔离模式）")
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--input", type=Path, help="本地历史 JSON 归档路径")
    group.add_argument("--sqlite", type=Path, help="本地历史 SQLite 归档文件或目录路径（只读模式）")
    parser.add_argument("--platforms", type=str, default="", help="可选逗号分隔平台过滤，如 weibo,douyin,bilibili-hot-search,zhihu,baidu")
    parser.add_argument("--top-n", type=int, default=10, help="前 N 名阈值（默认 10）")
    parser.add_argument("--min-lead-minutes", type=int, default=120, help="最小提前量分钟数（默认 120）")
    args = parser.parse_args()

    plat_filter = {p.strip() for p in args.platforms.split(",") if p.strip()} or None

    if args.input:
        items = load_history_from_json(args.input)
        if plat_filter:
            items = [it for it in items if it.platform in plat_filter]
    else:
        items = load_history_from_sqlite(args.sqlite, platforms=plat_filter)

    lead_stats = evaluate_lead_times(items, top_n=args.top_n, min_lead_minutes=args.min_lead_minutes)
    fixed_stats = evaluate_fixed_timepoint_comparison(items, top_n=args.top_n)

    report = {
        "isolated_replay": True,
        "total_items_loaded": len(items),
        "lead_time_evaluation": lead_stats,
        "fixed_timepoint_evaluation": fixed_stats,
    }
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
