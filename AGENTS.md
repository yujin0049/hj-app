# AGENTS.md — hj-app(행정 업무 연습장)

사람·봇·코딩 에이전트 공통 한 장. 화면 설명은 PRODUCT.md·DESIGN.md.

## 완료 모습
- PR 하나 = 기능 하나. CI `guard` 초록(가드 검사 · 개인정보 검사 · 관련 핵심 경로 시험).
- 원인행위 붙임 핵심 경로 3개(종류별 붙임 화면 · 브라우저 붙임 PDF · 업무 PC 원클릭 생성기)가 그대로 돈다.
- main 은 늘 완성본이고 GitHub Pages 로 바로 나가요 → 화면 파일을 바꾸는 머지는 수업 없는 시간 + 되돌리기(git revert) 준비 뒤에.
- 공개 저장소: 실명·연락처·계좌·비밀키 금지, 예시 데이터 대신 「데이터 없음」.

## 핵심 경로 가드
- 레지스트리: `guard/critical_paths.json` — 경로마다 진입점·바뀌는 상태·담당 파일(glob)·E2E·기존 시험·부족분.
- E2E: `tests/critical/` (화면 = 헤드리스 크롬 `_browser.js`, 생성기 = 실제 PDF 생성 뒤 검사). 시드는 테스트 전용 가짜 값.
- CI: `.github/workflows/guard.yml`. 이럴 때 실패해요.
  - 시험을 건너뛰게 하는 변경(`test.skip`·`.only`·`.todo`·`xit`·`{ skip: … }`·`@skip`·`@skipUnless`·`skipTest`·`pytest.skip` 등)을 더함
  - 시험을 주석으로 끔
  - 우회 플래그(환경변수·문구로 가드를 끄려는 것, `[skip ci]`, `--no-verify`, 가드 워크플로의 `continue-on-error`·`|| true`)
  - `guard/`·워크플로·`tests/critical/` 를 PR 라벨 `guard-approved` 없이 바꿈
  - 바뀐 파일과 관련된 핵심 경로 E2E·기존 시험 실패, 또는 핵심 E2E 가 skip/0개
  - `pii_baseline.py` 가 새 개인정보 낱말을 찾음
- 실패 메시지에 고치는 법이 한국어로 나와요. 가드를 끄는 길은 없어요.
- 예전부터 있던 조건부 skip(크롬·node·볼트 파일 없을 때)은 그대로 두고, 새로 더하는 것만 막아요.

## 명령
```
python3 guard/guard.py lint --base origin/main    # 가드 검사
python3 guard/guard.py select --base origin/main  # 바뀐 파일 → 관련 경로
python3 guard/guard.py run --base origin/main     # 관련 경로 시험만 (--all = 전체)
python3 pii_baseline.py                           # 개인정보(기준선에 없는 새 낱말만 실패)
node --test tests/*.test.js                       # JS 기존 시험
python3 -m unittest discover -s tests -p 'test_*.py'   # 파이썬 기존 시험(오래 걸림)
```

## 규칙 위치
- 화면·디자인: PRODUCT.md, DESIGN.md
- 봇 공통 규칙: 볼트 `봇공유/00 홈/규칙_총정리.md`(저장소 밖)
- 지킬 것: 강제 푸시 금지 · 파일 삭제 대신 `_archive/` · 비밀키·실명 금지 · 공식 PDF 에 봇 표기·경로 금지
