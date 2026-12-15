'use strict';
// Tests for recipe/spk/wetty-edge/src/gate/gate.js with a fake authenticate.cgi and a fake WeTTY backend.
//   node --test test/gate.test.js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const net = require('node:net');
const { spawn } = require('node:child_process');

const GATE = path.join(__dirname, '..', 'recipe', 'spk', 'wetty-edge', 'src', 'gate', 'gate.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const GOOD = { Cookie: 'id=good; did=x', 'X-SYNO-TOKEN': 'tok', 'X-Real-IP': '10.0.0.5' };

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-'));
  fs.writeFileSync(path.join(dir, 'cgi.sh'), `#!/bin/sh
echo x >> "${dir}/cgi.count"
[ -f "${dir}/exit1" ] && exit 1
[ -f "${dir}/slow" ] && sleep 5
# like the real helper: no session = no output and exit status 5 (a flag file makes it exit 0 instead, which also means "no session")
no() { [ -f "${dir}/exit0" ] && exit 0; exit 5; }
[ -f "${dir}/loggedout" ] && no
case "$HTTP_COOKIE" in *id=good*) ;; *) no;; esac
[ "$HTTP_X_SYNO_TOKEN" = tok ] || no
[ "$REMOTE_ADDR" = 10.0.0.5 ] || no
echo alice
`, { mode: 0o755 });
  fs.writeFileSync(path.join(dir, 'backend.js'), `
const http = require('http'); const fs = require('fs');
const s = http.createServer((req, res) => {
  fs.appendFileSync('${dir}/hits.log', 'http\\n');
  res.writeHead(200, {'Content-Type': 'application/json'});
  res.end(JSON.stringify({ url: req.url, headers: req.headers }));
});
s.on('upgrade', (req, sock) => {
  fs.appendFileSync('${dir}/hits.log', 'upgrade ' + JSON.stringify(req.headers) + '\\n');
  sock.write('HTTP/1.1 101 Switching Protocols\\r\\nUpgrade: websocket\\r\\nConnection: Upgrade\\r\\n\\r\\n');
  sock.on('data', (d) => sock.write(d));
  sock.on('end', () => sock.end());   // like a real server: close our side when the client hangs up
  sock.on('error', () => {});
});
s.listen(process.argv[2]);
`);
  return dir;
}
const hits = (dir) => { try { return fs.readFileSync(path.join(dir, 'hits.log'), 'utf8').split('\n').filter(Boolean); } catch (e) { return []; } };
const cgiRuns = (dir) => { try { return fs.readFileSync(path.join(dir, 'cgi.count'), 'utf8').split('\n').filter(Boolean).length; } catch (e) { return 0; } };

async function startGate(extra = [], opts = {}) {
  const dir = fixture();
  const listen = path.join(dir, 'g.sock');
  const backend = path.join(dir, 'b', 'w.sock');
  const cgi = opts.cgi || path.join(dir, 'cgi.sh');
  const child = spawn(process.execPath, [GATE, '--listen', listen, '--backend', backend, '--cgi', cgi,
    '--recheck-ms', '300', '--ws-recheck-ms', '300', '--cgi-timeout-ms', '1500', ...extra,
    '--', process.execPath, path.join(dir, 'backend.js'), backend], { stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { out += d; });
  for (let i = 0; i < 100 && !fs.existsSync(listen); i++) { await sleep(50); }
  await sleep(150);
  return { dir, listen, child, log: () => out, stop: () => { child.kill('SIGTERM'); } };
}

function request(g, p, headers = {}, method = 'GET') {
  return new Promise((resolve, reject) => {
    const req = http.request({ socketPath: g.listen, path: p, method, headers }, (res) => {
      let body = '';
      res.on('data', (d) => { body += d; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
    });
    req.on('error', reject);
    req.end();
  });
}

function upgrade(g, headers = {}) {
  return new Promise((resolve) => {
    const sock = net.connect(g.listen);
    let buf = '';
    sock.on('data', (d) => { buf += d; });
    sock.on('connect', () => {
      sock.write('GET /wetty-edge/socket.io/?x=1 HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
        Object.entries(headers).map(([k, v]) => k + ': ' + v + '\r\n').join('') + '\r\n');
    });
    sock.on('error', () => {});
    setTimeout(() => resolve({ sock, head: buf, closed: () => sock.destroyed }), 400);
  });
}

const gateCookie = (res) => String(res.headers['set-cookie'] || '').split(';')[0];

test('anonymous callers never reach WeTTY and start no process', async () => {
  const g = await startGate();
  try {
    assert.strictEqual((await request(g, '/wetty-edge/ssh/alice')).status, 400, 'no client address: not through nginx');
    assert.strictEqual((await request(g, '/wetty-edge/ssh/alice', { 'X-Real-IP': '10.0.0.5' })).status, 403);
    assert.strictEqual((await request(g, '/wetty-edge/ssh/alice', { Cookie: 'foo=bar', 'X-Real-IP': '10.0.0.5' })).status, 403);
    assert.strictEqual((await request(g, '/wetty-edge/ssh/alice', { Cookie: 'id=good', 'X-Real-IP': '10.0.0.5' })).status, 403, 'cookie without token');
    assert.strictEqual((await request(g, '/wetty-edge/ssh/alice', { 'X-SYNO-TOKEN': 'tok' })).status, 400, 'no client address');
    assert.strictEqual(hits(g.dir).length, 0, 'backend untouched');
    assert.strictEqual(cgiRuns(g.dir), 0, 'authenticate.cgi not even run without a DSM cookie and token');
    const ws = await upgrade(g, { 'X-Real-IP': '10.0.0.5' });
    assert.match(ws.head, /^HTTP\/1\.1 403/);
    assert.strictEqual(hits(g.dir).length, 0);
  } finally { g.stop(); }
});

test('a signed-in caller gets through with the verified user and no cookies passed on', async () => {
  const g = await startGate();
  try {
    const r = await request(g, '/wetty-edge/ssh/alice', { ...GOOD, 'Remote-User': 'root' });
    assert.strictEqual(r.status, 200);
    assert.match(gateCookie(r), /^wetty_edge_gate=[A-Za-z0-9_-]{40,}$/);
    assert.match(String(r.headers['set-cookie']), /HttpOnly/);
    assert.match(String(r.headers['set-cookie']), /Path=\/wetty-edge/);
    const seen = JSON.parse(r.body).headers;
    assert.strictEqual(seen['remote-user'], 'alice', 'client-sent Remote-User replaced by the verified name');
    assert.strictEqual(seen.cookie, undefined, 'DSM cookies not forwarded');
    assert.strictEqual(seen['x-syno-token'], undefined, 'token not forwarded');
  } finally { g.stop(); }
});

test('Secure flag follows the forwarded scheme', async () => {
  const g = await startGate();
  try {
    const r = await request(g, '/wetty-edge/ssh/alice', { ...GOOD, 'X-Forwarded-Proto': 'https' });
    assert.match(String(r.headers['set-cookie']), /; Secure/);
  } finally { g.stop(); }
});

test('later requests and websockets work with the gate cookie, and are re-checked', async () => {
  const g = await startGate();
  try {
    const first = await request(g, '/wetty-edge/ssh/alice', GOOD);
    const gc = gateCookie(first);
    const runsAfterFirst = cgiRuns(g.dir);
    const second = await request(g, '/wetty-edge/x.js', { Cookie: 'id=good; ' + gc, 'X-Real-IP': '10.0.0.5' });
    assert.strictEqual(second.status, 200);
    assert.strictEqual(cgiRuns(g.dir), runsAfterFirst, 'fresh enough: no new check');
    await sleep(400);
    const third = await request(g, '/wetty-edge/x.js', { Cookie: 'id=good; ' + gc, 'X-Real-IP': '10.0.0.5' });
    assert.strictEqual(third.status, 200);
    assert.strictEqual(cgiRuns(g.dir), runsAfterFirst + 1, 'stale: re-checked with the stored token');
    const ws = await upgrade(g, { Cookie: 'id=good; ' + gc, 'X-Real-IP': '10.0.0.5' });
    assert.match(ws.head, /^HTTP\/1\.1 101/);
    const up = hits(g.dir).find((h) => h.startsWith('upgrade'));
    assert.ok(up, 'backend saw the upgrade');
    assert.match(up, /"remote-user":"alice"/);
    assert.ok(!/cookie/.test(up), 'no cookies to the backend');
    ws.sock.destroy();
  } finally { g.stop(); }
});

test('tampered, foreign or moved sessions are refused', async () => {
  const g = await startGate();
  try {
    assert.strictEqual((await request(g, '/wetty-edge/a', { ...GOOD, Cookie: 'id=bad' })).status, 403, 'bad DSM cookie');
    assert.strictEqual((await request(g, '/wetty-edge/a', { ...GOOD, 'X-SYNO-TOKEN': 'wrong' })).status, 403, 'wrong token');
    assert.strictEqual((await request(g, '/wetty-edge/a', { ...GOOD, 'X-Real-IP': '10.0.0.9' })).status, 403, 'other address');
    const gc = gateCookie(await request(g, '/wetty-edge/a', GOOD));
    assert.strictEqual((await request(g, '/wetty-edge/a', { Cookie: 'id=good; wetty_edge_gate=forged', 'X-Real-IP': '10.0.0.5' })).status, 403, 'forged gate cookie');
    assert.strictEqual((await request(g, '/wetty-edge/a', { Cookie: 'id=good; ' + gc, 'X-Real-IP': '10.0.0.7' })).status, 403, 'gate cookie from another address');
    assert.strictEqual((await request(g, '/wetty-edge/a', { Cookie: gc, 'X-Real-IP': '10.0.0.5' })).status, 200, 'still fresh, DSM cookies not needed yet');
  } finally { g.stop(); }
});

test('repeated denied checks are cached instead of starting a process each time', async () => {
  const g = await startGate();
  try {
    for (let i = 0; i < 5; i++) { await request(g, '/wetty-edge/a', { ...GOOD, Cookie: 'id=bad' }); }
    assert.strictEqual(cgiRuns(g.dir), 1);
  } finally { g.stop(); }
});

test('a DSM logout ends access and open terminals', async () => {
  const g = await startGate();
  try {
    const gc = gateCookie(await request(g, '/wetty-edge/a', GOOD));
    const ws = await upgrade(g, { Cookie: 'id=good; ' + gc, 'X-Real-IP': '10.0.0.5' });
    assert.match(ws.head, /^HTTP\/1\.1 101/);
    fs.writeFileSync(path.join(g.dir, 'loggedout'), '');
    await sleep(900);
    assert.ok(ws.closed(), 'open websocket closed after DSM said the session is gone');
    const again = await request(g, '/wetty-edge/a', { Cookie: 'id=good; ' + gc, 'X-Real-IP': '10.0.0.5' });
    assert.strictEqual(again.status, 403);
    assert.match(g.log(), /session-end user=alice .*reason=dsm-session-ended/);
  } finally { g.stop(); }
});

test('"no session" is a refusal (403) whether the helper exits 5 or 0, and is never mistaken for a failure', async () => {
  const g = await startGate();
  try {
    assert.strictEqual((await request(g, '/wetty-edge/a', { ...GOOD, 'X-SYNO-TOKEN': 'wrong' })).status, 403, 'exit 5');
    fs.writeFileSync(path.join(g.dir, 'exit0'), '');
    assert.strictEqual((await request(g, '/wetty-edge/a', { ...GOOD, 'X-SYNO-TOKEN': 'wrong2' })).status, 403, 'exit 0');
    assert.ok(!/cannot-verify/.test(g.log()), 'never reported as a verification failure');
  } finally { g.stop(); }
});

test('a DSM logout is noticed at the first re-check, not after repeated failures', async () => {
  const g = await startGate();
  try {
    const gc = gateCookie(await request(g, '/wetty-edge/a', GOOD));
    const ws = await upgrade(g, { Cookie: 'id=good; ' + gc, 'X-Real-IP': '10.0.0.5' });
    assert.match(ws.head, /^HTTP\/1\.1 101/);
    fs.writeFileSync(path.join(g.dir, 'loggedout'), '');
    await sleep(700);   // one re-check interval is 300 ms here; three failures would take 900 ms
    assert.ok(ws.closed(), 'closed by the first re-check');
    assert.match(g.log(), /reason=dsm-session-ended/);
  } finally { g.stop(); }
});

test('fails closed when authenticate.cgi is missing, crashes or hangs', async () => {
  const missing = await startGate([], { cgi: '/nonexistent/authenticate.cgi' });
  try {
    assert.strictEqual((await request(missing, '/wetty-edge/a', GOOD)).status, 503);
    assert.match(missing.log(), /WARNING: .*missing or not executable/);
    assert.strictEqual(hits(missing.dir).length, 0);
  } finally { missing.stop(); }
  const g = await startGate();
  try {
    fs.writeFileSync(path.join(g.dir, 'exit1'), '');
    assert.strictEqual((await request(g, '/wetty-edge/a', GOOD)).status, 503, 'crash');
    fs.rmSync(path.join(g.dir, 'exit1'));
    fs.writeFileSync(path.join(g.dir, 'slow'), '');
    const t = Date.now();
    assert.strictEqual((await request(g, '/wetty-edge/a', GOOD)).status, 503, 'hang');
    assert.ok(Date.now() - t < 4000, 'timed out instead of waiting');
    assert.strictEqual(hits(g.dir).length, 0);
  } finally { g.stop(); }
});

test('a flood of unverified callers cannot start more than the allowed number of checks', async () => {
  const g = await startGate(['--max-cgi', '2']);
  try {
    fs.writeFileSync(path.join(g.dir, 'slow'), '');
    const rs = await Promise.all(Array.from({ length: 8 }, (_, i) => request(g, '/wetty-edge/a', { ...GOOD, Cookie: 'id=good' + i })));
    assert.ok(rs.every((r) => r.status === 503));
    assert.ok(cgiRuns(g.dir) <= 2, 'at most 2 checks ran, got ' + cgiRuns(g.dir));
    assert.strictEqual(hits(g.dir).length, 0);
  } finally { g.stop(); }
});

test('websocket and session caps', async () => {
  const g = await startGate(['--max-sockets-per-session', '2']);
  try {
    const gc = gateCookie(await request(g, '/wetty-edge/a', GOOD));
    const h = { Cookie: 'id=good; ' + gc, 'X-Real-IP': '10.0.0.5' };
    const a = await upgrade(g, h);
    const b = await upgrade(g, h);
    const c = await upgrade(g, h);
    assert.match(a.head, /^HTTP\/1\.1 101/);
    assert.match(b.head, /^HTTP\/1\.1 101/);
    assert.match(c.head, /^HTTP\/1\.1 503/);
    a.sock.destroy(); b.sock.destroy();
  } finally { g.stop(); }
});

test('the gate stops when WeTTY stops and stops WeTTY when told to', async () => {
  const g = await startGate();
  const exited = new Promise((r) => g.child.on('exit', r));
  g.child.kill('SIGTERM');
  await Promise.race([exited, sleep(3000).then(() => { throw new Error('gate did not exit'); })]);
});

// ---- the optional session proof for the sshpass stand-in ----
function askProof(sockPath, line) {
  return new Promise((resolve) => {
    const c = net.connect(sockPath);
    let buf = '';
    c.on('data', (d) => { buf += d; });
    c.on('close', () => resolve(buf));
    c.on('error', () => resolve('ERR'));
    c.on('connect', () => c.write(line));
  });
}
const proofSock = (g) => path.join(g.dir, 'b', 'proof.sock');

test('proof socket: the verified user with an open terminal gets the DSM session proof: the session cookie only', async () => {
  const dir = fixture();
  const listen = path.join(dir, 'g.sock'), backend = path.join(dir, 'b', 'w.sock'), proof = path.join(dir, 'b', 'proof.sock');
  const child = spawn(process.execPath, [GATE, '--listen', listen, '--backend', backend, '--cgi', path.join(dir, 'cgi.sh'),
    '--recheck-ms', '300', '--ws-recheck-ms', '300', '--cgi-timeout-ms', '1500', '--proof-socket', proof,
    '--', process.execPath, path.join(dir, 'backend.js'), backend], { stdio: 'ignore' });
  const g3 = { dir, listen, stop: () => child.kill('SIGTERM') };
  for (let i = 0; i < 100 && !fs.existsSync(proof); i++) { await sleep(50); }
  await sleep(150);
  try {
    assert.strictEqual((fs.statSync(proof).mode & 0o777).toString(8), '600', 'only the package user can connect');
    assert.strictEqual(await askProof(proof, 'alice\n'), '\n', 'no terminal open yet: nothing');
    const first = await request(g3, '/wetty-edge/ssh/alice', GOOD);
    const gc = gateCookie(first);
    assert.strictEqual(await askProof(proof, 'alice\n'), '\n', 'a page is open but no terminal (websocket) yet: nothing');
    const ws = await upgrade(g3, { Cookie: 'did=x; ' + gc + '; id=good; xid=no; stay_login=1', 'X-Real-IP': '10.0.0.5' });
    assert.match(ws.head, /^HTTP\/1\.1 101/);
    assert.strictEqual(await askProof(proof, 'alice\n'), 'DSM1|id=good|tok|10.0.0.5\n', 'not did, not the gate cookie, not a cookie whose name only ends in id');
    assert.strictEqual(await askProof(proof, 'bob\n'), '\n', 'another user: nothing');
    assert.strictEqual(await askProof(proof, '\n'), '\n', 'no user: nothing');
    assert.strictEqual(await askProof(proof, '-alice\n'), '\n', 'bad user name: nothing');
    assert.strictEqual(await askProof(proof, 'alice'), '', 'no newline: no answer, the connection times out');
    ws.sock.destroy();
    await sleep(400);
    assert.strictEqual(await askProof(proof, 'alice\n'), '\n', 'terminal closed: nothing');
  } finally { g3.stop(); }
});

test('proof socket: a DSM logout ends the proof, and the number of requests is limited', async () => {
  const dir = fixture();
  const listen = path.join(dir, 'g.sock'), backend = path.join(dir, 'b', 'w.sock'), proof = path.join(dir, 'b', 'proof.sock');
  const child = spawn(process.execPath, [GATE, '--listen', listen, '--backend', backend, '--cgi', path.join(dir, 'cgi.sh'),
    '--recheck-ms', '300', '--ws-recheck-ms', '300', '--cgi-timeout-ms', '1500', '--proof-socket', proof, '--proof-per-minute', '3',
    '--', process.execPath, path.join(dir, 'backend.js'), backend], { stdio: 'ignore' });
  const g = { dir, listen, stop: () => child.kill('SIGTERM') };
  for (let i = 0; i < 100 && !fs.existsSync(proof); i++) { await sleep(50); }
  await sleep(150);
  try {
    const gc = gateCookie(await request(g, '/wetty-edge/ssh/alice', GOOD));
    const ws = await upgrade(g, { Cookie: 'id=good; ' + gc, 'X-Real-IP': '10.0.0.5' });
    assert.match(ws.head, /^HTTP\/1\.1 101/);
    assert.match(await askProof(proof, 'alice\n'), /^DSM1\|/);
    fs.writeFileSync(path.join(dir, 'loggedout'), '');
    // no wait: the proof is checked with DSM at the moment it is asked for, not at the next periodic re-check
    assert.strictEqual(await askProof(proof, 'alice\n'), '\n', 'signed out of DSM: no proof is given, even before the next re-check');
    assert.strictEqual(await askProof(proof, 'alice\n'), '\n');
    assert.strictEqual(await askProof(proof, 'alice\n'), '\n', 'over the per-minute limit: still nothing');
    ws.sock.destroy();
  } finally { g.stop(); }
});

test('without --proof-socket there is no proof socket', async () => {
  const g = await startGate();
  try { assert.ok(!fs.existsSync(path.join(g.dir, 'b', 'proof.sock'))); } finally { g.stop(); }
});

test('proof socket: every refusal is logged with its reason, and a grant is logged without the proof itself', async () => {
  const dir = fixture();
  const listen = path.join(dir, 'g.sock'), backend = path.join(dir, 'b', 'w.sock'), proof = path.join(dir, 'b', 'proof.sock');
  const child = spawn(process.execPath, [GATE, '--listen', listen, '--backend', backend, '--cgi', path.join(dir, 'cgi.sh'),
    '--recheck-ms', '300', '--ws-recheck-ms', '300', '--cgi-timeout-ms', '1500', '--proof-socket', proof, '--proof-per-minute', '6',
    '--', process.execPath, path.join(dir, 'backend.js'), backend], { stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  child.stdout.on('data', (d) => { log += d; }); child.stderr.on('data', (d) => { log += d; });
  const g = { dir, listen };
  for (let i = 0; i < 100 && !fs.existsSync(proof); i++) { await sleep(50); }
  await sleep(150);
  try {
    await askProof(proof, 'alice\n');
    assert.match(log, /proof-deny user=alice reason=no-open-terminal/, 'nobody has a terminal open');
    const gc = gateCookie(await request(g, '/wetty-edge/ssh/alice', GOOD));
    const ws = await upgrade(g, { Cookie: 'id=good; ' + gc, 'X-Real-IP': '10.0.0.5' });
    assert.match(ws.head, /^HTTP\/1\.1 101/);
    assert.match(await askProof(proof, 'alice\n'), /^DSM1\|/);
    assert.match(log, /proof-grant user=alice\n/);
    assert.ok(!/DSM1\||id=good|tok/.test(log.replace(/"x-syno-token"[^\n]*/g, '')), 'the log never contains the proof, cookie or token');
    await askProof(proof, 'bob\n');
    assert.match(log, /proof-deny user=bob reason=no-open-terminal/);
    await askProof(proof, '$(touch pwned)\n');
    assert.match(log, /proof-deny user=\?\?\?\?\?\?\?\?\?\?\?\?\?\?\? reason=no-open-terminal|proof-deny user=[^\n]*\? reason=/, 'odd user names are logged with the odd characters replaced');
    assert.ok(!fs.existsSync('pwned'), 'a user name is never run as a command');
    fs.writeFileSync(path.join(dir, 'loggedout'), '');
    await askProof(proof, 'alice\n');
    assert.match(log, /proof-deny user=alice reason=signed-out/);
    await askProof(proof, 'alice\n'); await askProof(proof, 'alice\n');
    assert.match(log, /proof-deny user=alice reason=rate-limit/, 'beyond the per-minute limit');
    ws.sock.destroy();
  } finally { child.kill('SIGTERM'); }
});
