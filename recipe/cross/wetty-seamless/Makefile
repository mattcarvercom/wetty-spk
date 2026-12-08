PKG_NAME = wetty-seamless
PKG_VERS = 1.0
PKG_EXT = tar.gz
PKG_DIST_NAME = $(PKG_NAME)-$(PKG_VERS).$(PKG_EXT)
# The sources are the seamless/ folder of github.com/mattcarvercom/wetty-spk. recipe/seed-seamless.sh packs it into
# distrib/ (and writes the digests file) before the build, in CI and locally, so nothing is downloaded from this URL.
PKG_DIST_SITE = https://github.com/mattcarvercom/wetty-spk
PKG_DIR = $(PKG_NAME)-$(PKG_VERS)

BUILD_DEPENDS = cross/linux-pam
DEPENDS =

HOMEPAGE = https://github.com/mattcarvercom/wetty-spk
COMMENT  = PAM module that accepts a live DSM web session as the SSH login, and the sshpass stand-in that sends it (WeTTY)
LICENSE  = MIT

CONFIGURE_TARGET = nop
COMPILE_ARGS = PREFIX=$(INSTALL_PREFIX)
INSTALL_ARGS = install PREFIX=$(INSTALL_PREFIX) DESTDIR=$(INSTALL_DIR)

include ../../mk/spksrc.cross-cc.mk
