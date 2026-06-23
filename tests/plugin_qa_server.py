"""Tiny local-only static server that mirrors DocuFons plugin-id asset routes for browser QA."""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer


class Handler(SimpleHTTPRequestHandler):
    def translate_path(self, path):
        path = path.replace("/plugins/class/frontend/", "/plugins/mermaid_class/frontend/")
        path = path.replace("/plugins/arch-canvas/frontend/", "/plugins/architecture_canvas/frontend/")
        return super().translate_path(path)


if __name__ == "__main__":
    ThreadingHTTPServer(("127.0.0.1", 8765), Handler).serve_forever()
