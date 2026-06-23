"""Thin entrypoint. All wiring lives in web/__init__.py (create_app)."""
from web import create_app
from web.config import Config

app = create_app()

if __name__ == "__main__":
    app.run(host=Config.HOST, port=Config.PORT, debug=Config.DEBUG)
