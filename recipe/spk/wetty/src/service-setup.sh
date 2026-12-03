# WeTTY service setup. WeTTY listens on a unix socket in the package var directory; DSM's nginx proxies
# /wetty to it (see etc/wetty.mustache) and users sign in to this NAS over SSH.

WETTY_HOME="${SYNOPKG_PKGDEST}/share/wetty"
NODE_BIN="/var/packages/Node.js_v22/target/usr/local/bin/node"
MIN_NODE="22.23.4"          # WeTTY 4.2.x engines: ^22.23.4 || ^24.22.1 || >=26.12.1
WETTY_SOCK="${SYNOPKG_PKGVAR}/wetty.sock"
# ssh options for the local login: only errors are printed (no "Permanently added ... to the list of known hosts")
SSH_CONFIG="${SYNOPKG_PKGVAR}/ssh_config"
# Fixed Origin: nginx sends exactly this and WeTTY allows only this
WETTY_ORIGIN="http://wetty.invalid"

# SSH port from sshd_config (default 22)
ssh_port () {
    p=$(sed -n 's/^[[:space:]]*Port[[:space:]]\{1,\}\([0-9]\{1,\}\).*/\1/p' /etc/ssh/sshd_config 2>/dev/null | head -n 1)
    echo "${p:-22}"
}

# Node.js must be v22 and at least MIN_NODE
node_ok () {
    v=$("${NODE_BIN}" --version 2>/dev/null | sed 's/^v//')
    [ -n "${v}" ] || return 1
    [ "$(printf '%s\n%s\n' "${MIN_NODE}" "${v}" | sort -V | head -n 1)" = "${MIN_NODE}" ] && [ "${v%%.*}" -eq 22 ]
}

SERVICE_COMMAND="${NODE_BIN} ${WETTY_HOME}/build/main.js --socket ${WETTY_SOCK} --base /wetty --title WeTTY --ssh-host 127.0.0.1 --ssh-port $(ssh_port) --ssh-auth password --force-ssh --known-hosts /dev/null --ssh-config ${SSH_CONFIG} --allowed-origin ${WETTY_ORIGIN}"
SVC_CWD="${WETTY_HOME}"
SVC_BACKGROUND=y
SVC_WRITE_PID=y

# nginx workers run as user 'http'. The socket directory is group 'http' with the setgid bit (mode 2770), so the socket
# WeTTY creates under umask 007 is sc-wetty:http, no access for others (a socket's execute bits mean nothing): nginx can connect, other local users cannot, and DSM's
# Access Control Profile for /wetty cannot be bypassed by talking to the socket directly. The package user can do
# this itself on every start because it joins group http (SYSTEM_GROUP in the Makefile -> join-groupname).
restrict_socket_dir () {
    chgrp http "${SYNOPKG_PKGVAR}" && chmod 2770 "${SYNOPKG_PKGVAR}"
}

service_prestart () {
    rm -f "${WETTY_SOCK}"
    printf 'Host *\n    LogLevel ERROR\n' > "${SSH_CONFIG}"
    if ! node_ok; then
        echo "Node.js v22 >= ${MIN_NODE} is required (install or update the Node.js v22 package in Package Center)"
        exit 1    # the start wrapper ignores a return value; exit stops the start
    fi
    if ! restrict_socket_dir; then
        echo "Cannot give ${SYNOPKG_PKGVAR} to group http (the package user must be in group http)"
        exit 1
    fi
    umask 007
}
