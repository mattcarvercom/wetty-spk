#!/usr/bin/env python3
"""Assemble the WeTTY DSM 7 .spk from stage/<arch>/ (see build/stage-wetty.sh) and pkg/.

One noarch SPK: the JS app tree is shared; node-pty's native binary is shipped per architecture under
prebuilds/linux-<arch>/ (node-pty picks it at runtime). Node itself comes from Synology's Node.js_v22 package.
Output is deterministic (fixed mtimes/owners). Usage: ./build.py [build-number]
"""
import gzip, hashlib, io, json, os, stat, subprocess, sys, tarfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PKG = "WeTTY"
ARCHS = {"x64": "linux-x64", "arm64": "linux-arm64", "arm": "linux-arm"}
SIZES = (16, 24, 32, 48, 64, 72, 256)
SKIP_SUFFIX = (".map", ".d.ts", ".spec.js", ".spec.d.ts")

def add_bytes(t, name, data, mode=0o644):
    ti = tarfile.TarInfo(name); ti.size = len(data); ti.mode = mode; ti.mtime = 0
    ti.uid = ti.gid = 0; ti.uname = ti.gname = "root"
    t.addfile(ti, io.BytesIO(data))

def add_link(t, name, target):
    ti = tarfile.TarInfo(name); ti.type = tarfile.SYMTYPE; ti.linkname = target; ti.mtime = 0
    ti.uid = ti.gid = 0; ti.uname = ti.gname = "root"; ti.mode = 0o777
    t.addfile(ti)

def add_tree(t, src, dest, skip=lambda rel: False):
    """Add src dir under dest, keeping symlinks (pnpm's node_modules is symlink-based)."""
    for dirpath, dirnames, filenames in os.walk(src, followlinks=False):
        dirnames.sort()
        rel_dir = os.path.relpath(dirpath, src)
        for name in sorted(dirnames + filenames):
            p = Path(dirpath) / name
            rel = os.path.normpath(os.path.join(rel_dir, name))
            if skip(rel):
                continue
            arc = f"{dest}/{rel}"
            if p.is_symlink():
                add_link(t, arc, os.readlink(p))
            elif p.is_file():
                add_bytes(t, arc, p.read_bytes(), 0o755 if os.access(p, os.X_OK) else 0o644)
        dirnames[:] = [d for d in dirnames if not skip(os.path.normpath(os.path.join(rel_dir, d))) and not (Path(dirpath) / d).is_symlink()]

def icon(size):
    return subprocess.run(["rsvg-convert", "-w", str(size), "-h", str(size), str(ROOT / "icon.svg")],
                          check=True, capture_output=True).stdout

def main():
    build = sys.argv[1] if len(sys.argv) > 1 else "0001"
    archs = [a for a in ARCHS if (ROOT / "stage" / a / "app").is_dir()]
    if not archs:
        sys.exit("no stage/<arch>/ found: run build/stage-wetty.sh x64 (and arm64, arm)")
    base = ROOT / "stage" / archs[0]
    # WETTY_VERSION is the release this repo packages (upstream's package.json "version" is not reliably bumped at
    # release time). When the submodule has tags, it must be checked out exactly at v<WETTY_VERSION>.
    wetty_version = (ROOT / "WETTY_VERSION").read_text().strip()
    sub = ROOT / "vendor/wetty"
    # only when the submodule is really checked out: otherwise git would resolve to this (outer) repository
    tag = subprocess.run(["git", "-C", str(sub), "describe", "--tags", "--exact-match"],
                         capture_output=True, text=True).stdout.strip() if (sub / ".git").exists() else ""
    if tag and tag != f"v{wetty_version}":
        sys.exit(f"vendor/wetty is at {tag} but WETTY_VERSION says {wetty_version}")
    version = f"{wetty_version}-{build}"
    app = base / "app"
    pty_real = Path(os.path.realpath(app / "node_modules" / "node-pty")).relative_to(app.resolve())

    def skip(rel):
        if rel.endswith(SKIP_SUFFIX):
            return True
        pty = str(pty_real)
        # node-pty: drop sources, deps and the locally built binary (shipped per arch under prebuilds/)
        for d in ("build", "deps", "src", "third_party", "scripts", "typings", "binding.gyp"):
            if rel == f"{pty}/{d}" or rel.startswith(f"{pty}/{d}/"):
                return True
        if rel.startswith(f"{pty}/prebuilds/"):
            return True
        return False

    inner = io.BytesIO()
    with tarfile.open(fileobj=inner, mode="w") as t:
        add_tree(t, app, "app", skip)
        for a in archs:
            binp = ROOT / "stage" / a / "app" / pty_real / "build" / "Release" / "pty.node"
            add_bytes(t, f"app/{pty_real}/prebuilds/{ARCHS[a]}/pty.node", binp.read_bytes(), 0o755)
        for sub in ("etc", "ui"):
            for p in sorted((ROOT / "pkg" / sub).rglob("*")):
                if p.is_file():
                    add_bytes(t, str(p.relative_to(ROOT / "pkg")), p.read_bytes())
        for z in SIZES:
            add_bytes(t, f"ui/images/{PKG}_{z}.png", icon(z))
    gz = io.BytesIO()
    with gzip.GzipFile(fileobj=gz, mode="wb", mtime=0, compresslevel=9) as g:
        g.write(inner.getvalue())
    tgz = gz.getvalue()

    info = "\n".join([
        f'package="{PKG}"', f'version="{version}"', 'os_min_ver="7.2-60085"',
        'displayname="WeTTY"', 'description="Web terminal in a DSM window: sign in to this NAS over SSH from the DSM desktop. Requires the SSH service."',
        'arch="noarch"', 'maintainer="mattcarvercom"', 'maintainer_url="https://github.com/mattcarvercom/wetty-spk"',
        'support_url="https://github.com/mattcarvercom/wetty-spk/issues"', 'dsmuidir="ui"',
        'dsmappname="SYNO.SDS.WeTTY.Application"', 'install_dep_packages="Node.js_v22"',
        'thirdparty="yes"', 'startable="yes"',
        f'checksum="{hashlib.md5(tgz).hexdigest()}"', ""]).encode()
    resource = json.dumps({"web-config": {"app-portal": {
        "json-relpath": "etc/WeTTY.json", "mustache-relpath": "etc/WeTTY.mustache"}}}).encode()
    out = ROOT / "dist"; out.mkdir(exist_ok=True)
    spk = out / f"{PKG}-{version}.spk"
    with tarfile.open(spk, "w") as t:
        add_bytes(t, "INFO", info); add_bytes(t, "package.tgz", tgz)
        add_bytes(t, "conf/privilege", json.dumps({"defaults": {"run-as": "package"}}).encode())
        add_bytes(t, "conf/resource", resource)
        add_bytes(t, "scripts/start-stop-status", (ROOT / "pkg/scripts/start-stop-status").read_bytes(), 0o755)
        for h in ("preinst", "postinst", "preuninst", "postuninst", "preupgrade", "postupgrade"):
            add_bytes(t, f"scripts/{h}", b"#!/bin/sh\nexit 0\n", 0o755)
        add_bytes(t, "WIZARD_UIFILES/install_uifile", (ROOT / "pkg/WIZARD_UIFILES/install_uifile").read_bytes())
        add_bytes(t, "LICENSE", (ROOT / "LICENSE").read_bytes())
        add_bytes(t, "PACKAGE_ICON.PNG", icon(72)); add_bytes(t, "PACKAGE_ICON_256.PNG", icon(256))
    print(f"built {spk} ({spk.stat().st_size/1e6:.1f} MB, archs: {', '.join(archs)}, wetty {wetty_version})")

if __name__ == "__main__":
    sys.exit(main())
