"""Mermaid model plugin backend for sequence diagrams.

These model types store a Mermaid code string ({"code": "..."}). This module is
the plugin's backend half: one handler that validates the model's Mermaid output
plus a small skill pack (generate/edit + review) registered for each Mermaid
diagram type. The harness stays generic — it selects this handler by kind and
runs validate; the *final* correctness gate is the editor itself, which renders
the proposed code with Mermaid before the user can apply it.

Adding another Mermaid diagram type = one more entry in _TYPES.
"""
import re

from . import Handler, Outcome, register
from .. import skills as skill_reg

# model_type -> (mermaid keyword, human label, a tiny worked example for the prompt)
_TYPES = {
    "sequence": (
        "sequenceDiagram", "sequence diagram",
        "sequenceDiagram\n  actor User\n  participant App\n  User->>App: request\n  App-->>User: response",
    ),
}

_FENCE_RE = re.compile(r"^```(?:mermaid|mmd)?\s*|\s*```$", re.I)
_MAX_LINES = 120


def _strip(raw):
    s = (raw or "").strip()
    # drop one wrapping ``` fence if present
    s = _FENCE_RE.sub("", s).strip()
    s = re.sub(r"\s*```$", "", s).strip()
    return s


def _first_meaningful_line(code):
    for ln in code.splitlines():
        t = ln.strip()
        if t and not t.startswith("%%"):
            return t
    return ""


class MermaidHandler(Handler):
    kind = "mermaid"

    def validate(self, raw, *, skill, focus_block):
        keyword = skill.get("mermaid_kind", "")
        model_type = skill.get("model_type", "")
        label = _TYPES.get(model_type, (keyword, "diagram", ""))[1]
        code = _strip(raw)
        if not code:
            return Outcome(False, "mermaid", error="empty",
                           answer="The model returned nothing. Please try again.")
        head = _first_meaningful_line(code)
        if keyword and not head.lower().startswith(keyword.lower()):
            # wrong/missing diagram keyword — fail closed (a render would error anyway)
            return Outcome(False, "mermaid", error="wrong_diagram_type",
                           answer="The model did not return a valid %s. Please try again." % label)
        lines = code.splitlines()
        if len(lines) > _MAX_LINES:
            code = "\n".join(lines[:_MAX_LINES])
        n = len([ln for ln in code.splitlines() if ln.strip()])
        return Outcome(True, "mermaid",
                       model={"model_type": model_type, "spec": {"code": code}},
                       answer="Proposed a %s (%d lines)." % (label, n))


register(MermaidHandler())


_COMMON_RULE = (
    "You are an enterprise-architecture assistant helping author a %(label)s. "
    "If a current diagram is provided, treat the request as an edit of it: keep the "
    "parts that aren't mentioned and apply only the requested change. Use the host "
    "section and document context to stay faithful to the system being described. "
)


def _register_skills():
    for model_type, (keyword, label, example) in _TYPES.items():
        skill_reg.register_skill(model_type + "_generate", {
            "label": "Generate / edit",
            "kind": "mermaid",
            "model_type": model_type,
            "mermaid_kind": keyword,
            "system": (_COMMON_RULE % {"label": label}) +
                      "Output ONLY valid Mermaid code for the diagram, starting with "
                      "`%s`. No prose, no explanation, no code fences. Example of the "
                      "format (structure only, not content):\n%s" % (keyword, example),
            "slots": ["project", "document", "section", "model"],
            "tools": False,
            "max_output": 1100,
        })
        skill_reg.register_skill(model_type + "_review", {
            "label": "Review",
            "kind": "text",
            "model_type": model_type,
            "system": (_COMMON_RULE % {"label": label}) +
                      "Review the current diagram for correctness, completeness, and "
                      "clarity against the section's intent. Give a short, prioritised "
                      "list of concrete improvements. Do not rewrite the diagram.",
            "slots": ["project", "document", "section", "model"],
            "tools": False,
            "max_output": 700,
        })


_register_skills()
