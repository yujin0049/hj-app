/* AI 1인 스타트업(OPC) 노트 계산. 시드·검색·분류·가져오기 병합. 저장은 화면이 localStorage에 맡김. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HJOpcNote = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var STORE_KEY = 'hj-opc-note';
  var SEED_VERSION = 1;
  var KIND = 'hj-opc-note';

  var CAT_DEEPSEEK = 'cat-deepseek';
  var CAT_CHINA = 'cat-china-opc';
  var CAT_APPLY = 'cat-apply';

  function defaultCategories() {
    return [
      { id: CAT_DEEPSEEK, name: '①딥시크 오픈소스' },
      { id: CAT_CHINA, name: '②중국 OPC 수익 패턴' },
      { id: CAT_APPLY, name: '③유진님 적용법' }
    ];
  }

  function seedCards() {
    return [
      {
        id: 'opc-seed-1',
        categoryId: CAT_DEEPSEEK,
        title: 'DeepSeek-V4.1-Flash-1214',
        body: '2026-12-14 공개, MIT 라이선스 오픈웨이트. 컴퓨터 조작·병렬 툴 호출 강화. API 가격 100만 토큰당 입력 $0.3 / 출력 $1.2.',
        sources: [{ text: 'https://api-docs.deepseek.com/updates.md', url: 'https://api-docs.deepseek.com/updates.md' }],
        date: '2026-12-14',
        tags: []
      },
      {
        id: 'opc-seed-2',
        categoryId: CAT_DEEPSEEK,
        title: 'DeepSeek Harness v0.4.0-rc.1',
        body: '2026-12-27 GitHub 프리릴리스. 세션 전문 검색, 작업별 보조 모델 지정, 멀티 폴더 작업.',
        sources: [{ text: 'https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.4.0-rc.1', url: 'https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.4.0-rc.1' }],
        date: '2026-12-27',
        tags: []
      },
      {
        id: 'opc-seed-3',
        categoryId: CAT_CHINA,
        title: '중국 OPC 통계',
        body: '창업자 75%가 비개발자, AI 비용 1위안이 인건비 72위안을 대체(Hongguhui 2026 OPC 리포트).',
        sources: [{ text: 'https://cnbizinsight.com', url: 'https://cnbizinsight.com' }],
        date: '',
        tags: []
      },
      {
        id: 'opc-seed-4',
        categoryId: CAT_CHINA,
        title: '패턴① 초저가 API 버티컬 앱',
        body: '예: EssaySay 4개월 1.5만 유저.',
        sources: [{ text: 'https://emergent.sh', url: 'https://emergent.sh' }],
        date: '',
        tags: []
      },
      {
        id: 'opc-seed-5',
        categoryId: CAT_CHINA,
        title: '패턴② AI 콘텐츠·영상 툴 + 외주',
        body: '예: Toonflow 월 4만 달러.',
        sources: [{ text: 'https://emergent.sh', url: 'https://emergent.sh' }],
        date: '',
        tags: []
      },
      {
        id: 'opc-seed-6',
        categoryId: CAT_CHINA,
        title: '패턴③ 중소기업 AI 워크플로 대행',
        body: '1인 엔지니어 월 1.5만 달러.',
        sources: [{ text: 'https://emergent.sh', url: 'https://emergent.sh' }],
        date: '',
        tags: []
      },
      {
        id: 'opc-seed-7',
        categoryId: CAT_APPLY,
        title: '1단계 API부터',
        body: '서버를 사지 않고 API로 시작.',
        sources: [{ text: '대장 정리(2026-12-29)', url: '' }],
        date: '2026-12-29',
        tags: []
      },
      {
        id: 'opc-seed-8',
        categoryId: CAT_APPLY,
        title: '2단계 모델 역할 분담',
        body: '강한 모델은 기획·검수, deepseek-flash는 대량 실행.',
        sources: [{ text: '대장 정리(2026-12-29)', url: '' }],
        date: '2026-12-29',
        tags: []
      },
      {
        id: 'opc-seed-9',
        categoryId: CAT_APPLY,
        title: '3단계 기존 앱 백엔드 연결',
        body: '법령 검증 앱·부지 스크리닝 앱·고마진 단건 리포트 백엔드에 deepseek-flash 연결.',
        sources: [{ text: '대장 정리(2026-12-29)', url: '' }],
        date: '2026-12-29',
        tags: []
      }
    ];
  }

  function seedIds() {
    return seedCards().map(function (c) { return c.id; });
  }

  function emptyState() {
    return { seedVersion: 0, categories: defaultCategories(), cards: [], deletedIds: [] };
  }

  function copyCard(c) {
    if (!c || typeof c !== 'object') return { id: '', categoryId: '', title: '', body: '', sources: [], date: '', tags: [] };
    return {
      id: String(c.id || ''),
      categoryId: String(c.categoryId || ''),
      title: String(c.title || ''),
      body: String(c.body || ''),
      sources: normalizeSources(c.sources),
      date: String(c.date || ''),
      tags: normalizeTags(c.tags)
    };
  }

  function copyCat(c) {
    if (!c || typeof c !== 'object') return { id: '', name: '' };
    return { id: String(c.id || ''), name: String(c.name || '') };
  }

  function bag() {
    return Object.create(null);
  }

  function normalizeTags(tags) {
    if (Array.isArray(tags)) {
      return tags.map(function (t) { return String(t || '').trim(); }).filter(Boolean);
    }
    return String(tags || '').split(/[,，]/).map(function (t) { return t.trim(); }).filter(Boolean);
  }

  function isHttpUrl(s) {
    return /^https?:\/\//i.test(String(s || '').trim());
  }

  function normalizeSources(sources) {
    var out = [];
    if (typeof sources === 'string') sources = sources.trim() ? [sources] : [];
    if (!Array.isArray(sources)) return out;
    sources.forEach(function (s) {
      if (!s) return;
      if (typeof s === 'string') {
        var t = s.trim();
        if (!t) return;
        out.push({ text: t, url: isHttpUrl(t) ? t : '' });
        return;
      }
      var text = String(s.text || s.url || '').trim();
      var url = String(s.url || '').trim();
      if (!url && isHttpUrl(text)) url = text;
      if (url && !isHttpUrl(url)) url = '';
      if (!text && url) text = url;
      if (!text) return;
      out.push({ text: text, url: url });
    });
    return out;
  }

  function parseSourcesText(raw) {
    return String(raw || '').split(/\n+/).map(function (line) { return line.trim(); }).filter(Boolean).map(function (line) {
      var cut = line.lastIndexOf(' | ');
      if (cut > 0) {
        var label = line.slice(0, cut).trim();
        var href = line.slice(cut + 3).trim();
        if (isHttpUrl(href)) return { text: label || href, url: href };
      }
      return { text: line, url: isHttpUrl(line) ? line : '' };
    });
  }

  function sourcesText(sources) {
    return normalizeSources(sources).map(function (s) {
      if (s.url && s.text && s.text !== s.url) return s.text + ' | ' + s.url;
      return s.url || s.text;
    }).join('\n');
  }

  function cloneState(st) {
    st = st && typeof st === 'object' ? st : emptyState();
    var cats = Array.isArray(st.categories) ? st.categories : [];
    var cards = Array.isArray(st.cards) ? st.cards : [];
    var deleted = Array.isArray(st.deletedIds) ? st.deletedIds : [];
    return {
      seedVersion: Number(st.seedVersion) || 0,
      categories: cats.map(copyCat).filter(function (c) { return c.id && c.name; }),
      cards: cards.map(copyCard).filter(function (c) { return c.id; }),
      deletedIds: deleted.map(String)
    };
  }

  function ensureCategories(st) {
    var have = bag();
    st.categories.forEach(function (c) { have[c.id] = 1; });
    defaultCategories().forEach(function (c) {
      if (!have[c.id]) st.categories.push(copyCat(c));
    });
    return st;
  }

  function applySeed(state) {
    var st = cloneState(state);
    ensureCategories(st);
    if (st.seedVersion >= SEED_VERSION) return st;
    var have = bag();
    st.cards.forEach(function (c) { have[c.id] = 1; });
    var gone = bag();
    st.deletedIds.forEach(function (id) { gone[id] = 1; });
    seedCards().forEach(function (c) {
      if (gone[c.id] || have[c.id]) return;
      st.cards.push(copyCard(c));
      have[c.id] = 1;
    });
    st.seedVersion = SEED_VERSION;
    return st;
  }

  function load(storage) {
    var raw = null;
    try { raw = storage && storage.getItem ? storage.getItem(STORE_KEY) : null; } catch (e) { raw = null; }
    var parsed = null;
    if (raw) {
      try { parsed = JSON.parse(raw); } catch (e) { parsed = null; }
    }
    return applySeed(parsed || emptyState());
  }

  function save(storage, state) {
    var st = cloneState(state);
    var ok = false;
    try {
      if (storage && storage.setItem) {
        storage.setItem(STORE_KEY, JSON.stringify(st));
        ok = true;
      }
    } catch (e) { ok = false; }
    return { ok: ok, state: st };
  }

  function newId(prefix) {
    var id = (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : ('n' + Date.now() + '-' + Math.random().toString(16).slice(2));
    return (prefix || 'opc') + '-' + id;
  }

  function haystack(card, categories) {
    var catName = '';
    (categories || []).forEach(function (c) { if (c.id === card.categoryId) catName = c.name; });
    var src = normalizeSources(card.sources).map(function (s) { return s.text + ' ' + s.url; }).join(' ');
    return [card.title, card.body, (card.tags || []).join(' '), src, card.date, catName].join('\n').toLowerCase();
  }

  function searchCards(cards, query, categories) {
    var q = String(query || '').trim().toLowerCase();
    if (!q) return (cards || []).slice();
    return (cards || []).filter(function (c) { return haystack(c, categories).indexOf(q) >= 0; });
  }

  function filterCategory(cards, categoryId) {
    if (!categoryId) return (cards || []).slice();
    return (cards || []).filter(function (c) { return c.categoryId === categoryId; });
  }

  function visibleCards(state, query, categoryId) {
    var st = cloneState(state);
    return searchCards(filterCategory(st.cards, categoryId), query, st.categories);
  }

  function groupByCategory(state, cards) {
    var st = cloneState(state);
    var list = cards || st.cards;
    var by = bag();
    list.forEach(function (c) {
      var k = c.categoryId || '';
      if (!by[k]) by[k] = [];
      by[k].push(c);
    });
    var groups = [];
    st.categories.forEach(function (cat) {
      groups.push({ category: cat, cards: by[cat.id] || [] });
      delete by[cat.id];
    });
    Object.keys(by).forEach(function (k) {
      groups.push({ category: { id: k, name: k || '분류 없음' }, cards: by[k] });
    });
    return groups;
  }

  function upsertCard(state, card) {
    var st = cloneState(state);
    var item = copyCard(card);
    if (!item.id) item.id = newId('opc');
    if (!item.title) return st;
    st.deletedIds = st.deletedIds.filter(function (id) { return id !== item.id; });
    var idx = -1;
    st.cards.forEach(function (c, i) { if (c.id === item.id) idx = i; });
    if (idx >= 0) st.cards[idx] = item;
    else st.cards.push(item);
    if (item.categoryId && !st.categories.some(function (c) { return c.id === item.categoryId; })) {
      st.categories.push({ id: item.categoryId, name: item.categoryId });
    }
    return st;
  }

  function deleteCard(state, id) {
    var st = cloneState(state);
    id = String(id || '');
    st.cards = st.cards.filter(function (c) { return c.id !== id; });
    if (id && st.deletedIds.indexOf(id) < 0) st.deletedIds.push(id);
    return st;
  }

  function addCategory(state, name) {
    var st = cloneState(state);
    var n = String(name || '').trim();
    if (!n) return st;
    var exists = st.categories.some(function (c) { return c.name === n; });
    if (exists) return st;
    st.categories.push({ id: newId('cat'), name: n });
    return st;
  }

  function exportPayload(state) {
    var st = cloneState(state);
    return {
      kind: KIND,
      version: SEED_VERSION,
      exportedAt: new Date().toISOString(),
      categories: st.categories,
      cards: st.cards
    };
  }

  function parseImport(raw) {
    try {
      var obj = raw;
      if (typeof raw === 'string') {
        try { obj = JSON.parse(raw); } catch (e) { return { ok: false, error: 'JSON을 읽지 못했어요.' }; }
      }
      if (!obj || typeof obj !== 'object') return { ok: false, error: 'JSON 형식이 아니에요.' };
      var cards = Array.isArray(obj) ? obj : obj.cards;
      var categories = Array.isArray(obj) ? [] : obj.categories;
      if (categories == null) categories = [];
      if (!Array.isArray(cards)) return { ok: false, error: '카드 목록이 없어요.' };
      if (!Array.isArray(categories)) return { ok: false, error: '카테고리 목록이 올바르지 않아요.' };
      return {
        ok: true,
        categories: categories.map(copyCat).filter(function (c) { return c.id && c.name; }),
        cards: cards.map(copyCard).filter(function (c) { return c.id && c.title; })
      };
    } catch (e) {
      return { ok: false, error: '가져올 내용을 읽지 못했어요.' };
    }
  }

  function importPlan(state, incoming) {
    var st = cloneState(state);
    var parsed = incoming && incoming.ok != null ? incoming : parseImport(incoming);
    if (!parsed.ok) return parsed;
    var have = bag();
    st.cards.forEach(function (c) { have[c.id] = 1; });
    var conflicts = [];
    var fresh = [];
    parsed.cards.forEach(function (c) {
      if (have[c.id]) conflicts.push(c);
      else fresh.push(c);
    });
    return { ok: true, categories: parsed.categories, cards: parsed.cards, conflicts: conflicts, fresh: fresh };
  }

  function applyImport(state, incoming, overwrite) {
    var st = cloneState(state);
    var plan = importPlan(st, incoming);
    if (!plan.ok) return { state: st, added: 0, overwritten: 0, skipped: 0, error: plan.error };
    var catHave = bag();
    st.categories.forEach(function (c) { catHave[c.id] = 1; });
    (plan.categories || []).forEach(function (c) {
      if (!catHave[c.id]) {
        st.categories.push(copyCat(c));
        catHave[c.id] = 1;
      }
    });
    var added = 0;
    var overwritten = 0;
    var skipped = 0;
    plan.fresh.forEach(function (c) {
      st = upsertCard(st, c);
      added += 1;
    });
    plan.conflicts.forEach(function (c) {
      if (overwrite) {
        st = upsertCard(st, c);
        overwritten += 1;
      } else skipped += 1;
    });
    return { state: st, added: added, overwritten: overwritten, skipped: skipped };
  }

  function findCard(state, id) {
    var st = cloneState(state);
    for (var i = 0; i < st.cards.length; i++) if (st.cards[i].id === id) return st.cards[i];
    return null;
  }

  function categoryName(state, id) {
    var st = cloneState(state);
    for (var i = 0; i < st.categories.length; i++) if (st.categories[i].id === id) return st.categories[i].name;
    return '';
  }

  return {
    STORE_KEY: STORE_KEY,
    SEED_VERSION: SEED_VERSION,
    KIND: KIND,
    CAT_DEEPSEEK: CAT_DEEPSEEK,
    CAT_CHINA: CAT_CHINA,
    CAT_APPLY: CAT_APPLY,
    defaultCategories: defaultCategories,
    seedCards: seedCards,
    seedIds: seedIds,
    emptyState: emptyState,
    applySeed: applySeed,
    load: load,
    save: save,
    newId: newId,
    normalizeTags: normalizeTags,
    normalizeSources: normalizeSources,
    parseSourcesText: parseSourcesText,
    sourcesText: sourcesText,
    searchCards: searchCards,
    filterCategory: filterCategory,
    visibleCards: visibleCards,
    groupByCategory: groupByCategory,
    upsertCard: upsertCard,
    deleteCard: deleteCard,
    addCategory: addCategory,
    exportPayload: exportPayload,
    parseImport: parseImport,
    importPlan: importPlan,
    applyImport: applyImport,
    findCard: findCard,
    categoryName: categoryName,
    isHttpUrl: isHttpUrl
  };
});
