from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest

from app.models import ObservationSnapshot
from app.services.collectors import compute_relative_position, compute_trend_from_snapshots
from app.services.replay import (
    HistoryItem,
    RankObservation,
    evaluate_fixed_timepoint_comparison,
    evaluate_lead_times,
)
from app.services.security import SSRFBlockedError, sanitize_csv_cell, validate_public_url


def test_relative_position_and_fetch_failure_not_cooling():
    """
    回归红线五：
    - 榜长 < 2 记 None（未知），不得填 0
    - 采集失败不能写成热度下降
    - 1 次快照 -> 趋势未知；2 次 -> 上升/回落；3 次 -> 加速
    """
    assert compute_relative_position(1, 1) is None
    assert compute_relative_position(1, 50) == 1.0
    assert compute_relative_position(50, 50) == 0.0

    t0 = datetime(2026, 1, 1, 10, 0, tzinfo=timezone.utc)
    failed_only = [
        ObservationSnapshot(
            project_id="p", signal_id="s", platform="微博", source_board="weibo_hot",
            observed_at=t0, rank=None, state="fetch_failed", metric_name="raw_hot",
        )
    ]
    res_fail = compute_trend_from_snapshots(failed_only)
    assert res_fail["trend_status"] == "fetch_failed"
    assert res_fail["trend_status"] != "cooling"

    # 3 valid snapshots accelerating (rank 30 -> 25 -> 10)
    snaps_3 = [
        ObservationSnapshot(project_id="p", signal_id="s", platform="微博", source_board="weibo_hot", observed_at=t0, rank=30, state="on_board", metric_name="raw_hot"),
        ObservationSnapshot(project_id="p", signal_id="s", platform="微博", source_board="weibo_hot", observed_at=t0 + timedelta(hours=1), rank=25, state="on_board", metric_name="raw_hot"),
        ObservationSnapshot(project_id="p", signal_id="s", platform="微博", source_board="weibo_hot", observed_at=t0 + timedelta(hours=2), rank=10, state="on_board", metric_name="raw_hot"),
    ]
    res_accel = compute_trend_from_snapshots(snaps_3)
    assert res_accel["trend_status"] == "accelerating"
    assert res_accel["acceleration"] > 0


def test_ssrf_blocks_loopback_private_metadata_and_non_http():
    """SSRF 严格拦截本机、私网、云元数据地址与非 HTTP(S) 协议"""
    blocked_urls = [
        "http://127.0.0.1:8000/api/health",
        "http://localhost/admin",
        "http://169.254.169.254/latest/meta-data/",
        "http://10.0.0.1/internal",
        "http://192.168.1.1/",
        "http://172.16.0.5/",
        "http://[::1]/",
        "file:///etc/passwd",
        "ftp://example.com/file",
    ]
    for u in blocked_urls:
        with pytest.raises(SSRFBlockedError):
            validate_public_url(u)


def test_csv_formula_injection_neutralized():
    assert sanitize_csv_cell("=CMD|' /C calc'!A0").startswith("'")
    assert sanitize_csv_cell("+1+1").startswith("'")
    assert sanitize_csv_cell("-2+3").startswith("'")
    assert sanitize_csv_cell("@SUM(A1:A2)").startswith("'")
    assert sanitize_csv_cell("正常中文文本") == "正常中文文本"


def test_historical_replay_lead_times_and_fixed_timepoint_unit():
    """
    第六节历史回放单元测试（合成小样）：
    验证：
    1) 首轮即在前 10 的条目被排除并单独计数
    2) 从首次上榜与首次相邻改善计算 >= 120 分钟提前量
    3) 10/14/18 时固定时点组过滤（<3条跳过），对比按当前名次 vs 按名次提升（平局取名次靠前）
    """
    base = datetime(2025, 12, 21, 9, 0, tzinfo=timezone.utc)
    items = [
        # Already in top 10 on day's round 1 -> excluded (carryover from previous day)
        HistoryItem(
            day="2025-12-21",
            platform="weibo",
            item_id="already_top",
            title="每日首轮已在前十",
            observations=[
                RankObservation(1, base, 5),
                RankObservation(2, base + timedelta(minutes=60), 3),
            ],
        ),
        # First seen on round 2 ALREADY inside top 10 -> counted in entered_top_n_count & first_round_already_top_n (lead=0)
        HistoryItem(
            day="2025-12-21",
            platform="weibo",
            item_id="debut_in_top",
            title="首次观测即在前十",
            observations=[
                RankObservation(2, base + timedelta(minutes=60), 4),
                RankObservation(3, base + timedelta(minutes=120), 2),
            ],
        ),
        # Enters top 10 at round 5 (13:00): first seen 09:00 (240m >= 120m), first adjacent improvement at 10:00 (180m >= 120m)
        HistoryItem(
            day="2025-12-21",
            platform="weibo",
            item_id="rise_fast",
            title="稳步攀升",
            observations=[
                RankObservation(1, base, 30),
                RankObservation(2, base + timedelta(minutes=60), 22),   # 10:00 gain=+8
                RankObservation(3, base + timedelta(minutes=120), 15),
                RankObservation(4, base + timedelta(minutes=180), 11),
                RankObservation(5, base + timedelta(minutes=240), 7),    # 13:00 enters top 10!
            ],
        ),
        # Eligible at 10:00 (rank 12, gain=+1), enters top 10 at round 3 (11:00)
        HistoryItem(
            day="2025-12-21",
            platform="weibo",
            item_id="near_top",
            title="临近前十",
            observations=[
                RankObservation(1, base, 13),
                RankObservation(2, base + timedelta(minutes=60), 12),   # 10:00 gain=+1
                RankObservation(3, base + timedelta(minutes=120), 8),   # 11:00 enters top 10 (lead from seen=120m, from improve=60m)
            ],
        ),
        # Eligible at 10:00 (rank 40, gain=0), never enters top 10
        HistoryItem(
            day="2025-12-21",
            platform="weibo",
            item_id="flat_low",
            title="低位横盘",
            observations=[
                RankObservation(1, base, 40),
                RankObservation(2, base + timedelta(minutes=60), 40),
                RankObservation(3, base + timedelta(minutes=120), 41),
            ],
        ),
    ]

    lead = evaluate_lead_times(items, top_n=10, min_lead_minutes=120)
    assert lead["excluded_day_first_round_top_n"] == 1
    assert lead["first_round_already_top_n"] == 1
    assert lead["entered_top_n_count"] == 3  # debut_in_top + rise_fast + near_top
    assert lead["entered_from_outside_count"] == 2
    assert lead["lead_from_first_seen_ge_threshold"] == 2  # rise_fast(240m) + near_top(120m)
    assert lead["lead_from_first_improve_ge_threshold"] == 1  # only rise_fast(180m), near_top is 60m

    fixed = evaluate_fixed_timepoint_comparison(items, target_hours=(10,), top_n=10, pick_k=3, horizon_rounds=3)
    assert fixed["valid_groups"] == 1
    assert fixed["total_picks"] == 3
    assert fixed["method_current_rank_hits"] == 2
    assert fixed["method_rank_gain_hits"] == 2
