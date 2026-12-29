// OPC 노트 계산: node --test tests/opc_note_core.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../js/opc-note-core.js');

function mem() {
  const m = {};
  return {
    getItem(k) { return Object.prototype.hasOwnProperty.call(m, k) ? m[k] : null; },
    setItem(k, v) { m[k] = String(v); }
  };
}

test('처음 열면 시드 카드 9장이 들어간다', () => {
  const st = C.load(mem());
  assert.equal(st.seedVersion, 1);
  assert.equal(st.cards.length, 9);
  assert.equal(st.cards[0].title, 'DeepSeek-V4.1-Flash-1214');
  assert.equal(st.cards[1].sources[0].url, 'https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.4.0-rc.1');
  assert.equal(st.cards[6].sources[0].text, '대장 정리(2026-12-29)');
  assert.equal(st.categories.length, 3);
});

test('시드는 한 번만, 지운 카드는 다시 살아나지 않는다', () => {
  const s = mem();
  let st = C.load(s);
  st = C.deleteCard(st, 'opc-seed-1');
  C.save(s, st);
  const again = C.load(s);
  assert.equal(again.cards.some((c) => c.id === 'opc-seed-1'), false);
  assert.equal(again.cards.length, 8);
  const reseed = C.applySeed(again);
  assert.equal(reseed.cards.some((c) => c.id === 'opc-seed-1'), false);
});

test('추가·수정이 저장된다', () => {
  const s = mem();
  let st = C.load(s);
  st = C.upsertCard(st, {
    id: 'opc-user-1',
    categoryId: C.CAT_APPLY,
    title: '시험 카드',
    body: '본문',
    sources: ['https://example.invalid/note'],
    date: '2026-12-29',
    tags: ['시험']
  });
  C.save(s, st);
  st = C.load(s);
  const card = C.findCard(st, 'opc-user-1');
  assert.equal(card.title, '시험 카드');
  st = C.upsertCard(st, Object.assign({}, card, { title: '고친 제목', body: '고친 본문' }));
  C.save(s, st);
  assert.equal(C.findCard(C.load(s), 'opc-user-1').title, '고친 제목');
});

test('제목·본문·태그·출처로 찾는다', () => {
  const st = C.load(mem());
  assert.equal(C.searchCards(st.cards, 'Harness', st.categories).length, 1);
  assert.equal(C.searchCards(st.cards, 'EssaySay', st.categories)[0].id, 'opc-seed-4');
  assert.equal(C.searchCards(st.cards, 'cnbizinsight', st.categories)[0].id, 'opc-seed-3');
  const tagged = C.upsertCard(st, {
    id: 'opc-user-2', categoryId: C.CAT_DEEPSEEK, title: '태그카드', body: '없음', sources: [], date: '', tags: ['바늘태그']
  });
  assert.equal(C.searchCards(tagged.cards, '바늘태그', tagged.categories).length, 1);
});

test('카테고리로 거르고 새 카테고리를 넣는다', () => {
  let st = C.load(mem());
  assert.equal(C.filterCategory(st.cards, C.CAT_CHINA).length, 4);
  st = C.addCategory(st, '현장 메모');
  assert.equal(st.categories.length, 4);
  assert.equal(st.categories[3].name, '현장 메모');
});

test('내보내기·가져오기 병합, 같은 id는 덮어쓰기 선택', () => {
  let st = C.load(mem());
  const payload = C.exportPayload(st);
  assert.equal(payload.kind, 'hj-opc-note');
  const incoming = {
    kind: 'hj-opc-note',
    cards: [
      Object.assign({}, st.cards[0], { title: '덮어쓴 제목' }),
      { id: 'opc-imp-1', categoryId: C.CAT_APPLY, title: '가져온 카드', body: '병합', sources: [], date: '', tags: [] }
    ]
  };
  const plan = C.importPlan(st, incoming);
  assert.equal(plan.conflicts.length, 1);
  assert.equal(plan.fresh.length, 1);
  const skipped = C.applyImport(st, incoming, false);
  assert.equal(skipped.added, 1);
  assert.equal(skipped.skipped, 1);
  assert.equal(C.findCard(skipped.state, 'opc-seed-1').title, 'DeepSeek-V4.1-Flash-1214');
  const over = C.applyImport(st, incoming, true);
  assert.equal(over.overwritten, 1);
  assert.equal(C.findCard(over.state, 'opc-seed-1').title, '덮어쓴 제목');
  assert.equal(C.findCard(over.state, 'opc-imp-1').title, '가져온 카드');
});

test('저장한 뒤 다시 읽어도 그대로다', () => {
  const s = mem();
  let st = C.load(s);
  st = C.upsertCard(st, { id: 'keep-1', categoryId: C.CAT_APPLY, title: '유지', body: '남음', sources: [], date: '', tags: [] });
  C.save(s, st);
  const again = C.load(s);
  assert.equal(C.findCard(again, 'keep-1').body, '남음');
  assert.equal(again.cards.length, 10);
});

test('저장 실패는 ok false', () => {
  const bad = { getItem() { return null; }, setItem() { throw new Error('quota'); } };
  const got = C.save(bad, C.emptyState());
  assert.equal(got.ok, false);
});

test('이름과 주소가 다른 출처는 글자로 왕복한다', () => {
  const text = C.sourcesText([{ text: 'DeepSeek 소식', url: 'https://api-docs.deepseek.com/updates.md' }]);
  assert.equal(text, 'DeepSeek 소식 | https://api-docs.deepseek.com/updates.md');
  const parsed = C.parseSourcesText(text);
  assert.equal(parsed[0].text, 'DeepSeek 소식');
  assert.equal(parsed[0].url, 'https://api-docs.deepseek.com/updates.md');
});

test('깨진 가져오기는 던지지 않고 실패로 돌린다', () => {
  assert.equal(C.parseImport('{').ok, false);
  assert.equal(C.parseImport({ cards: [null], categories: 'nope' }).ok, false);
  const ok = C.parseImport({ cards: [{ id: 'a', title: '카드', sources: 'https://example.invalid' }] });
  assert.equal(ok.ok, true);
  assert.equal(ok.cards[0].sources[0].url, 'https://example.invalid');
});

test('같은 카테고리 이름은 다시 넣지 않는다', () => {
  let st = C.load(mem());
  const n = st.categories.length;
  st = C.addCategory(st, '①딥시크 오픈소스');
  assert.equal(st.categories.length, n);
});

test('constructor 같은 id도 새 카드로 가져온다', () => {
  const st = C.load(mem());
  const incoming = {
    cards: [
      Object.assign({}, st.cards[0], { title: '덮어쓴 제목' }),
      { id: 'constructor', categoryId: C.CAT_APPLY, title: '특수 id', body: '', sources: [], date: '', tags: [] }
    ]
  };
  const plan = C.importPlan(st, incoming);
  assert.equal(plan.fresh.some((c) => c.id === 'constructor'), true);
  const skipped = C.applyImport(st, incoming, false);
  assert.equal(C.findCard(skipped.state, 'constructor').title, '특수 id');
});
