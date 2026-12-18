#!/usr/bin/env python3
# Copyright (c) 2026 TikTok Pte. Ltd.
# Licensed under the Apache License Version 2.0 that can be found in the
# LICENSE file in the root directory of this source tree.
"""Tiny deterministic local HTTP fixture server for Sparkling Media JSB E2E tests."""

import base64
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from socketserver import TCPServer
import sys

# Valid 1x1 red PNG
SAMPLE_PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg=="
)


class FastHTTPServer(ThreadingHTTPServer):
    allow_reuse_address = True

    def server_bind(self):
        # Skip socket.getfqdn() reverse-DNS lookup in HTTPServer.server_bind(),
        # which can stall startup on CI runners or machines with slow DNS.
        TCPServer.server_bind(self)
        host, port = self.server_address[:2]
        self.server_name = str(host)
        self.server_port = int(port)


class FixtureHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path.split("?", 1)[0] in ("/sample.png", "/"):
            self.send_response(200)
            self.send_header("Content-Type", "image/png")
            self.send_header("Content-Length", str(len(SAMPLE_PNG)))
            self.end_headers()
            self.wfile.write(SAMPLE_PNG)
            return
        self.send_response(404)
        self.end_headers()

    def do_POST(self):
        # Upload endpoint for media.uploadFile / media.uploadImage. Accepts any
        # path; drains the body (Content-Length or chunked) and reports its size.
        if "chunked" in (self.headers.get("Transfer-Encoding") or "").lower():
            length = 0
            while True:
                size_line = self.rfile.readline().split(b";", 1)[0].strip()
                chunk_size = int(size_line or b"0", 16)
                if chunk_size == 0:
                    self.rfile.readline()
                    break
                self.rfile.read(chunk_size)
                self.rfile.readline()
                length += chunk_size
        else:
            length = int(self.headers.get("Content-Length", "0") or "0")
            if length > 0:
                self.rfile.read(length)
        body = b'{"ok":true,"bytes":' + str(length).encode("ascii") + b"}"
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, fmt, *args):
        sys.stderr.write(f"[e2e-fixture-server] {fmt % args}\n")
        sys.stderr.flush()


def main():
    host = sys.argv[1] if len(sys.argv) > 1 else "127.0.0.1"
    port = int(sys.argv[2]) if len(sys.argv) > 2 else 18923
    server = FastHTTPServer((host, port), FixtureHandler)
    sys.stderr.write(f"[e2e-fixture-server] Listening on http://{host}:{port}\n")
    sys.stderr.flush()
    server.serve_forever()


if __name__ == "__main__":
    main()
