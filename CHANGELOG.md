# Changelog

## 4.2.1-3 (not released)

- Optional password-less sign-in: the WeTTY window opens your shell with the DSM session you already have, with DSM's sshd or with the OpenSSH package's sshd (when its PAM can use DSM's modules). One setup step, a root Task Scheduler task; until then nothing changes. See the docs page.
  - The package now ships a PAM module (`lib/security/pam_dsm_session.so`) and an `sshpass` stand-in (`bin/sshpass`), built from `seamless/`. The gate hands the proof of the DSM session of the user named in the `ssh` prompt to the stand-in over a private socket, only for a session DSM confirms is signed in right now and has a terminal open. WeTTY is started with a dummy `--ssh-pass` so it runs `sshpass`.
  - The root task adds one line to DSM's `/etc/pam.d/sshd` (before DSM's own rules, with a jump to DSM's success record), accepts proofs only from 127.0.0.1 / ::1, and re-applies at every boot.
  - Hardening: root only ever loads and runs root-owned copies in `/usr/local/lib/wetty`, refreshed only when the package version in DSM's own `INFO` changes. A file changed in the package folder (owned by the package user) is never copied or run as root.
  - `ssh-target` ends in `seamless` when the sign-in uses the DSM session. The order of sshds is unchanged (DSM's, then the OpenSSH package's).
  - Install and uninstall wizards cover the setup and the undo (9 languages, machine-translated).
- The terminal now has a small margin (6 px top and bottom, 10 px left and right) inside its window, in the terminal's own background colour. Before, text started at the very edge, under the window's resize border, which made the first character of a line almost impossible to select with the mouse.
- A new window opens with a terminal of 80 columns by 24 rows (the VT100 default). The window is sized from the measured cell size of the browser's font, while the terminal is still hidden, and keeps its size if the browser window is too small. You can still resize it.

## 4.2.1-2

- WeTTY can sign in to SynoCommunity's OpenSSH package when DSM's own SSH is off. It prefers DSM's sshd (which keeps DSM's auto-block, IP block list and LDAP) and uses the package's only when DSM's is not listening, reading the port from the package's `sshd_config` (no port is fixed). It then also uses the package's `ssh` client. The package's sshd must allow passwords from this NAS only (`Match Address 127.0.0.1,::1`); see the README.
- The browser asks before the DSM page is left (F5, a link, closing the tab) while a terminal is open, because that ends the terminal.
- The install wizard mentions the OpenSSH option (translated).

## 4.2.1-1

First release. WeTTY 4.2.1 (upstream tag v4.2.1) as a window in the DSM 7 desktop.
- One SPK per CPU family (x64, aarch64, armv7) for DSM 7.2 and later, built with SynoCommunity's spksrc toolchain. Needs Synology's Node.js v22 package.
- Package id `wetty`, the same as the SynoCommunity package; the version is `<WeTTY version>-<build>`.
- Only a signed-in DSM session can open WeTTY: a small gate in front of it checks the session with Synology's `authenticate.cgi` before WeTTY starts anything, so anonymous requests get 403 and start no process. The user name WeTTY sees is the DSM user the gate verified.
- Nothing is exposed on the network: WeTTY listens on a unix socket that DSM's nginx serves under `/wetty`.
- Sign in with your DSM account over SSH; the window pre-fills your user name (Chrome and Firefox).
- Built by GitHub Actions from the tag, from the upstream WeTTY v4.2.1 release tarball (checksum-verified).
- A friendly help page when DSM cannot reach WeTTY (an Access Control Profile blocking it, which shows as "page not found", or the service not answering), with the steps to fix it and a Try again button. Before, the window showed DSM's bare error page.
- The install wizard, README and docs page now say what to do if you use an Access Control Profile.
- The install wizard, README and docs page state that sign-in is password-only: an SSH server that accepts only public keys cannot be used, and what the window shows in that case.
- Works when DSM is opened over plain `http://` (port 5000): WeTTY's `upgrade-insecure-requests` policy made the browser request its files over HTTPS on the HTTP port, so the terminal never loaded. nginx now sends the same policy without it, and no longer passes WeTTY's HSTS header, which would have forced HTTPS for every port of the NAS hostname.
- The socket is no longer world-accessible: owned by the package user and group `http` (DSM's nginx, which the package user now joins) with no access for anyone else, so other local users cannot reach WeTTY around DSM's Access Control Profile.
- A missing or too-old Node.js now stops the service from starting (it used to start a throwaway process and report the package as running), and Package Center enforces Node.js 22.23.4 or newer.
- The help page no longer fails on a malformed user name in the address.
