#!/usr/bin/env python3
"""시트·연습장·볼트 내용을 말하기 전 원문 해시/수정시각을 대조한다.

확인 불가면 추측하지 말고 「확인 불가」만 말한다.
쓰임: python3 origin_guard.py --source <원문> [--copy <사본>] [--max-sec 3600]
종료 0 = 말해도 됨, 2 = 확인 불가 또는 옛 자료.
"""
from __future__ import annotations
import argparse, json, sys
import freshness_gate as FG


def check(source, copy=None, max_sec=FG.BOARD_MAX_SEC):
    return FG.before_speak(source, copy, max_sec=max_sec)


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--source", required=True, help="원문 파일")
    ap.add_argument("--copy", default=None, help="사본 JSON(원문 해시 기록)")
    ap.add_argument("--max-sec", type=int, default=FG.BOARD_MAX_SEC)
    a = ap.parse_args(argv)
    r = check(a.source, a.copy, a.max_sec)
    print(json.dumps(r, ensure_ascii=False))
    if not r.get("speak"):
        print(r.get("message") or FG.UNCONFIRMED, file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
