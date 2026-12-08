# WeTTY

[WeTTY](https://github.com/butlerx/wetty) is a web terminal. This package runs it as a **window in the DSM desktop**: open WeTTY from the main menu to get a shell on your NAS, signed in over SSH as your own DSM user, in a normal DSM window with its own taskbar button. No extra browser tab and no extra port.

!!! note "Package Information"
    - **Maintainer**: @mattcarvercom
    - **Upstream**: [WeTTY](https://github.com/butlerx/wetty) (@butlerx)
    - **License**: MIT

## Requirements

- **SSH enabled:** Control Panel > Terminal & SNMP > Enable SSH service. WeTTY connects to this NAS over SSH; the port is read from `sshd_config`. The install wizard reminds you. If DSM's SSH is off, WeTTY can use SynoCommunity's OpenSSH package instead (see below).
- **Node.js v22** (Synology package, 22.23.4 or newer), installed automatically as a dependency when Package Center can find it.
- The DSM user needs SSH access (administrators have it by default). **Password sign-in only:** you type your DSM password at the `ssh` prompt, and WeTTY cannot use a key or agent. If DSM's SSH server is public-key-only (`PasswordAuthentication no` in `sshd_config`), or is replaced by a key-only SSH server that does not allow passwords from this NAS (see below), WeTTY cannot sign in.
- DSM 7.2 or later (the minimum of Synology's Node.js v22 package).

## Access Control Profile

If you use an Access Control Profile for DSM, open Control Panel > Login Portal > Applications, select **WeTTY**, click Edit, and under *Access Control Profile* choose the same profile you use for DSM. A new application has none, so DSM answers `/wetty/` with "page not found" until you set it. The install wizard mentions this, and opening WeTTY inside DSM shows these steps with a button that opens Login Portal > Applications. A package cannot set this for you: DSM keeps it as an administrator's choice.

![WeTTY in Control Panel > Login Portal > Applications](../assets/images/wetty-login-portal.png)

## Usage

Open **WeTTY** from the DSM main menu. The window connects as the DSM user who opened it; the name is pre-filled and you type your own password (or, with the optional setup below, nothing). Open as many windows as you like. The window title follows the terminal's title. Right-click WeTTY in the main menu and choose **Open in new window** to get a full-page terminal in its own browser tab.

![WeTTY terminal in a DSM window](../assets/images/wetty-terminal.png)

## How it works

- A small gate (`share/wetty-gate/gate.js`) listens on a unix socket in the package's data directory (owned by the package user and group `http`, no access for anyone else, so only DSM's nginx can reach it), so nothing new is exposed on the network. It starts WeTTY as its own child on a second, private socket that only the package user can reach.
- The package declares a `web-config` / `app-portal` resource, so DSM's own nginx serves `/wetty` from the gate's socket on the normal DSM HTTPS port. The window is therefore same-origin with DSM and works over `https://<ip>:5001` with a self-signed certificate as well as with a real domain.
- Before anything reaches WeTTY the gate runs Synology's `authenticate.cgi` with the browser's DSM cookies, the `X-SYNO-TOKEN` the window sends and the client address nginx reports. This is the check DSM web apps use (`spk/gentoo-chroot` does it in a CGI); DSM's nginx has no `auth_request` and no login option for a proxied path, so it cannot do it. Without a signed-in DSM session the answer is 403 and no process is started; if `authenticate.cgi` is missing, crashes or times out, the answer is 503 (fail closed). Sessions are re-checked while in use, so a DSM logout ends access.
- The DSM user name WeTTY sees is the one the gate verified, passed as `Remote-User`. It pre-fills the prompt; SSH asks for the password, unless the optional password-less sign-in is set up.
- The service runs as the package user `sc-wetty`; your shell runs as you.

## Data

```
/var/packages/wetty/var/
```

Holds the socket and the log (`wetty.log`). There is no configuration.

## Signing in without the password (optional)

The window can open your shell **without asking for your password again**. You are already signed in to DSM; WeTTY proves that
to the SSH server instead of typing a password into it. It is off until you do one setup step, and until then nothing changes:
WeTTY asks for your password as before.

It works with **DSM's own SSH service** (the default WeTTY uses). It also works with the **OpenSSH package's sshd** when that
sshd's PAM can use DSM's modules (see *Using SynoCommunity's OpenSSH package* below); if it cannot, WeTTY asks for the
password there. Passwords, keys, LDAP and domain accounts keep working exactly as before.

### Setup (once)

The install wizard shows these steps (its translations are machine-translated; corrections by pull request are welcome). DSM 7
does not let a package change DSM's own files, and `/etc/pam.d/sshd` is one of them, so this takes one Task Scheduler task:

1. Open **Control Panel > Task Scheduler > Create > Triggered Task > User-defined script**.
2. **General** tab: name it *WeTTY seamless*, user **root**, event **Boot-up**.
3. **Task Settings** tab, *Run command* (one line):

    ```
    [ -x /usr/local/lib/wetty/seamless.sh ] || /var/packages/wetty/target/share/seamless.sh install; /usr/local/lib/wetty/seamless.sh start
    ```

4. Save, then select the task and click **Run**. WeTTY restarts (open WeTTY windows end) and from then on signs you in without
   a password prompt. `/var/packages/wetty/var/ssh-target` ends in `seamless` (for example `22 dsm seamless`) when it does.

The task runs at every boot, which also puts the line back after a DSM update replaced `/etc/pam.d/sshd`.

**Why a task, and why DSM asks for your password.** On DSM 7 a package's scripts cannot run as root, and creating a root task is
the one thing DSM guards with a password: when you save it, DSM asks for your DSM password. WeTTY never sees that password and
cannot create the task for you; no package can. That is why this is a step you do yourself in DSM's own dialog.

### If the setup was forgotten, mangled or missed

The setup is optional and every failure here is harmless: WeTTY keeps asking for your password, as it did before. To check where
you are, look at `/var/packages/wetty/var/ssh-target`: it ends in `seamless` (for example `22 dsm seamless`) when the
password-less sign-in is on. If it does not:

| Symptom | Cause and fix |
|---|---|
| You never created the task | Do the steps above. Nothing else is needed. |
| The task exists but you never clicked **Run** | It runs at the next boot; or select it and click **Run** now. |
| The command was pasted with a line break, smart quotes or a missing part | Task Scheduler runs it as is, so it fails. Edit the task, replace the *Run command* with the one-line command above (copy it from this page, not from a chat or an email), save and **Run** it. **Action > View result** shows what it printed. |
| The task's user is not **root** | The script stops with "must run as root" and changes nothing. Edit the task and set user **root**. |
| The task is unchecked (disabled) | Tick it in the list, then **Run**. |
| It worked, then stopped after a DSM update | The update replaced `/etc/pam.d/sshd`. Select the task and click **Run**, or reboot; the boot task puts the line back. |
| You are not sure what state it is in | As root: `/usr/local/lib/wetty/seamless.sh status` prints *in place* or *not in place*. If that file does not exist, the task has not run successfully yet. |

Running the task again is always safe: it changes nothing when everything is already in place, and a `/etc/pam.d/sshd` that does
not look like DSM's is left untouched. To remove it all, see *Undo* below.

### What the task does, and why it is safe to run as root

- It copies two files, the PAM module and its own script, to **`/usr/local/lib/wetty`, a folder only root can write**, and adds
  **one line** to DSM's `/etc/pam.d/sshd` that names that copy:

    ```
    -auth   [success=5 default=ignore]    /usr/local/lib/wetty/pam_dsm_session.so
    ```

  The leading `-` makes a missing module a no-op. The jump count is worked out from the file, so it follows DSM's layout. The
  line goes before DSM's own sign-in rules and jumps, on success, to DSM's success record. DSM's auto-block, smart block and IP
  block list rules come first and still apply. If the file does not look like DSM's (no `pam_unix` or no `pam_syno_log_success`
  rule in its auth part) nothing is changed. The first time, a copy of the original is kept in
  `/var/packages/wetty/var/pam-sshd.orig`.
- **Why a copy:** the package's own files belong to the package user, which is the user WeTTY's Node.js server runs as. If
  sshd (root) loaded the module from the package folder, or Task Scheduler ran the script from there, anyone who could write as
  that user could get root. The copies are made only by an administrator's actions: by the first run of the task, and again
  only when the package version in DSM's own `INFO` file changes (an upgrade). A file changed in the package folder later is
  never copied and never run as root.
- **Only from this NAS:** the module accepts a session proof only when the connection comes from 127.0.0.1 or ::1, so a stolen
  session cookie cannot be turned into an SSH login from another machine.
- **Only a live session:** see *How it works* below; DSM itself is asked again at login.

### How it works

```
browser --HTTPS--> DSM nginx --> WeTTY gate --> WeTTY --> sshpass stand-in --> ssh --> sshd (DSM's, or the OpenSSH package's)
                                  |                              |                       |
                                  |  proof of your DSM           |                       +-- /etc/pam.d/sshd: DSM's auto-block,
                                  +-- session, only you ---------+                           IP block list, then pam_dsm_session
                                      and only while                                         (asks DSM again), then Log Center
                                      the window is open
```

- The gate already checks, with DSM's own `authenticate.cgi`, that the window belongs to a signed-in DSM user. With the setup it
  also keeps the cookies and token of that session.
- WeTTY signs in with `sshpass -p <password> ssh ...`. The package puts a small stand-in for `sshpass` first in WeTTY's PATH.
  It ignores the password and, at the password prompt, asks the gate, over a private socket only the package user can use, for
  the proof of the session of **the user named in the prompt**. The gate answers only when that user has a DSM session that
  **DSM confirms is signed in right now** and a terminal window open.
- That proof is `DSM1|<cookies>|<token>|<your IP>`. The PAM module runs `authenticate.cgi` as root with it and accepts the login
  only if DSM says the session belongs to the user who is logging in.
- The module says "no" to anything that is not a proof and lets the rest of DSM's stack decide, so a normal password login is unchanged.

### Logs

| Where | What you see |
|---|---|
| `/var/packages/wetty/var/wetty.log` | The gate: `proof-grant user=...` and `proof-deny user=... reason=...` (`no-open-terminal`, `signed-out`, `rate-limit`, `dsm-check-failed`). Never the proof, the cookies or the token. |
| Log Center, `/var/log/auth.log`, the journal | A successful login is a normal SSH sign-in. When the gate refuses, the stand-in still sends the SSH server a marked decoy, so Log Center shows *User [name] from [127.0.0.1] failed to log in via [SSH]* (and `auth.log` says `refused: the WeTTY gate has no signed-in DSM session for <name>`); the gate's log has the precise reason. The module's own records: `pam_dsm_session: accepted DSM session for <user>`, and refused logins (`not a DSM session proof`, `a DSM session proof from outside this NAS`, wrong user, wrong session). |

DSM's auto-block does not engage for logins from 127.0.0.1. What protects the sign-in is the gate (no proof without a live DSM
session and an open terminal, at most 30 requests a minute), DSM's own check of the session at login, and the loopback-only rule.

### Undo

1. In Task Scheduler delete the *WeTTY seamless* task.
2. Run `/usr/local/lib/wetty/seamless.sh stop` as root (the uninstall wizard shows this). It removes the line, deletes the copies
   and restarts WeTTY so it asks for the password again.
3. Uninstall the package if you like.

If you uninstalled first, the line stays in `/etc/pam.d/sshd` but is harmless (it starts with `-`, so a missing module is skipped,
and every login works as before; the module copy stays in `/usr/local/lib/wetty`). To remove it, delete the line containing
`pam_dsm_session.so` from `/etc/pam.d/sshd` and the folder `/usr/local/lib/wetty`, as root.

## Troubleshooting

- **"Sorry, the page you are looking for is not found" (404) when opening WeTTY:** an Access Control Profile is blocking it; see above. The WeTTY window shows a help page with the steps and a Try again button instead of DSM's bare error.
- **WeTTY can't open (502 or no answer):** the service is not answering (just started, or it stopped). Make sure WeTTY is running in Package Center, then press Try again in the window.
- **Window shows a login page asking for a user name:** the browser did not send the pre-fill cookie; type the name.
- **502 right after install or start:** DSM re-renders its nginx config a moment later; reload the window.
- **"Node.js v22 22.23.4 or newer required" in the log:** install or update the Node.js v22 package from Package Center.
- **`Permission denied (publickey...)` right after typing the user name, with no password prompt:** the SSH server on the NAS does not accept passwords, and WeTTY only signs in with a password. Allow password logins on DSM's SSH server (`PasswordAuthentication yes`), or use a normal SSH client instead.
- **Still asked for a password after the optional setup:** check `/var/packages/wetty/var/ssh-target`: it should end in `seamless`. If not, is the line in `/etc/pam.d/sshd` (`grep pam_dsm_session /etc/pam.d/sshd`)? Select the Task Scheduler task and click Run. After a DSM update that replaced the file, the task puts the line back at the next boot. With the OpenSSH package only, see above.
- **Connection refused:** the SSH service is not enabled (or the OpenSSH package's sshd is not running), or its port changed after WeTTY started: restart WeTTY. `/var/packages/wetty/var/ssh-target` shows which sshd the last start chose.

### Using SynoCommunity's OpenSSH package instead of DSM's SSH

WeTTY signs in to whichever sshd is running, and picks it each time the service starts:

The order is the same with or without the optional password-less sign-in:

1. **DSM's own SSH comes first** when it is listening on this NAS. It keeps DSM's sign-in rules (auto-block, the IP block list, LDAP and domain accounts).
2. **The OpenSSH package's sshd** is used only when DSM's is not listening. WeTTY reads its port from the package's `sshd_config` (`/var/packages/openssh/var/etc/sshd_config` on DSM 7), so any port works. It then also uses the package's own `ssh` client, because that sshd offers only post-quantum key exchange, which DSM's older `ssh` cannot do.

The package's sshd must be running and must allow passwords from this NAS only, which is how WeTTY signs in:

```
Match Address 127.0.0.1,::1
    PasswordAuthentication yes
```

Keep that block after all other settings in the file, check the file with `sshd -t -f <file>`, then reload the package's sshd. Know what you give up: that package is built without PAM (the optional password-less sign-in needs an OpenSSH package built with PAM whose PAM can use DSM's modules; otherwise you type the password), so passwords are checked against `/etc/shadow` without 2FA, auto-block, the IP block list, or LDAP/domain accounts, and by default only members of `administrators` may sign in (`AllowGroups`). WeTTY reads the port when it starts, so restart WeTTY after changing it. The file `/var/packages/wetty/var/ssh-target` shows which sshd the last start chose, for example `22 dsm` or `22022 openssh`.

## Architecture Support

| Architecture | DSM 7.2 | Notes |
|-------------|---------|-------|
| x64 | ✓ | Tested |
| aarch64 | ✓ | Builds; untested on hardware |
| armv7 | ✓ | Builds; untested on hardware |
| armv5, PowerPC, i686 | - | No Node.js v22 package for these |

## Getting Help

- [WeTTY documentation](https://github.com/butlerx/wetty)
- [SynoCommunity issues](https://github.com/SynoCommunity/spksrc/issues)
