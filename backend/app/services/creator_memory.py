from __future__ import annotations

import json
import uuid
from typing import Any

from sqlalchemy.orm import Session

from app.models import Account, SystemSetting, utcnow


MAX_MEMORIES = 24
MAX_PROMPT_CHARS = 300

# 常见的 AI 味/官僚套话，用于检测创作者在画布改稿时主动删除的词
_CLICHE_TERMS = (
    "家人们谁懂啊",
    "在这个快节奏的时代",
    "赋能",
    "抓手",
    "底层逻辑",
    "总而言之",
    "众所周知",
    "颠覆认知",
)


def _fallback_setting_key(project_id: str) -> str:
    return f"creator_memory:{project_id}"


def _resolve_target_account(db: Session, project_id: str, account_id: str | None = None) -> Account | None:
    if account_id:
        acc = db.query(Account).filter(Account.id == account_id, Account.project_id == project_id).first()
        if acc:
            return acc
    return (
        db.query(Account)
        .filter(Account.project_id == project_id)
        .order_by(Account.created_at.asc())
        .first()
    )


def _load_style_blob(account: Account | None, db: Session, project_id: str) -> dict[str, Any]:
    if account is not None:
        try:
            data = json.loads(account.extracted_style_json or "{}")
            if isinstance(data, dict):
                return data
        except Exception:
            pass
        return {}
    row = db.query(SystemSetting).filter(SystemSetting.key == _fallback_setting_key(project_id)).first()
    if row:
        try:
            data = json.loads(row.value or "{}")
            if isinstance(data, dict):
                return data
        except Exception:
            pass
    return {}


def _save_style_blob(account: Account | None, db: Session, project_id: str, blob: dict[str, Any]) -> None:
    raw = json.dumps(blob, ensure_ascii=False)
    if account is not None:
        account.extracted_style_json = raw
        account.updated_at = utcnow()
    else:
        key = _fallback_setting_key(project_id)
        row = db.query(SystemSetting).filter(SystemSetting.key == key).first()
        if row:
            row.value = raw
            row.updated_at = utcnow()
        else:
            db.add(SystemSetting(key=key, value=raw))
    db.commit()


def list_creator_memory(
    db: Session,
    project_id: str,
    account_id: str | None = None,
) -> dict[str, Any]:
    """Return compact creator light profile + remembered preferences + ≤300-char prompt snippet."""
    acc = _resolve_target_account(db, project_id, account_id)
    blob = _load_style_blob(acc, db, project_id)
    memories = blob.get("memories")
    if not isinstance(memories, list):
        memories = []

    profile = {
        "account_id": acc.id if acc else None,
        "name": acc.name if acc else "创作者",
        "platform": acc.platform if acc else "抖音",
        "target_audience": (acc.target_audience or "") if acc else "",
        "camera_privacy_limits": (acc.camera_privacy_limits or "可出镜") if acc else "可出镜",
        "avoid_who": (acc.avoid_who or "") if acc else "",
        "value_promise": (acc.value_promise or "") if acc else "",
    }

    prompt_snippet = build_compact_memory_prompt(profile, memories)
    return {
        "project_id": project_id,
        "account_id": acc.id if acc else None,
        "profile": profile,
        "memories": memories,
        "prompt_snippet": prompt_snippet,
        "prompt_char_count": len(prompt_snippet),
    }


def build_compact_memory_prompt(profile: dict[str, Any], memories: list[dict[str, Any]]) -> str:
    """Format a compact ≤300-char creator memory block for DSH dynamic system prompt injection."""
    parts: list[str] = []
    name = (profile.get("name") or "").strip()
    platform = (profile.get("platform") or "").strip()
    audience = (profile.get("target_audience") or "").strip()
    privacy = (profile.get("camera_privacy_limits") or "").strip()
    avoid = (profile.get("avoid_who") or "").strip()

    header_bits = [b for b in [name, f"主发{platform}" if platform else "", privacy] if b]
    if header_bits:
        parts.append("博主：" + "｜".join(header_bits))
    if audience:
        parts.append(f"受众：{audience[:42]}")
    if avoid:
        parts.append(f"禁忌：{avoid[:36]}")

    fact_lines: list[str] = []
    for item in memories[-10:]:
        fact = str(item.get("fact") or "").strip() if isinstance(item, dict) else str(item).strip()
        if fact and fact not in fact_lines:
            fact_lines.append(fact)

    if fact_lines:
        parts.append("已记住偏好：" + "；".join(fact_lines))

    joined = "\n".join(parts).strip()
    if len(joined) <= MAX_PROMPT_CHARS:
        return joined
    return joined[: MAX_PROMPT_CHARS - 1].rstrip("；，、\n") + "…"


def remember_creator_preference(
    db: Session,
    project_id: str,
    fact: str,
    account_id: str | None = None,
    source: str = "chat",
    category: str = "style",
) -> dict[str, Any]:
    """Persist a creator preference fact with deduplication and bounded history."""
    cleaned = " ".join((fact or "").strip().split())
    if not cleaned:
        raise ValueError("偏好内容不能为空")
    cleaned = cleaned[:120]

    acc = _resolve_target_account(db, project_id, account_id)
    blob = _load_style_blob(acc, db, project_id)
    memories = blob.get("memories")
    if not isinstance(memories, list):
        memories = []

    # Deduplicate by normalized fact
    for existing in memories:
        if isinstance(existing, dict) and str(existing.get("fact") or "").strip() == cleaned:
            return {
                "saved": True,
                "deduplicated": True,
                "memory": existing,
                "total": len(memories),
                "account_id": acc.id if acc else None,
            }

    entry = {
        "id": f"mem_{uuid.uuid4().hex[:10]}",
        "fact": cleaned,
        "category": category or "style",
        "source": source or "chat",
        "created_at": utcnow().isoformat(),
    }
    memories.append(entry)
    if len(memories) > MAX_MEMORIES:
        memories = memories[-MAX_MEMORIES:]
    blob["memories"] = memories
    _save_style_blob(acc, db, project_id, blob)

    return {
        "saved": True,
        "deduplicated": False,
        "memory": entry,
        "total": len(memories),
        "account_id": acc.id if acc else None,
    }


def delete_creator_preference(
    db: Session,
    project_id: str,
    memory_id: str,
    account_id: str | None = None,
) -> bool:
    acc = _resolve_target_account(db, project_id, account_id)
    blob = _load_style_blob(acc, db, project_id)
    memories = blob.get("memories")
    if not isinstance(memories, list):
        return False
    new_memories = [m for m in memories if not (isinstance(m, dict) and m.get("id") == memory_id)]
    if len(new_memories) == len(memories):
        return False
    blob["memories"] = new_memories
    _save_style_blob(acc, db, project_id, blob)
    return True


def observe_canvas_user_edit(
    db: Session,
    project_id: str,
    account_id: str | None,
    before_node: dict[str, Any] | None,
    after_node: dict[str, Any] | None,
) -> list[str]:
    """
    Silently learn creator style habits from real manual canvas edits (度加式修改偏好自动回流).
    Returns list of newly learned preference facts (may be empty).
    """
    if not before_node or not after_node:
        return []
    if after_node.get("type") != "shot":
        return []

    old_data = before_node.get("data") if isinstance(before_node.get("data"), dict) else {}
    new_data = after_node.get("data") if isinstance(after_node.get("data"), dict) else {}

    old_spoken = str(old_data.get("spoken") or "").strip()
    new_spoken = str(new_data.get("spoken") or "").strip()
    old_camera = str(old_data.get("camera") or "").strip()
    new_camera = str(new_data.get("camera") or "").strip()

    learned: list[str] = []

    # 1. 检测用户主动删掉了哪些套话/禁用表达
    if old_spoken and new_spoken and old_spoken != new_spoken:
        removed_cliches = [term for term in _CLICHE_TERMS if term in old_spoken and term not in new_spoken]
        for term in removed_cliches[:2]:
            fact = f"避免使用「{term}」这类套话表达"
            res = remember_creator_preference(
                db, project_id, fact, account_id=account_id, source="canvas_edit", category="avoid"
            )
            if not res.get("deduplicated"):
                learned.append(fact)

        # 2. 检测显著压短口播句长习惯（从长段改到短平快）
        if len(old_spoken) >= 36 and len(new_spoken) <= int(len(old_spoken) * 0.6) and len(new_spoken) >= 8:
            fact = "口播偏好短平快（单镜台词尽量精简直接，不铺垫废话）"
            res = remember_creator_preference(
                db, project_id, fact, account_id=account_id, source="canvas_edit", category="pacing"
            )
            if not res.get("deduplicated"):
                learned.append(fact)

    # 3. 检测用户将露脸镜头改为手部/录屏/空镜
    face_cues = ("出镜", "露脸", "对镜头", "人脸特写")
    no_face_cues = ("手部", "录屏", "俯拍", "空镜", "屏幕", "不露脸")
    if old_camera and new_camera and old_camera != new_camera:
        if any(k in old_camera for k in face_cues) and any(k in new_camera for k in no_face_cues):
            fact = "拍摄偏好不露脸（优先录屏、手部俯拍或画面空镜）"
            res = remember_creator_preference(
                db, project_id, fact, account_id=account_id, source="canvas_edit", category="privacy"
            )
            if not res.get("deduplicated"):
                learned.append(fact)

    return learned
