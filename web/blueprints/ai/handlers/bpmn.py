"""Business Process model plugin backend.

The AI proposes process meaning only: lanes, typed steps, tags, and flows.
Coordinates, sizes, colours, anchors, and waypoints remain user-owned in the
editor. This handler validates proposals fail-closed before the iframe editor
merges them into the current version-2 process model.
"""
import json
import re

from . import Handler, Outcome, register
from .. import skills as skill_reg

_MAX_NODES = 40
_MAX_FLOWS = 80
_MAX_LANES = 12
_FENCE_RE = re.compile(r"^```(?:json)?\s*|\s*```$", re.I)
_KINDS = {
    "event": {
        "variants": {"start", "intermediate", "end"},
        "markers": {"", "message", "timer", "error", "terminate"},
    },
    "activity": {
        "variants": {"task", "subprocess"},
        "markers": {"", "user", "service", "manual", "send", "receive", "script"},
    },
    "gateway": {"variants": {"exclusive", "parallel", "inclusive"}, "markers": {""}},
    "artifact": {"variants": {"message", "data", "annotation"}, "markers": {""}},
}
_FLOW_KINDS = {"sequence", "message", "association"}


def _strip(raw):
    s = (raw or "").strip()
    s = _FENCE_RE.sub("", s).strip()
    s = re.sub(r"\s*```$", "", s).strip()
    return s


def _slug(s, i):
    base = re.sub(r"[^a-z0-9]+", "_", str(s or "").strip().lower()).strip("_")
    return base or ("n%d" % i)


def _text(value, limit=120):
    return str(value or "").strip()[:limit]


class BpmnHandler(Handler):
    kind = "bpmn"

    def validate(self, raw, *, skill, focus_block):
        def fail(reason, msg):
            return Outcome(False, "bpmn", error=reason,
                           answer="The model did not return a valid process. %s" % msg)

        try:
            data = json.loads(_strip(raw))
        except Exception:
            return fail("bad_json", "Please try again.")
        if not isinstance(data, dict):
            return fail("bad_shape", "Please try again.")
        raw_lanes = data.get("lanes")
        lanes, lane_ids = [], set()
        for i, raw_lane in enumerate(raw_lanes[:_MAX_LANES] if isinstance(raw_lanes, list) else []):
            if not isinstance(raw_lane, dict):
                continue
            label = _text(raw_lane.get("label") or raw_lane.get("name") or "Lane")
            lane_id = _text(raw_lane.get("id")) or _slug(label, i)
            base, suffix = lane_id, 2
            while lane_id in lane_ids:
                lane_id = "%s_%d" % (base, suffix)
                suffix += 1
            lane_ids.add(lane_id)
            lanes.append({"id": lane_id, "label": label, "tag": _text(raw_lane.get("tag"), 80)})
        if not lanes:
            lanes = [{"id": "participant", "label": "Participant", "tag": ""}]
            lane_ids = {"participant"}

        raw_nodes = data.get("nodes") or data.get("steps")
        if not isinstance(raw_nodes, list) or not raw_nodes:
            return fail("no_nodes", "It listed no steps.")

        nodes, final_ids, alias = [], set(), {}
        for i, rn in enumerate(raw_nodes[:_MAX_NODES]):
            if not isinstance(rn, dict):
                continue
            label = _text(rn.get("label") or rn.get("name") or rn.get("title"))
            if not label:
                continue
            kind = _text(rn.get("kind") or rn.get("type")).lower()
            legacy = {
                "start": ("event", "start"), "intermediate": ("event", "intermediate"),
                "end": ("event", "end"), "task": ("activity", "task"),
                "subprocess": ("activity", "subprocess"), "gateway": ("gateway", "exclusive"),
                "message": ("artifact", "message"), "data": ("artifact", "data"),
                "annotation": ("artifact", "annotation"),
            }
            if kind in legacy:
                kind, implied_variant = legacy[kind]
            else:
                implied_variant = ""
            if kind not in _KINDS:
                continue
            variant = _text(rn.get("variant") or rn.get("subtype") or implied_variant).lower()
            if variant not in _KINDS[kind]["variants"]:
                variant = next(iter(sorted(_KINDS[kind]["variants"])))
            marker = _text(rn.get("marker")).lower()
            if marker not in _KINDS[kind]["markers"]:
                marker = ""
            nid = _text(rn.get("id")) or _slug(label, i)
            base, k = nid, 2
            while nid in final_ids:
                nid = "%s_%d" % (base, k); k += 1
            final_ids.add(nid)
            if rn.get("id"):
                alias[str(rn.get("id")).strip().lower()] = nid
            alias[label.lower()] = nid
            lane_id = _text(rn.get("lane"))
            if lane_id not in lane_ids:
                lane_id = lanes[0]["id"]
            node = {"id": nid, "label": label, "tag": _text(rn.get("tag"), 80),
                    "lane": lane_id, "kind": kind, "variant": variant, "marker": marker}
            nodes.append(node)

        if not nodes:
            return fail("no_valid_nodes", "It listed no usable steps.")

        def resolve(ref):
            r = str(ref or "").strip()
            if r in final_ids:
                return r
            return alias.get(r.lower())

        flows, flow_ids, seen_pairs = [], set(), set()
        raw_flows = data.get("flows") or data.get("edges") or data.get("sequenceFlows")
        for i, rf in enumerate((raw_flows if isinstance(raw_flows, list) else [])[:_MAX_FLOWS]):
            if not isinstance(rf, dict):
                continue
            a = resolve(rf.get("from") or rf.get("source"))
            b = resolve(rf.get("to") or rf.get("target"))
            kind = _text(rf.get("kind") or "sequence").lower()
            if kind not in _FLOW_KINDS:
                kind = "sequence"
            if not a or not b or a == b or (a, b, kind) in seen_pairs:
                continue
            seen_pairs.add((a, b, kind))
            flow_id = _text(rf.get("id")) or "flow%d" % (i + 1)
            base, suffix = flow_id, 2
            while flow_id in flow_ids or flow_id in final_ids or flow_id in lane_ids:
                flow_id = "%s_%d" % (base, suffix)
                suffix += 1
            flow_ids.add(flow_id)
            f = {"id": flow_id, "from": a, "to": b, "label": _text(rf.get("label") or rf.get("name")),
                 "tag": _text(rf.get("tag"), 80), "kind": kind}
            flows.append(f)

        activities = sum(1 for n in nodes if n["kind"] == "activity")
        return Outcome(True, "bpmn",
                       model={"model_type": "bpmn", "spec": {
                           "schemaVersion": 2, "profile": "business-process-core",
                           "lanes": lanes, "nodes": nodes, "flows": flows,
                       }},
                       answer="Proposed a business process: %d activities, %d steps, %d flows."
                              % (activities, len(nodes), len(flows)))


register(BpmnHandler())


_COMMON = (
    "You are an enterprise-architecture assistant authoring a business process. Decide lanes, "
    "steps, classifications, and flows. Do NOT output positions, sizes, colours, coordinates, "
    "anchors, or waypoints because the editor owns layout. If a current process is supplied, "
    "preserve everything not mentioned and apply only the requested change. Reuse existing tags; "
    "do not invent organisation-specific classifications without context. "
)
_SCHEMA = (
    "Output ONLY a JSON object — no prose, no explanation, no code fences — with this shape: "
    '{"lanes":[{"id":"lane_id","label":"Actor or unit","tag":"optional"}],'
    '"nodes":[{"id":"step_id","label":"Name","kind":"event|activity|gateway|artifact",'
    '"variant":"start|intermediate|end|task|subprocess|exclusive|parallel|inclusive|message|data|annotation",'
    '"marker":"optional message|timer|error|terminate|user|service|manual|send|receive|script",'
    '"lane":"lane_id","tag":"optional"}],'
    '"flows":[{"id":"flow_id","from":"step_id","to":"step_id","label":"optional",'
    '"kind":"sequence|message|association","tag":"optional"}]}. '
    "Keep ids short and stable. Use tags only for classifications grounded in the supplied context."
)


def _register_skills():
    skill_reg.register_skill("bpmn_generate", {
        "label": "Generate / edit",
        "kind": "bpmn",
        "model_type": "bpmn",
        "system": _COMMON + _SCHEMA,
        "slots": ["project", "document", "section", "model"],
        "tools": False,
        "max_output": 1400,
    })
    skill_reg.register_skill("bpmn_review", {
        "label": "Review",
        "kind": "text",
        "model_type": "bpmn",
        "system": _COMMON +
                  "Review the current process for correctness, completeness, and clarity against "
                  "the section's intent — unhandled branches, missing end states, vague steps. Give a "
                  "short, prioritised list of concrete improvements. Do not output JSON.",
        "slots": ["project", "document", "section", "model"],
        "tools": False,
        "max_output": 700,
    })


_register_skills()
