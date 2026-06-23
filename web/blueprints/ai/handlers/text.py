"""Text handler — plain prose for rich-text blocks, reviews, and answers.

When a skill marks itself ``clean`` (the content-drafting "answer" skill), we
strip conversational scaffolding so only document content remains: a leading
"Here is … :" line, a trailing "Would you like …?" offer, and wrapping quotes.
Reviews are text too but are *not* cleaned, so their structure is preserved.
"""
import re

from . import Handler, Outcome, register

# A leading line that merely introduces the content, or a trailing line that
# offers to apply it, is chat noise rather than document content. Only these
# clearly-conversational lines are removed; real prose is left untouched.
_LEAD_RE = re.compile(
    r"^(here(?:'s| is| are)|below (?:is|are)|sure[,!.]?|certainly[,!.]?|of course[,!.]?|"
    r"the following|i(?:'ve| have) (?:drafted|written|prepared|added|created)).*:\s*$", re.I)
_OFFER_RE = re.compile(
    r"^(would you like|do you want|shall i|should i|let me know|want me to|"
    r"i can (?:also )?|if you(?:'d| would) like)\b.*$", re.I)
_QUOTES = "\"'\u201c\u201d\u2018\u2019"


def _strip_wrap_quotes(s):
    if len(s) >= 2 and s[0] in _QUOTES and s[-1] in _QUOTES:
        inner = s[1:-1].strip()
        if inner:
            return inner
    return s


def clean_answer(text):
    """Strip preamble / trailing offer / wrapping quotes. No-op when already clean."""
    if not text:
        return text
    lines = [ln.rstrip() for ln in text.strip().splitlines()]
    while lines and not lines[0].strip():
        lines.pop(0)
    if lines and _LEAD_RE.match(lines[0].strip()):
        lines.pop(0)
    while lines and not lines[-1].strip():
        lines.pop()
    while lines and _OFFER_RE.match(lines[-1].strip()):
        lines.pop()
        while lines and not lines[-1].strip():
            lines.pop()
    cleaned = _strip_wrap_quotes("\n".join(lines).strip())
    return cleaned or text


class TextHandler(Handler):
    kind = "text"

    def validate(self, raw, *, skill, focus_block):
        text = raw or ""
        if skill.get("clean"):
            text = clean_answer(text)
        return Outcome(True, "text", answer=text)


register(TextHandler())
