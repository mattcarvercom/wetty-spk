# Changelog

## 4.2.1-0003

- Package id is now `wetty` (was `WeTTY`), the same id as the SynoCommunity build, so the two can replace each other. Uninstall the old `WeTTY` package first; there is no in-place upgrade across the rename.

## 4.2.1-0002 (2026-11-29)

- Adds 32-bit ARMv7 support (alpine, armada370/375/38x, monaco and similar): the package now ships `node-pty` for x86_64, arm64 and armv7.
- Minimum DSM is now 7.2 (the minimum of Synology's Node.js v22 package), instead of an incorrect 7.0.
- Releases are built by GitHub Actions from the tag. WeTTY is pinned to its v4.2.1 release tag (`WETTY_VERSION`).

## 4.2.1-0001 (2026-11-29)

First release. WeTTY 4.2.1 (upstream tag v4.2.1) as a window in the DSM 7 desktop.

- Signs in as the DSM user who opened the window (name pre-filled in Chrome and Firefox); each user types their own password.
- Several windows at once; the window title follows the terminal title.
- Runs on Synology's Node.js v22 package (22.23.4 or newer) over a unix socket, with no extra network port.
- Same-origin through DSM's own HTTPS, so self-signed certificates and plain IP access work.
- One noarch package: `node-pty` binaries for x86_64 and arm64.
