"""Semantic Class Diagram backend; layout and colour stay user-owned."""
import json
import re

from . import Handler, Outcome, register
from .. import skills as skill_reg

KINDS = {"class", "interface", "enumeration"}
RELATIONSHIPS = {"association", "dependency", "generalization", "realization", "aggregation", "composition"}
VISIBILITIES = {"public", "protected", "private", "package"}
FENCE = re.compile(r"^```(?:json)?\s*|\s*```$", re.I)


def _text(value, limit=120):
    return str(value or "").strip()[:limit]


def _slug(value, fallback):
    out = re.sub(r"[^A-Za-z0-9_]+", "_", _text(value)).strip("_").lower()
    return out or fallback


class ClassDiagramHandler(Handler):
    kind = "class-diagram"

    def validate(self, raw, *, skill, focus_block):
        def fail(reason, message="Please try again."):
            return Outcome(False, self.kind, error=reason,
                           answer="The model did not return a valid class model. " + message)
        try:
            data = json.loads(FENCE.sub("", (raw or "").strip()).strip())
        except Exception:
            return fail("bad_json")
        if not isinstance(data, dict) or not isinstance(data.get("classifiers"), list):
            return fail("bad_shape")
        classifiers, ids, aliases = [], set(), {}
        for i, item in enumerate(data["classifiers"][:50]):
            if not isinstance(item, dict):
                continue
            label = _text(item.get("label") or item.get("name"))
            if not label:
                continue
            cid = _text(item.get("id")) or _slug(label, "class%d" % (i + 1))
            base, suffix = cid, 2
            while cid in ids:
                cid, suffix = "%s_%d" % (base, suffix), suffix + 1
            ids.add(cid)
            aliases[label.lower()] = cid
            if item.get("id"):
                aliases[_text(item["id"]).lower()] = cid
            kind = _text(item.get("kind")).lower()
            if kind not in KINDS:
                kind = "class"
            attrs = []
            raw_attrs = item.get("attributes") if isinstance(item.get("attributes"), list) else []
            for j, member in enumerate(raw_attrs[:40]):
                if not isinstance(member, dict) or not _text(member.get("name")):
                    continue
                visibility = _text(member.get("visibility")).lower()
                attrs.append({"id": _text(member.get("id")) or _slug(member.get("name"), "attr%d" % (j + 1)),
                    "visibility": visibility if visibility in VISIBILITIES else "private", "name": _text(member.get("name")),
                    "type": _text(member.get("type")) or "Any", "multiplicity": _text(member.get("multiplicity"), 30),
                    "defaultValue": _text(member.get("defaultValue")), "static": bool(member.get("static")), "derived": bool(member.get("derived"))})
            operations = []
            raw_ops = item.get("operations") if isinstance(item.get("operations"), list) else []
            for j, member in enumerate(raw_ops[:40]):
                if not isinstance(member, dict) or not _text(member.get("name")):
                    continue
                visibility = _text(member.get("visibility")).lower()
                raw_params = member.get("parameters") if isinstance(member.get("parameters"), list) else []
                params = [{"id": _text(p.get("id")) or "param%d" % (k + 1), "name": _text(p.get("name")) or "param",
                           "type": _text(p.get("type")) or "Any", "defaultValue": _text(p.get("defaultValue"))}
                          for k, p in enumerate(raw_params[:12]) if isinstance(p, dict)]
                operations.append({"id": _text(member.get("id")) or _slug(member.get("name"), "op%d" % (j + 1)),
                    "visibility": visibility if visibility in VISIBILITIES else "public", "name": _text(member.get("name")),
                    "returnType": _text(member.get("returnType")) or "void", "static": bool(member.get("static")),
                    "abstract": bool(member.get("abstract")), "parameters": params})
            classifiers.append({"id": cid, "label": label, "tag": _text(item.get("tag"), 80), "kind": kind,
                "stereotype": _text(item.get("stereotype"), 60), "abstract": kind == "class" and bool(item.get("abstract")),
                "attributes": attrs, "operations": operations})
        if not classifiers:
            return fail("no_classifiers", "It listed no usable classifiers.")

        def resolve(value):
            raw_id = _text(value)
            return raw_id if raw_id in ids else aliases.get(raw_id.lower())
        relationships, seen, rel_ids = [], set(), set()
        raw_rels = data.get("relationships") if isinstance(data.get("relationships"), list) else []
        for i, item in enumerate(raw_rels[:100]):
            if not isinstance(item, dict):
                continue
            source = resolve(item.get("from") or item.get("source"))
            target = resolve(item.get("to") or item.get("target"))
            kind = _text(item.get("kind")).lower()
            if kind not in RELATIONSHIPS:
                kind = "association"
            key = (source, target, kind, _text(item.get("label")))
            if not source or not target or key in seen:
                continue
            seen.add(key)
            rid = _text(item.get("id")) or "rel%d" % (i + 1)
            while rid in rel_ids or rid in ids:
                rid += "_2"
            rel_ids.add(rid)
            nav = _text(item.get("navigability")).lower()
            relationships.append({"id": rid, "from": source, "to": target, "label": _text(item.get("label")),
                "tag": _text(item.get("tag"), 80), "kind": kind, "sourceRole": _text(item.get("sourceRole")),
                "targetRole": _text(item.get("targetRole")), "sourceMultiplicity": _text(item.get("sourceMultiplicity"), 30),
                "targetMultiplicity": _text(item.get("targetMultiplicity"), 30),
                "navigability": nav if nav in {"none", "source", "target", "both"} else "none"})
        spec = {"schemaVersion": 2, "profile": "class-diagram-core", "classifiers": classifiers, "relationships": relationships}
        return Outcome(True, self.kind, model={"model_type": "class", "spec": spec},
                       answer="Proposed a class model: %d classifiers, %d relationships." % (len(classifiers), len(relationships)))


register(ClassDiagramHandler())

COMMON = ("You are an enterprise-architecture assistant authoring a semantic class model. Preserve stable IDs and everything "
          "not requested. Do not output coordinates, dimensions, colors, line styles, anchors, waypoints, or routing; the editor owns presentation. ")
SCHEMA = ('Output ONLY JSON: {"classifiers":[{"id":"stable_id","label":"Name","kind":"class|interface|enumeration",'
          '"stereotype":"optional","abstract":false,"tag":"optional","attributes":[{"id":"id","visibility":"public|protected|private|package",'
          '"name":"name","type":"Type","multiplicity":"optional","defaultValue":"optional","static":false,"derived":false}],'
          '"operations":[{"id":"id","visibility":"public|protected|private|package","name":"name","returnType":"Type","static":false,'
          '"abstract":false,"parameters":[{"id":"id","name":"name","type":"Type","defaultValue":"optional"}]}]}],'
          '"relationships":[{"id":"stable_id","from":"classifier_id","to":"classifier_id","kind":"association|dependency|generalization|realization|aggregation|composition",'
          '"label":"optional","tag":"optional","sourceRole":"optional","targetRole":"optional","sourceMultiplicity":"optional","targetMultiplicity":"optional",'
          '"navigability":"none|source|target|both"}]}. No prose or fences.')

skill_reg.register_skill("class_generate", {"label": "Generate / edit", "kind": "class-diagram", "model_type": "class",
    "system": COMMON + SCHEMA, "slots": ["project", "document", "section", "model"], "tools": False, "max_output": 1800})
skill_reg.register_skill("class_review", {"label": "Review", "kind": "text", "model_type": "class",
    "system": COMMON + "Review responsibilities, cohesion, inheritance, interfaces, multiplicities, naming, missing concepts, and alignment with section intent. Give a short prioritized list; do not rewrite the model.",
    "slots": ["project", "document", "section", "model"], "tools": False, "max_output": 700})
