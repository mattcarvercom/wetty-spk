'use strict';
// Tests for the "which sshd does WeTTY sign in to" logic in recipe/spk/wetty/src/service-setup.sh
// (the part between BEGIN ssh-target and END ssh-target), against fake sshd_config files and real listeners on loopback.
//   node --test test/ssh-target.test.js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { execFileSync } = require('node:child_process');

const SETUP = path.join(__dirname, '..', 'recipe', 'spk', 'wetty', 'src', 'service-setup.sh');
const src = fs.readFileSync(SETUP, 'utf8');
const block = src.slice(src.indexOf('# BEGIN ssh-target'), src.indexOf('# END ssh-target'));

function listen() {
  return new Promise((resolve) => {
    const s = net.createServer((c) => c.destroy());
    s.listen(0, '127.0.0.1', () => resolve({ s, port: s.address().port }));
  });
}
async function freePort() { const { s, port } = await listen(); await new Promise((r) => s.close(r)); return port; }

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sshtarget-'));
  fs.writeFileSync(path.join(dir, 'fn.sh'), block);
  const dsm = path.join(dir, 'dsm_sshd_config');
  const pkg = path.join(dir, 'openssh');
  const writePkg = (text, dsm6 = false) => {
    const d = path.join(pkg, dsm6 ? 'target/var/etc' : 'var/etc');
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, 'sshd_config'), text);
  };
  const run = (fn, ...args) => execFileSync('sh', ['-c', `. "${path.join(dir, 'fn.sh')}"; ${fn} "$@"`, 'sh', ...args], {
    env: { PATH: process.env.PATH, DSM_SSHD_CONFIG: dsm, OPENSSH_PKG: pkg }, encoding: 'utf8',
  }).trim();
  return { dir, dsm, pkg, writeDsm: (t) => fs.writeFileSync(dsm, t), writePkg, run };
}

test('sshd_ports: Port lines in order, default 22, comments and Match blocks ignored, ListenAddress host:port added', () => {
  const f = fixture();
  f.writeDsm('#Port 22\nPort 2200\nPort 2201\nMatch User x\n  Port 9999\n');
  assert.equal(f.run('sshd_ports', f.dsm).split('\n').join(','), '2200,2201');
  f.writeDsm('# nothing set\nPasswordAuthentication yes\n');
  assert.equal(f.run('sshd_ports', f.dsm), '22', 'no Port line means 22');
  f.writeDsm('ListenAddress 127.0.0.1:2300\n');
  assert.equal(f.run('sshd_ports', f.dsm), '2300', 'only an explicit host:port listener: the default 22 is not used');
  f.writeDsm('Port 2400\nListenAddress 0.0.0.0\nListenAddress [::1]:2401\n');
  assert.equal(f.run('sshd_ports', f.dsm).split('\n').join(','), '2400,2401', 'a bare ListenAddress uses Port');
  f.writeDsm('Port 2500\nListenAddress ::\nListenAddress 10.0.0.1:2501\n');
  assert.equal(f.run('sshd_ports', f.dsm).split('\n').join(','), '2500,2501', 'a bare IPv6 address is not mistaken for host:port');
  assert.throws(() => f.run('sshd_ports', path.join(f.dir, 'missing')), 'an unreadable file is an error');
});

test('sshd_listening: true for a loopback listener, false for a closed port', async () => {
  const f = fixture();
  const { s, port } = await listen();
  try {
    assert.equal(f.run('sshd_listening', String(port)), '');
    const closed = await freePort();
    assert.throws(() => f.run('sshd_listening', String(closed)));
  } finally { s.close(); }
});

test('DSM sshd listening: it is used, even when the OpenSSH package also listens', async () => {
  const f = fixture();
  const a = await listen(), b = await listen();
  try {
    f.writeDsm(`Port ${a.port}\n`);
    f.writePkg(`Port ${b.port}\nListenAddress 127.0.0.1\n`);
    assert.equal(f.run('pick_ssh_target'), `${a.port} dsm`);
  } finally { a.s.close(); b.s.close(); }
});

test('without the OpenSSH package: DSM port, as before', async () => {
  const f = fixture();
  const a = await listen();
  try {
    f.writeDsm(`Port ${a.port}\n`);
    assert.equal(f.run('pick_ssh_target'), `${a.port} dsm`);
  } finally { a.s.close(); }
});

test('DSM sshd off, OpenSSH package listening: its port is read from its sshd_config, whatever it is (DSM 7 and DSM 6 layouts)', async () => {
  for (const dsm6 of [false, true]) {
    const f = fixture();
    const off = await freePort(), b = await listen();
    try {
      f.writeDsm(`Port ${off}\n`);
      f.writePkg(`Port ${b.port}\nHostKey x\nPasswordAuthentication no\nListenAddress 127.0.0.1\n`, dsm6);
      assert.equal(f.run('pick_ssh_target'), `${b.port} openssh`, dsm6 ? 'DSM 6 path' : 'DSM 7 path');
    } finally { b.s.close(); }
  }
});

test('the OpenSSH package moves to another port: followed; written as ListenAddress host:port: followed', async () => {
  const f = fixture();
  const off = await freePort(), b = await listen();
  try {
    f.writeDsm(`Port ${off}\n`);
    f.writePkg(`ListenAddress 127.0.0.1:${b.port}\n`);
    assert.equal(f.run('pick_ssh_target'), `${b.port} openssh`);
  } finally { b.s.close(); }
});

test('nothing listening, or the package config is unreadable: falls back to the DSM port (WeTTY then shows its usual help page)', async () => {
  const f = fixture();
  const off = await freePort(), off2 = await freePort();
  f.writeDsm(`Port ${off}\n`);
  assert.equal(f.run('pick_ssh_target'), `${off} dsm`, 'no package at all');
  f.writePkg(`Port ${off2}\n`);
  assert.equal(f.run('pick_ssh_target'), `${off} dsm`, 'package present but not listening');
});

test('DSM has several Port lines: the one that listens is used', async () => {
  const f = fixture();
  const off = await freePort(), on = await listen();
  try {
    f.writeDsm(`Port ${off}\nPort ${on.port}\n`);
    assert.equal(f.run('pick_ssh_target'), `${on.port} dsm`);
  } finally { on.s.close(); }
});

test('service-setup.sh: the package ssh client goes first in PATH only when the package sshd is chosen, and no port is hard coded', () => {
  assert.match(src, /SSH_ENV="env PATH=\$\{OPENSSH_PKG\}\/target\/bin:\$\{PATH\} "/);
  assert.match(src, /--ssh-port \$\{SSH_PORT\}/);
  assert.doesNotMatch(src, /22022/);
  assert.match(src, /SERVICE_COMMAND="\$\{SSH_ENV\}/);
});
