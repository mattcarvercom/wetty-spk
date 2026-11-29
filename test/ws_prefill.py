#!/usr/bin/env python3
"""Smoke test: open WeTTY's socket.io WebSocket through DSM with NO Referer (as Firefox does) and a wetty_user cookie,
and print which user SSH asks for. Usage: ws_prefill.py https://<dsm-host>:5001 <username> [--no-cookie]
Exit 0 when SSH asks for <username>'s password, 1 when WeTTY asks for a username first, 2 on anything else."""
import asyncio, json, re, ssl, sys, time
import websockets

async def main(base, user, cookie=True):
    ctx = ssl.create_default_context(); ctx.check_hostname = False; ctx.verify_mode = ssl.CERT_NONE
    url = base.replace("https://", "wss://") + "/wetty/socket.io/?EIO=4&transport=websocket"
    headers = {"Origin": base}
    if cookie:
        headers["Cookie"] = f"wetty_user={user}"
    seen, deadline = "", time.time() + 12
    async with websockets.connect(url, ssl=ctx, additional_headers=headers, open_timeout=10) as ws:
        await ws.send("40")
        try:
            while time.time() < deadline:
                msg = await asyncio.wait_for(ws.recv(), 6)
                if msg == "2":                       # engine.io ping
                    await ws.send("3"); continue
                if msg.startswith("40"):             # namespace connected: start the session
                    await ws.send('42["resize",{"cols":100,"rows":30}]')
                if msg.startswith("42"):             # socket.io event: ["data", "<terminal output>"]
                    try:
                        ev = json.loads(msg[2:])
                        if ev[0] == "data": seen += ev[1]
                    except (ValueError, IndexError):
                        pass
                m = re.search(r"([A-Za-z0-9._-]+)@127\.0\.0\.1's password", seen)
                if m:
                    print("SSH asked for user:", m.group(1)); return 0 if m.group(1) == user else 2
                if re.search(r"Enter your username|login( as)?\s*:", seen, re.I) and "password" not in seen:
                    print("WeTTY asked for a username first"); return 1
        except (asyncio.TimeoutError, websockets.ConnectionClosed):
            pass
    print("no recognizable prompt; terminal output:", re.sub(r"\s+", " ", seen)[:300]); return 2

if __name__ == "__main__":
    sys.exit(asyncio.run(main(sys.argv[1], sys.argv[2], "--no-cookie" not in sys.argv)))
