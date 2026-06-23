"""Harness — deterministic, bounded orchestration of one AI request.

Flow: enforce guardrails -> assemble budgeted context -> call the model -> run a
capped read-only tool loop -> validate output -> archive everything. The model
proposes; it never writes to the document (human-in-the-loop is enforced upstream
by requiring the user to accept).
"""
import json
import time
import uuid

from web.shared import db
from web.shared import render_model as rm
from web.config import Config
from web.shared import dbutil
from . import skills as skill_reg
from . import context as ctx
from . import handlers
from .llm import LLMClient

_TOOLS = [{
    "type": "function",
    "function": {
        "name": "get_section",
        "description": "Fetch another section of the current document by its number "
                       "(e.g. '2.3'), to ground the answer.",
        "parameters": {
            "type": "object",
            "properties": {"number": {"type": "string"}},
            "required": ["number"],
        },
    },
}]


def _new_id(prefix):
    return prefix + uuid.uuid4().hex[:10]


def _number_index(content):
    refmap = rm.resolve(content)
    by_num = {}

    def walk(items):
        for b in items:
            if b.get("type") == "section":
                info = refmap.get(b.get("id"))
                if info and info.get("number"):
                    by_num[info["number"]] = b
                walk(b.get("blocks", []))
    walk(content)
    return by_num


def _error(msg, status="error"):
    return {"status": status, "answer": msg, "kind": "text", "table": None,
            "interaction_id": None, "usage": {}, "cost": 0.0}


def run(*, skill_id, project_id, document_id, section_id, message, thread_id, archive,
        block_id=None, model_type=None, model_text=None):
    if not Config.AI_ENABLED:
        return _error("AI features are turned off in the configuration.", "disabled")

    client = LLMClient()
    if not client.configured:
        return _error("AI is enabled but no API key is configured. Set OPENAI_API_KEY "
                      "to use %s." % client.model, "unconfigured")

    if archive.today_cost() >= Config.AI_DAILY_COST_CAP_USD:
        return _error("The daily AI cost cap ($%.2f) has been reached. Try again "
                      "tomorrow or raise AI_DAILY_COST_CAP_USD." % Config.AI_DAILY_COST_CAP_USD,
                      "capped")

    conn = db.get_db()
    try:
        prow = dbutil.load_project(conn, project_id) if project_id else None
        drow = dbutil.load_doc(conn, document_id) if document_id else None
        content = dbutil.doc_content(drow)
        section = dbutil.find_section(content, section_id) if section_id else None

        project_text = dbutil.project_summary(conn, prow)
        document_text = dbutil.document_summary(drow)
        section_text = dbutil.section_plain(section)
        focus_block = dbutil.find_block(content, block_id) if block_id else None
        focus_text = dbutil.block_plain(focus_block) if focus_block else ""

        # Route a focused block to the skill that edits its type (e.g. a table ->
        # generate_table) so the generic "Ask" produces same-type content. The
        # mapping lives with the skills; model plugins extend it via focus_type.
        if (skill_id or "answer") == "answer" and focus_block:
            alt = skill_reg.skill_for_focus(focus_block.get("type"))
            if alt:
                skill_id = alt
        skill = skill_reg.get(skill_id)

        thread_msgs = archive.thread_messages(thread_id) if thread_id else []

        messages, refs = ctx.assemble(
            skill, project_text=project_text, document_text=document_text,
            section_text=section_text, thread_msgs=thread_msgs, user_message=message,
            focus_text=focus_text, model_text=model_text)
        if block_id:
            refs["focus_block_id"] = block_id
        if model_type:
            refs["model_type"] = model_type

        tools = _TOOLS if skill.get("tools") else None
        by_num = _number_index(content)
        max_out = skill.get("max_output", Config.AI_MAX_OUTPUT_TOKENS)

        in_tok = out_tok = tool_calls = 0
        cost = 0.0
        started = time.time()
        result = None
        for _ in range(max(1, Config.AI_MAX_TOOL_ITERS)):
            result = client.complete(messages, max_tokens=max_out, tools=tools)
            in_tok += result.usage["input_tokens"]
            out_tok += result.usage["output_tokens"]
            cost += result.cost
            if result.tool_call and tools:
                tool_calls += 1
                name = result.tool_call["name"]
                args = result.tool_call["arguments"]
                tool_out = "Section not found."
                if name == "get_section":
                    node = by_num.get(str(args.get("number", "")).strip())
                    tool_out = dbutil.section_plain(node) if node else tool_out
                messages.append({"role": "assistant", "content": None,
                                 "tool_calls": [{"id": result.tool_call["id"], "type": "function",
                                                 "function": {"name": name,
                                                              "arguments": json.dumps(args)}}]})
                messages.append({"role": "tool", "tool_call_id": result.tool_call["id"],
                                 "content": tool_out})
                continue
            break
        latency = int((time.time() - started) * 1000)

        outcome = handlers.get(skill.get("kind")).validate(
            result.text if result else "", skill=skill, focus_block=focus_block)
        kind = outcome.kind
        answer_text = outcome.answer
        table_block = outcome.table
        model_proposal = outcome.model
        structured = table_block or model_proposal
        status = "ok" if outcome.ok else "error"

        interaction_id = _new_id("ai_")
        archive.log_interaction({
            "id": interaction_id, "thread_id": thread_id, "project_id": project_id,
            "document_id": document_id, "section_id": section_id, "skill": skill_id or "answer",
            "model": client.model, "provider": client.provider_name, "request": message,
            "context_refs": refs, "response_text": answer_text,
            "response_json": structured, "input_tokens": in_tok, "output_tokens": out_tok,
            "cost_usd": round(cost, 6), "latency_ms": latency, "tool_calls": tool_calls,
            "status": status,
        })
        if thread_id:
            archive.add_message(thread_id, "user", message, interaction_id)
            archive.add_message(thread_id, "assistant", answer_text, interaction_id)

        return {"status": status, "kind": kind, "answer": answer_text, "table": table_block,
                "model_proposal": model_proposal,
                "interaction_id": interaction_id, "thread_id": thread_id,
                "model": client.model, "provider": client.provider_name,
                "usage": {"input_tokens": in_tok, "output_tokens": out_tok},
                "cost": round(cost, 6), "tool_calls": tool_calls}
    finally:
        conn.close()
