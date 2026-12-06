#!/usr/bin/env python3
"""핵심 경로 가드(깨짐 방지). 레지스트리: guard/critical_paths.json

  python3 guard/guard.py lint   [--base REF]   # skip·끄는 주석·우회 플래그·승인 없는 가드 변경 검사
  python3 guard/guard.py select [--base REF]   # 바뀐 파일 → 관련 핵심 경로 목록
  python3 guard/guard.py run    [--base REF | --all]  # 고른 경로의 E2E + 기존 시험 실행(E2E skip 0개여야 통과)

--base 를 주면 `git diff BASE...HEAD` 로 바뀐 파일·더한 줄을 본다. 안 주면 전체 실행/전체 검사.
승인 표시: PR 라벨 `guard-approved` → CI 가 GUARD_APPROVED=1 로 넘김. 손으로 env 를 켜는 길은 없음(워크플로가 라벨에서만 만듦).
"""
from __future__ import annotations

import argparse
import fnmatch
import json
import os
import re
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
REG = 'guard/critical_paths.json'

BYPASS_ENV = ('SKIP_GUARD', 'GUARD_SKIP', 'NO_GUARD', 'DISABLE_GUARD', 'GUARD_DISABLE', 'GUARD_OFF',
              'BYPASS_GUARD', 'GUARD_BYPASS', 'SKIP_E2E', 'SKIP_TESTS', 'SKIP_TEST')
BYPASS_RE = re.compile(r'\b(' + '|'.join(BYPASS_ENV) + r')\b|\[(skip ci|ci skip|no ci|skip actions|actions skip)\]|--no-verify', re.I)
WORKFLOW_BYPASS_RE = re.compile(r'continue-on-error:\s*true|\|\|\s*true\b|\bexit\s+0\b')

SKIP_RES = [
    (re.compile(r'\b(test|it|describe|suite|context)\.(skip|only|todo)\s*\('), 'JS test.skip/only/todo'),
    (re.compile(r'\b(xit|xdescribe|xtest|xcontext|fit|fdescribe)\s*\('), 'JS xit/fit'),
    (re.compile(r'\b(test|it|describe)\s*\(\s*([\'"`]).*?\2\s*,\s*\{[^}]*\b(skip|todo|only)\s*:'), 'JS test(…, { skip/todo/only })'),
    (re.compile(r'\bt\.(skip|todo)\s*\('), 'JS t.skip()/t.todo()'),
    (re.compile(r'@(unittest\.)?skip(If|Unless)?\b'), 'Python @skip/@skipIf/@skipUnless'),
    (re.compile(r'@pytest\.mark\.(skip|skipif|xfail)\b'), 'Python @pytest.mark.skip/xfail'),
    (re.compile(r'\.skipTest\s*\('), 'Python self.skipTest()'),
    (re.compile(r'\bpytest\.skip\s*\('), 'Python pytest.skip()'),
    (re.compile(r'raise\s+(unittest\.)?SkipTest\b'), 'Python raise SkipTest'),
]
DISABLED_RES = [
    (re.compile(r'^\s*(//|/\*|\*|#)\s*(test|it|describe|suite)(\.\w+)?\s*\('), '주석으로 끈 JS 시험'),
    (re.compile(r'^\s*#\s*(def\s+test|class\s+Test|class\s+T\b|@)'), '주석으로 끈 Python 시험'),
    (re.compile(r'(?i)\b(DISABLED_TEST|disable[d]?\s+test|test\s+disabled)\b|시험\s*끔|테스트\s*끔|시험\s*꺼\s*둠|테스트\s*꺼\s*둠'), '시험을 끈다는 표시'),
]

FIX_SKIP = ('고치는 법: skip/only/todo/xit/@skip… 을 지우고 시험이 실제로 돌게 하세요. '
            '환경이 없어서 못 도는 시험이면 CI 에 그 환경을 깔거나(.github/workflows/guard.yml), '
            '핵심 경로 E2E 가 아닌 곳으로 옮기고 PR 에 이유를 적은 뒤 유진님 확인으로 라벨 guard-approved 를 받으세요.')
FIX_DISABLED = '고치는 법: 주석 처리한 시험을 되살리거나, 필요 없으면 _archive/ 로 옮기고 레지스트리에서 이유를 적으세요(라벨 guard-approved 필요).'
FIX_BYPASS = ('고치는 법: 우회 플래그(SKIP_GUARD 등)·[skip ci]·--no-verify·continue-on-error·`|| true` 를 지우세요. '
              '가드를 잠깐 끄는 길은 없습니다. 시험이 틀렸다면 시험을 고치고 라벨 guard-approved 를 받으세요.')
FIX_APPROVE = ('고치는 법: 가드·레지스트리·핵심 E2E 를 바꾸려면 PR 에 바꾼 이유를 적고, 유진님 확인 뒤 PR 라벨 `guard-approved` 를 붙이세요. '
               '라벨을 붙이면 CI 가 다시 돕니다. 실수로 바꾼 것이면 그 파일을 main 과 같게 되돌리세요.')


def sh(*args, check=True) -> str:
    if args and args[0] == 'git':
        args = ('git', '-c', 'core.quotepath=off') + tuple(args[1:])  # 한글 파일 이름을 \354… 로 바꾸지 않게
    p = subprocess.run(list(args), cwd=ROOT, capture_output=True, text=True)
    if check and p.returncode != 0:
        raise SystemExit(f'명령 실패: {" ".join(args)}\n{p.stderr}')
    return p.stdout


def glob_re(pat: str) -> re.Pattern:
    out, i = '', 0
    while i < len(pat):
        if pat.startswith('**/', i):
            out += '(?:.*/)?'; i += 3
        elif pat.startswith('**', i):
            out += '.*'; i += 2
        elif pat[i] == '*':
            out += '[^/]*'; i += 1
        elif pat[i] == '?':
            out += '[^/]'; i += 1
        else:
            out += re.escape(pat[i]); i += 1
    return re.compile('^' + out + '$')


def match_any(path: str, globs) -> bool:
    return any(glob_re(g).match(path) for g in globs)


def load_reg(path=None) -> dict:
    with open(os.path.join(ROOT, path or REG), encoding='utf-8') as fh:
        return json.load(fh)


def changed(base: str) -> list[str]:
    return [x for x in sh('git', 'diff', '--name-only', '--no-renames', f'{base}...HEAD').splitlines() if x]


def added_lines(base: str):
    """(파일, 줄번호, 내용) — 더하거나 바꾼 줄만."""
    out, cur, ln = [], None, 0
    for line in sh('git', 'diff', '-U0', '--no-renames', f'{base}...HEAD').splitlines():
        if line.startswith('+++ '):
            cur = line[6:] if line.startswith('+++ b/') else None
        elif line.startswith('@@'):
            m = re.search(r'\+(\d+)', line); ln = int(m.group(1)) if m else 0
        elif line.startswith('+') and cur:
            out.append((cur, ln, line[1:])); ln += 1
    return out


def is_test_file(p: str) -> bool:
    b = os.path.basename(p)
    return (p.startswith('tests/') or '/tests/' in p) and (b.endswith(('.js', '.mjs', '.cjs', '.ts', '.py')))


def base_has_registry(base: str) -> bool:
    return subprocess.run(['git', 'cat-file', '-e', f'{base}:{REG}'], cwd=ROOT, capture_output=True).returncode == 0


def check_env_bypass(errors: list):
    on = [k for k in BYPASS_ENV if os.environ.get(k)]
    if on:
        errors.append(f'[우회 플래그] 환경변수 {", ".join(on)} 가 켜져 있어요. 가드는 끌 수 없습니다. {FIX_BYPASS}')


def validate_registry(reg: dict, errors: list):
    ids = set()
    tracked = sh('git', 'ls-files').splitlines()
    for p in reg.get('paths', []):
        pid = p.get('id', '?')
        if pid in ids:
            errors.append(f'[레지스트리] 경로 id 「{pid}」가 두 번 있어요. 고치는 법: id 를 하나로 합치세요.')
        ids.add(pid)
        for k in ('name', 'entry', 'state_changes', 'owner_globs', 'e2e'):
            if not p.get(k):
                errors.append(f'[레지스트리] 「{pid}」에 {k} 가 비었어요. 고치는 법: guard/critical_paths.json 의 그 칸을 채우세요.')
        e2e = (p.get('e2e') or {}).get('file')
        if e2e and not os.path.isfile(os.path.join(ROOT, e2e)):
            errors.append(f'[레지스트리] 「{pid}」의 E2E 파일 {e2e} 이 없어요. 고치는 법: 파일을 되살리거나 레지스트리 경로를 고치세요(삭제 금지, _archive 로).')
        for t in p.get('existing_tests', []):
            if not os.path.isfile(os.path.join(ROOT, t['file'])):
                errors.append(f'[레지스트리] 「{pid}」의 기존 시험 {t["file"]} 이 없어요. 고치는 법: 레지스트리에서 경로를 고치세요.')
        for g in p.get('owner_globs', []):
            if not any(glob_re(g).match(f) for f in tracked):
                errors.append(f'[레지스트리] 「{pid}」의 담당 파일 패턴 {g} 에 맞는 파일이 없어요(이름이 바뀐 듯). 고치는 법: 지금 파일 이름으로 패턴을 고치세요.')


def scan_lines(lines, errors: list, critical: set):
    for f, ln, text in lines:
        if is_test_file(f):
            for rx, what in SKIP_RES:
                if rx.search(text):
                    errors.append(f'[skip] {f}:{ln} {what} → 시험을 건너뛰게 하는 변경이에요. {FIX_SKIP}')
            for rx, what in DISABLED_RES:
                if rx.search(text):
                    errors.append(f'[시험 끔] {f}:{ln} {what}. {FIX_DISABLED}')
        if not f.endswith('.md') and not f.startswith('guard/'):
            if BYPASS_RE.search(text):
                errors.append(f'[우회 플래그] {f}:{ln} 「{BYPASS_RE.search(text).group(0)}」. {FIX_BYPASS}')
        if f.startswith('.github/workflows/guard') and WORKFLOW_BYPASS_RE.search(text):
            errors.append(f'[우회 플래그] {f}:{ln} 가드 워크플로에 실패를 무시하는 줄. {FIX_BYPASS}')


def scan_critical_files(reg: dict, errors: list):
    for p in reg.get('paths', []):
        f = (p.get('e2e') or {}).get('file')
        if not f or not os.path.isfile(os.path.join(ROOT, f)):
            continue
        with open(os.path.join(ROOT, f), encoding='utf-8') as fh:
            for i, text in enumerate(fh, 1):
                for rx, what in SKIP_RES + DISABLED_RES:
                    if rx.search(text):
                        errors.append(f'[핵심 E2E skip] {f}:{i} {what}. 핵심 경로 E2E 는 건너뛸 수 없어요. {FIX_SKIP}')


def cmd_lint(a) -> int:
    errors: list[str] = []
    check_env_bypass(errors)
    reg = load_reg()
    validate_registry(reg, errors)
    scan_critical_files(reg, errors)
    crit = {(p.get('e2e') or {}).get('file') for p in reg.get('paths', [])}
    if a.base:
        files = changed(a.base)
        scan_lines(added_lines(a.base), errors, crit)
        protected = reg.get('protected_globs', [])
        touched = [f for f in files if match_any(f, protected)]
        if touched:
            if not base_has_registry(a.base):
                print(f'[가드 변경] 처음 도입(기준 브랜치에 {REG} 없음) → 승인 없이 통과: {len(touched)}개 파일')
            elif os.environ.get('GUARD_APPROVED') == '1':
                print(f'[가드 변경] 라벨 guard-approved 확인 → 통과: {", ".join(touched)}')
            else:
                errors.append(f'[가드 변경] 승인 표시 없이 가드·레지스트리·핵심 E2E 를 바꿨어요: {", ".join(touched)}. {FIX_APPROVE}')
    if errors:
        print('가드 검사 실패 (%d건)' % len(errors))
        for e in errors:
            print(' - ' + e)
        return 1
    print('가드 검사 통과: 경로 %d개 · skip/끄는 주석/우회 플래그 없음' % len(reg.get('paths', [])))
    return 0


def select(reg: dict, base: str | None, all_: bool):
    paths = reg.get('paths', [])
    if all_ or not base:
        return paths, '전체 실행(--all 또는 기준 없음)'
    files = changed(base)
    full = [f for f in files if match_any(f, reg.get('full_run_globs', []))]
    if full:
        return paths, '레지스트리·가드 파일이 바뀌어 전체 실행: ' + ', '.join(full)
    picked = []
    for p in paths:
        own = list(p.get('owner_globs', [])) + [(p.get('e2e') or {}).get('file', '')] + [t['file'] for t in p.get('existing_tests', [])]
        hit = [f for f in files if match_any(f, [g for g in own if g])]
        if hit:
            picked.append(p)
    why = f'바뀐 파일 {len(files)}개 → 관련 경로 {len(picked)}개'
    return picked, why


def cmd_select(a) -> int:
    picked, why = select(load_reg(), a.base, a.all)
    print(why)
    for p in picked:
        print(f' - {p["id"]}: {p["name"]}')
    return 0


def skipped_count(out: str) -> int:
    n = 0
    for m in re.finditer(r'^# (skipped|todo) (\d+)', out, re.M):
        n += int(m.group(2))
    for m in re.finditer(r'skipped=(\d+)', out):
        n += int(m.group(1))
    for m in re.finditer(r'expected failures=(\d+)', out):
        n += int(m.group(1))
    return n


def ran_count(out: str):
    m = re.search(r'^# tests (\d+)', out, re.M) or re.search(r'^Ran (\d+) tests?', out, re.M)
    return int(m.group(1)) if m else None


def run_cmd(cmd: list[str]):
    p = subprocess.run(cmd, cwd=ROOT, capture_output=True, text=True, env={**os.environ, 'PYTHONDONTWRITEBYTECODE': '1'})
    return p.returncode, (p.stdout or '') + (p.stderr or '')


def cmd_run(a) -> int:
    errors: list[str] = []
    check_env_bypass(errors)
    if errors:
        print('\n'.join(errors)); return 1
    reg = load_reg()
    picked, why = select(reg, a.base, a.all)
    print(why)
    if not picked:
        print('관련 핵심 경로 없음 → 핵심 시험 0개(통과)')
        return 0
    for pre in reg.get('prepare', []):
        rc, out = run_cmd(pre)
        if rc != 0:
            print(out[-3000:]); print(f'[준비 실패] {" ".join(pre)}. 고치는 법: 위 오류를 고치세요.'); return 1
    fails = []
    for p in picked:
        e = p['e2e']
        rc, out = run_cmd(e['cmd'])
        n, sk = ran_count(out), skipped_count(out)
        tag = f'{p["id"]} E2E ({e["file"]})'
        if rc != 0:
            fails.append(f'[핵심 경로 깨짐] {tag} 실패. 고치는 법: 아래 출력의 실패 줄을 보고 「{p["name"]}」 경로가 다시 돌게 고치세요. 시험을 고치거나 끄지 마세요.')
            print(out[-6000:])
        elif sk:
            fails.append(f'[핵심 E2E skip] {tag} 에서 {sk}개를 건너뛰었어요. {FIX_SKIP}')
        elif not n:
            fails.append(f'[핵심 E2E 0개] {tag} 에서 돈 시험이 0개예요. 고치는 법: 시험 파일이 비었거나 이름이 바뀌었는지 보세요.')
        else:
            print(f'통과 {tag}: {n}개')
        for t in p.get('existing_tests', []):
            rc, out = run_cmd(t['cmd'])
            n, sk = ran_count(out), skipped_count(out)
            if rc != 0:
                fails.append(f'[기존 시험 실패] {p["id"]} · {t["file"]}. 고치는 법: 아래 출력의 실패를 고치세요.')
                print(out[-6000:])
            else:
                print(f'통과 {p["id"]} · {t["file"]}: {n}개' + (f' (환경 없어 건너뜀 {sk}개 · 예전부터 있던 조건부 skip, 새로 더하면 lint 실패)' if sk else ''))
    if fails:
        print('핵심 경로 시험 실패 (%d건)' % len(fails))
        for f in fails:
            print(' - ' + f)
        return 1
    print('핵심 경로 시험 통과: %d개 경로' % len(picked))
    return 0


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('cmd', choices=('lint', 'select', 'run'))
    ap.add_argument('--base')
    ap.add_argument('--all', action='store_true')
    a = ap.parse_args(argv)
    return {'lint': cmd_lint, 'select': cmd_select, 'run': cmd_run}[a.cmd](a)


if __name__ == '__main__':
    sys.exit(main())
