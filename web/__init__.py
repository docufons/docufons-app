"""Application factory.

All the wiring lives here so the root app.py stays a thin entrypoint. create_app
configures the app, initializes both databases, and registers the blueprints
(workspace, ai, admin, auth).
"""
import os

from flask import Flask, abort, jsonify, send_from_directory

from web.shared import db
from web.config import Config, APP_NAME
from web.version import __version__
from web.blueprints.ai.archive import Archive
from web.plugin_loader import load_plugins

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def create_app(config=Config):
    app = Flask(__name__,
                template_folder=os.path.join(ROOT, "templates"),
                static_folder=os.path.join(ROOT, "static"),
                static_url_path="/static")
    app.config.from_object(config)

    plugin_manifests = load_plugins(ROOT)
    from web.blueprints.ai.skill_loader import load_all as load_all_skills
    load_all_skills(ROOT, plugin_manifests)
    app.config["DOCUFONS_PLUGINS"] = plugin_manifests

    @app.after_request
    def secure_headers(response):
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "SAMEORIGIN")
        response.headers.setdefault("Referrer-Policy", "no-referrer")
        response.headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
        response.headers.setdefault(
            "Content-Security-Policy",
            "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'self'; "
            "script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net https://unpkg.com; "
            "style-src 'self' 'unsafe-inline' https://unpkg.com https://fonts.googleapis.com; "
            "font-src 'self' https://fonts.gstatic.com https://unpkg.com; "
            "img-src 'self' data: blob:; connect-src 'self'; frame-src 'self'; form-action 'self'")
        return response

    # make the product name available to every template (branding)
    @app.context_processor
    def inject_brand():
        return {"app_name": APP_NAME,
                "model_plugin_scripts": [p["script_url"] for p in plugin_manifests]}

    @app.get("/plugins/<plugin_id>/frontend/<path:filename>")
    def plugin_asset(plugin_id, filename):
        manifest = next((p for p in plugin_manifests if p["id"] == plugin_id), None)
        if not manifest:
            abort(404)
        return send_from_directory(os.path.join(manifest["asset_root"], "frontend"), filename)

    # databases: main workspace DB + standalone AI archive DB
    db.init_db()
    archive = Archive(config.ARCHIVE_DB_PATH)
    archive.init()
    app.config["ARCHIVE"] = archive

    # blueprints
    from web.blueprints.workspace import bp as workspace_bp
    from web.blueprints.ai import bp as ai_bp
    from web.blueprints.admin import bp as admin_bp
    from web.blueprints.auth import bp as auth_bp
    app.register_blueprint(workspace_bp)
    app.register_blueprint(ai_bp, url_prefix="/api/ai")
    app.register_blueprint(admin_bp, url_prefix="/api/admin")
    app.register_blueprint(auth_bp, url_prefix="/api/auth")

    @app.get("/healthz")
    def healthz():
        return jsonify({"ok": True, "version": __version__, "ai_enabled": config.AI_ENABLED})

    return app
