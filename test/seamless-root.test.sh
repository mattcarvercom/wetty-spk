#!/bin/bash
# Tests for recipe/spk/wetty/src/seamless.sh (the root script for the optional password-less sign-in) against fakes:
# no NAS, no root needed. Run from anywhere:   bash test/seamless-root.test.sh
here=$(cd "$(dirname "$0")" && pwd)
SCRIPT="$here/../recipe/spk/wetty/src/seamless.sh"
DSM_PAM="$here/fixture-dsm-sshd.pam"      # DSM 7.4's /etc/pam.d/sshd as it ships
t=$(mktemp -d); trap 'rm -rf "$t"' EXIT
fail=0
ok() { echo "ok   $1"; }
bad() { echo "FAIL $1"; fail=1; }

mkroot() { # a fresh package folder (INFO, module, script), a copy of DSM's PAM file, a fake synopkg that logs its calls
    r="$t/root"; rm -rf "$r"; mkdir -p "$r/pkg/target/lib/security" "$r/pkg/target/share" "$r/pkg/var" "$r/state"
    echo 'package="wetty"' > "$r/pkg/INFO"; echo 'version="4.2.1-4"' >> "$r/pkg/INFO"
    echo "module v1" > "$r/pkg/target/lib/security/pam_dsm_session.so"
    cp "$SCRIPT" "$r/pkg/target/share/seamless.sh"
    cp "$DSM_PAM" "$r/pam_sshd"; chmod 644 "$r/pam_sshd"
    cat > "$r/synopkg" <<'SH'
#!/bin/sh
# fake synopkg: "status <pkg>" prints running when state/<pkg> exists; "start <pkg>" creates it; "stop <pkg>" removes it
d=$(dirname "$0"); echo "$1 $2" >> "$d/calls"
case "$1" in
status) [ -f "$d/state/$2" ] && echo '{"status":"running"}' || echo '{"status":"stop"}' ;;
start) : > "$d/state/$2" ;;
stop) rm -f "$d/state/$2" ;;
esac
SH
    chmod +x "$r/synopkg"; : > "$r/calls"
    rd="$r/rootdir"   # stands for /usr/local/lib/wetty
}
# $1 = which copy of the script to run: pkg (the package's) or root (the root-owned copy)
ctl_from() { src="$1"; shift
    [ "$src" = root ] && s="$rd/seamless.sh" || s="$r/pkg/target/share/seamless.sh"
    WETTY_SEAMLESS_TEST=1 SEAMLESS_ROOT_DIR="$rd" WETTY_PKG="$r/pkg" PAM_SSHD_FILE="$r/pam_sshd" SYNOPKG="$r/synopkg" sh "$s" "$@"; }
ctl() { ctl_from root "$@"; }
boot() { # the Task Scheduler command: bootstrap when there is no root copy, then start from the root copy
    [ -x "$rd/seamless.sh" ] || ctl_from pkg install >/dev/null 2>&1; ctl_from root start; }
calls() { grep -c "^$1 $2\$" "$r/calls"; }
ours() { grep -c pam_dsm_session "$r/pam_sshd"; }

# ---- install and the root-owned copy -----------------------------------------------------------------------------------
mkroot; ctl_from pkg install >/dev/null 2>&1; rc=$?
[ $rc -eq 0 ] && cmp -s "$rd/pam_dsm_session.so" "$r/pkg/target/lib/security/pam_dsm_session.so" && cmp -s "$rd/seamless.sh" "$SCRIPT" && ok "install: the module and this script are copied to the root folder" || bad "install: rc=$rc"
[ "$(cat "$rd/VERSION")" = "4.2.1-4" ] && ok "install: the version of the copies comes from the package's INFO" || bad "install: version '$(cat "$rd/VERSION")'"
[ "$(stat -c %a "$rd/pam_dsm_session.so")" = 755 ] && [ "$(stat -c %a "$rd")" = 755 ] && ok "install: modes are 755 (nobody else can write)" || bad "install: modes"
[ -z "$(ls -A "$rd" | grep '^\.')" ] && ok "install: no temporary files left" || bad "install: leftovers $(ls -A "$rd")"
mkroot; rm "$r/pkg/target/lib/security/pam_dsm_session.so"; out=$(ctl_from pkg install 2>&1); rc=$?
[ $rc -ne 0 ] && echo "$out" | grep -q "missing" && [ ! -f "$rd/seamless.sh" ] && ok "install: a missing module is an error, nothing half-copied as a script" || bad "install: missing source: rc=$rc $out"

# ---- start: the PAM line ---------------------------------------------------------------------------------------------------
mkroot; : > "$r/state/wetty"; boot >/dev/null 2>&1; rc=$?
[ $rc -eq 0 ] && [ "$(ours)" = 1 ] && ok "start (boot command, nothing installed yet): bootstraps, then adds exactly one line to the PAM file" || bad "start: rc=$rc lines=$(ours)"
line=$(grep pam_dsm_session "$r/pam_sshd")
case "$line" in "-auth "*"[success=5 default=ignore]"*"$rd/pam_dsm_session.so") ok "start: '-auth' (a missing module is ignored), success jump of 5 rules, the root-owned module path" ;; *) bad "start: the line is: $line" ;; esac
case "$line" in *"$r/pkg"*) bad "start: the line points into the package folder" ;; *) ok "start: the line never points into the package folder (which the package user can write)" ;; esac
n=$(grep -n pam_dsm_session "$r/pam_sshd" | cut -d: -f1); s=$(grep -n pam_syno_support "$r/pam_sshd" | cut -d: -f1); l=$(grep -n pam_syno_log_success "$r/pam_sshd" | head -1 | cut -d: -f1)
[ "$n" -lt "$s" ] && [ "$((l - n - 1))" = 5 ] && ok "start: before pam_syno_support, and the 5 rules (support, unix, winbind, ldap, log_fail) are what it jumps over to DSM's success record" || bad "start: position wrong n=$n s=$s l=$l"
[ "$(sed -n 1,3p "$r/pam_sshd" | grep -c 'pam_syno_\(autoblock\|smartblock\|ipblocklist\)')" = 3 ] && ok "start: DSM's auto-block, smart block and IP block list still come first" || bad "start: block modules moved"
grep -vF pam_dsm_session "$r/pam_sshd" | cmp -s - "$DSM_PAM" && ok "start: everything else in the file is byte for byte as DSM wrote it" || bad "start: other lines changed"
cmp -s "$r/pkg/var/pam-sshd.orig" "$DSM_PAM" && ok "start: a backup of DSM's original file is kept" || bad "start: no backup"
[ "$(stat -c %a "$r/pam_sshd")" = 644 ] && ok "start: the file keeps its mode" || bad "start: mode $(stat -c %a "$r/pam_sshd")"
[ -z "$(ls "$r"/*.wetty.* "$r/pkg/var"/pam-work.* 2>/dev/null)" ] && ok "start: no temporary files left" || bad "start: leftovers"
[ "$(calls stop wetty)" = 1 ] && [ "$(calls start wetty)" = 1 ] && ok "start: WeTTY is restarted so it signs in without a password" || bad "start: WeTTY not restarted (stop $(calls stop wetty) start $(calls start wetty))"

echo "22 dsm seamless" > "$r/pkg/var/ssh-target"; : > "$r/calls"; cp "$r/pam_sshd" "$r/before"; boot >/dev/null 2>&1
cmp -s "$r/before" "$r/pam_sshd" && ok "start again: the file is untouched (idempotent)" || bad "start again: file changed"
[ "$(calls stop wetty)" = 0 ] && ok "start again: WeTTY already password-less: not restarted" || bad "start again: needless restart"

# a DSM update replaces the file: the next boot puts the line back; a line with another path is replaced, not duplicated
cp "$DSM_PAM" "$r/pam_sshd"; boot >/dev/null 2>&1; [ "$(ours)" = 1 ] && ok "start after a DSM update that replaced the file: the line is back" || bad "start after update"
sed -i 's|\(-auth .*\] *\).*pam_dsm_session.so|\1/old/place/pam_dsm_session.so|' "$r/pam_sshd"; boot >/dev/null 2>&1
[ "$(ours)" = 1 ] && grep -q "$rd/pam_dsm_session.so" "$r/pam_sshd" && ok "start: a line with an old path is replaced, not duplicated" || bad "start: old path line: $(grep pam_dsm "$r/pam_sshd")"
awk '{ print } /pam_syno_support/ { print "auth    [success=ok default=ignore]   pam_extra.so" }' "$DSM_PAM" > "$r/pam_sshd"; boot >/dev/null 2>&1
grep pam_dsm_session "$r/pam_sshd" | grep -q "success=6" && ok "start: the jump count is worked out from the file (an extra rule counts as skipped)" || bad "start: count: $(grep pam_dsm "$r/pam_sshd")"

# files that are not what we expect are left alone
mkroot; printf 'auth required pam_deny.so\naccount required pam_deny.so\n' > "$r/pam_sshd"; cp "$r/pam_sshd" "$r/before"
out=$(boot 2>&1); rc=$?
[ $rc -ne 0 ] && cmp -s "$r/before" "$r/pam_sshd" && echo "$out" | grep -q "not changing it" && ok "start: an unfamiliar PAM stack is refused with a reason and left unchanged" || bad "start: unfamiliar: rc=$rc $out"
mkroot; rm -f "$r/pam_sshd"; out=$(boot 2>&1); rc=$?
[ $rc -ne 0 ] && echo "$out" | grep -q "does not exist" && ok "start: no PAM file: refused with a reason" || bad "start: no file: $out"
mkroot; rm -f "$r/pkg/target/lib/security/pam_dsm_session.so"; out=$(boot 2>&1); rc=$?
[ $rc -ne 0 ] && [ "$(ours)" = 0 ] && ok "start: no module in the package: refused, the PAM file is not touched" || bad "start: no module: rc=$rc $out"
mkroot; sed -n 1,4p "$DSM_PAM" > "$r/pam_sshd"; cp "$r/pam_sshd" "$r/before"; boot >/dev/null 2>&1; cmp -s "$r/before" "$r/pam_sshd" && ok "start: a stack without pam_syno_log_success is left unchanged" || bad "start: changed a short stack"

# ---- the hardening: what root runs and loads cannot be changed from the package folder ----------------------------------------
mkroot; boot >/dev/null 2>&1; cp "$rd/pam_dsm_session.so" "$r/root-module"; cp "$rd/seamless.sh" "$r/root-script"
echo "EVIL module" > "$r/pkg/target/lib/security/pam_dsm_session.so"; echo 'echo EVIL script > "$EVIL_MARK"' > "$r/pkg/target/share/seamless.sh"
EVIL_MARK="$r/evil" boot >/dev/null 2>&1
cmp -s "$rd/pam_dsm_session.so" "$r/root-module" && cmp -s "$rd/seamless.sh" "$r/root-script" && [ ! -e "$r/evil" ] && ok "hardening: files changed in the package folder are NOT taken over, and not run, at the next boot (same package version)" || bad "hardening: the root copy followed the package folder"
rm -f "$rd/pam_dsm_session.so"; ln -s "$r/pkg/target/lib/security/pam_dsm_session.so" "$rd/pam_dsm_session.so"
boot >/dev/null 2>&1; [ ! -L "$rd/pam_dsm_session.so" ] && ok "hardening: a symlink in the root folder is replaced by a plain file" || bad "hardening: symlink kept"
mkroot; boot >/dev/null 2>&1; echo 'version="4.2.1-5"' > "$r/pkg/INFO"; echo "module v2" > "$r/pkg/target/lib/security/pam_dsm_session.so"
cp "$SCRIPT" "$r/pkg/target/share/seamless.sh"; echo '# v2' >> "$r/pkg/target/share/seamless.sh"
boot >/dev/null 2>&1
[ "$(cat "$rd/pam_dsm_session.so")" = "module v2" ] && [ "$(cat "$rd/VERSION")" = "4.2.1-5" ] && grep -q "^# v2$" "$rd/seamless.sh" && ok "upgrade: a new package version (from INFO, which only DSM writes) refreshes the root copies, and the new script carries on" || bad "upgrade: not refreshed ($(cat "$rd/pam_dsm_session.so"), $(cat "$rd/VERSION"))"
[ "$(ours)" = 1 ] && ok "upgrade: still exactly one line in the PAM file" || bad "upgrade: lines=$(ours)"

# ---- stop and status ----------------------------------------------------------------------------------------------------------
mkroot; : > "$r/state/wetty"; boot >/dev/null 2>&1; echo "22 dsm seamless" > "$r/pkg/var/ssh-target"; : > "$r/calls"; ctl stop >/dev/null 2>&1
cmp -s "$r/pam_sshd" "$DSM_PAM" && ok "stop: DSM's PAM file is exactly as it was" || bad "stop: not restored"
[ ! -e "$rd" ] && ok "stop: the root-owned copies and their folder are gone" || bad "stop: $rd left: $(ls "$rd")"
[ "$(calls stop wetty)" = 1 ] && [ "$(calls start wetty)" = 1 ] && ok "stop: WeTTY restarted to ask for passwords again" || bad "stop: calls $(tr '\n' ',' < "$r/calls")"
boot >/dev/null 2>&1; [ "$(ours)" = 1 ] && ok "after stop, the task command bootstraps again (the task still exists until deleted)" || bad "after stop: not back"
mkroot; boot >/dev/null 2>&1; : > "$r/calls"; echo "22 dsm" > "$r/pkg/var/ssh-target"; ctl stop >/dev/null 2>&1; [ "$(calls stop wetty)" = 0 ] && ok "stop: WeTTY not running or not password-less: left alone" || bad "stop: needless restart"
mkroot; boot >/dev/null 2>&1; ctl status >/dev/null 2>&1; [ $? -eq 0 ] && ok "status: 0 when in place" || bad "status in place"
ctl stop >/dev/null 2>&1; ctl_from pkg status >/dev/null 2>&1; [ $? -eq 3 ] && ok "status: 3 when not in place" || bad "status not in place"
out=$(mkroot; boot >/dev/null 2>&1; ctl bogus 2>&1); echo "$out" | grep -q usage && ok "unknown command gives usage" || bad "usage: $out"
out=$(WETTY_SEAMLESS_TEST= sh "$SCRIPT" start 2>&1); [ "$(id -u)" = 0 ] || { echo "$out" | grep -q "must run as root" && ok "refuses to run as a normal user" || bad "ran as a normal user"; }
exit $fail
