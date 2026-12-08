/*
 * sshpass for WeTTY (the optional password-less sign-in): "sshpass -p <ignored> ssh <args>".
 *
 * WeTTY runs "sshpass -p <password> ssh ..." when it is given --ssh-pass. This program takes the place of the real sshpass
 * (it is first in WeTTY's PATH). It ignores the password it is given and instead types the proof of the user's DSM session at
 * the password prompt of ssh, so the user is not asked for the password again, and a password never appears in a command line.
 *
 * How: ssh runs on a terminal of its own (an inner pty) so that it asks for the password there. When the prompt
 * "<user>@<host>'s password:" shows up, the proof of the DSM session of <user> is requested from the WeTTY gate over the private
 * socket in $WETTY_PROOF_SOCKET and typed in. The gate answers only for a user with a DSM session that is signed in right now and
 * has a terminal window open. DSM's sshd hands the proof to pam_dsm_session, which asks DSM again. When the gate says no, the
 * marked decoy "DSM1|denied" is typed instead, which the sshd refuses and logs (it shows in Log Center). Everything else passes
 * through unchanged both ways, window size changes included, so when no proof is typed (no socket, another kind of prompt) the
 * user simply sees ssh's password prompt and types the password as usual.
 */
#define _GNU_SOURCE
#include <ctype.h>
#include <errno.h>
#include <fcntl.h>
#include <poll.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/ioctl.h>
#include <sys/socket.h>
#include <sys/time.h>
#include <sys/un.h>
#include <sys/wait.h>
#include <termios.h>
#include <time.h>
#include <unistd.h>

#define PROMPT_MAX 4096
#define PHASE0_SECONDS 30

static volatile sig_atomic_t got_winch, got_chld, got_term;
static int selfpipe[2];
static struct termios saved;
static int have_saved;

static void on_signal(int s)
{
    int e = errno;
    if (s == SIGWINCH)
        got_winch = 1;
    else if (s == SIGCHLD)
        got_chld = 1;
    else
        got_term = s;
    if (write(selfpipe[1], "x", 1) < 0) {
        /* pipe full: the loop is already awake */
    }
    errno = e;
}

static void restore_tty(void)
{
    if (have_saved)
        tcsetattr(STDIN_FILENO, TCSANOW, &saved);
}

static int write_all(int fd, const char *p, size_t n)
{
    while (n) {
        ssize_t w = write(fd, p, n);
        if (w < 0) {
            if (errno == EINTR)
                continue;
            return -1;
        }
        p += w;
        n -= (size_t)w;
    }
    return 0;
}

/* Ask the gate. Returns 1 and the proof in out, 0 when the gate answered "no", -1 when it could not be asked. */
static int ask_gate(const char *user, char *out, size_t outsz)
{
    const char *path = getenv("WETTY_PROOF_SOCKET");
    struct sockaddr_un sa;
    if (!path || path[0] != '/' || strlen(path) >= sizeof sa.sun_path)
        return -1;
    memset(&sa, 0, sizeof sa);
    sa.sun_family = AF_UNIX;
    strcpy(sa.sun_path, path);
    int fd = socket(AF_UNIX, SOCK_STREAM, 0);
    if (fd < 0)
        return -1;
    struct timeval tv = {3, 0};
    setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &tv, sizeof tv);
    setsockopt(fd, SOL_SOCKET, SO_SNDTIMEO, &tv, sizeof tv);
    if (connect(fd, (struct sockaddr *)&sa, sizeof sa) < 0) {
        close(fd);
        return -1;
    }
    char req[96];
    int rl = snprintf(req, sizeof req, "%s\n", user);
    if (write_all(fd, req, (size_t)rl) < 0) {
        close(fd);
        return -1;
    }
    size_t got = 0;
    for (;;) {
        ssize_t r = read(fd, out + got, outsz - 1 - got);
        if (r <= 0)
            break;
        got += (size_t)r;
        if (got >= outsz - 1 || memchr(out, '\n', got))
            break;
    }
    close(fd);
    out[got] = 0;
    char *nl = strchr(out, '\n');
    if (!nl)
        return -1;
    *nl = 0;
    if (out[0] == 0)
        return 0;
    return strncmp(out, "DSM1|", 5) == 0 ? 1 : -1;
}

/* In the output so far, find "<user>@<host>'s password:" and return where the token starts and the user. 0 = not (yet) there. */
static int find_prompt(const char *buf, size_t *tok_start, char *user, size_t usersz)
{
    const char *p = strstr(buf, "'s password:");
    if (!p)
        return 0;
    const char *e = p; /* end of the token <user>@<host> */
    const char *s = e;
    while (s > buf && !isspace((unsigned char)s[-1]))
        s--;
    const char *at = NULL;
    for (const char *q = s; q < e; q++)
        if (*q == '@')
            at = q;
    if (!at || at == s)
        return -1;
    size_t ulen = (size_t)(at - s);
    if (ulen >= usersz || ulen > 64 || s[0] == '-')
        return -1;
    for (size_t i = 0; i < ulen; i++) {
        unsigned char c = (unsigned char)s[i];
        if (!(isalnum(c) || c == '.' || c == '_' || c == '-' || c == '@'))
            return -1;
    }
    memcpy(user, s, ulen);
    user[ulen] = 0;
    *tok_start = (size_t)(s - buf);
    return 1;
}

int main(int argc, char **argv)
{
    if (argc < 4 || strcmp(argv[1], "-p") != 0) {
        fprintf(stderr, "usage: sshpass -p <ignored> command [args]   (types the DSM session proof instead)\n");
        return 99;
    }
    char **cmd = argv + 3; /* the password in argv[2] is deliberately not used */

    int m = posix_openpt(O_RDWR | O_NOCTTY);
    if (m < 0 || grantpt(m) < 0 || unlockpt(m) < 0) {
        perror("sshpass: pty");
        return 98;
    }
    char *sname = ptsname(m);
    struct winsize ws;
    if (ioctl(STDIN_FILENO, TIOCGWINSZ, &ws) == 0)
        ioctl(m, TIOCSWINSZ, &ws);

    if (pipe(selfpipe) < 0 || fcntl(selfpipe[0], F_SETFL, O_NONBLOCK) < 0 || fcntl(selfpipe[1], F_SETFL, O_NONBLOCK) < 0) {
        perror("sshpass: pipe");
        return 98;
    }
    struct sigaction sa;
    memset(&sa, 0, sizeof sa);
    sa.sa_handler = on_signal;
    sigemptyset(&sa.sa_mask);
    sa.sa_flags = SA_RESTART;
    sigaction(SIGWINCH, &sa, NULL);
    sigaction(SIGCHLD, &sa, NULL);
    sigaction(SIGTERM, &sa, NULL);
    sigaction(SIGHUP, &sa, NULL);

    pid_t pid = fork();
    if (pid < 0) {
        perror("sshpass: fork");
        return 98;
    }
    if (pid == 0) {
        setsid();
        int s = open(sname, O_RDWR);
        if (s < 0)
            _exit(126);
        ioctl(s, TIOCSCTTY, 0);
        dup2(s, 0);
        dup2(s, 1);
        dup2(s, 2);
        if (s > 2)
            close(s);
        close(m);
        signal(SIGWINCH, SIG_DFL);
        signal(SIGCHLD, SIG_DFL);
        signal(SIGTERM, SIG_DFL);
        signal(SIGHUP, SIG_DFL);
        execvp(cmd[0], cmd);
        perror(cmd[0]);
        _exit(127);
    }

    if (isatty(STDIN_FILENO) && tcgetattr(STDIN_FILENO, &saved) == 0) {
        struct termios raw = saved;
        have_saved = 1;
        cfmakeraw(&raw);
        tcsetattr(STDIN_FILENO, TCSANOW, &raw);
        atexit(restore_tty);
    }

    static char ab[PROMPT_MAX + 1]; /* what ssh printed before the password prompt */
    size_t ablen = 0;
    int phase0 = 1, stdin_open = 1, status = 0, child_done = 0;
    time_t start = time(NULL);
    char buf[8192];

    for (;;) {
        struct pollfd fds[3] = {{STDIN_FILENO, stdin_open ? POLLIN : 0, 0}, {m, POLLIN, 0}, {selfpipe[0], POLLIN, 0}};
        int pr = poll(fds, 3, phase0 ? 1000 : 5000);
        if (pr < 0 && errno != EINTR)
            break;

        if (fds[2].revents & POLLIN) {
            char tmp[64];
            while (read(selfpipe[0], tmp, sizeof tmp) > 0) {
            }
        }
        if (got_winch) {
            got_winch = 0;
            if (ioctl(STDIN_FILENO, TIOCGWINSZ, &ws) == 0)
                ioctl(m, TIOCSWINSZ, &ws); /* the kernel then signals ssh itself */
        }
        if (got_term) {
            kill(pid, got_term);
            got_term = 0;
        }
        if (got_chld) {
            got_chld = 0;
            if (waitpid(pid, &status, WNOHANG) == pid)
                child_done = 1;
        }

        if (fds[0].revents & (POLLIN | POLLHUP)) {
            ssize_t n = read(STDIN_FILENO, buf, sizeof buf);
            if (n > 0)
                write_all(m, buf, (size_t)n);
            else if (n == 0 || (n < 0 && errno != EINTR && errno != EAGAIN))
                stdin_open = 0;
        }
        if (fds[1].revents & (POLLIN | POLLHUP | POLLERR)) {
            ssize_t n = read(m, buf, sizeof buf);
            if (n > 0) {
                if (!phase0) {
                    write_all(STDOUT_FILENO, buf, (size_t)n);
                } else {
                    size_t room = PROMPT_MAX - ablen;
                    size_t take = (size_t)n < room ? (size_t)n : room;
                    memcpy(ab + ablen, buf, take);
                    ablen += take;
                    ab[ablen] = 0;
                    char user[80];
                    size_t tok = 0;
                    int fp = find_prompt(ab, &tok, user, sizeof user);
                    if (fp == 1) {
                        char proof[8192];
                        int g = ask_gate(user, proof, sizeof proof);
                        if (g == 1 || g == 0) {
                            write_all(STDOUT_FILENO, ab, tok); /* anything before the prompt, not the prompt */
                            const char *typed = g == 1 ? proof : "DSM1|denied";
                            write_all(m, typed, strlen(typed));
                            write_all(m, "\n", 1);
                            memset(proof, 0, sizeof proof);
                        } else {
                            write_all(STDOUT_FILENO, ab, ablen); /* gate not there: the user sees the prompt and types */
                        }
                        phase0 = 0;
                    } else if (fp == -1 || ablen >= PROMPT_MAX ||
                               (ablen >= 2 && ab[ablen - 1] == ' ' && (ab[ablen - 2] == ':' || ab[ablen - 2] == '?'))) {
                        write_all(STDOUT_FILENO, ab, ablen); /* some other prompt: not ours to answer */
                        phase0 = 0;
                    }
                    if ((size_t)n > take)
                        write_all(STDOUT_FILENO, buf + take, (size_t)n - take);
                }
            } else if (n == 0 || (n < 0 && errno != EINTR && errno != EAGAIN)) {
                break; /* ssh and everything on its terminal is gone */
            }
        }
        if (phase0 && time(NULL) - start >= PHASE0_SECONDS) {
            write_all(STDOUT_FILENO, ab, ablen);
            phase0 = 0;
        }
        if (child_done && !(fds[1].revents & POLLIN))
            break;
    }
    if (phase0 && ablen)
        write_all(STDOUT_FILENO, ab, ablen);
    if (!child_done)
        waitpid(pid, &status, 0);
    restore_tty();
    if (WIFEXITED(status))
        return WEXITSTATUS(status);
    if (WIFSIGNALED(status))
        return 128 + WTERMSIG(status);
    return 1;
}
