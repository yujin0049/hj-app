'use strict';
/* 핵심 경로 화면 E2E 용 작은 도우미: 정적 서버 + 헤드리스 크롬(CDP). 외부 주소는 막음(로컬만).
   크롬 위치: HJ_CHROME → google-chrome → chromium. 없으면 시험은 실패(핵심 경로는 건너뛰지 않음). */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn, execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..', '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };

function serve() {
  return new Promise((res) => {
    const srv = http.createServer((req, rsp) => {
      let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (p.endsWith('/')) p += 'index.html';
      const f = path.join(ROOT, path.normalize(p));
      if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { rsp.writeHead(404); rsp.end(); return; }
      rsp.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
      fs.createReadStream(f).pipe(rsp);
    });
    srv.listen(0, '127.0.0.1', () => res(srv));
  });
}

function chromePath() {
  const c = [process.env.HJ_CHROME, '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser'];
  for (const x of c) if (x && fs.existsSync(x)) return x;
  try { return execFileSync('which', ['google-chrome'], { encoding: 'utf8' }).trim(); } catch (e) { return null; }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function open(url) {
  const bin = chromePath();
  if (!bin) throw new Error('크롬이 없어요. HJ_CHROME 로 위치를 알려 주세요(핵심 경로 시험은 건너뛰지 않아요).');
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'e2e-chrome-'));
  const proc = spawn(bin, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-sandbox', '--no-default-browser-check',
    '--user-data-dir=' + prof, '--remote-debugging-port=0', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', 'about:blank'], { stdio: 'ignore' });
  let port = null;
  for (let i = 0; i < 100 && !port; i++) {
    await sleep(100);
    try { port = fs.readFileSync(path.join(prof, 'DevToolsActivePort'), 'utf8').split('\n')[0].trim(); } catch (e) { /* 아직 */ }
  }
  if (!port) { proc.kill('SIGKILL'); throw new Error('크롬 디버그 포트를 못 찾음'); }
  const t = await (await fetch(`http://127.0.0.1:${port}/json/new?${encodeURI(url)}`, { method: 'PUT' })).json();
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let id = 0; const wait = new Map();
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && wait.has(d.id)) { wait.get(d.id)(d); wait.delete(d.id); } };
  const send = (method, params = {}) => new Promise((r) => { const n = ++id; wait.set(n, r); ws.send(JSON.stringify({ id: n, method, params })); });
  const evaluate = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.result && r.result.exceptionDetails) throw new Error('화면 스크립트 오류: ' + JSON.stringify(r.result.exceptionDetails).slice(0, 300));
    return r.result && r.result.result ? r.result.result.value : undefined;
  };
  const waitFor = async (expr, ms = 20000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) { try { const v = await evaluate(expr); if (v) return v; } catch (e) { /* 아직 */ } await sleep(200); }
    throw new Error('기다려도 안 나옴: ' + expr);
  };
  const close = () => { try { ws.close(); } catch (e) { /* 무시 */ } proc.kill('SIGKILL'); try { fs.rmSync(prof, { recursive: true, force: true }); } catch (e) { /* 무시 */ } };
  return { evaluate, waitFor, close };
}

module.exports = { serve, open, ROOT };
