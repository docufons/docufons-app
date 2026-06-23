"""Admin blueprint — AI usage analytics and training-data export."""
from flask import Blueprint

bp = Blueprint("admin", __name__)

from . import routes  # noqa: E402,F401
