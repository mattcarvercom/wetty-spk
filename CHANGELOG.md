# Changelog

## 4.2.1-0001 (unreleased)

First release. WeTTY 4.2.1 as a window in the DSM 7 desktop.

- Signs in as the DSM user who opened the window (name pre-filled in Chrome and Firefox); each user types their own password.
- Several windows at once; the window title follows the terminal title.
- Runs on Synology's Node.js v22 package (22.23.4 or newer) over a unix socket, with no extra network port.
- Same-origin through DSM's own HTTPS, so self-signed certificates and plain IP access work.
- One noarch package: `node-pty` binaries for x86_64 and arm64.
