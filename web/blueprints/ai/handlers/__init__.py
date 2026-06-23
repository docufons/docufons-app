"""Content-handler registry — the pluggable seam for AI-producible content types.

A *handler* owns one output representation (text, table today; model specs
later). It validates and normalises the raw model output into an Outcome, which
is the only thing the harness needs back. The harness is generic: it selects a
handler by the skill's ``kind``, runs ``validate``, and never branches on the
content type itself. Adding a type = registering a handler; the harness, the
endpoint, and the archive do not change.
"""
import uuid


def new_id(prefix):
    return prefix + uuid.uuid4().hex[:10]


class Outcome:
    """Uniform result of validating one model output.

    ok       -- did the output pass the integrity gate?
    kind     -- output kind ("text", "table", "mermaid", ...), echoed to the client
    answer   -- text to show / insert, or a short summary for structured kinds
    table    -- structured table block (None unless kind == "table")
    model    -- proposed model payload {model_type, spec} (None unless a model kind)
    error    -- short machine-ish reason when ok is False (for telemetry)
    """

    def __init__(self, ok, kind, *, answer="", table=None, model=None, error=""):
        self.ok = ok
        self.kind = kind
        self.answer = answer
        self.table = table
        self.model = model
        self.error = error


class Handler:
    kind = None          # the output kind this handler produces

    def validate(self, raw, *, skill, focus_block):  # -> Outcome
        raise NotImplementedError


_REGISTRY = {}


def register(handler):
    _REGISTRY[handler.kind] = handler
    return handler


def get(kind):
    """Return the handler for an output kind, defaulting to text."""
    return _REGISTRY.get(kind or "text") or _REGISTRY["text"]


# Register the built-in handlers. Import order matters: the names above must be
# defined before the submodules import them.
from . import text as _text      # noqa: E402,F401
from . import table as _table    # noqa: E402,F401
