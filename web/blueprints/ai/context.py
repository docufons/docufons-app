"""Assemble a token-budgeted message list for a skill run.

The budget is split across slots so a single ask can't blow up cost even though
the model accepts a huge context. The current section gets the largest share;
summaries are trimmed to fit. The stable system+skill prefix is kept first so it
caches well across repeated asks on the same document.
"""
from web.config import Config
from . import tokens as tok


def _slot_budgets(total):
    # proportional allocation of the input budget across context slots
    return {
        "project": int(total * 0.12),
        "document": int(total * 0.28),
        "section": int(total * 0.40),
        "thread": int(total * 0.20),
        "model": int(total * 0.35),
    }


def assemble(skill, *, project_text, document_text, section_text, thread_msgs, user_message,
             focus_text=None, model_text=None):
    budget = Config.AI_MAX_CONTEXT_TOKENS
    b = _slot_budgets(budget)
    needs = set(skill.get("slots", []))

    context_parts = []
    refs = {}
    if "project" in needs and project_text:
        t = tok.fit(project_text, b["project"])
        context_parts.append("## Project context\n" + t)
        refs["project_tokens"] = tok.count(t)
    if "document" in needs and document_text:
        t = tok.fit(document_text, b["document"])
        context_parts.append("## Document context\n" + t)
        refs["document_tokens"] = tok.count(t)
    if "section" in needs:
        sec_b = b["section"]
        if focus_text:
            # the user explicitly focused a content block — it shares (and leads)
            # the section budget so it doesn't inflate total cost
            f = tok.fit(focus_text, int(sec_b * 0.6))
            context_parts.append("## Focused content block — the user is actively "
                                 "working on THIS block; prioritise it in your response\n" + f)
            refs["focus_tokens"] = tok.count(f)
            sec_b = int(sec_b * 0.4)
        if section_text:
            t = tok.fit(section_text, sec_b)
            context_parts.append("## Current section\n" + t)
            refs["section_tokens"] = tok.count(t)
    if "model" in needs and model_text:
        t = tok.fit(model_text, b["model"])
        context_parts.append("## Current diagram — edit THIS; preserve parts not "
                             "mentioned in the request\n" + t)
        refs["model_tokens"] = tok.count(t)

    messages = [{"role": "system", "content": skill["system"]}]
    if context_parts:
        messages.append({"role": "system", "content": "\n\n".join(context_parts)})

    # short-term memory: most recent turns within the thread budget
    if "thread" in needs and thread_msgs:
        kept, used = [], 0
        for m in reversed(thread_msgs[-(Config.AI_MAX_THREAD_TURNS):]):
            c = tok.count(m["content"])
            if used + c > b["thread"]:
                break
            kept.append(m); used += c
        for m in reversed(kept):
            messages.append({"role": m["role"], "content": m["content"]})
        refs["thread_tokens"] = used

    messages.append({"role": "user", "content": user_message})
    refs["input_tokens_est"] = tok.count_messages(messages)
    return messages, refs
