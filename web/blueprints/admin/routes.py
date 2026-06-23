"""Admin blueprint — usage analytics and training-data export.

Minimal now (no auth yet); the auth blueprint will gate these later.
"""
import json

from flask import Blueprint, jsonify, current_app, Response, abort

from . import bp


def _archive():
    return current_app.config["ARCHIVE"]


@bp.before_request
def require_admin_api_enabled():
    if not current_app.config.get("ADMIN_API_ENABLED", False):
        abort(404)


@bp.route("/ai/usage", methods=["GET"])
def ai_usage():
    return jsonify({"daily": _archive().usage_summary(30)})


@bp.route("/ai/export.jsonl", methods=["GET"])
def ai_export():
    archive = _archive()

    def gen():
        for row in archive.export_jsonl():
            yield json.dumps(row, ensure_ascii=False) + "\n"
    return Response(gen(), mimetype="application/x-ndjson",
                    headers={"Content-Disposition": "attachment; filename=ai_training_data.jsonl"})
