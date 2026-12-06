'use strict';
// 핵심 경로 ot-attach-browser-pdf: 「원인행위 붙임 만들기」에서 폴더를 고르면 → 칸 확인(plan) → 한 권 PDF(assemble).
// 화면과 같은 코어(js/otattach-core.js) + pdf-lib 로 끝까지 만들고, 결과 PDF 를 다시 열어 확인. 시드 = 가짜 파일(테스트 전용).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const ROOT = path.join(__dirname, '..', '..');
const C = require(path.join(ROOT, 'js/otattach-core.js'));
const { PDFDocument } = require(path.join(ROOT, 'js/vendor/pdf-lib.min.js'));
const JPG = fs.readFileSync(path.join(ROOT, 'tests/fixtures/otattach/tiny.jpg'));
const inflate = (u8) => { try { return zlib.inflateSync(u8); } catch (e) { return null; } };

/* 테스트 전용 가짜 서류 묶음 — 이름·금액은 지어낸 값 */
const SEED = [
  { name: '지급내역표.csv', text: '구분,시간,금액\n가짜강사A,2,10000\n' },
  { name: '신분증.jpg', bytes: JPG },
  { name: '재직증명서.jpg', bytes: JPG },
  { name: '통장사본.jpg', bytes: JPG },
  { name: '메모.txt', text: '만든봇: 이 줄은 칸에 안 들어가야 함' },
];

test('E2E 브라우저 붙임 PDF: 4칸 확인 → 4쪽 이상 PDF · 봇 표기·도구 이름 없음 · 한 칸 빠지면 PDF 안 만듦', async () => {
  const plan = await C.plan(SEED, inflate);
  assert.equal(plan.ok, true, JSON.stringify(plan.slots.map((s) => [s.id, s.state])));
  assert.deepEqual(plan.slots.map((s) => s.id), ['pay', 'idcard', 'employ', 'bank']);
  assert.equal(plan.outName, C.OUT_NAME);
  const built = await C.assemble([{ jpeg: JPG }, { jpeg: JPG }, { jpeg: JPG }, { jpeg: JPG }], PDFDocument, inflate);
  assert.equal(built.ok, true);
  const doc = await PDFDocument.load(built.bytes);
  assert.equal(doc.getPageCount(), 4);
  assert.equal(C.bytesHaveForbidden(built.bytes), false, '공식 PDF 에 봇 표기가 있으면 안 됨');
  assert.equal(Buffer.from(built.bytes).includes(Buffer.from('pdf-lib')), false, '도구 이름이 남으면 안 됨');
  const miss = await C.plan(SEED.filter((f) => !f.name.startsWith('통장')), inflate);
  assert.equal(miss.ok, false);
  assert.equal(miss.checklistOnly, true);
  assert.equal(miss.slots.find((s) => s.id === 'bank').state, 'missing');
});
