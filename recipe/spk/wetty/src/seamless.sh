# WeTTY, optional password-less sign-in: the part that must run as root (DSM 7 does not let packages run anything as root).
# It puts WeTTY's PAM module into DSM's /etc/pam.d/sshd, so that DSM's own sshd, and the OpenSSH package's sshd when its PAM
# can use DSM's modules (it reads the same file), accept the proof of a signed-in DSM session from the WeTTY window instead
# of a password. Run from a Task Scheduler task (event Boot-up, user root), whose command is
#   [ -x /usr/local/lib/wetty/seamless.sh ] || /var/packages/wetty/target/share/seamless.sh install; /usr/local/lib/wetty/seamless.sh start
#
# Why a root-owned copy: the package's own files belong to the package user (the user WeTTY's Node.js server runs as). sshd, as
# root, loads the PAM module on every SSH login, and Task Scheduler runs this script as root, so if they stayed in the package
# folder, anyone who could write there as the package user could get root. So the module and this script are copied to
# /usr/local/lib/wetty (root-owned, nobody else can write), the PAM line and the task point only there, and the copies are
# refreshed only when the package version in DSM's own root-owned INFO file changes (an upgrade by an administrator).
#   seamless.sh install       copy the module and this script to the root-owned folder (first time; "start" does upgrades)
#   seamless.sh start         (re)apply: refresh the copies after an upgrade, put the PAM line in place, restart WeTTY if needed
#   seamless.sh stop          take the line out, delete the copies, restart WeTTY if needed
#   seamless.sh status        0 when the line is in place

ROOT_DIR="${SEAMLESS_ROOT_DIR:-/usr/local/lib/wetty}"
PKG="${WETTY_PKG:-/var/packages/wetty}"
PKG_VAR="${PKG}/var"
PAM_MODULE="${ROOT_DIR}/pam_dsm_session.so"
PAM_FILE="${PAM_SSHD_FILE:-/etc/pam.d/sshd}"
PAM_BACKUP="${PKG_VAR}/pam-sshd.orig"     # the file as it was before the first change, for a human; never restored by a script
SYNOPKG="${SYNOPKG:-/usr/syno/bin/synopkg}"
MARK="pam_dsm_session.so"
IS_ROOT=0; [ "$(id -u)" = 0 ] && IS_ROOT=1
[ "${IS_ROOT}" = 1 ] || [ -n "${WETTY_SEAMLESS_TEST}" ] || { echo "must run as root" >&2; exit 1; }

package_version() { sed -n 's/^version="\(.*\)"$/\1/p' "${PKG}/INFO" 2>/dev/null | head -n 1; }
installed_version() { cat "${ROOT_DIR}/VERSION" 2>/dev/null; }

# copy one file into the root-owned folder in one step; the destination must end up a plain file owned by root
put_root_file() { # $1 = source, $2 = name in ROOT_DIR, $3 = mode
    [ -f "$1" ] || { echo "missing $1" >&2; return 1; }
    tmp="${ROOT_DIR}/.$2.$$"
    cat "$1" > "${tmp}" || { rm -f "${tmp}"; return 1; }
    chmod "$3" "${tmp}"
    [ "${IS_ROOT}" = 1 ] && chown root:root "${tmp}"
    mv "${tmp}" "${ROOT_DIR}/$2"
}

copy_files() {
    mkdir -p "${ROOT_DIR}" || return 1
    chmod 755 "${ROOT_DIR}"; [ "${IS_ROOT}" = 1 ] && chown root:root "${ROOT_DIR}"
    put_root_file "${PKG}/target/lib/security/pam_dsm_session.so" pam_dsm_session.so 755 || return 1
    put_root_file "${PKG}/target/share/seamless.sh" seamless.sh 755 || return 1
    v=$(package_version)
    printf '%s\n' "${v}" > "${ROOT_DIR}/VERSION.new" && mv "${ROOT_DIR}/VERSION.new" "${ROOT_DIR}/VERSION"
}

# The module the PAM line names must be ours, in the root-owned folder, and not writable by anyone else
module_ok() {
    [ -f "${PAM_MODULE}" ] && [ ! -L "${PAM_MODULE}" ] || return 1
    [ "${IS_ROOT}" = 1 ] || return 0
    [ "$(stat -c %u "${PAM_MODULE}")" = 0 ] && [ "$(stat -c %u "${ROOT_DIR}")" = 0 ] && [ -z "$(find "${PAM_MODULE}" "${ROOT_DIR}" -maxdepth 0 -perm /022)" ]
}

# The line goes at the first rule of DSM's own sign-in checks that have a skip count (pam_syno_support, else pam_unix): placed
# after such a rule, that rule's jump would land one rule too early. "-auth" so that a missing module is skipped, not an error;
# on success it jumps over the rest of the auth rules up to DSM's own success logging (pam_syno_log_success), so DSM's checks
# that come before it (auto-block, smart block, IP block list) still apply and its success record is still written. N counts
# the rules to jump over: it is worked out from the file, because DSM may change its stack.
make_line() { # $1 = the file without our line; prints the line, or nothing when the stack is not as expected
    awk -v mod="${PAM_MODULE}" '
        function isauth(t) { return t == "auth" || t == "-auth" }
        /^[[:space:]]*#/ || /^[[:space:]]*$/ { next }
        isauth($1) {
            if ($0 ~ /pam_syno_support|pam_unix\.so/ && !at && !found) { at = 1 }
            if (at && $0 ~ /pam_syno_log_success/) { found = 1; at = 0 }
            if (at) { n++ }
        }
        END { if (found && n > 0) { printf "-auth   [success=%d default=ignore]    %s\n", n, mod } else { exit 1 } }' "$1"
}

strip_ours() { grep -vF "${MARK}" "$1"; }

# Write $1 over the PAM file in one step, with the same owner and mode
replace_file() {
    tmp="${PAM_FILE}.wetty.$$"
    cp -p "${PAM_FILE}" "${tmp}" 2>/dev/null || cat "${PAM_FILE}" > "${tmp}" || return 1
    cat "$1" > "${tmp}" || { rm -f "${tmp}"; return 1; }
    mv "${tmp}" "${PAM_FILE}" || { rm -f "${tmp}"; return 1; }
}

has_line() { grep -qF "${MARK}" "${PAM_FILE}" 2>/dev/null; }

pam_apply() {
    module_ok || { echo "the PAM module is missing or not safe: ${PAM_MODULE} (run: seamless.sh install)" >&2; return 1; }
    [ -f "${PAM_FILE}" ] || { echo "${PAM_FILE} does not exist: is SSH set up on this DSM?" >&2; return 1; }
    mkdir -p "${PKG_VAR}"
    work="${PKG_VAR}/pam-work.$$"
    strip_ours "${PAM_FILE}" > "${work}.base" || true
    line=$(make_line "${work}.base") || { rm -f "${work}".*; echo "${PAM_FILE} has no pam_unix (or pam_syno_support) and pam_syno_log_success rules in its auth part: not changing it (a different DSM version?)" >&2; return 1; }
    # the new file: the base with the line before the first of those rules
    awk -v l="${line}" '!done && ($1 == "auth" || $1 == "-auth") && /pam_syno_support|pam_unix\.so/ { print l; done = 1 } { print }' "${work}.base" > "${work}.new"
    if cmp -s "${work}.new" "${PAM_FILE}"; then rm -f "${work}".*; echo "already in place"; return 0; fi
    # sanity before replacing: exactly one line of ours, and nothing else lost
    [ "$(grep -cF "${MARK}" "${work}.new")" = 1 ] && [ "$(wc -l < "${work}.new")" = "$(( $(wc -l < "${work}.base") + 1 ))" ] || { rm -f "${work}".*; echo "internal check failed, ${PAM_FILE} not changed" >&2; return 1; }
    if [ ! -f "${PAM_BACKUP}" ] && ! has_line; then cp -p "${PAM_FILE}" "${PAM_BACKUP}" 2>/dev/null; fi
    replace_file "${work}.new" || { rm -f "${work}".*; echo "could not write ${PAM_FILE}" >&2; return 1; }
    rm -f "${work}".*
    echo "added the PAM module to ${PAM_FILE}"
}

pam_remove() {
    has_line || { echo "not in ${PAM_FILE}"; return 0; }
    work="${PKG_VAR}/pam-work.$$"
    strip_ours "${PAM_FILE}" > "${work}.base"
    replace_file "${work}.base" || { rm -f "${work}".*; echo "could not write ${PAM_FILE}" >&2; return 1; }
    rm -f "${work}".*
    echo "removed the PAM module from ${PAM_FILE}"
}

# WeTTY chooses how it signs in only when it starts (ssh-target: "<port> <dsm|openssh> [seamless]"), so restart it when that
# changes (only if it is running; open WeTTY windows end, which is the point). $1 = on (want seamless) or off.
WETTY_TARGET_FILE="${WETTY_TARGET_FILE:-${PKG_VAR}/ssh-target}"
sync_wetty() {
    "${SYNOPKG}" status wetty 2>/dev/null | grep -q '"status":"running"' || return 0
    case "$(cat "${WETTY_TARGET_FILE}" 2>/dev/null)" in *seamless*) cur=on ;; *) cur=off ;; esac
    [ "${cur}" = "$1" ] && return 0
    "${SYNOPKG}" stop wetty >/dev/null 2>&1
    "${SYNOPKG}" start wetty >/dev/null 2>&1
}

case "$1" in
install)
    copy_files || exit 1
    echo "copied to ${ROOT_DIR}"
    ;;
start)
    # a different package version than the copies: an upgrade, so take the new files (the files a root-owned INFO says are
    # installed), then carry on with the new script
    if [ "$(installed_version)" != "$(package_version)" ] || ! module_ok; then
        copy_files || exit 1
        if [ -z "${SEAMLESS_REEXEC}" ] && [ -x "${ROOT_DIR}/seamless.sh" ]; then
            SEAMLESS_REEXEC=1 exec sh "${ROOT_DIR}/seamless.sh" start
        fi
    fi
    pam_apply || exit 1
    sync_wetty on
    ;;
stop)
    pam_remove || exit 1
    sync_wetty off
    # last: this script may be the copy being deleted (it is already read into memory, so that is fine)
    rm -f "${ROOT_DIR}/pam_dsm_session.so" "${ROOT_DIR}/seamless.sh" "${ROOT_DIR}/VERSION" "${ROOT_DIR}/VERSION.new"
    rmdir "${ROOT_DIR}" 2>/dev/null
    ;;
status)
    has_line && module_ok && echo "in place: ${PAM_MODULE} is in ${PAM_FILE}" || { echo "not in place"; exit 3; }
    ;;
*)
    echo "usage: $0 install|start|stop|status" >&2; exit 2
    ;;
esac
