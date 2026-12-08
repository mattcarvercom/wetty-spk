#!/bin/sh
# Tests for sshpass (the WeTTY shim): a fake gate socket, a fake "ssh" that asks for a password on its terminal, and a pty
# around the shim like the one WeTTY gives it. Run from anywhere.
set -eu
here=$(cd "$(dirname "$0")/.." && pwd)
t=$(mktemp -d)
gp=""
trap '[ -n "$gp" ] && kill $gp 2>/dev/null; rm -rf "$t"' EXIT
make -s -C "$here" CC="${CC:-cc}" CFLAGS="-Werror" sshpass >/dev/null
cp "$here/sshpass" "$t/"

cat > "$t/gate.py" <<'PY'
import socket, sys
s = socket.socket(socket.AF_UNIX); s.bind(sys.argv[1]); s.listen(8)
open(sys.argv[2], "w").write("up")
while True:
    c, _ = s.accept()
    u = c.recv(300).decode().strip()
    open(sys.argv[3], "a").write(u + "\n")
    c.sendall((("DSM1|id=%s|tok|10.0.0.5" % u) if u == "alice" else "").encode() + b"\n")
    c.close()
PY
python3 "$t/gate.py" "$t/s.sock" "$t/up" "$t/asked" >/dev/null 2>&1 </dev/null & gp=$!
for i in 1 2 3 4 5 6 7 8 9 10; do [ -f "$t/up" ] && break; sleep 0.2; done

# a fake ssh: prints a banner, asks "<user>@host's password:" on its terminal (echo off), then shows what it got, its window size and exits with 7
cat > "$t/fakessh" <<'SH'
#!/bin/sh
echo "BANNER"
printf "%s@127.0.0.1's password: " "${FAKE_USER:-alice}" > /dev/tty
stty -echo < /dev/tty
IFS= read -r pw < /dev/tty
echo "GOT:[$pw]"
echo "SIZE:$(stty size < /dev/tty)"
IFS= read -r l < /dev/tty
echo "SIZE2:$(stty size < /dev/tty)"
echo "LINE:[$l]"
exit 7
SH
chmod +x "$t/fakessh"

# run the shim under a pty: run.py <env k=v ...> -- <input lines to send after start> ; prints the output and the exit status
cat > "$t/run.py" <<'PY'
import os, pty, sys, time, select, fcntl, termios, struct, signal
args = sys.argv[1:]
env = dict(os.environ)
while args and '=' in args[0]:
    k, v = args.pop(0).split('=', 1); env[k] = v
cmd = args
pid, fd = pty.fork()
if pid == 0:
    os.execvpe(cmd[0], cmd, env)
fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', 24, 80, 0, 0))
out = b''; sent = False; resized = False; end = time.time() + 20
def pump(t):
    global out
    r, _, _ = select.select([fd], [], [], t)
    if r:
        try: d = os.read(fd, 4096)
        except OSError: return False
        if not d: return False
        out += d
    return True
alive = True
while time.time() < end and alive:
    alive = pump(0.3)
    if b'SIZE:' in out and not resized:
        resized = True
        fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', 40, 100, 0, 0))   # like WeTTY resizing the window
        time.sleep(0.5)
        os.write(fd, b'typed text\r')
    if (b"password:" in out or b"passphrase" in out) and b'GOT:' not in out and env.get('RUN_TYPE_PASSWORD') and not sent:
        sent = True; os.write(fd, b'my real password\r')
if alive:
    os.kill(pid, signal.SIGKILL)   # timed out
_, st = os.waitpid(pid, 0)
print(out.decode(errors='replace').replace('\r', '').strip())
print('STATUS:%d' % os.waitstatus_to_exitcode(st))
PY

fail=0
ok() { echo "ok   $1"; }
bad() { echo "FAIL $1"; fail=1; }
has() { printf '%s' "$out" | grep -qF -- "$1"; }

export WETTY_PROOF_SOCKET="$t/s.sock"
out=$(python3 "$t/run.py" "$t/sshpass" -p secret-not-used "$t/fakessh")
has 'GOT:[DSM1|id=alice|tok|10.0.0.5]' && ok "the proof of the DSM session is typed at the password prompt" || bad "proof not typed: $out"
has "password:" && bad "the password prompt must not be shown to the user" || ok "the prompt itself is not shown"
has 'BANNER' && ok "what ssh printed before the prompt is passed on" || bad "banner lost"
has 'secret-not-used' && bad "the password given on the command line leaked" || ok "the password argument is ignored and never echoed"
has 'SIZE:24 80' && ok "ssh sees the window size of the outer terminal" || bad "initial size: $out"
has 'SIZE2:40 100' && ok "a window resize reaches ssh" || bad "resize not forwarded: $out"
has 'LINE:[typed text]' && ok "keystrokes after login pass through" || bad "typing lost: $out"
has 'STATUS:7' && ok "the exit status of ssh is the exit status of the shim" || bad "status: $out"
[ "$(head -1 "$t/asked")" = "alice" ] && ok "the gate is asked for the user named in the prompt" || bad "asked: $(cat "$t/asked")"

: > "$t/asked"
out=$(FAKE_USER=bob python3 "$t/run.py" FAKE_USER=bob "$t/sshpass" -p x "$t/fakessh")
has 'GOT:[DSM1|denied]' && ok "the gate says no: the marked decoy is typed (shows up as a refused sign-in)" || bad "decoy: $out"

out=$(python3 "$t/run.py" WETTY_PROOF_SOCKET="$t/none.sock" RUN_TYPE_PASSWORD=1 "$t/sshpass" -p x "$t/fakessh")
has "alice@127.0.0.1's password:" && has 'GOT:[my real password]' && ok "no gate: the user sees the prompt and types the password as usual" || bad "fallback: $out"

out=$(python3 "$t/run.py" -- 2>&1 || true)
out=$(python3 "$t/run.py" "$t/sshpass" 2>&1 || true)
has 'usage: sshpass' && has 'STATUS:99' && ok "wrong usage: usage text and status 99" || bad "usage: $out"

# a prompt that is not a "<user>@<host>'s password:" one is left alone
cat > "$t/otherssh" <<'SH'
#!/bin/sh
printf "Enter passphrase for key: " > /dev/tty
IFS= read -r x < /dev/tty
echo "PASSPHRASE:[$x]"
SH
chmod +x "$t/otherssh"
out=$(python3 "$t/run.py" RUN_TYPE_PASSWORD=1 "$t/sshpass" -p x "$t/otherssh" 2>&1 || true)
has "Enter passphrase" && ok "another kind of prompt is shown to the user, not answered" || bad "other prompt: $out"

out=$(python3 "$t/run.py" "$t/sshpass" -p x /nonexistent/ssh 2>&1 || true)
has 'STATUS:127' && ok "a missing ssh gives status 127" || bad "missing ssh: $out"
exit $fail
