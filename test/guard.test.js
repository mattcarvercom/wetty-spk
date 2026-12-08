'use strict';
// Tests for the "ask before leaving the DSM page while a terminal is open" guard in recipe/spk/wetty/src/app/wetty.js,
// with stubbed Ext classes and a stubbed browser window.
//   node --test test/guard.test.js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const FILE = path.join(__dirname, '..', 'recipe', 'spk', 'wetty', 'src', 'app', 'wetty.js');
const tick = () => new Promise((r) => setImmediate(r));

function load(fetchStatus) {
  const classes = {};
  const listeners = new Map();
  const win = {
    addEventListener: (t, f) => { if (!listeners.has(t)) listeners.set(t, new Set()); listeners.get(t).add(f); },
    removeEventListener: (t, f) => { listeners.get(t) && listeners.get(t).delete(f); },
  };
  const sandbox = {
    window: win,
    Ext: { define: (name, cfg) => { classes[name] = cfg; } },
    _S: (k) => ({ user: 'alice', SynoToken: 'tok' }[k] || ''),
    fetch: () => Promise.resolve({ status: typeof fetchStatus === 'function' ? fetchStatus() : (fetchStatus || 200) }),
    encodeURIComponent,
  };
  vm.runInNewContext(fs.readFileSync(FILE, 'utf8'), sandbox);
  const C = classes['SYNO.SDS.WeTTY.MainWindow'];
  const make = () => {
    const frame = { dom: { src: '', style: {}, addEventListener: (t, f) => { frame.listeners[t] = f; } }, listeners: {} };
    const w = Object.assign({ user: 'alice', isDestroyed: false, getEl: () => ({ child: () => frame }) }, C);
    delete w.constructor;
    return { w, frame };
  };
  return { make, handlers: () => [...(listeners.get('beforeunload') || [])], classes };
}

test('a window whose terminal page opened asks before the DSM page is left', async () => {
  const { make, handlers } = load(200);
  const { w, frame } = make();
  assert.equal(handlers().length, 0, 'no prompt before any terminal is open');
  w.openPage(); await tick();
  assert.equal(frame.dom.src, '/wetty/ssh/alice');
  assert.equal(handlers().length, 1);
  const e = { prevented: false, returnValue: undefined, preventDefault() { this.prevented = true; } };
  handlers()[0](e);
  assert.ok(e.prevented, 'the browser is asked to confirm');
  assert.equal(e.returnValue, '');
});

test('the help page (403, 404, 502, no answer) does not set the guard: nothing is lost there', async () => {
  for (const status of [403, 404, 502]) {
    const { make, handlers } = load(status);
    const { w, frame } = make();
    w.openPage(); await tick();
    assert.match(frame.dom.src, /unavailable\.html\?code=/);
    assert.equal(handlers().length, 0, 'status ' + status);
  }
});

test('several windows share one listener; it goes when the last one closes', async () => {
  const { make, handlers } = load(200);
  const a = make().w, b = make().w;
  a.openPage(); b.openPage(); await tick();
  assert.equal(handlers().length, 1, 'one listener for two windows');
  a.guardOff();
  assert.equal(handlers().length, 1, 'still on while b is open');
  a.guardOff();
  assert.equal(handlers().length, 1, 'closing a twice does not count twice');
  b.guardOff();
  assert.equal(handlers().length, 0, 'off after the last window');
  a.openPage(); await tick();
  assert.equal(handlers().length, 1, 'and on again for a new terminal');
});

test('a window destroyed before the page answered does not set the guard', async () => {
  const { make, handlers } = load(200);
  const { w } = make();
  w.openPage(); w.isDestroyed = true; await tick();
  assert.equal(handlers().length, 0);
});

test('the same window opening its page twice counts once', async () => {
  const { make, handlers } = load(200);
  const { w } = make();
  w.openPage(); w.openPage(); await tick();
  w.guardOff();
  assert.equal(handlers().length, 0);
});

test('the terminal frame stays hidden until its margin is in place; the help page is never hidden', async () => {
  const ok = load(200).make();
  ok.w.openPage(); await tick();
  assert.equal(ok.frame.dom.style.visibility, 'hidden', 'hidden while the page loads and the margin and size are applied');
  assert.equal(typeof ok.frame.listeners.load, 'function', 'the margin is applied when the page has loaded');
  const bad = load(404).make();
  bad.w.openPage(); await tick();
  assert.equal(bad.frame.dom.style.visibility, undefined, 'the help page shows at once');
});
