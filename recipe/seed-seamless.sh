#!/bin/sh
# Packs seamless/ (the PAM module and sshpass stand-in sources) into <spksrc>/distrib/ as the tarball cross/wetty-seamless builds
# from, and writes that recipe's digests file. Run after copying the recipe into the spksrc checkout.
#   recipe/seed-seamless.sh <spksrc checkout>
set -eu
here=$(cd "$(dirname "$0")/.." && pwd)
spksrc=$(cd "$1" && pwd)
vers=$(sed -n 's/^PKG_VERS *= *//p' "$here/recipe/cross/wetty-seamless/Makefile")
name="wetty-seamless-$vers"
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/$name"
cp "$here/seamless/pam_dsm_session.c" "$here/seamless/wetty_sshpass.c" "$here/seamless/Makefile" "$tmp/$name/"
mkdir -p "$spksrc/distrib"
# reproducible: fixed order, owner and times, so the digests do not change between runs
tar -C "$tmp" --sort=name --owner=0 --group=0 --numeric-owner --mtime=@0 -czf "$spksrc/distrib/$name.tar.gz" "$name"
f="$spksrc/distrib/$name.tar.gz"
printf '%s SHA1 %s\n%s SHA256 %s\n%s MD5 %s\n' \
  "$name.tar.gz" "$(sha1sum "$f" | cut -d' ' -f1)" "$name.tar.gz" "$(sha256sum "$f" | cut -d' ' -f1)" "$name.tar.gz" "$(md5sum "$f" | cut -d' ' -f1)" \
  > "$spksrc/cross/wetty-seamless/digests"
echo "seeded $f"
