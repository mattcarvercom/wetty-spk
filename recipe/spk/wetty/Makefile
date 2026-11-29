SPK_NAME = wetty
SPK_VERS = 4.2.1
SPK_REV = 1
SPK_ICON = src/wetty.png

DEPENDS = cross/wetty

REQUIRED_MIN_DSM = 7.2
# Synology's Node.js_v22 package (os_min_ver 7.2-60085) has builds for x64, ARMv8 and 32-bit ARMv7 only
UNSUPPORTED_ARCHS = $(filter-out $(ARMv7_ARCHS),$(32bit_ARCHS))
UNSUPPORTED_ARCHS_REASON := no Node.js_v22 build for these archs

SPK_DEPENDS = "Node.js_v22"

MAINTAINER = mattcarvercom
MAINTAINER_URL = https://github.com/mattcarvercom
DISPLAY_NAME = WeTTY
DESCRIPTION = Web terminal in a DSM desktop window. Open WeTTY from the DSM main menu to get a shell on this NAS over SSH, signed in as your own DSM user. Requires the SSH service to be enabled.
HOMEPAGE = https://github.com/butlerx/wetty
LICENSE = MIT
CHANGELOG = "Initial release of WeTTY 4.2.1 as a DSM desktop application."

STARTABLE = yes
SERVICE_USER = auto
SERVICE_SETUP = src/service-setup.sh

# Windowed DSM application (no service port: nginx proxies /wetty to a unix socket)
DSM_UI_DIR = app
DSM_APP_NAME = SYNO.SDS.WeTTY.Application
DSM_UI_CONFIG = src/app/config
CONF_DIR = src/conf

WIZARDS_DIR = src/wizard/

USE_ALTERNATE_TMPDIR = 1

POST_STRIP_TARGET += wetty_extra_install

include ../../mk/spksrc.spk.mk

# DSM renders these into its own HTTPS nginx server (web-config / app-portal in conf/resource)
.PHONY: wetty_extra_install
wetty_extra_install:
	install -m 755 -d $(STAGING_DIR)/etc
	install -m 644 src/etc/wetty.json $(STAGING_DIR)/etc/wetty.json
	install -m 644 src/etc/wetty.mustache $(STAGING_DIR)/etc/wetty.mustache
	install -m 755 -d $(STAGING_DIR)/app/texts/enu
	install -m 644 src/app/wetty.js $(STAGING_DIR)/app/wetty.js
	install -m 644 src/app/texts/enu/strings $(STAGING_DIR)/app/texts/enu/strings
	install -m 755 -d $(STAGING_DIR)/share
	cp -a $(STAGING_INSTALL_PREFIX)/share/wetty $(STAGING_DIR)/share/
