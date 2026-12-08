/* Drives pam_dsm_session.so through libpam: pamtest <confdir> <service> <user> <password> [rhost]. Exit 0 = authenticated.
 * rhost is what sshd would set as the client address (default 127.0.0.1); "none" sets nothing. */
#include <security/pam_appl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static const char *pw;
static int conv(int n, const struct pam_message **m, struct pam_response **r, void *d)
{
    (void)d;
    *r = calloc((size_t)n, sizeof **r);
    for (int i = 0; i < n; i++)
        if (m[i]->msg_style == PAM_PROMPT_ECHO_OFF || m[i]->msg_style == PAM_PROMPT_ECHO_ON)
            (*r)[i].resp = strdup(pw);
    return PAM_SUCCESS;
}

int main(int argc, char **argv)
{
    if (argc != 5 && argc != 6) return 2;
    pw = argv[4];
    struct pam_conv c = {conv, NULL};
    pam_handle_t *h;
    if (pam_start_confdir(argv[2], argv[3], &c, argv[1], &h) != PAM_SUCCESS) return 3;
    const char *rh = argc == 6 ? argv[5] : "127.0.0.1";
    if (strcmp(rh, "none") != 0) pam_set_item(h, PAM_RHOST, rh);
    int rc = pam_authenticate(h, 0);
    if (rc == PAM_SUCCESS) rc = pam_acct_mgmt(h, 0);
    if (rc == PAM_SUCCESS) rc = pam_open_session(h, 0);
    printf("%s\n", pam_strerror(h, rc));
    pam_end(h, rc);
    return rc == PAM_SUCCESS ? 0 : 1;
}
