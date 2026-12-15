'use strict';
// Tests for the "ask before leaving the DSM page while a terminal is open" guard in recipe/spk/wetty-edge/src/app/wetty.js,
// with stubbed Ext classes and a stubbed browser window.
//   node --test test/guard.test.js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const FILE = path.join(__dirname, '..', 'recipe', 'spk', 'wetty-edge', 'src', 'app', 'wetty.js');
const tick = () => new Promise((r) => setImmediate(r));

function load(fetchStatus) {
  const classes = {};
  const listeners = new Map();
  const win = {
    addEventListener: (t, f) => { if (!listeners.has(t)) listeners.set(t, new Set()); listeners.get(t).add(f); },
    removeEventListener: (t, f) => { listeners.get(t) && listeners.get(t).delete(f); },
    setTimeout: (f) => { f(); return 1; },
  };
  const sandbox = {
    window: win,
    Ext: { define: (name, cfg) => { classes[name] = cfg; }, apply: Object.assign, getBody: () => ({ getViewSize: () => ({ width: 1400, height: 900 }) }) },
    _S: (k) => ({ user: 'alice', SynoToken: 'tok' }[k] || ''),
    fetch: () => Promise.resolve({ status: typeof fetchStatus === 'function' ? fetchStatus() : (fetchStatus || 200) }),
    encodeURIComponent, Event: class Event {},
  };
  vm.runInNewContext(fs.readFileSync(FILE, 'utf8'), sandbox);
  const C = classes['SYNO.SDS.WeTTYEdge.MainWindow'];
  const make = () => {
    const frame = { dom: { src: '', style: {}, addEventListener: (t, f) => { frame.listeners[t] = f; } }, listeners: {} };
    const w = Object.assign({ user: 'alice', isDestroyed: false, getEl: () => ({ child: () => frame }) }, C);
    delete w.constructor;
    return { w, frame };
  };
  return { C, make, handlers: () => [...(listeners.get('beforeunload') || [])], classes };
}

test('a window whose terminal page opened asks before the DSM page is left', async () => {
  const { make, handlers } = load(200);
  const { w, frame } = make();
  assert.equal(handlers().length, 0, 'no prompt before any terminal is open');
  w.openPage(); await tick();
  assert.equal(frame.dom.src, '/wetty-edge/ssh/alice');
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

test('the keyboard cursor goes to the terminal when the window is shown and when DSM activates it', () => {
  const { make } = load(200);
  const { w, frame } = make();
  const calls = [];
  frame.dom.contentWindow = { focus: () => calls.push('window'), wetty_term: { focus: () => calls.push('term') } };
  frame.dom.contentDocument = null;      // the gutter never finds a terminal, so the frame is shown at the end of the wait
  w.openPage();
  return tick().then(() => {
    frame.listeners.load();              // the frame loaded: wait for the terminal, show it
    assert.deepEqual(calls, ['window', 'term'], 'focused when shown');
    calls.length = 0;
    w.focusTerminal();
    assert.deepEqual(calls, ['window', 'term'], 'and when DSM activates the window');
  });
});

test('focusing never throws when the terminal page is not there (help page, frame not loaded)', () => {
  const { make } = load(200);
  const { w, frame } = make();
  frame.dom.contentWindow = {};          // no wetty_term
  assert.doesNotThrow(() => w.focusTerminal());
  delete frame.dom.contentWindow;
  assert.doesNotThrow(() => w.focusTerminal());
});

function openWith(saved, cols, rows) {
  const { C, make } = load(200);
  const ctor = { callParent() {}, on() {} };
  C.constructor.call(ctor, { appInstance: { getUserSettings: () => saved } });
  const { w, frame } = make();
  const calls = [];
  const doc = {
    querySelector: (sel) => ({ '.xterm-viewport': { clientWidth: 640 }, '.xterm-screen': { clientWidth: cols * 8, clientHeight: rows * 16 } }[sel] || null),
    getElementById: () => null, createElement: () => ({}), head: { appendChild() {} },
  };
  frame.dom.contentDocument = doc;
  frame.dom.contentWindow = { wetty_term: { cols, rows, focus() {} }, focus() {}, getComputedStyle: () => ({ backgroundColor: '#000' }), dispatchEvent() {} };
  frame.dom.clientWidth = 660; frame.dom.clientHeight = 400;
  Object.assign(w, { hasSavedSize: ctor.hasSavedSize, minWidth: 480, minHeight: 300, getWidth: () => 700, getHeight: () => 440, setSize: (a, b) => calls.push([a, b]) });
  w.openPage();
  return tick().then(() => { frame.listeners.load(); return { saved: ctor.hasSavedSize, calls }; });
}

test('the first window ever (no size saved by DSM) is sized to 80x24 once', async () => {
  for (const none of [undefined, {}, { width: 0 }]) {
    const r = await openWith(none, 80, 24);
    assert.equal(r.saved, false);
    assert.equal(r.calls.length, 1);
  }
});

test('a window DSM restores to the size the user left it at is not resized again', async () => {
  const r = await openWith({ width: 700, height: 440 }, 80, 24);
  assert.equal(r.saved, true);
  assert.deepEqual(r.calls, []);
});
