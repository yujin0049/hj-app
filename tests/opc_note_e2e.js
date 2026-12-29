#!/usr/bin/env node
/* OPC 노트 화면: 시드·추가·수정·검색·내보내기/가져오기·새로고침 유지 */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CHROME = process.env.HJ_CHROME || process.env.SM_CHROME || '/usr/bin/google-chrome';

function mime(f) {
  if (f.endsWith('.js')) return 'application/javascript';
  if (f.endsWith('.css')) return 'text/css';
  if (f.endsWith('.json')) return 'application/json';
  if (f.endsWith('.html')) return 'text/html';
  if (f.endsWith('.svg')) return 'image/svg+xml';
  if (f.endsWith('.woff2')) return 'font/woff2';
  if (f.endsWith('.webmanifest')) return 'application/manifest+json';
  if (f.endsWith('.png')) return 'image/png';
  if (f.endsWith('.txt') || f.endsWith('.md')) return 'text/plain; charset=utf-8';
  return 'application/octet-stream';
}

function startServer() {
  return new Promise((resolve, reject) => {
    const srv = http.createServer((req, res) => {
      const u = new URL(req.url, 'http://127.0.0.1');
      let rel = decodeURIComponent(u.pathname);
      if (rel === '/') rel = '/index.html';
      let fp = path.normalize(path.join(ROOT, rel));
      if (!fp.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
      try {
        if (fs.existsSync(fp) && fs.statSync(fp).isDirectory()) fp = path.join(fp, 'index.html');
      } catch (e) { /* */ }
      fs.readFile(fp, (err, buf) => {
        if (err) { res.writeHead(404); res.end('no'); return; }
        res.writeHead(200, { 'Content-Type': mime(fp), 'Cache-Control': 'no-store' });
        res.end(buf);
      });
    });
    srv.listen(0, '127.0.0.1', () => resolve(srv));
    srv.on('error', reject);
  });
}

function waitPort(port, ms) {
  const t0 = Date.now();
  return new Promise((resolve, reject) => {
    const tryOnce = () => {
      const req = http.get({ host: '127.0.0.1', port, path: '/json/version', timeout: 500 }, (r) => {
        let b = '';
        r.on('data', (c) => { b += c; });
        r.on('end', () => resolve(b));
      });
      req.on('error', () => {
        if (Date.now() - t0 > ms) reject(new Error('cdp timeout'));
        else setTimeout(tryOnce, 100);
      });
    };
    tryOnce();
  });
}

async function cdpSession(wsUrl) {
  const ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0;
  const pend = new Map();
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pend.has(msg.id)) {
      const { res, rej } = pend.get(msg.id);
      pend.delete(msg.id);
      if (msg.error) rej(new Error(JSON.stringify(msg.error)));
      else res(msg.result);
    }
  };
  const send = (method, params) => new Promise((res, rej) => {
    const n = ++id;
    pend.set(n, { res, rej });
    ws.send(JSON.stringify({ id: n, method, params }));
  });
  return { ws, send };
}

(async () => {
  const srv = await startServer();
  const port = srv.address().port;
  const cdpPort = 19444 + Math.floor(Math.random() * 1000);
  const profile = '/tmp/hj-opc-profile-' + process.pid;
  const chrome = spawn(CHROME, [
    '--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
    '--remote-debugging-port=' + cdpPort,
    '--remote-allow-origins=*',
    '--user-data-dir=' + profile,
    'about:blank'
  ], { stdio: ['ignore', 'pipe', 'pipe'] });
  let err = '';
  chrome.stderr.on('data', (d) => { err += d; });
  const fails = [];
  function fail(name, detail) { fails.push({ name, detail }); }

  try {
    await waitPort(cdpPort, 15000);
    const tabs = await new Promise((res, rej) => {
      http.get({ host: '127.0.0.1', port: cdpPort, path: '/json/list' }, (r) => {
        let b = ''; r.on('data', (c) => { b += c; }); r.on('end', () => {
          try { res(JSON.parse(b)); } catch (e) { rej(e); }
        });
      }).on('error', rej);
    });
    const page = (tabs || []).find((t) => t.webSocketDebuggerUrl && t.type === 'page') || tabs[0];
    const { ws, send } = await cdpSession(page.webSocketDebuggerUrl);
    await send('Page.enable');
    await send('Runtime.enable');
    await send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: '/tmp' }).catch(() => {});

    async function evalExpr(expression) {
      const ev = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (ev.exceptionDetails) throw new Error(JSON.stringify(ev.exceptionDetails));
      return ev.result.value;
    }
    async function waitReady(expect) {
      const t0 = Date.now();
      let last = null;
      while (Date.now() - t0 < 15000) {
        const snap = await evalExpr(`(() => {
          const view = document.getElementById('view');
          const text = view ? view.innerText : '';
          return {
            hash: location.hash,
            ready: !!(view && view.innerHTML && text.indexOf('불러오는 중') < 0 && document.querySelectorAll('#tabs button').length >= 5),
            crash: text.indexOf('화면을 열지 못했어요') >= 0,
            loading: text.indexOf('불러오는 중') >= 0,
            hasAdd: !!document.getElementById('on-add'),
            hasTitle: !!document.getElementById('f-title'),
            text
          };
        })()`);
        last = snap;
        const extraOk = !expect || (expect === 'list' && snap && snap.hasAdd && String(snap.hash).indexOf('#/opc-note') === 0 && String(snap.hash).indexOf('#/opc-note/') < 0) || (expect === 'editor' && snap && snap.hasTitle);
        if (snap && snap.ready && !snap.crash && !snap.loading && extraOk) {
          await new Promise((r) => setTimeout(r, 80));
          return snap;
        }
        await new Promise((r) => setTimeout(r, 150));
      }
      throw new Error('ready timeout ' + (expect || '') + ' ' + JSON.stringify(last && { hash: last.hash, hasAdd: last.hasAdd, hasTitle: last.hasTitle, text: (last.text || '').slice(0, 180) }));
    }

    const url = 'http://127.0.0.1:' + port + '/index.html#/opc-note';
    await send('Page.navigate', { url });
    await waitReady('list');
    /* 첫 방문 때 서비스워커가 잡고 한 번 새로고침함 */
    await new Promise((r) => setTimeout(r, 1200));
    let snap = await waitReady('list');
    if (snap.text.indexOf('AI 1인 스타트업(OPC) 노트') < 0) fail('title', snap.text.slice(0, 200));
    if (snap.text.indexOf('DeepSeek-V4.1-Flash-1214') < 0) fail('seed-1', 'missing');
    if (snap.text.indexOf('3단계 기존 앱 백엔드 연결') < 0) fail('seed-9', 'missing');
    const seedCount = await evalExpr(`document.querySelectorAll('.on-card').length`);
    if (seedCount !== 9) fail('seed-count', seedCount);

    await evalExpr(`location.hash = '#/opc-note/new'`);
    await waitReady('editor');
    await evalExpr(`(() => {
      const title = document.getElementById('f-title');
      if (!title) throw new Error('no editor');
      title.value = '시험 추가 카드';
      document.getElementById('f-body').value = '추가 본문 바늘';
      document.getElementById('f-src').value = 'https://example.invalid/opc';
      document.getElementById('f-tags').value = '시험태그';
      document.getElementById('save').click();
    })()`);
    snap = await waitReady('list');
    if (snap.text.indexOf('시험 추가 카드') < 0) fail('add', snap.text.slice(0, 300));

    const addedId = await evalExpr(`(() => {
      const cards = [...document.querySelectorAll('.on-card')];
      const hit = cards.find((c) => c.innerText.indexOf('시험 추가 카드') >= 0);
      return hit ? hit.getAttribute('data-id') : '';
    })()`);
    if (!addedId) fail('add-id', 'none');
    await evalExpr(`location.hash = '#/opc-note/edit/' + encodeURIComponent(${JSON.stringify(addedId)})`);
    await waitReady('editor');
    await evalExpr(`(() => {
      document.getElementById('f-title').value = '시험 고친 카드';
      document.getElementById('save').click();
    })()`);
    snap = await waitReady('list');
    if (snap.text.indexOf('시험 고친 카드') < 0) fail('edit', snap.text.slice(0, 300));

    await evalExpr(`(() => {
      const q = document.getElementById('on-q');
      q.value = '시험태그';
      q.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await new Promise((r) => setTimeout(r, 400));
    const searchText = await evalExpr(`document.getElementById('on-list').innerText`);
    if (searchText.indexOf('시험 고친 카드') < 0) fail('search-hit', searchText.slice(0, 200));
    if (searchText.indexOf('DeepSeek-V4.1-Flash-1214') >= 0) fail('search-miss', 'seed still shown');

    await evalExpr(`(() => {
      const q = document.getElementById('on-q');
      q.value = '';
      q.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await new Promise((r) => setTimeout(r, 400));

    const exported = await evalExpr(`JSON.stringify(window.HJOpcNote.exportPayload(window.HJOpcNote.load(localStorage)))`);
    const parsed = JSON.parse(exported);
    if (!parsed.cards || parsed.cards.length < 10) fail('export', parsed.cards && parsed.cards.length);

    await evalExpr(`(() => {
      const C = window.HJOpcNote;
      let st = C.load(localStorage);
      const incoming = {
        kind: 'hj-opc-note',
        cards: [
          Object.assign({}, C.findCard(st, 'opc-seed-2'), { title: '가져온 덮어쓰기' }),
          { id: 'opc-imp-e2e', categoryId: C.CAT_APPLY, title: '가져온 새 카드', body: '병합됨', sources: [], date: '', tags: [] }
        ]
      };
      const plan = C.importPlan(st, incoming);
      if (plan.conflicts.length !== 1) throw new Error('conflict');
      const result = C.applyImport(st, incoming, true);
      C.save(localStorage, result.state);
    })()`);
    await send('Page.reload', { ignoreCache: true });
    snap = await waitReady('list');
    if (snap.text.indexOf('시험 고친 카드') < 0) fail('persist-edit', 'missing after reload');
    if (snap.text.indexOf('가져온 덮어쓰기') < 0) fail('import-overwrite', 'missing');
    if (snap.text.indexOf('가져온 새 카드') < 0) fail('import-new', 'missing');

    await evalExpr(`(() => {
      window.confirm = () => true;
      const btn = [...document.querySelectorAll('[data-del]')].find((b) => {
        const card = b.closest('.on-card');
        return card && card.innerText.indexOf('가져온 새 카드') >= 0;
      });
      if (btn) btn.click();
    })()`);
    await new Promise((r) => setTimeout(r, 300));
    await send('Page.reload', { ignoreCache: true });
    snap = await waitReady('list');
    if (snap.text.indexOf('가져온 새 카드') >= 0) fail('delete-persist', 'came back');
    if (snap.text.indexOf('DeepSeek Harness') < 0 && snap.text.indexOf('가져온 덮어쓰기') < 0) fail('reload-seed', 'missing');

    ws.close();
    chrome.kill('SIGKILL');
    srv.close();
    const out = { ok: fails.length === 0, fails };
    process.stdout.write(JSON.stringify(out, null, 2) + '\n');
    process.exit(out.ok ? 0 : 2);
  } catch (e) {
    chrome.kill('SIGKILL');
    srv.close();
    console.error(e.stack || e.message, err.slice(-500));
    process.exit(1);
  }
})();
