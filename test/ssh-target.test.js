'use strict';
// Tests for the "which sshd does WeTTY sign in to" logic in recipe/spk/wetty-edge/src/service-setup.sh
// (the part between BEGIN ssh-target and END ssh-target), against fake sshd_config files and real listeners on loopback.
//   node --test test/ssh-target.test.js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { execFileSync } = require('node:child_process');

const SETUP = path.join(__dirname, '..', 'recipe', 'spk', 'wetty-edge', 'src', 'service-setup.sh');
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
  const sdir = path.join(dir, 'seamless');   // stands for the package's own folder (bin/sshpass) and the root-owned module
  const writePkg = (text, dsm6 = false) => {
    const d = path.join(pkg, dsm6 ? 'target/var/etc' : 'var/etc');
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, 'sshd_config'), text);
  };
  const run = (fn, ...args) => execFileSync('sh', ['-c', `. "${path.join(dir, 'fn.sh')}"; ${fn} "$@"`, 'sh', ...args], {
    env: { PATH: process.env.PATH, DSM_SSHD_CONFIG: dsm, OPENSSH_PKG: pkg, SEAMLESS_BIN: path.join(sdir, 'bin/sshpass'), SEAMLESS_MODULE: path.join(sdir, 'pam_dsm_session.so'), PAM_SSHD_FILE: path.join(dir, 'no-such-pam-file'), PROOF_SOCK: '/var/p/backend/proof.sock', DSM_HOST_KEYS: path.join(dir, 'etc-ssh') }, encoding: 'utf8',
  }).trim();
  return { dir, dsm, pkg, sdir, writeDsm: (t) => fs.writeFileSync(dsm, t), writePkg, run };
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
  assert.match(src, /\[ "\$1" = openssh \] && path="\$\{OPENSSH_PKG\}\/target\/bin:\$\{path\}"/);
  assert.match(src, /--ssh-port \$\{SSH_PORT\}/);
  assert.doesNotMatch(src, /22022/);
  assert.match(src, /SERVICE_COMMAND="\$\{SSH_ENV\}/);
});

// Password-less sign-in: used when the sshpass stand-in is installed, the root-owned PAM module is there and its line is in the PAM file.
function seamlessFixture({ shim = true, pam = true, libpam = true, module = true } = {}) {
  const f = fixture();
  f.pamFile = path.join(f.dir, 'pam_sshd');
  fs.mkdirSync(path.join(f.sdir, 'bin'), { recursive: true });
  if (shim) fs.writeFileSync(path.join(f.sdir, 'bin/sshpass'), '#!/bin/sh\n', { mode: 0o755 });
  if (module) fs.writeFileSync(path.join(f.sdir, 'pam_dsm_session.so'), 'x');
  fs.writeFileSync(f.pamFile, pam ? 'auth required pam_x.so\n-auth [success=4 default=ignore] /usr/local/lib/wetty-exts/pam_dsm_session.so\n' : 'auth required pam_x.so\n');
  fs.mkdirSync(path.join(f.pkg, 'target/sbin'), { recursive: true });
  fs.writeFileSync(path.join(f.pkg, 'target/sbin/sshd'), libpam ? 'xx libpam.so.0 yy' : 'no pam here');
  f.runS = (fn, ...args) => execFileSync('sh', ['-c', `. "${path.join(f.dir, 'fn.sh')}"; ${fn} "$@"`, 'sh', ...args], {
    env: { PATH: process.env.PATH, DSM_SSHD_CONFIG: f.dsm, OPENSSH_PKG: f.pkg, SEAMLESS_BIN: path.join(f.sdir, 'bin/sshpass'), SEAMLESS_MODULE: path.join(f.sdir, 'pam_dsm_session.so'), PROOF_SOCK: '/var/p/backend/proof.sock', PAM_SSHD_FILE: f.pamFile }, encoding: 'utf8',
  }).trim();
  return f;
}

test('password-less, DSM sshd: the stand-in is first in PATH and the proof socket is named; no ssh client of the OpenSSH package', () => {
  const f = seamlessFixture();
  const e = f.runS('target_env', 'dsm');
  assert.equal(e, `env PATH=${f.sdir}/bin:${process.env.PATH} WETTY_PROOF_SOCKET=/var/p/backend/proof.sock`);
});

test('password-less, OpenSSH package sshd built with PAM: the stand-in first, then the package ssh client', () => {
  const f = seamlessFixture();
  const e = f.runS('target_env', 'openssh');
  assert.ok(e.startsWith(`env PATH=${f.sdir}/bin:${f.pkg}/target/bin:`), e);
  assert.ok(e.includes('WETTY_PROOF_SOCKET=/var/p/backend/proof.sock'), e);
});

test('password-less, OpenSSH package sshd built without PAM: no seamless sign-in, password as before', () => {
  const f = seamlessFixture({ libpam: false });
  assert.equal(f.runS('target_env', 'openssh'), `env PATH=${f.pkg}/target/bin:${process.env.PATH}`);
  assert.ok(f.runS('target_env', 'dsm').includes('WETTY_PROOF_SOCKET'), 'DSM sshd always has PAM');
});

test('password-less: without the stand-in, the module, or its line in the PAM file, nothing changes (password as before)', () => {
  assert.equal(seamlessFixture({ shim: false }).runS('target_env', 'dsm'), '');
  assert.equal(seamlessFixture({ module: false }).runS('target_env', 'dsm'), '', 'the root-owned module copy is gone');
  assert.equal(seamlessFixture({ pam: false }).runS('target_env', 'dsm'), '');
  const g = seamlessFixture({ pam: false });
  assert.equal(g.runS('target_env', 'openssh'), `env PATH=${g.pkg}/target/bin:${process.env.PATH}`);
});

test('target_env without the password-less setup: DSM gets nothing, the OpenSSH package only its ssh client first in PATH', () => {
  const f = fixture();
  assert.equal(f.run('target_env', 'dsm'), '');
  assert.ok(f.run('target_env', 'openssh').startsWith('env PATH=' + f.pkg + '/target/bin:'));
});

test('service-setup: the gate gets --proof-socket and WeTTY a dummy --ssh-pass only when the sign-in uses the DSM session', () => {
  assert.match(src, /\*WETTY_PROOF_SOCKET\*\) GATE_PROOF="--proof-socket \$\{PROOF_SOCK\} "; SSH_PASS="--ssh-pass unused "/);
  assert.match(src, /--backend \$\{BACKEND_SOCK\} \$\{GATE_PROOF\}-- /);
  assert.match(src, /--ssh-auth password \$\{SSH_PASS\}--force-ssh/);
  assert.ok(!/22023/.test(src), 'no other port is fixed in this script');
});

// Host keys: WeTTY checks that the sshd it signs in to is that sshd, from its own public host keys
const ED = 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIExampleExampleExampleExampleExampleExampleEx root@nas';
const EC = 'ecdsa-sha2-nistp256 AAAAE2VjZHNhLXNoYTItbmlzdHAyNTYAAAAIbmlzdHAyNTYExample= root@nas';
function keys(dir, files) { fs.mkdirSync(dir, { recursive: true }); for (const [n, t] of Object.entries(files)) fs.writeFileSync(path.join(dir, n), t + '\n'); }

test('known_hosts_lines, DSM sshd: one line per public host key, for 127.0.0.1 on port 22 and [127.0.0.1]:port otherwise', () => {
  const f = fixture();
  keys(path.join(f.dir, 'etc-ssh'), { 'ssh_host_ed25519_key.pub': ED, 'ssh_host_ecdsa_key.pub': EC, 'ssh_host_ed25519_key': 'PRIVATE', 'sshd_config': 'Port 22' });
  const l22 = f.run('known_hosts_lines', 'dsm', '22').split('\n').sort();
  assert.deepEqual(l22, [`127.0.0.1 ${EC.split(' ').slice(0, 2).join(' ')}`, `127.0.0.1 ${ED.split(' ').slice(0, 2).join(' ')}`]);
  const l2222 = f.run('known_hosts_lines', 'dsm', '2222').split('\n');
  assert.ok(l2222.every((l) => l.startsWith('[127.0.0.1]:2222 ')), l2222.join('|'));
  assert.ok(!f.run('known_hosts_lines', 'dsm', '22').includes('PRIVATE'), 'only .pub files are read');
});

test('known_hosts_lines, OpenSSH package sshd: its own keys (DSM 7 and DSM 6 layouts), never DSM\'s', () => {
  const f = fixture();
  keys(path.join(f.dir, 'etc-ssh'), { 'ssh_host_ecdsa_key.pub': EC });
  keys(path.join(f.pkg, 'var/etc'), { 'ssh_host_ed25519_key.pub': ED });
  assert.equal(f.run('known_hosts_lines', 'openssh', '22022'), `[127.0.0.1]:22022 ${ED.split(' ').slice(0, 2).join(' ')}`);
  const g = fixture();
  keys(path.join(g.pkg, 'target/var/etc'), { 'ssh_host_ed25519_key.pub': ED });
  assert.equal(g.run('known_hosts_lines', 'openssh', '22022'), `[127.0.0.1]:22022 ${ED.split(' ').slice(0, 2).join(' ')}`);
});

test('known_hosts_lines: no readable key, or a file that is not a key: nothing (ssh then refuses the sshd; it never trusts blindly)', () => {
  const f = fixture();
  assert.equal(f.run('known_hosts_lines', 'dsm', '22'), '');
  keys(path.join(f.dir, 'etc-ssh'), { 'ssh_host_bogus_key.pub': 'not a key at all' });
  assert.equal(f.run('known_hosts_lines', 'dsm', '22'), '');
});

test('service-setup: WeTTY is given the generated known_hosts (strict host key checking), never /dev/null', () => {
  assert.match(src, /--known-hosts \$\{KNOWN_HOSTS\}/);
  assert.doesNotMatch(src, /--known-hosts \/dev\/null/);
  assert.match(src, /known_hosts_lines "\$\{SSH_TARGET#\* \}" "\$\{SSH_PORT\}" > "\$\{KNOWN_HOSTS\}"/);
});
