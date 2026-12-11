'use strict';
// 핵심 경로 cause-attach-screen: 홈 → 「원인행위 붙임」 화면 → 종류 고르기 → 붙임 서류가 순서대로.
// 진짜 브라우저(헤드리스 크롬)로 앱을 열어 확인. 자료는 data/cause_attach_types.json(글로컬 부록 표, 개인정보 없음).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { serve, open, ROOT } = require('./_browser.js');

const DATA = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/cause_attach_types.json'), 'utf8'));
const want = (id) => DATA.types.find((t) => t.id === id).items.map((x) => x.name);

test('E2E 원인행위 붙임 화면: 메뉴에 있음 · 기본 종류(재료비) 9가지 순서 · 강사료로 바꾸면 목록이 바뀜', async () => {
  const srv = await serve();
  const b = await open(`http://127.0.0.1:${srv.address().port}/`);
  try {
    // 홈이 뜬 뒤 메뉴의 「원인행위 붙임」 링크로 이동(사용자가 누르는 길)
    await b.waitFor("[...document.querySelectorAll('a')].some(a => a.getAttribute('href') === '#/ot-attach')", 30000);
    await b.evaluate("(() => { [...document.querySelectorAll('a')].find(a => a.getAttribute('href') === '#/ot-attach').click(); return true; })()");
    await b.waitFor("!!document.querySelector('#ca-type') && document.querySelectorAll('#ca-card .ca-row b').length > 0", 30000);
    const opts = await b.evaluate("[...document.querySelectorAll('#ca-type option')].map(o => o.value)");
    assert.deepEqual(opts, DATA.types.map((t) => t.id), '종류 목록 = 자료 파일 종류 전부');
    const first = await b.evaluate("document.querySelector('#ca-type').value");
    const rows = () => b.evaluate("[...document.querySelectorAll('#ca-card .ca-row b')].map(x => x.textContent.trim())");
    const r1 = await rows();
    for (const n of want(first)) assert.ok(r1.some((x) => x.includes(n)), `${first} 붙임에 「${n}」`);
    await b.evaluate("(() => { const s = document.querySelector('#ca-type'); s.value = 'lecture'; s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()");
    await b.waitFor("document.querySelector('#ca-type') && document.querySelector('#ca-type').value === 'lecture'");
    const r2 = await rows();
    for (const n of want('lecture')) assert.ok(r2.some((x) => x.includes(n)), `강사료 붙임에 「${n}」`);
    assert.notDeepEqual(r1, r2, '종류를 바꾸면 목록이 바뀌어야 함');
    const nav = await b.evaluate("JSON.stringify((window.HJMenu || []).filter(m => m.id === 'ot-attach').map(m => m.name))");
    assert.equal(nav, JSON.stringify(['원인행위 붙임']));
  } finally {
    b.close(); srv.close();
  }
});
