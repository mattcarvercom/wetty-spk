<p align="center"><img src="icon.svg" width="96" alt="WeTTY icon"></p>

# WeTTY for DSM

A web terminal as a **window in the DSM desktop**. Open WeTTY from the main menu and you get a shell on your NAS, in a normal DSM
window with its own taskbar button, no extra browser tab and no extra port. Built on [WeTTY](https://github.com/butlerx/wetty) 4.2.1.

- **Signs in as you.** The window connects as the DSM user who opened it (name pre-filled; you type your own password). Nothing is hardcoded, so it works for any user or several admins.
- **Several windows.** Open as many terminals as you like; the window title follows the terminal's title.
- **Nothing new exposed.** WeTTY listens on a unix socket and DSM's own nginx serves it under `/wetty`, so it is same-origin with DSM: it works over `https://<ip>:5001` with a self-signed certificate as well as with a real domain, and opens no new port.
- **One package for x86_64 and arm64** (DSM 7.2 and later, the minimum for Synology's Node.js v22 package).

## Requirements

1. **SSH must be enabled:** Control Panel > Terminal & SNMP > Enable SSH service. WeTTY signs in by connecting to this NAS over SSH (the port is read from `sshd_config`, default 22). The installer reminds you.
2. **Node.js v22** from Package Center (22.23.4 or newer). It is installed automatically as a dependency when Package Center can find it; otherwise install it first.
3. The DSM user needs SSH access (administrators have it by default). Password logins only: SSH-key-only accounts are not supported.

## Install

Download `wetty-<version>.spk` from [Releases](https://github.com/mattcarvercom/wetty-spk/releases), then Package Center > Manual Install.
Open **WeTTY** from the DSM main menu.

## Security notes

- Anyone who can sign in to DSM can *try* to sign in over SSH through WeTTY, exactly as they could with an SSH client; the password is always required and DSM's SSH limits apply (auto-block, allowed users).
- The user name is passed to WeTTY by nginx from a cookie the window sets; it only pre-fills the prompt and grants nothing.
- Traffic between your browser and DSM is DSM's HTTPS. The hop DSM nginx -> WeTTY is a local unix socket (mode 666 so the nginx user can reach it; it only serves the login page and the SSH session).
- The package runs as its own unprivileged user. Your shell runs as *you*, via SSH.

## Known limits

- Domain/LDAP users: the DSM login name is used as the SSH user name as is; if your SSH setup expects another format, type it in the terminal prompt.
- Terminal title updates once a second.
- The arm64 `node-pty` binary is cross-built in a Debian container and untested on real ARM hardware; reports welcome.
- English only for now.

## Build from source

Needs Docker (for the Node build) and `rsvg-convert` (icons).

```sh
git clone --recurse-submodules https://github.com/mattcarvercom/wetty-spk
cd wetty-spk
build/stage-wetty.sh x64        # builds WeTTY + node-pty inside node:22-bookworm (glibc 2.36, like DSM 7.4)
build/stage-wetty.sh arm64      # needs qemu-user binfmt for a cross run
./build.py 0001                 # -> dist/wetty-<wetty-version>-0001.spk
```

`test/ws_prefill.py <https://dsm:5001> <user>` is a smoke test for the user-name pre-fill through DSM.

## How it works

- `pkg/ui/` is a DSM desktop app (`SYNO.SDS.AppInstance` + `AppWindow`, listed in `ui/config`) whose window is an iframe to `/wetty/ssh/<user>`.
- `conf/resource` declares `web-config` -> `app-portal`, so DSM renders `pkg/etc/wetty.mustache` into its HTTPS server: `location /wetty` proxied to the socket, with a fixed `Origin` that WeTTY's origin check allows and `Remote-User` taken from the `wetty_user` cookie.
- `pkg/scripts/start-stop-status` runs WeTTY on Synology's `Node.js_v22` (version-checked) as the package user.
- `node-pty` ships under `prebuilds/linux-x64` and `linux-arm64`; everything else is shared JS.

## License

MIT for this packaging; WeTTY and its dependencies keep their own licenses (see `LICENSE`).
