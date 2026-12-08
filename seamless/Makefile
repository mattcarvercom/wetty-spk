# Builds pam_dsm_session.so; CC, CFLAGS and LDFLAGS come from the build environment (spksrc's cross toolchain).
PREFIX ?= /usr/local
DESTDIR ?=

all: pam_dsm_session.so sshpass

pam_dsm_session.so: pam_dsm_session.c
	$(CC) $(CFLAGS) -O2 -Wall -Wextra -fPIC -shared -o $@ $< $(LDFLAGS) -lpam

sshpass: wetty_sshpass.c
	$(CC) $(CFLAGS) -O2 -Wall -Wextra -o $@ $< $(LDFLAGS)

install: pam_dsm_session.so sshpass
	install -d -m 755 $(DESTDIR)$(PREFIX)/lib/security
	install -m 755 pam_dsm_session.so $(DESTDIR)$(PREFIX)/lib/security/
	install -d -m 755 $(DESTDIR)$(PREFIX)/bin
	install -m 755 sshpass $(DESTDIR)$(PREFIX)/bin/

clean:
	rm -f pam_dsm_session.so sshpass

.PHONY: all install clean
