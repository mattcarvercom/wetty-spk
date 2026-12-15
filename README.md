<p align="center"><img src="icon.svg" width="96" alt="WeTTY icon"></p>

# WeTTY Edge for DSM

> **Install from the package source:** [mattcarvercom.github.io/packages](https://mattcarvercom.github.io/packages/) has the setup steps and every package, with update notices in Package Center.

> **This is the edge build.** The regular WeTTY is on SynoCommunity (Package Center > Community). This package, `wetty-edge`, installs next to it (its own route `/wetty-edge` and its own "WeTTY Edge" entry in the DSM menu) and adds the optional hook for [WeTTY Extensions Edge](https://github.com/mattcarvercom/wetty-exts-spk) (password-less sign-in), which SynoCommunity does not carry. You can keep both installed.

A web terminal as a **window in the DSM desktop**. Open WeTTY from the main menu and you get a shell on your NAS, in a normal DSM
window with its own taskbar button, no extra browser tab and no extra port. Built on [WeTTY](https://github.com/butlerx/wetty) 4.2.1.

- **Signs in as you.** The window connects as the DSM user who opened it (name pre-filled; you type your own password). Nothing is hardcoded, so it works for any user or several admins.
- **Several windows.** Open as many terminals as you like; the window title follows the terminal's title.
- **Nothing new exposed.** WeTTY listens on a unix socket and DSM's own nginx serves it under `/wetty-edge`, so it is same-origin with DSM: it works over `https://<ip>:5001` with a self-signed certificate as well as with a real domain, and opens no new port.
- **x86_64, arm64 and ARMv7** (DSM 7.2 and later, the minimum for Synology's Node.js v22 package).

## Requirements

1. **SSH must be enabled:** Control Panel > Terminal & SNMP > Enable SSH service. WeTTY signs in by connecting to this NAS over SSH (the port is read from `sshd_config`, default 22). The installer reminds you. If DSM's SSH is off, WeTTY can use SynoCommunity's OpenSSH package instead, see [below](#using-synocommunitys-openssh-package-instead-of-dsms-ssh).
2. **Node.js v22** from Package Center (22.23.4 or newer). It is installed automatically as a dependency when Package Center can find it; otherwise install it first.
3. The DSM user needs SSH access (administrators have it by default). **Password sign-in only:** WeTTY types your DSM password into `ssh` and has no way to use a key or agent. If DSM's SSH server is set to public-key-only (`PasswordAuthentication no` in `sshd_config`), or you replace DSM's SSH server with a key-only one that does not allow passwords from this NAS (see below), WeTTY cannot sign in and the window shows `Permission denied (publickey...)`.

## Using SynoCommunity's OpenSSH package instead of DSM's SSH

WeTTY signs in to whichever sshd is running, and picks it each time the service starts:

1. **DSM's own SSH comes first** when it is listening on this NAS. It keeps DSM's sign-in rules (auto-block, the IP block list, LDAP and domain accounts).
2. **The OpenSSH package's sshd** is used only when DSM's is not listening. WeTTY reads its port from the package's `sshd_config` (`/var/packages/openssh/var/etc/sshd_config` on DSM 7), so any port works. It then also uses the package's own `ssh` client, because that sshd offers only post-quantum key exchange, which DSM's older `ssh` cannot do.

The package's sshd must be running and must allow passwords from this NAS only, which is how WeTTY signs in:

```
Match Address 127.0.0.1,::1
    PasswordAuthentication yes
```

Keep that block after all other settings in the file, check the file with `sshd -t -f <file>`, then reload the package's sshd. Know what you give up: that package is built without PAM, so passwords are checked against `/etc/shadow` without 2FA, auto-block, the IP block list, or LDAP/domain accounts, and by default only members of `administrators` may sign in (`AllowGroups`). WeTTY reads the port when it starts, so restart WeTTY after changing it. The file `/var/packages/wetty-edge/var/ssh-target` shows which sshd the last start chose, for example `22 dsm` or `22022 openssh`.

## Signing in without the password (optional extra package)

WeTTY can open your shell **without asking for your password again**, using the DSM sign-in you already have. That part is a separate, optional package, **[WeTTY Extensions](https://github.com/mattcarvercom/wetty-exts-spk)** (`wetty-exts`), because it needs a PAM module and one root Task Scheduler task. WeTTY itself needs no changes: install the extension, follow its steps, and WeTTY picks it up the next time it starts. Without it, WeTTY asks for your password at the SSH prompt, as always.

## Install

### From Package Center (recommended)

Add the package source once and DSM offers new versions as updates:

1. In DSM open **Package Center > Settings > Package Sources** and choose **Add**.
2. Name it anything and enter `https://mattcarvercom.github.io/packages/index.json`. It must be the `index.json` address.
3. In the same Settings window, **Trust level** must allow publishers other than Synology.
4. Open **Community**, find **WeTTY** and choose **Install**. DSM warns that the package is not from Synology; that is expected for every package that is not.

The source also carries the other DSM packages from this account. How it works: [mattcarvercom/packages](https://github.com/mattcarvercom/packages).

### Manual install

Download the `.spk` for your CPU from [Releases](https://github.com/mattcarvercom/wetty-spk/releases) (`x64` = Intel/AMD, `aarch64` = 64-bit ARM, `armv7` = 32-bit ARM; Control Panel > Info Center shows your CPU), then Package Center > Manual Install.
Open **WeTTY** from the DSM main menu.

**If you use an Access Control Profile for DSM:** open Control Panel > Login Portal > Applications, select **WeTTY Edge**, click Edit, and under *Access Control Profile* choose the same profile you use for DSM. A new application has none, so DSM answers `/wetty-edge/` with "Sorry, the page you are looking for is not found" until you set it. The install wizard says so, and opening WeTTY inside DSM shows these steps with an *Open it for me* button that takes you to Login Portal > Applications. Without an Access Control Profile there is nothing to do. A package cannot set this for you on install: DSM keeps it as an administrator's choice.

## Security notes

- **Only a signed-in DSM session can reach WeTTY.** A small gate in front of WeTTY (`share/wetty-gate/gate.js`) checks the session with Synology's own helper (`authenticate.cgi`, the one other DSM apps use; spksrc's `gentoo-chroot` calls it the same way) before anything starts. Anyone else gets "403 not signed in" and no process is started on the NAS. The gate re-checks the session about every 30 seconds for new requests and about every two minutes for open terminals, and refuses everything if the check cannot be run.
- **WeTTY only signs in to the NAS's own sshd.** It reads that sshd's public host keys each time it starts and has `ssh` check them, so if something else were listening on the SSH port (for example while sshd restarts), ssh would refuse it before sending your password or, with WeTTY Extensions, your DSM session.
- After that, SSH works exactly as with an SSH client: the password is required (unless the optional WeTTY Extensions package is set up, which accepts a live DSM session instead, only from this NAS) and sshd's rules apply (allowed users, etc.). The user name WeTTY uses is the DSM user the gate verified; it pre-fills the prompt.
- While a terminal is open, the browser asks before you leave the DSM page (F5, a link, closing the tab), because that ends the terminal. It cannot help if the browser crashes.
- DSM's SSH log records every login attempt made through WeTTY as coming from `127.0.0.1` (the SSH hop is local), so DSM's Auto Block cannot tell which client it was and does not block it. The gate's own log (the package log) records the user and address of every session and connection, and refused requests.
- Traffic between your browser and DSM is DSM's HTTPS. nginx talks to the gate over a local unix socket (owned by the package user and group `http`, no access for anyone else, so only DSM's nginx can reach it); the gate talks to WeTTY over a second socket in a directory only the package user can enter.
- The package runs as its own unprivileged user. Your shell runs as *you*, via SSH.

## Known limits

- Domain/LDAP users: the DSM login name is used as the SSH user name as is; if your SSH setup expects another format, type it in the terminal prompt.
- The session check uses the client address DSM's nginx sees. If another proxy sits in front of DSM and changes it, the check can fail and the window shows "not signed in".
- Terminal title updates once a second.
- The aarch64 and armv7 builds are untested on real ARM hardware; reports welcome.
- English only for now.

## Build from source

The package is a [SynoCommunity spksrc](https://github.com/SynoCommunity/spksrc) recipe (`recipe/cross/wetty` and `recipe/spk/wetty-edge`), built with their toolchain, so these SPKs are the same ones SynoCommunity builds. CI does exactly this; to do it by hand you need Docker:

```sh
git clone https://github.com/SynoCommunity/spksrc && cd spksrc
git checkout <SPKSRC_REF from .github/workflows/build.yml>
cp -r ../wetty-spk/recipe/cross/wetty cross/ && cp -r ../wetty-spk/recipe/spk/wetty-edge spk/
docker run --rm -v "$PWD:/spksrc" -w /spksrc/spk/wetty-edge ghcr.io/synocommunity/spksrc:latest make arch-x64-7.2
# -> packages/wetty-edge_x64-7.2_4.2.1-1.spk   (also arch-aarch64-7.2, arch-armv7-7.2)
```

`test/ws_prefill.py <https://dsm:5001> <user>` is a smoke test for the user-name pre-fill through DSM.

## How it works

- `recipe/spk/wetty-edge/src/app/` is a DSM desktop app (`SYNO.SDS.AppInstance` + `AppWindow`, listed in `app/config`) whose window is an iframe to `/wetty-edge/ssh/<user>`.
- `src/conf/resource` declares `web-config` -> `app-portal`, so DSM renders `src/etc/wetty.mustache` into its HTTPS server: `location /wetty-edge` proxied to the socket, with a fixed `Origin` that WeTTY's origin check allows and `Remote-User` taken from the `wetty_user` cookie.
- `src/service-setup.sh` runs WeTTY on Synology's `Node.js_v22` (version-checked) as the package user (`sc-wetty-edge`).
- `recipe/cross/wetty` builds WeTTY from the upstream release tag and compiles `node-pty` for the target CPU.

## License

MIT for this packaging; WeTTY and its dependencies keep their own licenses (see `LICENSE`).
