// Shown by the DSM window when the page of the package cannot be reached. 404 comes from DSM's own web server (the
// package's route is missing or blocked); anything else means the service itself is not answering.
(function () {
    var q = new URLSearchParams(location.search), code = Number(q.get("code")) || 0;
    var user = "";
    try { user = decodeURIComponent((location.hash.match(/[#&]u=([^&]*)/) || [])[1] || ""); } catch (e) { /* malformed escape: no user name */ }
    var target = "/wetty/ssh/" + encodeURIComponent(user);
    document.body.setAttribute("data-kind", code === 404 ? "route" : "down");
    document.getElementById("code").textContent = code ? "DSM answered HTTP " + code + "." : "DSM did not answer.";
    // inside the DSM window the page can open DSM's own settings page for the user (same origin as the desktop)
    var launch = null;
    try { if (window.parent !== window && window.parent.SYNO && window.parent.SYNO.SDS.AppLaunch) { launch = window.parent.SYNO.SDS.AppLaunch; } } catch (e) { /* not inside DSM */ }
    if (launch) {
        var open = document.getElementById("openCp");
        open.hidden = false;
        open.onclick = function () { launch("SYNO.SDS.AdminCenter.Application", {fn: "SYNO.SDS.AdminCenter.Login.Main", tab: "applications"}); };
    }
    document.getElementById("retry").onclick = function () {
        var again = document.getElementById("again");
        again.textContent = "";
        fetch(target, {credentials: "same-origin", cache: "no-store"}).then(function (r) {
            if (r.status === 404 || r.status >= 500) { throw new Error("not yet"); }
            location.replace(target);
        }).catch(function () { again.textContent = "Still not reachable."; });
    };
})();
