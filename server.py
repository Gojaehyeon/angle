#!/usr/bin/env python3
"""
Lid-angle experiment server.

- Spawns the native Swift reader (reader/lidangle), building it on first run.
- Streams the live angle to the browser over Server-Sent Events (/stream).
- Serves the web playground (web/) as static files.
- Falls back to a SIMULATOR (a slow angle sweep) when no sensor / no swiftc,
  so the whole harness is usable on any machine.

Pure standard library — no pip install required.

    python3 server.py            # http://localhost:8787
    python3 server.py --port 9000
    python3 server.py --sim      # force simulator (no hardware needed)
"""
import argparse
import json
import math
import os
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.abspath(__file__))
WEB = os.path.join(ROOT, "web")
SWIFT_SRC = os.path.join(ROOT, "reader", "lidangle.swift")
SWIFT_BIN = os.path.join(ROOT, "reader", "lidangle")

# Shared state updated by the reader thread, read by SSE handlers.
STATE = {"angle": 90.0, "ts": 0.0, "source": "starting"}
_start = time.time()


def now():
    return time.time() - _start


def build_reader():
    """Compile the Swift reader if needed. Returns True if a runnable binary exists."""
    if not os.path.exists(SWIFT_SRC):
        return False
    if os.path.exists(SWIFT_BIN) and os.path.getmtime(SWIFT_BIN) >= os.path.getmtime(SWIFT_SRC):
        return True
    if not _has("swiftc"):
        return False
    print("[server] building native reader with swiftc ...")
    r = subprocess.run(["swiftc", "-O", SWIFT_SRC, "-o", SWIFT_BIN],
                       capture_output=True, text=True)
    if r.returncode != 0:
        print("[server] swiftc failed:\n" + r.stderr, file=sys.stderr)
        return False
    return True


def _has(cmd):
    return subprocess.run(["which", cmd], capture_output=True).returncode == 0


def sensor_loop():
    """Run the native reader and feed STATE. On failure, switch to simulator."""
    if build_reader():
        try:
            proc = subprocess.Popen([SWIFT_BIN], stdout=subprocess.PIPE, text=True)
            STATE["source"] = "sensor"
            print("[server] reading live lid angle sensor")
            for line in proc.stdout:
                line = line.strip()
                if not line:
                    continue
                try:
                    STATE["angle"] = float(line)
                    STATE["ts"] = now()
                except ValueError:
                    pass
            code = proc.wait()
            print(f"[server] reader exited (code {code}); falling back to simulator")
        except Exception as e:  # noqa: BLE001
            print(f"[server] reader error: {e}; falling back to simulator")
    else:
        print("[server] no usable sensor/swiftc; using simulator")
    simulator_loop()


def simulator_loop():
    """Smooth synthetic angle sweep (10..170 deg) so the UI is testable anywhere."""
    STATE["source"] = "simulator"
    while True:
        t = now()
        STATE["angle"] = 90 + 80 * math.sin(t * 0.6)
        STATE["ts"] = t
        time.sleep(1 / 60)


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):  # quiet
        pass

    def do_GET(self):
        if self.path.split("?")[0] == "/stream":
            return self.stream()
        return self.static()

    def stream(self):
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Connection", "keep-alive")
        self.end_headers()
        try:
            while True:
                payload = json.dumps({"angle": round(STATE["angle"], 2),
                                      "source": STATE["source"]})
                self.wfile.write(f"data: {payload}\n\n".encode())
                self.wfile.flush()
                time.sleep(1 / 60)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def static(self):
        path = self.path.split("?")[0]
        if path == "/":
            path = "/index.html"
        fp = os.path.normpath(os.path.join(WEB, path.lstrip("/")))
        if not fp.startswith(WEB) or not os.path.isfile(fp):
            self.send_error(404)
            return
        ctype = {".html": "text/html", ".js": "application/javascript",
                 ".css": "text/css"}.get(os.path.splitext(fp)[1], "text/plain")
        with open(fp, "rb") as f:
            data = f.read()
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8787)
    ap.add_argument("--sim", action="store_true", help="force simulator")
    args = ap.parse_args()

    target = simulator_loop if args.sim else sensor_loop
    threading.Thread(target=target, daemon=True).start()

    httpd = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    url = f"http://localhost:{args.port}"
    print(f"[server] playground → {url}   (Ctrl-C to stop)")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\n[server] bye")


if __name__ == "__main__":
    main()
