from __future__ import annotations

import csv
import io
import json
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import (
    Account,
    Asset,
    ClientBriefExport,
    Project,
    PublishRecord,
    Recommendation,
    SeriesColumn,
    utcnow,
)
from app.schemas import AccountCreate, AccountUpdate, ProjectCreate, StylePreviewRequest
from app.services.kanban import freeze_persona_snapshot

router = APIRouter(prefix="/api", tags=["projects"])


def _serialize_account(a: Account) -> dict[str, Any]:
    return {
        "id": a.id,
        "project_id": a.project_id,
        "name": a.name,
        "platform": a.platform,
        "handle": a.handle,
        "followers_count": a.followers_count,
        "target_audience": a.target_audience,
        "value_promise": a.value_promise,
        "available_resources": a.available_resources,
        "today_time_minutes": a.today_time_minutes,
        "primary_goal": a.primary_goal,
        "help_requests": json.loads(a.help_requests_json or "[]"),
        "pending_assumptions": json.loads(a.pending_assumptions_json or "[]"),
        "background": a.background,
        "audience_situation": a.audience_situation,
        "expertise_boundary": a.expertise_boundary,
        "monetization_path": a.monetization_path,
        "attract_who": a.attract_who,
        "avoid_who": a.avoid_who,
        "platforms": json.loads(a.platforms_json or "[]"),
        "weekly_capacity": a.weekly_capacity,
        "camera_privacy_limits": a.camera_privacy_limits,
        "equipment_budget": a.equipment_budget,
        "creator_archetype": a.creator_archetype,
        "liked_drafts": json.loads(a.liked_drafts_json or "[]"),
        "disliked_drafts": json.loads(a.disliked_drafts_json or "[]"),
        "extracted_style": json.loads(a.extracted_style_json or "{}"),
        "style_empathy": a.style_empathy,
        "style_sharpness": a.style_sharpness,
        "style_absurdity": a.style_absurdity,
        "style_reflection": a.style_reflection,
        "style_practicality": a.style_practicality,
        "created_at": a.created_at.isoformat(),
        "updated_at": a.updated_at.isoformat(),
    }


@router.get("/projects")
def list_projects(include_archived: bool = False, db: Session = Depends(get_db)):
    q = db.query(Project)
    if not include_archived:
        q = q.filter(Project.archived.is_(False))
    rows = q.order_by(Project.is_demo.asc(), Project.created_at.desc()).all()
    return [
        {
            "id": p.id,
            "name": p.name,
            "description": p.description,
            "client_label": p.client_label,
            "is_demo": p.is_demo,
            "archived": p.archived,
            "account_count": db.query(Account).filter(Account.project_id == p.id).count(),
            "created_at": p.created_at.isoformat(),
            "updated_at": p.updated_at.isoformat(),
        }
        for p in rows
    ]


@router.post("/projects")
def create_project(payload: ProjectCreate, db: Session = Depends(get_db)):
    p = Project(
        name=payload.name.strip(),
        description=payload.description.strip(),
        client_label=payload.client_label.strip(),
        is_demo=False,
    )
    db.add(p)
    db.commit()
    db.refresh(p)
    return {
        "id": p.id,
        "name": p.name,
        "description": p.description,
        "client_label": p.client_label,
        "is_demo": p.is_demo,
        "archived": p.archived,
        "created_at": p.created_at.isoformat(),
        "updated_at": p.updated_at.isoformat(),
    }


@router.post("/projects/{project_id}/clone-blank")
def clone_project_blank_template(project_id: str, new_name: str = Query(..., min_length=1), db: Session = Depends(get_db)):
    """
    Clone a blank client template from an existing project:
    STRICTLY strips original client's stories, data, names, handles, assets, signals, and history!
    Keeps only structural preferences (platforms, weekly capacity, style slider weights).
    """
    src = db.query(Project).filter(Project.id == project_id).first()
    if not src:
        raise HTTPException(status_code=404, detail="原项目不存在")

    cloned = Project(
        name=new_name.strip(),
        description="基于空白模板新建（已自动清除原客户故事、姓名、私密素材与历史数据）",
        client_label="新客户",
        is_demo=False,
    )
    db.add(cloned)
    db.flush()

    src_acc = db.query(Account).filter(Account.project_id == src.id).first()
    if src_acc:
        blank_acc = Account(
            project_id=cloned.id,
            name=f"{new_name.strip()} · 主账号（待填写）",
            platform=src_acc.platform,
            handle="",
            followers_count=None,
            target_audience="",
            value_promise="",
            available_resources="",
            today_time_minutes=src_acc.today_time_minutes,
            primary_goal=src_acc.primary_goal,
            platforms_json=src_acc.platforms_json,
            weekly_capacity=src_acc.weekly_capacity,
            camera_privacy_limits=src_acc.camera_privacy_limits,
            equipment_budget=src_acc.equipment_budget,
            style_empathy=src_acc.style_empathy,
            style_sharpness=src_acc.style_sharpness,
            style_absurdity=src_acc.style_absurdity,
            style_reflection=src_acc.style_reflection,
            style_practicality=src_acc.style_practicality,
            pending_assumptions_json=json.dumps(["已清除原客户档案，请填写新客户的五问与自有素材"], ensure_ascii=False),
        )
        db.add(blank_acc)

    db.commit()
    db.refresh(cloned)
    return {
        "id": cloned.id,
        "name": cloned.name,
        "description": cloned.description,
        "is_demo": False,
        "stripped_fields": ["stories", "assets", "client_names", "handles", "signals", "publish_history", "drafts"],
    }


@router.patch("/projects/{project_id}/archive")
def archive_project(project_id: str, archived: bool = True, db: Session = Depends(get_db)):
    p = db.query(Project).filter(Project.id == project_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="项目不存在")
    if p.is_demo:
        raise HTTPException(status_code=400, detail="演示样板间不可归档")
    p.archived = archived
    db.commit()
    return {"id": p.id, "archived": p.archived}


@router.get("/projects/{project_id}/accounts")
def list_accounts(project_id: str, db: Session = Depends(get_db)):
    rows = db.query(Account).filter(Account.project_id == project_id).order_by(Account.created_at.asc()).all()
    return [_serialize_account(a) for a in rows]


@router.post("/projects/{project_id}/accounts")
def create_account(project_id: str, payload: AccountCreate, db: Session = Depends(get_db)):
    p = db.query(Project).filter(Project.id == project_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="项目不存在")

    inferred_audience = payload.target_audience.strip()
    pending: list[str] = []

    # 没有定位时，从「最近三次别人来找你帮什么忙」反推出服务对象，并标注待确认假设
    if not inferred_audience and payload.help_requests:
        clean_helps = [h.strip() for h in payload.help_requests if h.strip()]
        if clean_helps:
            inferred_audience = f"近期反复遇到「{' / '.join(clean_helps[:3])}」并寻求具体解法的同类人群（由三次求助反推，请确认）"
            pending.append("目标受众由「最近三次别人找你帮什么忙」自动反推，请确认或改写")
    if not inferred_audience:
        pending.append("尚未填写「想让谁关注你」，当前使用默认待验证假设")
    if not payload.available_resources.strip():
        pending.append("尚未填写「你手上有什么」，建议在资产库补充 1 条可拍实证")

    acc = Account(
        project_id=project_id,
        name=payload.name.strip(),
        platform=payload.platform,
        handle=payload.handle.strip(),
        followers_count=payload.followers_count,
        target_audience=inferred_audience,
        value_promise=payload.value_promise.strip(),
        available_resources=payload.available_resources.strip(),
        today_time_minutes=payload.today_time_minutes,
        primary_goal=payload.primary_goal,
        help_requests_json=json.dumps(payload.help_requests, ensure_ascii=False),
        pending_assumptions_json=json.dumps(pending, ensure_ascii=False),
        background=payload.background.strip(),
        audience_situation=payload.audience_situation.strip(),
        expertise_boundary=payload.expertise_boundary.strip(),
        monetization_path=payload.monetization_path.strip(),
        attract_who=payload.attract_who.strip(),
        avoid_who=payload.avoid_who.strip(),
        platforms_json=json.dumps(payload.platforms, ensure_ascii=False),
        weekly_capacity=payload.weekly_capacity,
        camera_privacy_limits=payload.camera_privacy_limits,
        equipment_budget=payload.equipment_budget,
        creator_archetype=payload.creator_archetype,
        style_empathy=payload.style_empathy,
        style_sharpness=payload.style_sharpness,
        style_absurdity=payload.style_absurdity,
        style_reflection=payload.style_reflection,
        style_practicality=payload.style_practicality,
    )
    db.add(acc)
    db.commit()
    db.refresh(acc)
    return _serialize_account(acc)


@router.patch("/projects/{project_id}/accounts/{account_id}")
def update_account(project_id: str, account_id: str, payload: AccountUpdate, db: Session = Depends(get_db)):
    """Editing persona updates Account only; NEVER alters historical PublishRecord.persona_snapshot_json!"""
    acc = db.query(Account).filter(Account.id == account_id, Account.project_id == project_id).first()
    if not acc:
        raise HTTPException(status_code=404, detail="账号不存在或不属于当前项目")

    data = payload.model_dump(exclude_unset=True)
    json_map = {
        "help_requests": "help_requests_json",
        "pending_assumptions": "pending_assumptions_json",
        "platforms": "platforms_json",
        "liked_drafts": "liked_drafts_json",
        "disliked_drafts": "disliked_drafts_json",
        "extracted_style": "extracted_style_json",
    }
    for k, v in data.items():
        if k in json_map:
            setattr(acc, json_map[k], json.dumps(v, ensure_ascii=False))
        else:
            setattr(acc, k, v)

    # Extract draft style heuristics if liked/disliked drafts updated (unless explicit extracted_style passed)
    if ("liked_drafts" in data or "disliked_drafts" in data) and "extracted_style" not in data:
        liked = json.loads(acc.liked_drafts_json or "[]")
        disliked = json.loads(acc.disliked_drafts_json or "[]")
        avg_len = round(sum(len(s) for s in liked) / max(len(liked), 1), 1) if liked else 18
        extracted = {
            "avg_sentence_chars": avg_len,
            "preferred_rhythm": "短句直给、每句一口气说完" if avg_len <= 24 else "中长句铺陈细节",
            "liked_patterns": [s[:40] for s in liked[:3]],
            "disliked_anti_examples": [s[:40] for s in disliked[:3]],
            "confirmed": False,
        }
        acc.extracted_style_json = json.dumps(extracted, ensure_ascii=False)

    acc.updated_at = utcnow()
    db.commit()
    db.refresh(acc)
    return _serialize_account(acc)


@router.post("/persona/style-preview")
def preview_five_dim_style(payload: StylePreviewRequest):
    """Real-time rewrite preview reflecting actual 5D slider form values."""
    base = payload.sample_sentence.strip() or "两个工作怎么选，把通勤时间算进去就清楚了。"
    parts: list[str] = []
    notes: list[str] = []

    if payload.style_empathy >= 70:
        parts.append("下班挤完晚高峰还要回 HR 消息，脑子根本转不动——")
        notes.append(f"共鸣={payload.style_empathy}：加入真实疲惫处境代入")
    if payload.style_sharpness >= 70:
        parts.append("别拿月薪差两千骗自己了：")
        notes.append(f"犀利={payload.style_sharpness}：直接点破自欺误区")
    if payload.style_absurdity >= 65:
        parts.append("按这通勤算，你相当于每月免费给地铁站打了一周半零工；")
        notes.append(f"荒诞={payload.style_absurdity}：加入轻反讽具象比喻")
    if payload.style_practicality >= 70:
        parts.append("拿张纸写两行：月薪 ÷ (工作176h + 通勤总小时)，30 秒算出真实时薪。")
        notes.append(f"实操={payload.style_practicality}：补充可直接套用的算式动作")
    else:
        parts.append(base)
    if payload.style_reflection >= 70:
        parts.append("（前提：仅计当下现金与时间，若对方能带来确定性的行业跃迁，需单独加权。）")
        notes.append(f"思辨={payload.style_reflection}：补足边界前提与反例视角")

    rewritten = "".join(parts)
    return {
        "original": base,
        "rewritten": rewritten,
        "active_effects": notes or ["当前五维均衡，保持平实清晰表达"],
        "sliders": payload.model_dump(exclude={"sample_sentence"}),
    }


class HelpInferRequest(BaseModel):
    help_requests: list[str]


@router.post("/persona/infer-audience")
def infer_audience_from_help(payload: HelpInferRequest):
    clean = [h.strip() for h in payload.help_requests if h.strip()]
    if not clean:
        return {
            "inferred_audience": "",
            "inferred_promise": "",
            "note": "请至少填写 1 条最近别人来找你帮忙的具体事情",
        }
    return {
        "inferred_audience": f"正在被「{'、'.join(clean[:3])}」卡住、希望有人给出一套可照做方案的同行或新手",
        "inferred_promise": f"围绕「{clean[0][:24]}」等高频具体问题，每期给一个 5 分钟能核验的做法",
        "pending_assumption": "此定位由三次求助反推，请确认是否符合你长期想服务的人群",
    }


@router.post("/projects/{project_id}/accounts/{account_id}/generate-columns")
def generate_series_columns(project_id: str, account_id: str, db: Session = Depends(get_db)):
    """
    起号实验：根据创作者真实材料提出 2 条可持续栏目假设 + 首轮 6 条排期（按周产能排，成对可比 + 复验）。
    """
    acc = db.query(Account).filter(Account.id == account_id, Account.project_id == project_id).first()
    if not acc:
        raise HTTPException(status_code=404, detail="账号不存在")

    assets = (
        db.query(Asset)
        .filter(Asset.project_id == project_id, Asset.revoked.is_(False), Asset.visibility == "public_quotable")
        .all()
    )
    ev_a = assets[0].title if assets else (acc.available_resources or "待补充 1 份可公开个人实证")
    ev_b = assets[1].title if len(assets) > 1 else "3 行脱敏实操对照样例"
    cap = max(1, min(acc.weekly_capacity or 3, 7))
    cost = min(acc.today_time_minutes or 45, 60)

    schedule = [
        {"episode": 1, "week": 1, "column": "栏目假设 A", "pair": "A-对照1", "topic": f"围绕「{ev_a[:22]}」的首期基线题", "variable": "基线对照组"},
        {"episode": 2, "week": 1 if cap >= 2 else 2, "column": "栏目假设 A", "pair": "A-对照2", "topic": "同受众第二个高频卡点（保持形式不变）", "variable": "单变量测试：换具体切入场景"},
        {"episode": 3, "week": (2 // cap) + 1, "column": "栏目假设 A", "pair": "A-复验", "topic": "A 栏目优胜方向复验一期", "variable": "复验主指标稳定性"},
        {"episode": 4, "week": (3 // cap) + 1, "column": "栏目假设 B", "pair": "B-对照1", "topic": f"围绕「{ev_b[:22]}」的实用检查清单题", "variable": "B 栏目基线对照组"},
        {"episode": 5, "week": (4 // cap) + 1, "column": "栏目假设 B", "pair": "B-对照2", "topic": "同工作流下一个高频防错步骤", "variable": "单变量测试：改首帧错误警示"},
        {"episode": 6, "week": (5 // cap) + 1, "column": "栏目假设 B", "pair": "B-复验", "topic": "B 栏目优胜方向复验一期", "variable": "复验收藏/留人转化"},
    ]

    rules = {
        "keep_condition": "连续 2 期主指标达到预期且单期耗时不超周产能，保留该栏目继续连载",
        "supplement_condition": "样本少于 5 条时严禁宣布定位跑通，仅输出阶段学习结论与下一次补样实验",
        "pivot_condition": "若连续 2 期播放正常但目标转化偏低，保持核心证据不变，只改受众限定或结尾承诺",
    }

    cols = [
        SeriesColumn(
            project_id=project_id,
            account_id=account_id,
            name=f"栏目假设 A · {acc.name}具体决策账本",
            audience_desc=acc.target_audience or "面临具体取舍的目标受众",
            episode_promise=acc.value_promise or "每期 45 秒算清/拆透一个具体选择，不讲空道理",
            unique_evidence=ev_a,
            repeat_cost_minutes=cost,
            follow_up_topics_json=json.dumps(["具体取舍算例 1", "高频避坑对比 2", "真实读者处境拆解 3"], ensure_ascii=False),
            schedule_json=json.dumps(schedule, ensure_ascii=False),
            decision_rules_json=json.dumps(rules, ensure_ascii=False),
        ),
        SeriesColumn(
            project_id=project_id,
            account_id=account_id,
            name="栏目假设 B · 3 步防错实用演示",
            audience_desc=acc.target_audience or "需要马上照抄防错的一线执行者",
            episode_promise="用 3 行脱敏样例演示错/对结果与检查步骤，直接可收藏复用",
            unique_evidence=ev_b,
            repeat_cost_minutes=max(25, cost - 10),
            follow_up_topics_json=json.dumps(["高频报错排查 1", "模板防覆盖步骤 2", "边界条件核对 3"], ensure_ascii=False),
            schedule_json=json.dumps([], ensure_ascii=False),
            decision_rules_json=json.dumps(rules, ensure_ascii=False),
        ),
    ]
    db.add_all(cols)
    db.commit()
    return [
        {
            "id": c.id,
            "name": c.name,
            "audience_desc": c.audience_desc,
            "episode_promise": c.episode_promise,
            "unique_evidence": c.unique_evidence,
            "repeat_cost_minutes": c.repeat_cost_minutes,
            "follow_up_topics": json.loads(c.follow_up_topics_json or "[]"),
            "schedule": json.loads(c.schedule_json or "[]"),
            "decision_rules": json.loads(c.decision_rules_json or "{}"),
        }
        for c in cols
    ]


@router.get("/projects/{project_id}/columns")
def list_series_columns(project_id: str, account_id: str | None = None, db: Session = Depends(get_db)):
    q = db.query(SeriesColumn).filter(SeriesColumn.project_id == project_id)
    if account_id:
        q = q.filter(SeriesColumn.account_id == account_id)
    cols = q.order_by(SeriesColumn.created_at.desc()).all()
    return [
        {
            "id": c.id,
            "account_id": c.account_id,
            "name": c.name,
            "audience_desc": c.audience_desc,
            "episode_promise": c.episode_promise,
            "unique_evidence": c.unique_evidence,
            "repeat_cost_minutes": c.repeat_cost_minutes,
            "follow_up_topics": json.loads(c.follow_up_topics_json or "[]"),
            "schedule": json.loads(c.schedule_json or "[]"),
            "decision_rules": json.loads(c.decision_rules_json or "{}"),
        }
        for c in cols
    ]


class CsvImportRequest(BaseModel):
    csv_text: str
    column_map: dict[str, str]  # e.g. {"title": "标题", "platform": "平台", "views": "播放量"}
    dry_run: bool = True


@router.post("/projects/{project_id}/accounts/{account_id}/import-csv")
def import_account_history_csv(project_id: str, account_id: str, payload: CsvImportRequest, db: Session = Depends(get_db)):
    """Historical works CSV import with column mapping, preview, duplicate detection, and undoable IDs."""
    acc = db.query(Account).filter(Account.id == account_id, Account.project_id == project_id).first()
    if not acc:
        raise HTTPException(status_code=404, detail="账号不存在")

    reader = csv.DictReader(io.StringIO(payload.csv_text.lstrip("\ufeff").strip()))
    headers = reader.fieldnames or []
    existing_titles = {
        r.actual_title
        for r in db.query(PublishRecord).filter(PublishRecord.project_id == project_id, PublishRecord.account_id == account_id).all()
    }

    title_col = payload.column_map.get("title", "title")
    plat_col = payload.column_map.get("platform", "platform")
    preview_rows: list[dict[str, Any]] = []
    duplicates = 0
    created_ids: list[str] = []
    snap_json = json.dumps(freeze_persona_snapshot(acc), ensure_ascii=False)

    for row in reader:
        t = (row.get(title_col) or "").strip()
        if not t:
            continue
        is_dup = t in existing_titles
        if is_dup:
            duplicates += 1
        plat = (row.get(plat_col) or acc.platform or "抖音").strip()
        preview_rows.append({"title": t, "platform": plat, "duplicate": is_dup})
        if not payload.dry_run and not is_dup:
            pub = PublishRecord(
                project_id=project_id,
                account_id=account_id,
                platform=plat,
                actual_title=t,
                primary_goal=acc.primary_goal,
                persona_snapshot_json=snap_json,
            )
            db.add(pub)
            db.flush()
            created_ids.append(pub.id)
            existing_titles.add(t)

    if not payload.dry_run:
        db.commit()

    return {
        "dry_run": payload.dry_run,
        "headers": headers,
        "total_rows": len(preview_rows),
        "duplicates_detected": duplicates,
        "imported_count": len(created_ids),
        "created_ids": created_ids,
        "preview": preview_rows[:20],
    }


class UndoImportRequest(BaseModel):
    publish_ids: list[str]


@router.post("/projects/{project_id}/accounts/{account_id}/import-csv/undo")
def undo_csv_import(project_id: str, account_id: str, payload: UndoImportRequest, db: Session = Depends(get_db)):
    deleted = (
        db.query(PublishRecord)
        .filter(
            PublishRecord.project_id == project_id,
            PublishRecord.account_id == account_id,
            PublishRecord.id.in_(payload.publish_ids),
        )
        .delete(synchronize_session=False)
    )
    db.commit()
    return {"undone_count": deleted}


class ClientBriefRequest(BaseModel):
    account_id: str
    redact: bool = True
    selected_version: str = ""


@router.post("/projects/{project_id}/client-brief")
def generate_client_brief(project_id: str, payload: ClientBriefRequest, db: Session = Depends(get_db)):
    """One-page client planning brief with preview, redaction, and selected version recording."""
    proj = db.query(Project).filter(Project.id == project_id).first()
    acc = db.query(Account).filter(Account.id == payload.account_id, Account.project_id == project_id).first()
    if not proj or not acc:
        raise HTTPException(status_code=404, detail="项目或账号不存在")

    recs = (
        db.query(Recommendation)
        .filter(Recommendation.project_id == project_id, Recommendation.account_id == acc.id)
        .order_by(Recommendation.created_at.desc())
        .limit(3)
        .all()
    )
    assets = (
        db.query(Asset)
        .filter(Asset.project_id == project_id, Asset.revoked.is_(False), Asset.visibility == "public_quotable")
        .all()
    )

    display_client = "【脱敏客户】" if payload.redact else (proj.client_label or proj.name)
    display_acc = "【脱敏账号】" if payload.redact else f"{acc.name} ({acc.handle or acc.platform})"

    lines = [
        f"# 一页选题策划简报 · {display_client}",
        f"- 账号：{display_acc}｜主平台：{acc.platform}｜每周产能：{acc.weekly_capacity} 条｜本期预算：{acc.today_time_minutes} 分钟",
        f"- 脱敏状态：{'已脱敏（隐藏真实客户姓名、账号 ID 与仅本人素材）' if payload.redact else '未脱敏（仅限内部核对）'}",
        "",
        "## 一、推荐方案与证据",
    ]
    if recs:
        for r in recs:
            card = json.loads(r.card_payload_json or "{}")
            title = card.get("what_to_shoot", {}).get("title", r.audience_job)
            lines.append(f"- **[{r.decision}] {title}**（耗时 {r.cost_minutes} 分钟｜主指标：{r.primary_metric}｜证据：{r.source_ids_json}）")
    else:
        lines.append("- 尚未生成推荐方案，请先在首页运行一次决策。")

    lines.extend(
        [
            "",
            "## 二、待客户确认的事实与授权素材",
            f"- 当前可公开引用素材数：{len(assets)} 条（已自动排除「仅本人」「可用于推理」与已撤回素材）",
            "- 待确认项：1）口播口径与专业边界是否准确；2）出镜与隐私要求（" + acc.camera_privacy_limits + "）；3）数字算例是否标注教学口径。",
            "",
            "## 三、待拍清单",
            f"- 最小设备：{acc.equipment_budget}",
            "- 开拍前确认首帧实物/录屏清晰可见，并锁定核心承诺句。",
        ]
    )
    md = "\n".join(lines)
    exp = ClientBriefExport(
        project_id=project_id,
        account_id=acc.id,
        title=f"{display_client} 选题简报",
        redacted=payload.redact,
        content_markdown=md,
        selected_version=payload.selected_version or "v1",
    )
    db.add(exp)
    db.commit()
    db.refresh(exp)
    return {
        "id": exp.id,
        "redacted": exp.redacted,
        "selected_version": exp.selected_version,
        "content_markdown": exp.content_markdown,
        "created_at": exp.created_at.isoformat(),
    }
