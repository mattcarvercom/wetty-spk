# Changelog

## 4.2.1-2

DSM's nginx is reloaded on install and uninstall (`INSTUNINST_RESTART_SERVICES = nginx.service`). Before, a fresh install answered 404 on `/wetty-edge` until nginx restarted or the app was saved once in Control Panel > Login Portal > Applications. Found by mreid-tt on the SynoCommunity WeTTY (PR 7851).

## 4.2.1-1

First edge release, as the package `wetty-edge`. It carries everything of the earlier `wetty` package up to its 4.2.1-5 work (listed below): the optional hook for WeTTY Extensions Edge, host-key checking of the sshd WeTTY signs in to, a terminal that gets the keyboard cursor, and a window that keeps the size DSM saved. It installs next to the SynoCommunity WeTTY: its own route (`/wetty-edge`), DSM app and menu entry. The revision numbers below belong to the earlier `wetty` package, which is no longer published here.

## Before wetty-edge (the package `wetty`)

### 4.2.1-5

Security hardening from a review.

- WeTTY checks the host key of the sshd it signs in to. Each start reads that sshd's public host keys (DSM's, or the OpenSSH package's) and `ssh` checks them strictly. Before, `ssh` accepted any server on the port, so while the sshd was down and its port was 1024 or higher (the OpenSSH package's default, or DSM's SSH moved to a high port), a program on the NAS listening there would have been handed the password typed in WeTTY, or with WeTTY Extensions the DSM session proof. If the sshd's keys change, restart WeTTY.
- The session proof for WeTTY Extensions carries only DSM's session cookie, not every cookie the browser sends (among them `did`, which lets a device skip DSM's 2-step verification). DSM's check needs nothing else.

### 4.2.1-4

- The terminal gets the keyboard cursor when the window is shown and whenever DSM activates the window, so after a password-less sign-in you can type at once instead of clicking the window first.
- The window opens at the size DSM saved for you (the size you last left it at, or dragged it to). Before, every window was measured and resized to 80x24 after it opened, so it appeared at the saved size and then shrank, and a size you chose was lost. Now only the first window ever, with no saved size, is sized to 80x24; DSM saves that size when the window is closed.

### 4.2.1-3

- The terminal opens at 80 columns by 24 rows (the VT100 default). The window is sized from the measured cell size of the browser's font while the terminal is still hidden, and keeps its size if the browser window is too small.
- The terminal has a small margin (6 px top and bottom, 10 px left and right) in its own background colour. Before, text started at the very edge, under the window's resize border, which made the first character of a line almost impossible to select with the mouse. The window is shown only after the margin is in place, so nothing jumps.
- Prepared for the optional **WeTTY Extensions** package (`wetty-exts`, a separate package): when it is installed and set up, the gate hands the DSM session to its `sshpass` stand-in on a private socket (`--proof-socket`) and WeTTY signs in without a password. The gate answers only for a session DSM confirms is signed in right now and that has a terminal open. Without that package nothing changes. `ssh-target` ends in `seamless` when the sign-in uses the DSM session.

### 4.2.1-2

- WeTTY can sign in to SynoCommunity's OpenSSH package when DSM's own SSH is off. It prefers DSM's sshd (which keeps DSM's auto-block, IP block list and LDAP) and uses the package's only when DSM's is not listening, reading the port from the package's `sshd_config` (no port is fixed). It then also uses the package's `ssh` client. The package's sshd must allow passwords from this NAS only (`Match Address 127.0.0.1,::1`); see the README.
- The browser asks before the DSM page is left (F5, a link, closing the tab) while a terminal is open, because that ends the terminal.
- The install wizard mentions the OpenSSH option (translated).

### 4.2.1-1

First release. WeTTY 4.2.1 (upstream tag v4.2.1) as a window in the DSM 7 desktop.
- One SPK per CPU family (x64, aarch64, armv7) for DSM 7.2 and later, built with SynoCommunity's spksrc toolchain. Needs Synology's Node.js v22 package.
- Package id `wetty`, the same as the SynoCommunity package; the version is `<WeTTY version>-<build>`.
- Only a signed-in DSM session can open WeTTY: a small gate in front of it checks the session with Synology's `authenticate.cgi` before WeTTY starts anything, so anonymous requests get 403 and start no process. The user name WeTTY sees is the DSM user the gate verified.
- Nothing is exposed on the network: WeTTY listens on a unix socket that DSM's nginx serves under `/wetty` (`/wetty-edge` in the edge package).
- Sign in with your DSM account over SSH; the window pre-fills your user name (Chrome and Firefox).
- Built by GitHub Actions from the tag, from the upstream WeTTY v4.2.1 release tarball (checksum-verified).
- A friendly help page when DSM cannot reach WeTTY (an Access Control Profile blocking it, which shows as "page not found", or the service not answering), with the steps to fix it and a Try again button. Before, the window showed DSM's bare error page.
- The install wizard, README and docs page now say what to do if you use an Access Control Profile.
- The install wizard, README and docs page state that sign-in is password-only: an SSH server that accepts only public keys cannot be used, and what the window shows in that case.
- Works when DSM is opened over plain `http://` (port 5000): WeTTY's `upgrade-insecure-requests` policy made the browser request its files over HTTPS on the HTTP port, so the terminal never loaded. nginx now sends the same policy without it, and no longer passes WeTTY's HSTS header, which would have forced HTTPS for every port of the NAS hostname.
- The socket is no longer world-accessible: owned by the package user and group `http` (DSM's nginx, which the package user now joins) with no access for anyone else, so other local users cannot reach WeTTY around DSM's Access Control Profile.
- A missing or too-old Node.js now stops the service from starting (it used to start a throwaway process and report the package as running), and Package Center enforces Node.js 22.23.4 or newer.
- The help page no longer fails on a malformed user name in the address.
