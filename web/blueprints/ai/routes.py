"""AI endpoints. The model proposes; the client applies on user acceptance."""
from flask import request, jsonify, current_app

from web.config import Config
from . import bp
from . import harness
from .skills import SKILLS


def _archive():
    return current_app.config["ARCHIVE"]


@bp.route("/status", methods=["GET"])
def status():
    info = Config.as_public_dict()
    info["today_cost_usd"] = round(_archive().today_cost(), 4)
    info["skills"] = [{"id": k, "label": v["label"], "kind": v["kind"]}
                      for k, v in SKILLS.items()]
    return jsonify(info)


@bp.route("/ask", methods=["POST"])
def ask():
    data = request.get_json(force=True, silent=True) or {}
    message = (data.get("message") or "").strip()
    skill_id = data.get("skill") or "answer"
    if not message and skill_id == "answer":
        return jsonify({"status": "error", "answer": "Please enter a question."}), 400
    document_id = data.get("document_id")
    thread_id = data.get("thread_id") or (("th_" + document_id) if document_id else None)
    if not message:
        # review/table/diagram skills can run without a typed question
        defaults = {"review_section": "Review this section.",
                    "review_document": "Review this document.",
                    "generate_table": "Generate the table for this section.",
                    "brainstorm": "Let's brainstorm this section — what's missing, "
                                  "and what are some good directions to consider?"}
        if skill_id in defaults:
            message = defaults[skill_id]
        elif skill_id.endswith("_generate"):
            message = "Generate this diagram for the section."
        elif skill_id.endswith("_review"):
            message = "Review this diagram."
        else:
            message = "Help with this section."

    result = harness.run(
        skill_id=skill_id, project_id=data.get("project_id"), document_id=document_id,
        section_id=data.get("section_id"), block_id=data.get("block_id"),
        model_type=data.get("model_type"), model_text=data.get("model_text"),
        message=message, thread_id=thread_id, archive=_archive())
    code = 200 if result.get("status") in ("ok",) else \
        (400 if result.get("status") == "error" else 200)
    return jsonify(result), code


@bp.route("/thread/<thread_id>", methods=["GET"])
def thread(thread_id):
    """Recent conversation turns for a thread, oldest-first, for the chat history UI."""
    try:
        limit = int(request.args.get("limit", 20))
    except (TypeError, ValueError):
        limit = 20
    limit = max(1, min(limit, 200))
    return jsonify({"thread_id": thread_id,
                    "turns": _archive().thread_turns(thread_id, limit)})


@bp.route("/feedback", methods=["POST"])
def feedback():
    data = request.get_json(force=True, silent=True) or {}
    iid = data.get("interaction_id")
    verdict = data.get("verdict") or "rejected"
    if not iid:
        return jsonify({"ok": False, "error": "interaction_id required"}), 400
    _archive().add_feedback(iid, verdict, data.get("kept_text") or "")
    return jsonify({"ok": True})
