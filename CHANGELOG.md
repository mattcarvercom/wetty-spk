# Changelog

## 4.2.1-2

- A friendly help page when DSM cannot reach WeTTY (an Access Control Profile blocking it, which shows as "page not found", or the service not answering), with the steps to fix it and a Try again button. Before, the window showed DSM's bare error page.
- The install wizard, README and docs page now say what to do if you use an Access Control Profile.

## 4.2.1-1

First release. WeTTY 4.2.1 (upstream tag v4.2.1) as a window in the DSM 7 desktop.

- One SPK per CPU family (x64, aarch64, armv7) for DSM 7.2 and later, built with SynoCommunity's spksrc toolchain. Needs Synology's Node.js v22 package.
- Package id `wetty`, the same as the SynoCommunity package; the version is `<WeTTY version>-<build>`.
- Nothing is exposed on the network: WeTTY listens on a unix socket that DSM's nginx serves under `/wetty`.
- Sign in with your DSM account over SSH; the window pre-fills your user name (Chrome and Firefox).
- Built by GitHub Actions from the tag, from the upstream WeTTY v4.2.1 release tarball (checksum-verified).
