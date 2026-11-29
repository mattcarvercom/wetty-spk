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
                autoEl: {tag: "iframe", src: "/wetty/ssh/" + encodeURIComponent(user), frameborder: "0",
                         style: "width:100%;height:100%;border:0;background:#000"}
            }]
        }, cfg)]);

        this.on("beforedestroy", this.stopTitleSync, this);
    },

    onOpen: function () {
        this.callParent(arguments);
        this.startTitleSync();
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
