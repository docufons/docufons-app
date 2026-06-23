"""LLM providers behind one interface so models are swappable from config.

complete(messages, ...) returns a dict:
  {text, tool_call|None, usage:{input_tokens, output_tokens}, finish}
A tool_call is {"name":..., "arguments": {...}} when the model asks to use a tool.
"""
import json
import re
import time
import urllib.error
import urllib.request


class BaseProvider:
    name = "base"

    def complete(self, messages, *, model, max_tokens, temperature, tools=None):
        raise NotImplementedError


class OpenAIProvider(BaseProvider):
    """Calls the OpenAI Chat Completions REST endpoint directly with the standard
    library — no SDK to install. Exact token usage comes back in the response, so
    nothing extra is needed for metering either."""
    name = "openai"

    def __init__(self, api_key, base_url=""):
        self.api_key = api_key
        self.base_url = (base_url or "https://api.openai.com/v1").rstrip("/")

    def complete(self, messages, *, model, max_tokens, temperature, tools=None):
        if not self.api_key:
            raise RuntimeError("OPENAI_API_KEY is not set — configure it to enable AI.")
        body = {"model": model, "messages": messages,
                "max_tokens": max_tokens, "temperature": temperature}
        if tools:
            body["tools"] = tools
            body["tool_choice"] = "auto"
        resp = self._post("/chat/completions", body)

        choice = (resp.get("choices") or [{}])[0]
        msg = choice.get("message") or {}
        tool_call = None
        tcs = msg.get("tool_calls") or []
        if tcs:
            fn = tcs[0].get("function") or {}
            try:
                args = json.loads(fn.get("arguments") or "{}")
            except Exception:
                args = {}
            tool_call = {"id": tcs[0].get("id"), "name": fn.get("name"), "arguments": args}
        usage = resp.get("usage") or {}
        return {
            "text": msg.get("content") or "",
            "tool_call": tool_call,
            "usage": {"input_tokens": usage.get("prompt_tokens", 0),
                      "output_tokens": usage.get("completion_tokens", 0)},
            "finish": choice.get("finish_reason"),
        }

    def _post(self, path, payload, retries=2, timeout=60):
        url = self.base_url + path
        data = json.dumps(payload).encode("utf-8")
        headers = {"Authorization": "Bearer " + self.api_key,
                   "Content-Type": "application/json"}
        last = None
        for attempt in range(retries + 1):
            req = urllib.request.Request(url, data=data, headers=headers, method="POST")
            try:
                with urllib.request.urlopen(req, timeout=timeout) as r:
                    return json.loads(r.read().decode("utf-8"))
            except urllib.error.HTTPError as e:
                detail = ""
                try:
                    detail = e.read().decode("utf-8")[:300]
                except Exception:
                    pass
                if e.code in (429, 500, 502, 503, 504) and attempt < retries:
                    last = e
                    time.sleep(1.5 * (attempt + 1))
                    continue
                raise RuntimeError("OpenAI API error %s: %s" % (e.code, detail)) from e
            except urllib.error.URLError as e:
                if attempt < retries:
                    last = e
                    time.sleep(1.5 * (attempt + 1))
                    continue
                raise RuntimeError("Could not reach the OpenAI API: %s" % e.reason) from e
        raise RuntimeError("OpenAI API request failed: %s" % last)


class MockProvider(BaseProvider):
    """Offline, deterministic provider for tests and for running without a key.

    It produces plausible, schema-correct output so the harness, archive, and UI
    can be exercised end-to-end. It also demonstrates the bounded tool loop: a
    request mentioning another section number triggers exactly one tool call.
    """
    name = "mock"

    def complete(self, messages, *, model, max_tokens, temperature, tools=None):
        sys = next((m["content"] for m in messages if m["role"] == "system"), "")
        users = [m["content"] for m in messages if m["role"] == "user" and m.get("content")]
        user = users[-1] if users else ""
        have_tool_result = any(m["role"] == "tool" for m in messages)
        ref = re.search(r"\bsection\s+(\d+(?:\.\d+)*)\b", user, re.I)

        # one bounded tool call when another section is referenced and tools exist
        if tools and ref and not have_tool_result:
            return {"text": "", "tool_call": {"id": "call_1", "name": "get_section",
                    "arguments": {"number": ref.group(1)}},
                    "usage": {"input_tokens": _approx(messages), "output_tokens": 12},
                    "finish": "tool_calls"}

        if "semantic class model" in sys.lower():
            text = json.dumps({"classifiers": [
                {"id": "service", "label": "Service", "kind": "class", "stereotype": "service",
                 "attributes": [{"id": "id", "visibility": "private", "name": "id", "type": "UUID"}],
                 "operations": [{"id": "handle", "visibility": "public", "name": "handle", "returnType": "void"}]},
                {"id": "repository", "label": "Repository", "kind": "interface", "stereotype": "repository"}],
                "relationships": [{"id": "uses", "from": "service", "to": "repository",
                                   "kind": "dependency", "label": "uses", "navigability": "target"}]})
        elif "mermaid" in sys.lower():
            if "classdiagram" in sys.lower():
                text = ("classDiagram\n  class Service {\n    +id: string\n    +handle()\n  }\n"
                        "  Service --> Repository : uses")
            else:
                text = ("sequenceDiagram\n  actor User\n  participant App\n  participant DB\n"
                        "  User->>App: request\n  App->>DB: query\n  DB-->>App: rows\n"
                        "  App-->>User: response")
        elif "flows" in sys.lower() and "gateway" in sys.lower():
            text = json.dumps({
                "nodes": [
                    {"id": "start", "type": "start", "name": "Request received"},
                    {"id": "review", "type": "task", "name": "Review request"},
                    {"id": "g1", "type": "gateway", "name": "Approved?", "gateway": "exclusive"},
                    {"id": "approve", "type": "task", "name": "Approve and notify"},
                    {"id": "reject", "type": "task", "name": "Reject and notify"},
                    {"id": "end", "type": "end", "name": "Closed"},
                ],
                "flows": [
                    {"from": "start", "to": "review"},
                    {"from": "review", "to": "g1"},
                    {"from": "g1", "to": "approve", "label": "yes"},
                    {"from": "g1", "to": "reject", "label": "no"},
                    {"from": "approve", "to": "end"},
                    {"from": "reject", "to": "end"},
                ]})
        elif "nodes" in sys.lower() and "edges" in sys.lower():
            text = json.dumps({
                "nodes": [
                    {"id": "web", "title": "Web App", "subtitle": "Frontend", "color": "blue"},
                    {"id": "api", "title": "API Service", "subtitle": "Backend", "color": "teal"},
                    {"id": "db", "title": "Database", "subtitle": "Postgres", "color": "amber"},
                ],
                "edges": [
                    {"from": "web", "to": "api", "label": "HTTPS"},
                    {"from": "api", "to": "db", "label": "SQL"},
                ]})
        elif "table" in sys.lower() or "generate_table" in sys.lower():
            text = json.dumps({"columns": ["Item", "Description"],
                               "rows": [["", ""], ["", ""]]})
        elif "review" in sys.lower():
            text = ("Review (mock):\n- The section addresses its guidance at a high level.\n"
                    "- Consider adding specifics and a concrete example.\n"
                    "- Check consistency with related sections.")
        else:
            text = ("(mock response) Based on the section guidance and the document context, "
                    "here is a draft you can refine. " + (user[:160] if user else ""))
        return {"text": text, "tool_call": None,
                "usage": {"input_tokens": _approx(messages),
                          "output_tokens": max(8, len(text) // 4)},
                "finish": "stop"}


def _approx(messages):
    return sum(len(m.get("content") or "") for m in messages) // 4
