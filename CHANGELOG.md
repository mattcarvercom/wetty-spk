# Changelog

## 4.2.1-1

First release. WeTTY 4.2.1 (upstream tag v4.2.1) as a window in the DSM 7 desktop.

- One noarch package for DSM 7.2 and later: ships `node-pty` for x86_64, arm64 and armv7. Needs Synology's Node.js v22 package.
- Package id `wetty`, the same as the SynoCommunity package; the version is `<WeTTY version>-<build>`.
- Nothing is exposed on the network: WeTTY listens on a unix socket that DSM's nginx serves under `/wetty`.
- Sign in with your DSM account over SSH; the window pre-fills your user name (Chrome and Firefox).
- Built by GitHub Actions from the tag; WeTTY is pinned to its v4.2.1 release tag (`WETTY_VERSION`).
