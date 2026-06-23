"""AI services blueprint — Ask AI, review, table generation, feedback."""
from flask import Blueprint

bp = Blueprint("ai", __name__)

from . import routes  # noqa: E402,F401  (registers routes on bp)
