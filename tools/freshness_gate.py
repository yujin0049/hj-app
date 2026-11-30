#!/usr/bin/env python3
"""원문 해시·생성시각 게이트. 기준을 넘기면 경고가 아니라 실패(fail-closed).

현황판(시트·board.json) 1시간, 포털 자료 24시간.
사본은 원문 해시+생성시각을 기록하고, 원문 해시가 다르면 사본을 _archive 로 옮긴 뒤
재조회하라고 알린다. 삭제는 하지 않는다. 확인 불가면 추측하지 않는다.
"""
from __future__ import annotations

import hashlib
import json
import os
import shutil
import sys
from datetime import datetime, timedelta, timezone

try:
    from zoneinfo import ZoneInfo
    KST = ZoneInfo("Asia/Seoul")
except Exception:
    KST = timezone(timedelta(hours=9))

BOARD_MAX_SEC = 60 * 60       # 현황판 1시간
PORTAL_MAX_SEC = 24 * 60 * 60  # 포털 24시간
UNCONFIRMED = "확인 불가"


def now() -> datetime:
    return datetime.now(KST)


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def sha256_file(path: str | os.PathLike) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def parse_ts(value) -> datetime | None:
    if value is None or value == "":
        return None
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=KST)
    s = str(value).strip().replace(" KST", "").replace("KST", "").strip()
    try:
        t = datetime.fromisoformat(s.replace("Z", "+00:00"))
        return t if t.tzinfo else t.replace(tzinfo=KST)
    except ValueError:
        pass
    for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M", "%Y-%m-%d"):
        try:
            t = datetime.strptime(s[:len("2026-11-30 20:00:00") if "%S" in fmt else 16 if "%H" in fmt else 10], fmt)
            return t.replace(tzinfo=KST)
        except ValueError:
            continue
    return None


def age_seconds(ts, at: datetime | None = None) -> float | None:
    t = parse_ts(ts)
    if t is None:
        return None
    return ((at or now()) - t).total_seconds()


def is_fresh(ts, max_sec: int, at: datetime | None = None) -> bool:
    age = age_seconds(ts, at)
    return age is not None and 0 <= age <= max_sec


def fail_closed(ts, max_sec: int, label: str = "자료", at: datetime | None = None) -> dict:
    """기준을 넘기거나 시각을 모르면 blocked=True. 내용은 쓰지 말고 배지만 보여 준다."""
    t = parse_ts(ts)
    age = age_seconds(ts, at)
    last = t.strftime("%Y-%m-%d %H:%M") if t else "시각 없음"
    badge = f"옛날 자료({last})"
    if t is None or age is None:
        return {"blocked": True, "ok": False, "reason": UNCONFIRMED, "badge": badge,
                "last": last, "label": label, "message": f"{label} 원문 시각을 확인할 수 없어 {UNCONFIRMED}."}
    if age > max_sec:
        hours = age / 3600
        return {"blocked": True, "ok": False, "reason": "stale", "badge": badge,
                "last": last, "label": label,
                "message": f"{label}가 {hours:.1f}시간 전({last})이라 표시를 막았습니다. {badge}"}
    return {"blocked": False, "ok": True, "reason": "fresh", "badge": "",
            "last": last, "label": label, "message": ""}


def provenance(source_path: str | os.PathLike | None = None, source_sha: str | None = None,
               generated_at: datetime | None = None, extra: dict | None = None) -> dict:
    gen = generated_at or now()
    rec = {
        "generated_at": gen.strftime("%Y-%m-%d %H:%M:%S KST"),
        "generated_iso": gen.isoformat(timespec="seconds"),
    }
    if source_path and os.path.exists(source_path):
        rec["source_path"] = str(source_path)
        rec["source_sha256"] = source_sha or sha256_file(source_path)
        rec["source_mtime"] = datetime.fromtimestamp(os.path.getmtime(source_path), KST).isoformat(timespec="seconds")
    elif source_sha:
        rec["source_sha256"] = source_sha
    if extra:
        rec.update(extra)
    return rec


def archive_copy(path: str | os.PathLike, archive_dir: str | os.PathLike | None = None) -> str:
    """사본을 _archive 로 옮긴다. 삭제하지 않는다. 옮긴 경로를 돌려 준다."""
    src = os.path.abspath(path)
    if not os.path.exists(src):
        return ""
    dest_dir = archive_dir or os.path.join(os.path.dirname(src), "_archive")
    os.makedirs(dest_dir, exist_ok=True)
    base = os.path.basename(src)
    stamp = now().strftime("%y%m%d_%H%M%S")
    dest = os.path.join(dest_dir, f"{stamp}_{base}")
    n = 2
    while os.path.exists(dest):
        dest = os.path.join(dest_dir, f"{stamp}_{n}_{base}")
        n += 1
    shutil.move(src, dest)
    return dest


def verify_copy(copy_path: str | os.PathLike, source_path: str | os.PathLike | None = None,
                expected_sha: str | None = None, archive: bool = True) -> dict:
    """사본의 기록 해시와 원문 해시를 대조한다. 다르면 사본을 _archive 로 옮기고 refetch=True."""
    copy_path = str(copy_path)
    if not os.path.exists(copy_path):
        return {"ok": False, "reason": UNCONFIRMED, "refetch": True, "message": f"사본 없음: {copy_path}"}
    recorded = None
    try:
        with open(copy_path, encoding="utf-8") as f:
            raw = f.read()
        if copy_path.endswith(".json"):
            i, j = raw.find("{"), raw.rfind("}")
            if i >= 0 and j > i:
                obj = json.loads(raw[i:j + 1])
                recorded = obj.get("source_sha256") or (obj.get("provenance") or {}).get("source_sha256")
    except Exception:
        recorded = None
    actual_src = None
    if source_path and os.path.exists(source_path):
        actual_src = sha256_file(source_path)
    expect = expected_sha or actual_src
    if not expect:
        return {"ok": False, "reason": UNCONFIRMED, "refetch": False,
                "message": "원문 해시를 확인할 수 없어 사본을 쓰지 않습니다. " + UNCONFIRMED}
    if recorded and recorded != expect:
        moved = archive_copy(copy_path) if archive else ""
        return {"ok": False, "reason": "hash_mismatch", "refetch": True, "archived": moved,
                "message": "원문 해시가 달라 사본을 폐기(_archive)했습니다. 다시 조회하세요."}
    if recorded is None and actual_src:
        # 기록 없는 옛 사본: 원문과 파일 해시가 다르면 폐기
        copy_sha = sha256_file(copy_path)
        # 내용이 원문과 같지는 않을 수 있음(가공본). 기록 없으면 확인 불가.
        return {"ok": False, "reason": UNCONFIRMED, "refetch": True,
                "message": "사본에 원문 해시 기록이 없어 확인 불가. 다시 조회하세요."}
    return {"ok": True, "reason": "match", "refetch": False, "source_sha256": expect}


def before_speak(source_path: str | os.PathLike | None, copy_path: str | os.PathLike | None = None,
                 max_sec: int = BOARD_MAX_SEC) -> dict:
    """시트·연습장·볼트 내용을 말하기 전 원문 해시/수정시각 대조. 확인 불가면 추측 금지."""
    if not source_path or not os.path.exists(source_path):
        return {"ok": False, "speak": False, "message": UNCONFIRMED + " (원문이 없거나 경로를 모름)"}
    mtime = datetime.fromtimestamp(os.path.getmtime(source_path), KST)
    age = fail_closed(mtime, max_sec, label="원문")
    if age["blocked"]:
        return {"ok": False, "speak": False, "message": age["message"], "badge": age["badge"]}
    if copy_path:
        v = verify_copy(copy_path, source_path)
        if not v["ok"]:
            return {"ok": False, "speak": False, "message": v["message"], "refetch": v.get("refetch")}
    return {"ok": True, "speak": True, "source_sha256": sha256_file(source_path), "source_mtime": mtime.isoformat(timespec="seconds")}
