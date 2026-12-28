#!/usr/bin/env python3
"""Servidor estático con proxy para la API de baños (evita CORS desde el navegador)."""
import http.server
import socketserver
import urllib.request
import urllib.parse
import json
import os

PORT = 8001
DIST_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "dist")
API_URL = "https://api.djlabs.cl/banos/api.php"


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=DIST_DIR, **kwargs)

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path

        # Proxy para la API de baños
        if path == "/api/banos" or path.startswith("/api/banos?"):
            query = parsed.query  # ej: lat=-33.4372&lon=-70.6506
            url = API_URL + "?" + query if query else API_URL
            try:
                req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
                with urllib.request.urlopen(req, timeout=20) as resp:
                    data = resp.read()
                    self.send_response(200)
                    self.send_header("Content-Type", "application/json")
                    self.send_header("Access-Control-Allow-Origin", "*")
                    self.send_header("Access-Control-Allow-Methods", "GET")
                    self.send_header("Access-Control-Allow-Headers", "Content-Type")
                    self.end_headers()
                    self.wfile.write(data)
            except Exception as e:
                self.send_response(502)
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(json.dumps({"error": str(e)}).encode())
            return

        # Archivos estáticos normales
        super().do_GET()

    def end_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        super().end_headers()


class ReuseTCPServer(socketserver.TCPServer):
    allow_reuse_address = True


with ReuseTCPServer(("", PORT), Handler) as httpd:
    print(f"Servidor proxy en http://0.0.0.0:{PORT} (sirviendo {DIST_DIR})")
    httpd.serve_forever()
