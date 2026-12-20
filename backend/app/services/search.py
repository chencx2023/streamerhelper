from __future__ import annotations

import math
import re
from collections import Counter

from sqlalchemy import text
from sqlalchemy.orm import Session


# 同义词与常见口语映射（双向扩展，检索时精准命中排序优先）
SYNONYM_GROUPS: list[set[str]] = [
    {"通勤", "上下班路上", "往返时间", "挤地铁"},
    {"表格", "excel", "电子表格", "报价单", "去重"},
    {"涨粉", "关注", "拉新", "粉丝"},
    {"收藏", "干货", "实操", "教程"},
    {"offer", "录用", "跳槽", "工作机会"},
    {"焦虑", "内耗", "迷茫", "慌"},
    {"副业", "兼职", "变现", "赚钱"},
]

_CJK_RE = re.compile(r"[\u4e00-\u9fff]+")
_WORD_RE = re.compile(r"[a-zA-Z0-9_]+")


def tokenize_zh_text(content: str) -> str:
    """
    Pre-tokenize Chinese & mixed English/number text for SQLite FTS5:
    - Keeps CJK unigrams (for 1-char search) AND bigrams (for 2+ char phrase precision)
    - Keeps lowercase ASCII/alphanumeric words (e.g. excel, offer, 45s)
    - Uses identical tokenization for both indexing and querying.
    """
    if not content:
        return ""
    tokens: list[str] = []
    lowered = content.lower()
    for word in _WORD_RE.findall(lowered):
        tokens.append(word)
    for run in _CJK_RE.findall(content):
        n = len(run)
        for i in range(n):
            tokens.append(run[i])
            if i + 1 < n:
                tokens.append(run[i : i + 2])
            if i + 2 < n:
                tokens.append(run[i : i + 3])
    return " ".join(tokens)


def query_tokens_for_fts(query: str) -> list[str]:
    """Build exact query tokens matching tokenize_zh_text."""
    q = query.strip()
    if not q:
        return []
    tokens: list[str] = []
    for word in _WORD_RE.findall(q.lower()):
        tokens.append(word)
    for run in _CJK_RE.findall(q):
        if len(run) == 1:
            tokens.append(run)
        elif len(run) == 2:
            tokens.append(run)
        else:
            for i in range(len(run) - 1):
                tokens.append(run[i : i + 2])
    return tokens


def expand_synonyms(query: str) -> list[str]:
    q_low = query.strip().lower()
    expanded = [query.strip()]
    for group in SYNONYM_GROUPS:
        if q_low in group:
            for syn in group:
                if syn != q_low:
                    expanded.append(syn)
    return expanded


def upsert_search_doc(
    db: Session,
    project_id: str,
    entity_type: str,
    entity_id: str,
    title: str,
    body: str,
) -> None:
    """Synchronously update SQLite FTS5 entry inside current transaction."""
    delete_search_doc(db, project_id, entity_type, entity_id)
    combined = f"{title} {body}"
    toks = tokenize_zh_text(combined)
    db.execute(
        text(
            """
            INSERT INTO search_index (project_id, entity_type, entity_id, title, body, tokens)
            VALUES (:pid, :etype, :eid, :title, :body, :tokens)
            """
        ),
        {
            "pid": project_id,
            "etype": entity_type,
            "eid": entity_id,
            "title": title,
            "body": body,
            "tokens": toks,
        },
    )


def delete_search_doc(db: Session, project_id: str, entity_type: str, entity_id: str) -> None:
    db.execute(
        text(
            """
            DELETE FROM search_index
            WHERE project_id = :pid AND entity_type = :etype AND entity_id = :eid
            """
        ),
        {"pid": project_id, "etype": entity_type, "eid": entity_id},
    )


def search_project_docs(
    db: Session,
    project_id: str,
    query: str,
    entity_types: list[str] | None = None,
    include_synonyms: bool = True,
    limit: int = 30,
) -> list[dict]:
    """
    Project-scoped hybrid Chinese FTS5 + literal substring fallback + synonym expansion.
    Guarantees:
    - Strict project_id isolation (never crosses client projects)
    - Exact literal matches rank above synonym matches
    - Works for 1-char CJK, 2-char CJK ('通勤'), mixed EN/ZH ('Excel'), punctuation
    """
    q = (query or "").strip()
    if not q:
        return []

    terms = expand_synonyms(q) if include_synonyms else [q]
    found: dict[tuple[str, str], dict] = {}

    for term_idx, term in enumerate(terms):
        is_exact_term = term_idx == 0
        fts_toks = query_tokens_for_fts(term)
        rows = []
        if fts_toks:
            match_expr = " AND ".join(f'"{t.replace(chr(34), "")}"' for t in fts_toks)
            sql = """
                SELECT entity_type, entity_id, title, body, bm25(search_index) AS score
                FROM search_index
                WHERE project_id = :pid AND tokens MATCH :mexpr
            """
            params: dict = {"pid": project_id, "mexpr": match_expr}
            if entity_types:
                placeholders = ", ".join(f":et{i}" for i in range(len(entity_types)))
                sql += f" AND entity_type IN ({placeholders})"
                for i, et in enumerate(entity_types):
                    params[f"et{i}"] = et
            sql += " ORDER BY score LIMIT :lim"
            params["lim"] = limit
            rows = db.execute(text(sql), params).fetchall()

        # Verify literal containment for each whitespace-separated clause so:
        # 1) FTS bigram collisions don't false-match
        # 2) Multi-word queries like "通勤 offer" or "Excel 报价单" match docs containing ALL clauses
        term_lower = term.lower()
        clauses = [c for c in re.split(r"\s+", term_lower) if c]
        matched_this_term = 0
        for r in rows:
            haystack = f"{r.title} {r.body}".lower()
            if not all(c in haystack for c in clauses):
                continue
            matched_this_term += 1
            key = (r.entity_type, r.entity_id)
            if key not in found:
                found[key] = {
                    "entity_type": r.entity_type,
                    "entity_id": r.entity_id,
                    "title": r.title,
                    "snippet": r.body[:180],
                    "match_kind": "exact" if is_exact_term else f"synonym:{term}",
                    "rank_score": (0.0 if is_exact_term else 10.0) + float(r.score or 0.0),
                }

        # Fallback literal scan inside project scope when FTS yielded 0 verified hits (e.g. punctuation like C++, 3.5%)
        if matched_this_term == 0 and clauses:
            like_clauses = []
            params_fb: dict = {"pid": project_id, "lim": limit}
            for ci, cl in enumerate(clauses):
                escaped = cl.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
                params_fb[f"pat{ci}"] = f"%{escaped}%"
                like_clauses.append(
                    f"(lower(title) LIKE :pat{ci} ESCAPE '\\' OR lower(body) LIKE :pat{ci} ESCAPE '\\')"
                )
            sql_fb = f"""
                SELECT entity_type, entity_id, title, body
                FROM search_index
                WHERE project_id = :pid AND {' AND '.join(like_clauses)}
            """
            if entity_types:
                placeholders = ", ".join(f":et{i}" for i in range(len(entity_types)))
                sql_fb += f" AND entity_type IN ({placeholders})"
                for i, et in enumerate(entity_types):
                    params_fb[f"et{i}"] = et
            sql_fb += " LIMIT :lim"
            fb_rows = db.execute(text(sql_fb), params_fb).fetchall()
            for r in fb_rows:
                key = (r.entity_type, r.entity_id)
                if key not in found:
                    found[key] = {
                        "entity_type": r.entity_type,
                        "entity_id": r.entity_id,
                        "title": r.title,
                        "snippet": r.body[:180],
                        "match_kind": "exact_literal" if is_exact_term else f"synonym:{term}",
                        "rank_score": 1.0 if is_exact_term else 11.0,
                    }

    results = sorted(found.values(), key=lambda x: x["rank_score"])
    return results[:limit]


# ============================================================================
# 中文字符 n-gram TF-IDF + 余弦相似度（用于事件去重归并和候选召回）
# ============================================================================


def char_ngrams(text_str: str, n_range: tuple[int, int] = (2, 3)) -> Counter:
    cleaned = re.sub(r"\s+", "", (text_str or "").lower())
    cleaned = re.sub(r"[^\u4e00-\u9fffa-z0-9]", "", cleaned)
    counts: Counter = Counter()
    if len(cleaned) < 2:
        if cleaned:
            counts[cleaned] = 1
        return counts
    for n in range(n_range[0], n_range[1] + 1):
        for i in range(max(0, len(cleaned) - n + 1)):
            counts[cleaned[i : i + n]] += 1
    return counts


def tfidf_cosine_similarity(text_a: str, text_b: str, corpus: list[str] | None = None) -> float:
    """Compute Chinese character n-gram TF-IDF cosine similarity in [0, 1]."""
    vec_a = char_ngrams(text_a)
    vec_b = char_ngrams(text_b)
    if not vec_a or not vec_b:
        return 0.0
    if not (vec_a.keys() & vec_b.keys()):
        return 0.0

    docs = list(corpus) if corpus else [text_a, text_b]
    num_docs = max(len(docs), 2)
    df: Counter = Counter()
    for d in docs:
        for gram in char_ngrams(d).keys():
            df[gram] += 1

    def to_tfidf(vec: Counter) -> dict[str, float]:
        total = sum(vec.values()) or 1
        out: dict[str, float] = {}
        for g, c in vec.items():
            idf = math.log((num_docs + 1) / (df.get(g, 1) + 1)) + 1.0
            out[g] = (c / total) * idf
        return out

    ta = to_tfidf(vec_a)
    tb = to_tfidf(vec_b)
    common = set(ta.keys()) & set(tb.keys())
    if not common:
        return 0.0
    dot = sum(ta[g] * tb[g] for g in common)
    norm_a = math.sqrt(sum(v * v for v in ta.values()))
    norm_b = math.sqrt(sum(v * v for v in tb.values()))
    if norm_a == 0 or norm_b == 0:
        return 0.0
    return round(dot / (norm_a * norm_b), 4)
