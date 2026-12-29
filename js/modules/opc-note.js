/* AI 1인 스타트업(OPC) 노트 (#/opc-note). 메모 카드. 이 기기 localStorage만. 서버·로그인·API 키 없음. */
(function (root) {
  'use strict';
  var CSS = [
    '.on-wrap{max-width:680px;margin:0 auto;padding:0 0 48px;box-sizing:border-box}',
    '.on-head h1{margin:0 0 4px;font-size:1.35rem;letter-spacing:-.02em}',
    '.on-head p{margin:0;font-size:.86rem;color:var(--muted);line-height:1.45}',
    '.on-search{width:100%;box-sizing:border-box;min-height:48px;font-size:16px;margin:8px 0}',
    '.on-tools{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0}',
    '.on-tools .btn,.on-tools .btn-ghost{flex:1 1 140px}',
    '.on-cat{margin:14px 0 6px;font-size:1.02rem}',
    '.on-card{background:var(--card);border-radius:16px;padding:14px 16px;margin:0 0 8px}',
    '.on-card h2{margin:0 0 6px;font-size:1.05rem;line-height:1.35}',
    '.on-body{margin:0 0 8px;white-space:pre-wrap;line-height:1.5}',
    '.on-meta{font-size:.86rem;color:var(--muted);margin:4px 0;line-height:1.4}',
    '.on-src{margin:4px 0 0;font-size:.86rem;line-height:1.45;overflow-wrap:anywhere}',
    '.on-src a{word-break:break-all}',
    '.on-tags{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0 0}',
    '.on-empty{text-align:center;padding:24px 8px;color:var(--muted)}',
    '.on-file{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}'
  ].join('\n');

  function style() {
    if (document.getElementById('on-style')) return;
    var s = document.createElement('style');
    s.id = 'on-style';
    s.textContent = CSS;
    document.head.appendChild(s);
  }

  function core() { return root.HJOpcNote; }
  function loadCore() {
    if (root.HJOpcNote) return Promise.resolve(root.HJOpcNote);
    return new Promise(function (res, rej) {
      var s = document.createElement('script');
      s.src = new URL('js/opc-note-core.js?v=2', document.baseURI).href;
      s.onload = function () { res(root.HJOpcNote); };
      s.onerror = function () { rej(new Error('js/opc-note-core.js')); };
      document.body.appendChild(s);
    });
  }

  function storage() {
    try { return root.localStorage; } catch (e) { return null; }
  }

  var renderSeq = 0;
  var listFilter = { q: '', cat: '' };

  function readState() {
    var C = core();
    var st = C.load(storage());
    C.save(storage(), st);
    return st;
  }

  function writeState(st) {
    return core().save(storage(), st);
  }

  function stillHere(el, api, seq) {
    if (seq !== renderSeq) return false;
    if (!el || !el.isConnected) return false;
    return api.route().name === 'opc-note';
  }

  function listHref() {
    return href(listFilter);
  }

  function editHref(id) {
    return '#/opc-note/edit/' + encodeURIComponent(id);
  }

  function qget(api) {
    var p = new URLSearchParams(api.route().query || '');
    return { q: p.get('q') || '', cat: p.get('cat') || '' };
  }

  function href(f) {
    var q = [];
    if (f.q) q.push('q=' + encodeURIComponent(f.q));
    if (f.cat) q.push('cat=' + encodeURIComponent(f.cat));
    return '#/opc-note' + (q.length ? '?' + q.join('&') : '');
  }

  function download(filename, text) {
    var blob = new Blob([text], { type: 'application/json;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  function sourceHtml(api, sources) {
    var C = core();
    var list = C.normalizeSources(sources);
    if (!list.length) return '<p class="on-src muted">출처 없음</p>';
    return list.map(function (s) {
      if (s.url) {
        return '<p class="on-src">출처: <a href="' + api.esc(s.url) + '" target="_blank" rel="noopener noreferrer">' + api.esc(s.text) + '</a></p>';
      }
      return '<p class="on-src">출처: ' + api.esc(s.text) + '</p>';
    }).join('');
  }

  function tagsHtml(api, tags) {
    var list = tags || [];
    if (!list.length) return '';
    return '<div class="on-tags">' + list.map(function (t) {
      return '<span class="badge">' + api.esc(t) + '</span>';
    }).join('') + '</div>';
  }

  function render(el, api) {
    style();
    var seq = ++renderSeq;
    el.innerHTML = '<section class="card sk" aria-busy="true"><p class="muted">불러오는 중…</p><i></i><i></i><i></i></section>';
    loadCore().then(function () {
      if (!stillHere(el, api, seq)) return;
      var parts = api.route().parts;
      if (parts[1] === 'new') return editor(el, api, blankCard(readState()));
      if (parts[1] === 'edit' && parts[2]) {
        var found = core().findCard(readState(), parts[2]);
        if (!found) {
          el.innerHTML = '<button class="linkish" id="back" type="button">← 노트</button><section class="card"><p>없는 카드예요.</p></section>';
          el.querySelector('#back').onclick = function () { api.go(listHref()); };
          return;
        }
        return editor(el, api, found);
      }
      if (parts[1] && parts[1] !== 'edit') {
        var legacy = core().findCard(readState(), parts[1]);
        if (legacy) return editor(el, api, legacy);
        el.innerHTML = '<button class="linkish" id="back" type="button">← 노트</button><section class="card"><p>없는 카드예요.</p></section>';
        el.querySelector('#back').onclick = function () { api.go(listHref()); };
        return;
      }
      board(el, api);
    }).catch(function () {
      if (!stillHere(el, api, seq)) return;
      el.innerHTML = '<section class="card"><p>노트 계산 파일을 불러오지 못했어요. 새로고침해 주세요.</p></section>';
    });
  }

  function blankCard(st) {
    var d = new Date();
    var date = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    var cat = (st.categories[0] && st.categories[0].id) || '';
    return { id: '', categoryId: cat, title: '', body: '', sources: [], date: date, tags: [] };
  }

  function syncHash(f) {
    var h = href(f);
    if (location.hash !== h && root.history && history.replaceState) history.replaceState(null, '', h);
  }

  function chipsHtml(api, st, cat) {
    var h = '<button class="chip' + (cat ? '' : ' on') + '" type="button" data-cat="">전체</button>';
    st.categories.forEach(function (c) {
      h += '<button class="chip' + (cat === c.id ? ' on' : '') + '" type="button" data-cat="' + api.esc(c.id) + '">' + api.esc(c.name) + '</button>';
    });
    return h;
  }

  function listHtml(api, st, f) {
    var C = core();
    var rows = C.visibleCards(st, f.q, f.cat);
    var groups = C.groupByCategory(st, rows);
    var h = '<p class="muted" id="on-count">' + rows.length + '장</p>';
    var shown = 0;
    groups.forEach(function (g) {
      if (f.cat && g.category.id !== f.cat) return;
      if (!g.cards.length && f.q) return;
      if (!g.cards.length && !f.cat) return;
      shown += g.cards.length;
      h += '<h2 class="on-cat">' + api.esc(g.category.name) + '</h2>';
      if (!g.cards.length) {
        h += '<section class="card on-empty">이 분류의 카드가 없어요.</section>';
        return;
      }
      g.cards.forEach(function (c) {
        h += '<article class="on-card" data-id="' + api.esc(c.id) + '">';
        h += '<h2>' + api.esc(c.title) + '</h2>';
        h += '<p class="on-body">' + api.esc(c.body) + '</p>';
        if (c.date) h += '<p class="on-meta">' + api.esc(c.date) + '</p>';
        h += sourceHtml(api, c.sources);
        h += tagsHtml(api, c.tags);
        h += '<div class="row" style="margin-top:10px"><button class="btn-ghost small" type="button" data-edit="' + api.esc(c.id) + '">고치기</button>';
        h += '<button class="btn-ghost small" type="button" data-del="' + api.esc(c.id) + '">지우기</button></div>';
        h += '</article>';
      });
    });
    if (!shown) h += '<section class="card on-empty">이 조건의 카드가 없어요. 카드를 추가하거나 찾기를 바꿔 보세요.</section>';
    return h;
  }

  function bindList(el, api) {
    var C = core();
    el.querySelectorAll('[data-edit]').forEach(function (b) {
      b.onclick = function () { api.go(editHref(b.getAttribute('data-edit'))); };
    });
    el.querySelectorAll('[data-del]').forEach(function (b) {
      b.onclick = function () {
        var id = b.getAttribute('data-del');
        if (!confirm('이 카드를 지울까요?')) return;
        var saved = writeState(C.deleteCard(readState(), id));
        if (!saved.ok) { api.toast('이 기기에 저장하지 못했어요.'); return; }
        api.toast('지웠어요.');
        api.refresh();
      };
    });
  }

  function board(el, api) {
    var C = core();
    var st = readState();
    var f = qget(api);
    listFilter = { q: f.q, cat: f.cat };
    var h = '<div class="on-wrap"><button class="linkish" id="back" type="button">← 더보기</button>';
    h += '<section class="card on-head"><h1>AI 1인 스타트업(OPC) 노트</h1>';
    h += '<p>메모 카드는 이 기기에만 저장돼요. 서버로 보내지 않아요.</p>';
    h += '<label class="field"><span>찾기</span><input class="on-search" id="on-q" type="search" enterkeyhint="search" placeholder="제목·본문·태그·출처" value="' + api.esc(f.q) + '"></label>';
    h += '<div class="chips" id="on-cats">' + chipsHtml(api, st, f.cat) + '</div>';
    h += '<div class="on-tools"><button class="btn" id="on-add" type="button">카드 추가</button>';
    h += '<button class="btn-ghost" id="on-export" type="button">JSON 내보내기</button>';
    h += '<button class="btn-ghost" id="on-import" type="button">JSON 가져오기</button></div>';
    h += '<input class="on-file" id="on-file" type="file" accept="application/json,.json">';
    h += '<label class="field"><span>새 카테고리</span><input id="on-newcat" type="text" placeholder="이름"></label>';
    h += '<button class="btn-ghost small" id="on-addcat" type="button">카테고리 추가</button></section>';
    h += '<div id="on-list">' + listHtml(api, st, f) + '</div></div>';
    el.innerHTML = h;

    function paint() {
      var box = el.querySelector('#on-list');
      if (!box) return;
      box.innerHTML = listHtml(api, readState(), f);
      bindList(el, api);
      listFilter = { q: f.q, cat: f.cat };
      syncHash(f);
    }

    el.querySelector('#back').onclick = function () { api.go('#/more'); };
    el.querySelector('#on-add').onclick = function () { api.go('#/opc-note/new'); };
    var qTimer = 0;
    el.querySelector('#on-q').onkeydown = function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        f.q = String(e.target.value || '').trim();
        paint();
      }
    };
    el.querySelector('#on-q').oninput = function (e) {
      var v = e.target.value;
      clearTimeout(qTimer);
      qTimer = setTimeout(function () { f.q = String(v || '').trim(); paint(); }, 200);
    };
    function bindCats() {
      el.querySelectorAll('[data-cat]').forEach(function (b) {
        b.onclick = function () {
          f.cat = b.getAttribute('data-cat') || '';
          el.querySelector('#on-cats').innerHTML = chipsHtml(api, readState(), f.cat);
          bindCats();
          paint();
        };
      });
    }
    bindCats();
    bindList(el, api);
    el.querySelector('#on-addcat').onclick = function () {
      var name = (el.querySelector('#on-newcat').value || '').trim();
      if (!name) { api.toast('카테고리 이름을 적어 주세요.'); return; }
      var before = readState();
      if (before.categories.some(function (c) { return c.name === name; })) {
        api.toast('이미 있는 카테고리예요.');
        return;
      }
      var saved = writeState(C.addCategory(before, name));
      if (!saved.ok) { api.toast('이 기기에 저장하지 못했어요.'); return; }
      api.toast('카테고리를 넣었어요.');
      api.refresh();
    };
    el.querySelector('#on-export').onclick = function () {
      var payload = C.exportPayload(readState());
      download('opc-note.json', JSON.stringify(payload, null, 2));
      api.toast('JSON 파일을 내려받았어요.');
    };
    var file = el.querySelector('#on-file');
    el.querySelector('#on-import').onclick = function () {
      file.value = '';
      file.click();
    };
    file.onchange = function () {
      var f0 = file.files && file.files[0];
      file.value = '';
      if (!f0) return;
      var reader = new FileReader();
      reader.onload = function () {
        if (!el.isConnected || api.route().name !== 'opc-note' || api.route().parts[1]) return;
        var plan;
        try { plan = C.importPlan(readState(), String(reader.result || '')); }
        catch (err) { api.toast('가져오지 못했어요.'); return; }
        if (!plan.ok) { api.toast(plan.error || '가져오지 못했어요.'); return; }
        var overwrite = true;
        if (plan.conflicts.length) {
          overwrite = confirm('같은 카드 ' + plan.conflicts.length + '장이 있어요. 덮어쓸까요?');
        }
        if (!el.isConnected || api.route().name !== 'opc-note' || api.route().parts[1]) return;
        var result = C.applyImport(readState(), plan, overwrite);
        var saved = writeState(result.state);
        if (!saved.ok) { api.toast('이 기기에 저장하지 못했어요.'); return; }
        api.toast('넣음 ' + result.added + ' · 덮어씀 ' + result.overwritten + ' · 건너뜀 ' + result.skipped);
        api.refresh();
      };
      reader.onerror = function () { api.toast('가져오지 못했어요.'); };
      reader.readAsText(f0);
    };
  }

  function field(id, label, value, kind) {
    var v = value == null ? '' : value;
    if (kind === 'area') return '<label class="field"><span>' + label + '</span><textarea id="' + id + '">' + v + '</textarea></label>';
    return '<label class="field"><span>' + label + '</span><input id="' + id + '" type="' + (kind || 'text') + '" value="' + v + '"></label>';
  }

  function editor(el, api, card) {
    var C = core();
    var st = readState();
    var knownCat = st.categories.some(function (c) { return c.id === card.categoryId; });
    var catOpts = '';
    if (!card.categoryId || !knownCat) {
      catOpts += '<option value="' + api.esc(card.categoryId || '') + '" selected>' + api.esc(card.categoryId ? card.categoryId : '분류 없음') + '</option>';
    }
    catOpts += st.categories.map(function (c) {
      return '<option value="' + api.esc(c.id) + '"' + (card.categoryId === c.id ? ' selected' : '') + '>' + api.esc(c.name) + '</option>';
    }).join('');
    var dateOk = !card.date || /^\d{4}-\d{2}-\d{2}$/.test(card.date);
    el.innerHTML = '<div class="on-wrap"><button class="linkish" id="back" type="button">← 노트</button><section class="card"><h1>' + (card.id ? '카드 고치기' : '카드 추가') + '</h1>' +
      field('f-title', '제목', api.esc(card.title)) +
      field('f-body', '본문', api.esc(card.body), 'area') +
      field('f-src', '출처 (한 줄에 하나)', api.esc(C.sourcesText(card.sources)), 'area') +
      field('f-date', '날짜', api.esc(card.date), dateOk ? 'date' : 'text') +
      field('f-tags', '태그 (쉼표로 구분)', api.esc((card.tags || []).join(', '))) +
      '<label class="field"><span>카테고리</span><select id="f-cat">' + catOpts + '</select></label>' +
      '<div class="row"><button class="btn" id="save" type="button">저장</button>' +
      (card.id ? '<button class="btn-ghost" id="del" type="button">지우기</button>' : '') +
      '</div></section></div>';
    el.querySelector('#back').onclick = function () { api.go(listHref()); };
    el.querySelector('#save').onclick = function () {
      var item = {
        id: card.id || C.newId('opc'),
        title: document.getElementById('f-title').value.trim(),
        body: document.getElementById('f-body').value.trim(),
        sources: C.parseSourcesText(document.getElementById('f-src').value),
        date: document.getElementById('f-date').value,
        tags: C.normalizeTags(document.getElementById('f-tags').value),
        categoryId: document.getElementById('f-cat').value
      };
      if (!item.title) { api.toast('제목을 적어 주세요.'); return; }
      var saved = writeState(C.upsertCard(readState(), item));
      if (!saved.ok) { api.toast('이 기기에 저장하지 못했어요.'); return; }
      api.toast('저장했어요.');
      if (!card.id) {
        listFilter = { q: '', cat: '' };
        api.go('#/opc-note');
        return;
      }
      api.go(listHref());
    };
    var del = el.querySelector('#del');
    if (del) del.onclick = function () {
      if (!confirm('이 카드를 지울까요?')) return;
      var saved = writeState(C.deleteCard(readState(), card.id));
      if (!saved.ok) { api.toast('이 기기에 저장하지 못했어요.'); return; }
      api.toast('지웠어요.');
      api.go(listHref());
    };
  }

  if (root.ShellModules) root.ShellModules['opc-note'] = { id: 'opc-note', tab: 'OPC 노트', icon: '', render: render };
})(typeof window !== 'undefined' ? window : globalThis);
