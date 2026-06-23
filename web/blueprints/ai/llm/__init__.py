"""Central LLM client — the single place model/provider/version is resolved and
where token usage and cost are measured. Callers never construct a provider
directly; they go through LLMClient so every call is metered consistently.
"""
from web.config import Config, MODEL_REGISTRY
from .providers import OpenAIProvider, MockProvider


def _make_provider(provider_name):
    if provider_name == "openai":
        return OpenAIProvider(Config.OPENAI_API_KEY, Config.OPENAI_BASE_URL)
    return MockProvider()


def cost_usd(model, input_tokens, output_tokens):
    info = MODEL_REGISTRY.get(model, MODEL_REGISTRY["gpt-4.1-mini"])
    return (input_tokens / 1e6) * info["input"] + (output_tokens / 1e6) * info["output"]


class LLMResult:
    def __init__(self, text, tool_call, usage, model, provider, finish):
        self.text = text
        self.tool_call = tool_call
        self.usage = usage
        self.model = model
        self.provider = provider
        self.finish = finish
        self.cost = cost_usd(model, usage["input_tokens"], usage["output_tokens"])


class LLMClient:
    """Configured client. model/provider come from Config unless overridden."""

    def __init__(self, model=None):
        self.model = model or Config.LLM_MODEL
        info = MODEL_REGISTRY.get(self.model, MODEL_REGISTRY["gpt-4.1-mini"])
        self.provider_name = info["provider"]
        self.provider = _make_provider(self.provider_name)

    @property
    def configured(self):
        return self.provider_name != "openai" or bool(Config.OPENAI_API_KEY)

    def complete(self, messages, *, max_tokens=None, temperature=None, tools=None):
        out = self.provider.complete(
            messages, model=self.model,
            max_tokens=max_tokens or Config.AI_MAX_OUTPUT_TOKENS,
            temperature=Config.AI_TEMPERATURE if temperature is None else temperature,
            tools=tools)
        return LLMResult(out.get("text", ""), out.get("tool_call"),
                         out.get("usage", {"input_tokens": 0, "output_tokens": 0}),
                         self.model, self.provider_name, out.get("finish"))
