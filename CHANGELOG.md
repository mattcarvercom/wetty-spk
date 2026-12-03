# Changelog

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
