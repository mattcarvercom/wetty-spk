#!/bin/bash
# Build WeTTY (vendor/wetty submodule) + node-pty inside node:22-bookworm (glibc 2.36 = DSM 7.4) and
# stage app + the matching Node binary into stage/<arch>/. Usage: build/stage-wetty.sh x64|arm64
set -euo pipefail
ARCH=${1:?arch x64|arm64}
case "$ARCH" in x64) PLAT=linux/amd64;; arm64) PLAT=linux/arm64;; *) echo "bad arch"; exit 2;; esac
ROOT=$(cd "$(dirname "$0")/.." && pwd)
OUT="$ROOT/stage/$ARCH"
[ -n "$OUT" ] && [ "$OUT" != "/" ] && [ "${OUT#"$ROOT"/stage/}" != "$OUT" ] || { echo "unsafe OUT"; exit 3; }
rm -rf "$OUT"; mkdir -p "$OUT"
docker run --rm --platform "$PLAT" -v "$ROOT/vendor/wetty:/src:ro" -v "$OUT:/out" node:22-bookworm bash -c '
set -euo pipefail
cp -a /src /work && cd /work
corepack enable
CI=true pnpm install --frozen-lockfile
pnpm build
CI=true pnpm prune --prod
mkdir -p /out/app
cp -a build package.json node_modules /out/app/
cp /usr/local/bin/node /out/node
node -v > /out/NODE_VERSION
node -e "console.log(require(\"/out/app/package.json\").version)" > /out/WETTY_VERSION
chown -R '"$(id -u):$(id -g)"' /out
'
echo "staged $OUT: node $(cat "$OUT/NODE_VERSION"), wetty $(cat "$OUT/WETTY_VERSION"), $(du -sh "$OUT" | cut -f1)"
