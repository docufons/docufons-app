"""Canvas model plugin (backend) — architecture & IaC node/edge diagrams.

These model types are structured node/edge graphs. The AI proposes *semantics
only* as JSON — nodes (id/title/subtitle/color/group) and edges (from/to/label/
style), with NO coordinates — and the editor auto-lays-out the diagram. This
module validates and normalises that JSON: it fails closed on malformed output,
resolves edge endpoints by id or title, drops danglers, and caps size. The
editor's layout + render is the final gate before the user applies it.

Adding another canvas diagram type = one more entry in _TYPES.
"""
import json
import re

from . import Handler, Outcome, register
from .. import skills as skill_reg

_PALETTE = {"teal", "coral", "purple", "blue", "amber", "green", "pink", "red", "gray"}
_MAX_NODES = 40
_MAX_EDGES = 80
_FENCE_RE = re.compile(r"^```(?:json)?\s*|\s*```$", re.I)

# model_type -> (human label, a hint describing what the boxes/arrows mean)
_TYPES = {
    "arch-canvas": (
        "architecture diagram",
        "boxes for systems and components and arrows for the interactions or data flow between them",
    ),
    "iac-canvas": (
        "cloud infrastructure diagram",
        "boxes for cloud resources and arrows for traffic or dependencies; use \"group\" to place "
        "resources inside a labelled boundary such as a cloud account, VPC, or subnet",
    ),
}


def _strip(raw):
    s = (raw or "").strip()
    s = _FENCE_RE.sub("", s).strip()
    s = re.sub(r"\s*```$", "", s).strip()
    return s


def _slug(s, i):
    base = re.sub(r"[^a-z0-9]+", "_", str(s or "").strip().lower()).strip("_")
    return base or ("n%d" % i)


class CanvasHandler(Handler):
    kind = "canvas"

    def validate(self, raw, *, skill, focus_block):
        model_type = skill.get("model_type", "")
        label = _TYPES.get(model_type, ("diagram", ""))[0]

        def fail(reason, msg):
            return Outcome(False, "canvas", error=reason,
                           answer="The model did not return a valid %s. %s" % (label, msg))

        try:
            data = json.loads(_strip(raw))
        except Exception:
            return fail("bad_json", "Please try again.")
        if not isinstance(data, dict):
            return fail("bad_shape", "Please try again.")
        raw_nodes = data.get("nodes")
        if not isinstance(raw_nodes, list) or not raw_nodes:
            return fail("no_nodes", "It listed no components.")

        nodes, final_ids, alias = [], set(), {}
        for i, rn in enumerate(raw_nodes[:_MAX_NODES]):
            if not isinstance(rn, dict):
                continue
            title = str(rn.get("title") or rn.get("name") or "").strip()
            if not title:
                continue
            nid = str(rn.get("id") or "").strip() or _slug(title, i)
            base, k = nid, 2
            while nid in final_ids:
                nid = "%s_%d" % (base, k); k += 1
            final_ids.add(nid)
            # let edges reference a node by its original id or by its title
            if rn.get("id"):
                alias[str(rn.get("id")).strip().lower()] = nid
            alias[title.lower()] = nid

            node = {"id": nid, "title": title}
            sub = str(rn.get("subtitle") or rn.get("desc") or "").strip()
            if sub:
                node["subtitle"] = sub
            col = str(rn.get("color") or "").strip().lower()
            if col in _PALETTE:
                node["color"] = col
            grp = str(rn.get("group") or rn.get("container") or "").strip()
            if grp:
                node["group"] = grp
            nodes.append(node)

        if not nodes:
            return fail("no_valid_nodes", "It listed no usable components.")

        def resolve(ref):
            r = str(ref or "").strip()
            if r in final_ids:
                return r
            return alias.get(r.lower())

        edges, seen_pairs = [], set()
        raw_edges = data.get("edges")
        for ed in (raw_edges if isinstance(raw_edges, list) else [])[:_MAX_EDGES]:
            if not isinstance(ed, dict):
                continue
            a = resolve(ed.get("from") or ed.get("source"))
            b = resolve(ed.get("to") or ed.get("target"))
            if not a or not b or a == b or (a, b) in seen_pairs:
                continue
            seen_pairs.add((a, b))
            e = {"from": a, "to": b}
            lab = str(ed.get("label") or "").strip()
            if lab:
                e["label"] = lab
            if str(ed.get("style") or "").strip().lower() == "dashed":
                e["style"] = "dashed"
            edges.append(e)

        return Outcome(True, "canvas",
                       model={"model_type": model_type, "spec": {"nodes": nodes, "edges": edges}},
                       answer="Proposed a %s: %d components, %d connections." % (label, len(nodes), len(edges)))


register(CanvasHandler())


_COMMON = (
    "You are an enterprise-architecture assistant authoring a %(label)s. Decide the components "
    "and how they connect; do NOT specify positions, coordinates, or sizes — the tool lays the "
    "diagram out automatically. If a current diagram is provided, treat the request as an edit of "
    "it: keep what isn't mentioned and change only what's asked. "
)
_SCHEMA = (
    "Output ONLY a JSON object — no prose, no explanation, no code fences — with this shape: "
    '{"nodes":[{"id":"short_id","title":"Name","subtitle":"optional short role",'
    '"color":"optional: teal|blue|amber|green|purple|coral|pink|red|gray","group":"optional boundary name"}],'
    '"edges":[{"from":"node_id","to":"node_id","label":"optional","style":"solid|dashed"}]}. '
    "Use %(hint)s. Keep ids short and stable and reference them in edges."
)


def _register_skills():
    for model_type, (label, hint) in _TYPES.items():
        skill_reg.register_skill(model_type + "_generate", {
            "label": "Generate / edit",
            "kind": "canvas",
            "model_type": model_type,
            "system": (_COMMON % {"label": label}) + (_SCHEMA % {"hint": hint}),
            "slots": ["project", "document", "section", "model"],
            "tools": False,
            "max_output": 1300,
        })
        skill_reg.register_skill(model_type + "_review", {
            "label": "Review",
            "kind": "text",
            "model_type": model_type,
            "system": (_COMMON % {"label": label}) +
                      "Review the current diagram for correctness, completeness, and clarity against "
                      "the section's intent. Give a short, prioritised list of concrete improvements. "
                      "Do not output JSON.",
            "slots": ["project", "document", "section", "model"],
            "tools": False,
            "max_output": 700,
        })


_register_skills()
