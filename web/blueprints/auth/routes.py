"""Auth blueprint — placeholder for future authentication/authorization.

Single-user today; this is where login, sessions, and role checks will live so
the admin and AI blueprints can be gated without touching the workspace.
"""
from flask import Blueprint, jsonify

from . import bp


@bp.route("/status", methods=["GET"])
def status():
    return jsonify({"authenticated": True, "user": "local", "mode": "single-user"})
