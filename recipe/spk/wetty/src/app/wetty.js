Ext.define("SYNO.SDS.WeTTY.Application", {
    extend: "SYNO.SDS.AppInstance",
    appWindowName: "SYNO.SDS.WeTTY.MainWindow"
});

Ext.define("SYNO.SDS.WeTTY.MainWindow", {
    extend: "SYNO.SDS.AppWindow",

    constructor: function (cfg) {
        this.appInstance = cfg.appInstance;   // DSM reads icon/app info from it during construction

        // Sign in as whoever is logged in to DSM; nothing is hardcoded and every user types their own password.
        // The name goes in the URL (Chrome sends it as Referer) and in a cookie that nginx forwards as
        // Remote-User (Firefox sends no Referer on WebSocket handshakes).
        var user = _S("user") || "";
        try {
            document.cookie = "wetty_user=" + encodeURIComponent(user) + "; path=/wetty; SameSite=Strict" +
                (location.protocol === "https:" ? "; Secure" : "");
        } catch (e) { /* cookies blocked: the URL still carries the name */ }

        this.callParent([Ext.apply({
            width: 960, height: 600, minWidth: 480, minHeight: 300,
            layout: "fit",
            items: [{
                xtype: "box",
                autoEl: {tag: "iframe", frameborder: "0", style: "width:100%;height:100%;border:0;background:#000"}
            }]
        }, cfg)]);

        this.user = user;
        this.on("beforedestroy", this.stopTitleSync, this);
    },

    onOpen: function () {
        this.callParent(arguments);
        this.openPage();
        this.startTitleSync();
    },

    // DSM's nginx answers 404 (route missing, for example blocked by an Access Control Profile) or 502 (service down) before
    // any of WeTTY runs, and its error page says nothing useful. So ask first whether the page is reachable and show our own
    // help page if not.
    openPage: function () {
        var frame = this.getEl().child("iframe"), user = encodeURIComponent(this.user), url = "/wetty/ssh/" + user;
        if (!frame) { return; }
        function help(code) { frame.dom.src = "/webman/3rdparty/wetty/unavailable.html?code=" + code + "#u=" + user; }
        fetch(url, {credentials: "same-origin", cache: "no-store"}).then(function (r) {
            if (r.status === 404 || r.status >= 500) { help(r.status); } else { frame.dom.src = url; }
        }).catch(function () { help(0); });
    },

    // Follow the terminal's own title (set by the shell via OSC 0/2); the iframe is same-origin so it is readable.
    startTitleSync: function () {
        if (this.titleTimer) { return; }
        var win = this, last = "";
        this.titleTimer = window.setInterval(function () {
            try {
                var frame = win.getEl().child("iframe");
                var t = (frame && frame.dom.contentDocument && frame.dom.contentDocument.title) || "";
                if (t && t !== last) {
                    last = t;
                    win.setTitle(t === "WeTTY" ? t : "WeTTY – " + t);
                }
            } catch (e) { /* frame not ready */ }
        }, 1000);
    },
    stopTitleSync: function () {
        if (this.titleTimer) { window.clearInterval(this.titleTimer); this.titleTimer = null; }
    }
});
