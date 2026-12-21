"""Stateless Vercel entry point for the same reader used by the local app."""
from http.server import BaseHTTPRequestHandler
import json
from urllib.parse import urlsplit
from scripts.guitar.reader import looks_like_tab, read


class handler(BaseHTTPRequestHandler):
    def reply(self, status, result):
        payload = json.dumps(result, separators=(",", ":")).encode()
        if len(payload) > 4_400_000:
            return self.reply(413, {"error": "Split the score into smaller sections."})
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(payload)

    def do_POST(self):
        if (self.headers.get("Origin") != "https://" + self.headers.get("Host", "")
                or self.headers.get("Sec-Fetch-Site", "same-origin") != "same-origin"):
            return self.reply(403, {"error": "Upload from Guitar Studio."})
        size = self.headers.get("Content-Length", "")
        if not size.isdecimal() or len(size) > 8 or not 0 < int(size) <= 4_400_000:
            return self.reply(413, {"error": "Choose a score under 4.4 MB."})
        data = self.rfile.read(int(size))
        try:
            result = ({"tab": looks_like_tab(data)}
                      if urlsplit(self.path).query == "probe" else read(data))
        except Exception:
            return self.reply(422, {"error": "No readable six-string tab. Try a clearer PDF or screenshot."})
        self.reply(200, result)
