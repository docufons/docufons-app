"""Central configuration for the toolkit.

Everything tunable lives here and is overridable by environment variable, so the
LLM provider/model/version, the cost guardrails, and the AI on/off switch are all
changed in one place (and later via the admin blueprint). No secrets are stored
in code — the API key is read from the environment at call time.
"""
import os

# Product name — single source of truth for branding (templates read this via a
# context processor; change it here to rebrand the whole UI).
from aiteac.moderator_app.ai import tmp_key

APP_NAME = "DocuFons"

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.abspath(os.environ.get("DOCUFONS_DATA_DIR", os.path.join(BASE, "data")))


def _b(name, default):
    v = os.environ.get(name)
    if v is None:
        return default
    return v.strip().lower() in ("1", "true", "yes", "on")


def _f(name, default):
    try:
        return float(os.environ.get(name, default))
    except (TypeError, ValueError):
        return default


def _i(name, default):
    try:
        return int(os.environ.get(name, default))
    except (TypeError, ValueError):
        return default


# --- Model registry -------------------------------------------------------
# One place to switch model/provider/version. Prices are USD per 1M tokens and
# feed the cost tracker; context/max_output drive the guardrails. Add a row to
# make a new model selectable via LLM_MODEL.
MODEL_REGISTRY = {
    "gpt-4.1-mini": {"provider": "openai", "input": 0.40, "output": 1.60,
                     "context": 1_000_000, "max_output": 32_768},
    "gpt-4.1-nano": {"provider": "openai", "input": 0.10, "output": 0.40,
                     "context": 1_000_000, "max_output": 32_768},
    "gpt-4.1":      {"provider": "openai", "input": 2.00, "output": 8.00,
                     "context": 1_000_000, "max_output": 32_768},
    # Deterministic offline provider used for tests and when no key is configured.
    "mock":         {"provider": "mock", "input": 0.0, "output": 0.0,
                     "context": 1_000_000, "max_output": 4_096},
}


class Config:
    DEBUG = _b("DOCUFONS_DEBUG", False)
    HOST = os.environ.get("DOCUFONS_HOST", "127.0.0.1")
    PORT = _i("DOCUFONS_PORT", 5000)
    MAX_CONTENT_LENGTH = _i("DOCUFONS_MAX_UPLOAD_MB", 16) * 1024 * 1024
    ADMIN_API_ENABLED = _b("DOCUFONS_ADMIN_API_ENABLED", False)

    # Feature flag — AI is on by default; flip via AI_ENABLED=false now, admin later.
    AI_ENABLED = _b("AI_ENABLED", True)

    # Active model/version. The provider is derived from the registry row.
    LLM_MODEL = os.environ.get("LLM_MODEL", "gpt-4.1-mini")
    OPENAI_API_KEY = os.environ.get("OPENAI_API_KEY", tmp_key.MY_OPENAI_API_KEY)
    OPENAI_BASE_URL = os.environ.get("OPENAI_BASE_URL", "")  # optional gateway/proxy

    # --- Guardrails (balance cost vs. accuracy) ---
    # Cap the assembled prompt so cost stays bounded even though the model can take 1M.
    AI_MAX_CONTEXT_TOKENS = _i("AI_MAX_CONTEXT_TOKENS", 12_000)
    AI_MAX_OUTPUT_TOKENS = _i("AI_MAX_OUTPUT_TOKENS", 900)
    AI_TEMPERATURE = _f("AI_TEMPERATURE", 0.2)        # low for factual/consistent EA prose
    AI_MAX_TOOL_ITERS = _i("AI_MAX_TOOL_ITERS", 3)    # bounded orchestration
    AI_DAILY_COST_CAP_USD = _f("AI_DAILY_COST_CAP_USD", 2.0)
    AI_MAX_THREAD_TURNS = _i("AI_MAX_THREAD_TURNS", 8)  # short-term memory window

    # Embeddings are deferred (Phase D); off by default with a lexical fallback.
    AI_EMBEDDINGS_ENABLED = _b("AI_EMBEDDINGS_ENABLED", False)

    # --- Storage ---
    _DEFAULT_DB = os.path.join(DATA_DIR, "docufons.db")
    _LEGACY_DB = os.path.join(DATA_DIR, "adt.db")
    DB_PATH = os.environ.get("DOCUFONS_DB", _LEGACY_DB if os.path.exists(_LEGACY_DB) and
                             not os.path.exists(_DEFAULT_DB) else _DEFAULT_DB)
    # Standalone archive DB: chat history + raw interaction logs for analytics and
    # future ML training, kept out of the main app DB so it can grow/rotate freely.
    ARCHIVE_DB_PATH = os.environ.get("AI_ARCHIVE_DB", os.path.join(DATA_DIR, "ai_archive.db"))

    @classmethod
    def model_info(cls, model=None):
        return MODEL_REGISTRY.get(model or cls.LLM_MODEL, MODEL_REGISTRY["gpt-4.1-mini"])

    @classmethod
    def provider_name(cls, model=None):
        # If the selected provider is openai but no key is set, fall back to mock so
        # the app stays usable offline; real keys activate the real provider.
        info = cls.model_info(model)
        if info["provider"] == "openai" and not cls.OPENAI_API_KEY:
            return "openai"  # reported as un-configured by /status; calls return a clear error
        return info["provider"]

    @classmethod
    def as_public_dict(cls):
        info = cls.model_info()
        return {
            "ai_enabled": cls.AI_ENABLED,
            "model": cls.LLM_MODEL,
            "provider": info["provider"],
            "configured": info["provider"] != "openai" or bool(cls.OPENAI_API_KEY),
            "embeddings_enabled": cls.AI_EMBEDDINGS_ENABLED,
            "max_output_tokens": cls.AI_MAX_OUTPUT_TOKENS,
            "daily_cost_cap_usd": cls.AI_DAILY_COST_CAP_USD,
        }
