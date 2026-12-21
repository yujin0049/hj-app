#!/usr/bin/env node
/* Open every in-app route and a few standalone pages. Fail if a screen crashes. */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CHROME = process.env.HJ_CHROME || process.env.SM_CHROME || '/usr/bin/google-chrome';
const N = require('../js/registry.js');

function mime(f) {
  if (f.endsWith('.js')) return 'application/javascript';
  if (f.endsWith('.css')) return 'text/css';
  if (f.endsWith('.json')) return 'application/json';
  if (f.endsWith('.html')) return 'text/html';
  if (f.endsWith('.svg')) return 'image/svg+xml';
  if (f.endsWith('.woff2')) return 'font/woff2';
  if (f.endsWith('.webmanifest')) return 'application/manifest+json';
  if (f.endsWith('.png')) return 'image/png';
  if (f.endsWith('.jpg') || f.endsWith('.jpeg')) return 'image/jpeg';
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
        if (fs.existsSync(fp) && fs.statSync(fp).isDirectory()) {
          fp = path.join(fp, 'index.html');
        }
      } catch (e) { /* fall through to readFile */ }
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

function hashes() {
  const out = [];
  N.MENU.forEach((m) => {
    if (m.ext) return;
    if (m.href && m.href.indexOf('#/') === 0) out.push(m.href);
  });
  return out;
}

const STANDALONE = [
  '/3d/index.html',
  '/3d/v01/index.html',
  '/trainer3d.html',
  '/motion-poster.html',
  '/public/motion-poster/',
  '/banner/'
];

(async () => {
  const srv = await startServer();
  const port = srv.address().port;
  const cdpPort = 19333 + Math.floor(Math.random() * 1000);
  const profile = '/tmp/hj-smoke-profile-' + process.pid;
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
    if (!page || !page.webSocketDebuggerUrl) throw new Error('no page target');
    const { ws, send } = await cdpSession(page.webSocketDebuggerUrl);
    await send('Page.enable');
    await send('Runtime.enable');

    async function evalExpr(expression) {
      const ev = await send('Runtime.evaluate', { expression, returnByValue: true });
      if (ev.exceptionDetails) throw new Error(JSON.stringify(ev.exceptionDetails));
      return ev.result.value;
    }

    const STANDALONE_EXPECT = {
      '/3d/index.html': { path: '/3d/index.html' },
      '/3d/v01/index.html': { path: '/3d/v01/index.html' },
      '/trainer3d.html': { path: '/trainer3d.html' },
      '/motion-poster.html': { path: '/motion-poster.html' },
      '/public/motion-poster/': { path: '/motion-poster.html' },
      '/banner/': { path: '/index.html', hash: '#/banner' }
    };

    for (const hash of hashes()) {
      const url = 'http://127.0.0.1:' + port + '/index.html' + hash;
      await send('Page.navigate', { url });
      const t0 = Date.now();
      let snap = null;
      while (Date.now() - t0 < 12000) {
        snap = await evalExpr(`(() => {
          const view = document.getElementById('view');
          const tabs = document.querySelectorAll('#tabs button').length;
          const text = view ? view.innerText : '';
          const html = view ? view.innerHTML : '';
          return {
            hash: location.hash,
            readyState: document.readyState,
            ready: !!(view && html && html.indexOf('불러오는 중') < 0 && tabs >= 5),
            tabs,
            crash: text.indexOf('화면을 열지 못했어요') >= 0 || text.indexOf('화면 파일을 불러오지 못했어요') >= 0,
            empty: !html,
            title: (document.getElementById('title') || {}).textContent || ''
          };
        })()`);
        if (snap && snap.hash === hash && snap.readyState === 'complete' && snap.ready) break;
        await new Promise((r) => setTimeout(r, 150));
      }
      if (!snap || snap.hash !== hash || !snap.ready || snap.crash || snap.empty || snap.tabs < 5) {
        fails.push({ hash, snap });
      }
    }

    for (const p of STANDALONE) {
      const url = 'http://127.0.0.1:' + port + p;
      const expect = STANDALONE_EXPECT[p] || { path: p };
      await send('Page.navigate', { url });
      const t0 = Date.now();
      let snap = null;
      while (Date.now() - t0 < 10000) {
        snap = await evalExpr(`({ href: location.href, path: location.pathname, hash: location.hash, readyState: document.readyState, title: document.title, text: (document.body && document.body.innerText || '').slice(0, 80), len: (document.body && document.body.innerHTML || '').length })`);
        const pathOk = snap && snap.path === expect.path;
        const hashOk = !expect.hash || (snap && snap.hash === expect.hash);
        if (snap && snap.readyState === 'complete' && pathOk && hashOk && snap.len > 40 && snap.text !== 'no') break;
        await new Promise((r) => setTimeout(r, 150));
      }
      const pathOk = snap && snap.path === expect.path;
      const hashOk = !expect.hash || (snap && snap.hash === expect.hash);
      if (!snap || snap.readyState !== 'complete' || !pathOk || !hashOk || snap.len < 40 || snap.text === 'no') {
        fails.push({ path: p, expect, snap });
      }
    }

    ws.close();
    chrome.kill('SIGKILL');
    srv.close();
    const out = { ok: fails.length === 0, routes: hashes().length, standalone: STANDALONE.length, fails };
    process.stdout.write(JSON.stringify(out, null, 2) + '\n');
    process.exit(out.ok ? 0 : 2);
  } catch (e) {
    chrome.kill('SIGKILL');
    srv.close();
    console.error(e.stack || e.message, err.slice(-500));
    process.exit(1);
  }
})();
