from __future__ import annotations

import json
import sqlite3
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Any


@dataclass
class RankObservation:
    round_index: int
    timestamp: datetime
    rank: int  # 1-based


@dataclass
class HistoryItem:
    day: str          # YYYY-MM-DD
    platform: str     # weibo / douyin / bilibili / zhihu / baidu
    item_id: str
    title: str
    observations: list[RankObservation]  # sorted by round_index / timestamp


def evaluate_lead_times(items: list[HistoryItem], top_n: int = 10, min_lead_minutes: int = 120) -> dict[str, Any]:
    """
    Exact Section 6 historical replay lead-time calculation:
    - Grouped by (day, platform, item_id)
    - Uses per-round rank_history (never final rank only)
    - Excludes items already in top_n on the DAY'S FIRST CRAWL ROUND (excluded_day_first_round_top_n)
    - Among all remaining items that first enter top_n on that day (entered_top_n_count):
      * Counts items already in top_n on the first round THAT ITEM was seen (first_seen_already_top_n, lead=0)
      * Counts items climbing from outside top_n into top_n (entered_from_outside_count)
      * (A) Lead time from first appearance on board to first observation in top_n
      * (B) Lead time from first rank improvement between adjacent rounds outside top_n to first observation in top_n
      Counts entries with lead time >= min_lead_minutes.
    """
    # Identify the day's first crawl round per (day, platform)
    day_first_round: dict[tuple[str, str], int] = {}
    for item in items:
        key = (item.day, item.platform)
        for o in item.observations:
            if key not in day_first_round or o.round_index < day_first_round[key]:
                day_first_round[key] = o.round_index

    excluded_day_first_round_top = 0
    first_seen_already_top = 0
    entered_top_total = 0
    entered_from_outside = 0
    lead_from_first_seen_ge_min = 0
    lead_from_first_improve_ge_min = 0
    lead_from_first_seen_mins: list[float] = []
    lead_from_first_improve_mins: list[float] = []

    for item in items:
        obs = sorted(item.observations, key=lambda o: (o.timestamp, o.round_index))
        if not obs:
            continue

        min_r = day_first_round.get((item.day, item.platform), 1)
        # Exclude items already in top_n on the day's very first round (carryover from previous day)
        if obs[0].round_index == min_r and obs[0].rank <= top_n:
            excluded_day_first_round_top += 1
            continue

        first_top_idx = next((i for i, o in enumerate(obs) if o.rank <= top_n), None)
        if first_top_idx is None:
            continue

        entered_top_total += 1
        end_ts = obs[first_top_idx].timestamp

        # First round seen was ALREADY inside top_n (debuted in top_n on a later round -> 0 min lead)
        if first_top_idx == 0:
            first_seen_already_top += 1
            lead_from_first_seen_mins.append(0.0)
            continue

        entered_from_outside += 1

        # (A) From first appearance on board
        lead_a = (end_ts - obs[0].timestamp).total_seconds() / 60.0
        lead_from_first_seen_mins.append(round(lead_a, 2))
        if lead_a >= min_lead_minutes:
            lead_from_first_seen_ge_min += 1

        # (B) From first adjacent rank improvement strictly outside top_n (before first_top_idx)
        first_imp_ts: datetime | None = None
        for i in range(1, first_top_idx):
            prev_o = obs[i - 1]
            curr_o = obs[i]
            # Must be adjacent rounds & outside top_n & improved (smaller rank number)
            if curr_o.round_index == prev_o.round_index + 1 and prev_o.rank > top_n and curr_o.rank > top_n:
                if curr_o.rank < prev_o.rank:
                    first_imp_ts = curr_o.timestamp
                    break
        if first_imp_ts is not None:
            lead_b = (end_ts - first_imp_ts).total_seconds() / 60.0
            lead_from_first_improve_mins.append(round(lead_b, 2))
            if lead_b >= min_lead_minutes:
                lead_from_first_improve_ge_min += 1

    return {
        "top_n": top_n,
        "min_lead_minutes": min_lead_minutes,
        "excluded_day_first_round_top_n": excluded_day_first_round_top,
        "first_round_already_top_n": first_seen_already_top,
        "entered_top_n_count": entered_top_total,
        "entered_top_n_later_count": entered_top_total,
        "entered_from_outside_count": entered_from_outside,
        "lead_from_first_seen_ge_threshold": lead_from_first_seen_ge_min,
        "lead_from_first_improve_ge_threshold": lead_from_first_improve_ge_min,
        "median_lead_first_seen_min": (
            round(sorted(lead_from_first_seen_mins)[len(lead_from_first_seen_mins) // 2], 2)
            if lead_from_first_seen_mins
            else None
        ),
        "median_lead_first_improve_min": (
            round(sorted(lead_from_first_improve_mins)[len(lead_from_first_improve_mins) // 2], 2)
            if lead_from_first_improve_mins
            else None
        ),
    }


def evaluate_fixed_timepoint_comparison(
    items: list[HistoryItem],
    target_hours: tuple[int, ...] = (10, 14, 18),
    top_n: int = 10,
    pick_k: int = 3,
    horizon_rounds: int = 3,
) -> dict[str, Any]:
    """
    Exact Section 6 fixed-timepoint comparison:
    - For each (day, platform, target_hour in 10/14/18), select the first round with hour >= target_hour.
    - Keep items present in BOTH current round AND previous round, and NOT YET in top_n today up to current round.
    - Skip groups with < pick_k eligible items.
    - Method 1 (current_rank): pick top_k with smallest current rank.
    - Method 2 (rank_gain): pick top_k with largest (prev_rank - curr_rank), tie-break by smallest current rank.
    - Check if each picked item enters top_n within the next horizon_rounds rounds.
    """
    # Group items by (day, platform)
    by_group: dict[tuple[str, str], list[HistoryItem]] = {}
    for it in items:
        by_group.setdefault((it.day, it.platform), []).append(it)

    valid_groups = 0
    total_picks = 0
    hits_by_rank = 0
    hits_by_gain = 0
    false_alarms_rank = 0
    false_alarms_gain = 0

    for (day, platform), group_items in sorted(by_group.items()):
        # Collect all rounds (round_index -> earliest timestamp)
        round_ts: dict[int, datetime] = {}
        for it in group_items:
            for o in it.observations:
                if o.round_index not in round_ts or o.timestamp < round_ts[o.round_index]:
                    round_ts[o.round_index] = o.timestamp
        sorted_rounds = sorted(round_ts.items(), key=lambda x: x[0])

        for hr in target_hours:
            chosen_round = next((r_idx for r_idx, ts in sorted_rounds if ts.hour >= hr), None)
            if chosen_round is None:
                continue
            prev_round = chosen_round - 1
            if prev_round not in round_ts:
                continue

            # Build eligible pool at chosen_round
            eligible: list[dict[str, Any]] = []
            for it in group_items:
                obs_by_r = {o.round_index: o.rank for o in it.observations}
                if chosen_round not in obs_by_r or prev_round not in obs_by_r:
                    continue
                # Must NOT have entered top_n yet on or before chosen_round today
                already_top = any(
                    o.rank <= top_n for o in it.observations if o.round_index <= chosen_round
                )
                if already_top:
                    continue
                curr_r = obs_by_r[chosen_round]
                prev_r = obs_by_r[prev_round]
                future_hit = any(
                    obs_by_r[r] <= top_n
                    for r in range(chosen_round + 1, chosen_round + horizon_rounds + 1)
                    if r in obs_by_r
                )
                eligible.append(
                    {
                        "item_id": it.item_id,
                        "curr_rank": curr_r,
                        "gain": prev_r - curr_r,
                        "future_hit": future_hit,
                    }
                )

            if len(eligible) < pick_k:
                continue

            valid_groups += 1
            total_picks += pick_k

            pick_rank = sorted(eligible, key=lambda x: (x["curr_rank"], x["item_id"]))[:pick_k]
            pick_gain = sorted(eligible, key=lambda x: (-x["gain"], x["curr_rank"], x["item_id"]))[:pick_k]

            h1 = sum(1 for x in pick_rank if x["future_hit"])
            h2 = sum(1 for x in pick_gain if x["future_hit"])
            hits_by_rank += h1
            hits_by_gain += h2
            false_alarms_rank += pick_k - h1
            false_alarms_gain += pick_k - h2

    return {
        "valid_groups": valid_groups,
        "total_picks": total_picks,
        "method_current_rank_hits": hits_by_rank,
        "method_rank_gain_hits": hits_by_gain,
        "method_current_rank_precision": round(hits_by_rank / total_picks, 4) if total_picks else None,
        "method_rank_gain_precision": round(hits_by_gain / total_picks, 4) if total_picks else None,
        "false_alarm_rate_current_rank": round(false_alarms_rank / total_picks, 4) if total_picks else None,
        "false_alarm_rate_rank_gain": round(false_alarms_gain / total_picks, 4) if total_picks else None,
        "note": "仅用于校验历史回放计算口径，严禁将单一周次结论固化为线上平台固定权重。",
    }


def load_history_from_json(path: Path) -> list[HistoryItem]:
    """Load isolated JSON history archive into HistoryItem list (tolerates UTF-8 BOM on Windows)."""
    raw = json.loads(path.read_text(encoding="utf-8-sig"))
    items: list[HistoryItem] = []
    for row in raw:
        obs = [
            RankObservation(
                round_index=int(o["round_index"]),
                timestamp=datetime.fromisoformat(o["timestamp"]),
                rank=int(o["rank"]),
            )
            for o in row.get("rank_history", [])
        ]
        items.append(
            HistoryItem(
                day=str(row["day"]),
                platform=str(row["platform"]),
                item_id=str(row["item_id"]),
                title=str(row.get("title", "")),
                observations=obs,
            )
        )
    return items


def _load_one_sqlite_file(db_path: Path, platforms: set[str] | None = None) -> list[HistoryItem]:
    """Read a single isolated SQLite file in read-only mode (supports TrendRadar relational rank_history OR JSON column)."""
    conn = sqlite3.connect(f"file:{db_path.as_posix()}?mode=ro", uri=True)
    conn.row_factory = sqlite3.Row
    try:
        tables = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()}
        items: list[HistoryItem] = []

        # Schema A: Official TrendRadar relational archive (news_items + rank_history + crawl_records)
        if "news_items" in tables and "rank_history" in tables:
            day_fallback = db_path.stem
            round_map: dict[str, tuple[int, datetime]] = {}
            if "crawl_records" in tables:
                crawls = conn.execute("SELECT crawl_time, created_at FROM crawl_records ORDER BY crawl_time ASC").fetchall()
                for idx, c in enumerate(crawls, start=1):
                    ct = str(c["crawl_time"])
                    if "-" in ct and len(ct) == 5:
                        hh, mm = map(int, ct.split("-"))
                        ts = datetime.fromisoformat(f"{day_fallback}T{hh:02d}:{mm:02d}:00")
                    else:
                        ts = datetime.fromisoformat(str(c["created_at"]).replace(" ", "T"))
                    round_map[ct] = (idx, ts)

            rh_rows = conn.execute("SELECT news_item_id, rank, crawl_time, created_at FROM rank_history ORDER BY crawl_time ASC").fetchall()
            if not round_map:
                distinct_cts = sorted({str(r["crawl_time"]) for r in rh_rows})
                for idx, ct in enumerate(distinct_cts, start=1):
                    if "-" in ct and len(ct) == 5:
                        hh, mm = map(int, ct.split("-"))
                        ts = datetime.fromisoformat(f"{day_fallback}T{hh:02d}:{mm:02d}:00")
                    else:
                        ts = datetime.fromisoformat(ct.replace(" ", "T"))
                    round_map[ct] = (idx, ts)

            by_news: dict[int, list[RankObservation]] = {}
            for r in rh_rows:
                ct = str(r["crawl_time"])
                if ct in round_map:
                    r_idx, ts = round_map[ct]
                    by_news.setdefault(int(r["news_item_id"]), []).append(
                        RankObservation(round_index=r_idx, timestamp=ts, rank=int(r["rank"]))
                    )

            news_rows = conn.execute("SELECT id, platform_id, title FROM news_items").fetchall()
            for nr in news_rows:
                plat = str(nr["platform_id"] or "")
                if platforms and plat not in platforms:
                    continue
                obs = by_news.get(int(nr["id"]), [])
                if not obs:
                    continue
                items.append(
                    HistoryItem(
                        day=day_fallback,
                        platform=plat,
                        item_id=str(nr["id"]),
                        title=str(nr["title"] or ""),
                        observations=obs,
                    )
                )
            return items

        # Schema B: Single-table JSON rank_history column
        if "news_items" in tables:
            rows = conn.execute("SELECT * FROM news_items").fetchall()
            for r in rows:
                d = dict(r)
                plat = str(d.get("platform") or d.get("platform_id") or "")
                if platforms and plat not in platforms:
                    continue
                rh_raw = d.get("rank_history") or "[]"
                rh = json.loads(rh_raw) if isinstance(rh_raw, str) else rh_raw
                obs = []
                for idx, entry in enumerate(rh, start=1):
                    if isinstance(entry, dict):
                        obs.append(
                            RankObservation(
                                round_index=int(entry.get("round_index", idx)),
                                timestamp=datetime.fromisoformat(str(entry["timestamp"])),
                                rank=int(entry["rank"]),
                            )
                        )
                items.append(
                    HistoryItem(
                        day=str(d.get("day") or d.get("crawl_date") or db_path.stem),
                        platform=plat,
                        item_id=str(d.get("id") or d.get("item_id") or ""),
                        title=str(d.get("title") or ""),
                        observations=obs,
                    )
                )
        return items
    finally:
        conn.close()


def load_history_from_sqlite(db_path: Path, platforms: set[str] | None = None) -> list[HistoryItem]:
    """
    Load isolated SQLite historical news DB (single .db/.sqlite file OR directory of daily TrendRadar .db files).
    Strictly read-only and isolated from KernelStudio's online DB.
    """
    if db_path.is_dir():
        files = sorted(list(db_path.glob("*.db")) + list(db_path.glob("*.sqlite")))
        all_items: list[HistoryItem] = []
        for f in files:
            all_items.extend(_load_one_sqlite_file(f, platforms=platforms))
        return all_items
    return _load_one_sqlite_file(db_path, platforms=platforms)
