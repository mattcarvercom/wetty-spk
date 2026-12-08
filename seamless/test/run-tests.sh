#!/bin/sh
# Builds the module and a libpam driver on this machine and checks every accept/refuse case with a fake authenticate.cgi.
set -eu
here=$(cd "$(dirname "$0")/.." && pwd)
t=$(mktemp -d)
trap 'rm -rf "$t"' EXIT
make -s -C "$here" CC="${CC:-cc}" CFLAGS="-Werror" >/dev/null
cp "$here/pam_dsm_session.so" "$t/"
cc -o "$t/pamtest" "$here/test/pamtest.c" -lpam
mkdir "$t/pam.d"
# fake helper: prints the user for the cookie "id=good", exits 5 with no output for "id=none", hangs for "id=hang"
cat > "$t/helper" <<'H'
#!/bin/sh
echo "$HTTP_COOKIE|$HTTP_X_SYNO_TOKEN|$REMOTE_ADDR|$REQUEST_METHOD" > ENVLOG_PATH
case "$HTTP_COOKIE" in
  *id=alice*) echo alice ;;
  *id=bob*) echo bob ;;
  *id=none*) exit 5 ;;
  *id=empty*) exit 0 ;;
  *id=hang*) sleep 30 ;;
  *id=crash*) exit 3 ;;
esac
H
sed -i "s|ENVLOG_PATH|$t/env|" "$t/helper"
chmod +x "$t/helper"
printf 'auth    required %s helper=%s\naccount required %s\nsession required %s\n' "$t/pam_dsm_session.so" "$t/helper" "$t/pam_dsm_session.so" "$t/pam_dsm_session.so" > "$t/pam.d/svc"
fail=0
check() { # name expect(0|1) user password
  if "$t/pamtest" "$t/pam.d" svc "$3" "$4" >"$t/out" 2>&1; then got=0; else got=1; fi
  if [ "$got" = "$2" ]; then echo "ok   $1"; else echo "FAIL $1 (got $got: $(cat "$t/out"))"; fail=1; fi
}
checkh() { # name expect(0|1) user password rhost
  if "$t/pamtest" "$t/pam.d" svc "$3" "$4" "$5" >"$t/out" 2>&1; then got=0; else got=1; fi
  if [ "$got" = "$2" ]; then echo "ok   $1"; else echo "FAIL $1 (got $got: $(cat "$t/out"))"; fi
  [ "$got" = "$2" ] || fail=1
}
check "the right user with a live session"          0 alice 'DSM1|id=alice; did=x|tok-en_1|192.168.1.5'
check "an IPv6 client address"                       0 alice 'DSM1|id=alice|tok|fe80::1'
check "a session of another user is refused"         1 alice 'DSM1|id=bob|tok|1.2.3.4'
check "DSM says no session (exit 5)"                 1 alice 'DSM1|id=none|tok|1.2.3.4'
check "DSM answers nothing"                          1 alice 'DSM1|id=empty|tok|1.2.3.4'
check "the helper crashes"                           1 alice 'DSM1|id=crash|tok|1.2.3.4'
check "a real password is refused"                   1 alice 'hunter2'
check "an empty password is refused"                 1 alice ''
check "the gate's decoy 'denied' is refused"        1 alice 'DSM1|denied'
check "a decoy-like proof with more after it is refused" 1 alice 'DSM1|denied|x'
check "missing fields"                               1 alice 'DSM1|id=alice'
check "an extra field"                               1 alice 'DSM1|id=alice|tok|1.2.3.4|x'
check "a bad character in the cookie (newline-like)" 1 alice 'DSM1|id=alice$(x)|tok|1.2.3.4'
check "a bad character in the token"                 1 alice 'DSM1|id=alice|to k|1.2.3.4'
check "a bad address"                                1 alice 'DSM1|id=alice|tok|1.2.3.4;x'
check "a user name starting with a dash"             1 -alice 'DSM1|id=alice|tok|1.2.3.4'
check "an over-long proof"                           1 alice "DSM1|id=alice$(head -c 5000 /dev/zero | tr '\0' a)|tok|1.2.3.4"
# what the helper really received
"$t/pamtest" "$t/pam.d" svc alice 'DSM1|id=alice; did=x|tok-en_1|192.168.1.5' >/dev/null 2>&1 || true
exp='id=alice; did=x|tok-en_1|192.168.1.5|GET'
if [ "$(cat "$t/env")" = "$exp" ]; then echo "ok   the helper gets cookie, token, address and GET"; else echo "FAIL helper env: $(cat "$t/env")"; fail=1; fi
# a hanging helper must be cut off
s=$(date +%s)
# DSM's sshd listens on the network: a proof is only accepted from this NAS
P='DSM1|id=alice; did=x|tok-en_1|192.168.1.5'
checkh "a valid proof from a remote client is refused"           1 alice "$P" 192.168.1.50
checkh "a valid proof from a public address is refused"          1 alice "$P" 8.8.8.8
checkh "a valid proof with no client address is refused"         1 alice "$P" none
checkh "a valid proof from ::1 is accepted"                      0 alice "$P" ::1
checkh "a valid proof from ::ffff:127.0.0.1 is accepted"         0 alice "$P" ::ffff:127.0.0.1
checkh "a lookalike address is refused"                          1 alice "$P" 127.0.0.1.evil.example
checkh "a lookalike address (prefix) is refused"                 1 alice "$P" 127.0.0.10
check "a hanging helper is refused" 1 alice 'DSM1|id=hang|tok|1.2.3.4'
e=$(date +%s)
if [ $((e - s)) -le 8 ]; then echo "ok   ...and cut off after $((e - s)) s"; else echo "FAIL took $((e - s)) s"; fail=1; fi
exit $fail
