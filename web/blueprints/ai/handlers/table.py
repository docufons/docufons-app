"""Table handler — validates the model's JSON into a normalised table block.

Integrity gate: tolerate code fences / surrounding prose, require a non-empty
``columns`` list, coerce every cell to a string, clip/pad each row to the column
count, and guarantee at least one row. Anything that can't yield a valid table
fails closed (Outcome.ok == False) so the harness never proposes a broken block.
"""
import json
import re

from . import Handler, Outcome, register, new_id


def parse_table(text):
    if not text:
        return None
    s = re.sub(r"^```(?:json)?|```$", "", text.strip(), flags=re.I).strip()
    try:
        obj = json.loads(s)
    except Exception:
        m = re.search(r"\{.*\}", s, re.S)
        if not m:
            return None
        try:
            obj = json.loads(m.group(0))
        except Exception:
            return None
    cols = obj.get("columns")
    rows = obj.get("rows", [])
    if not isinstance(cols, list) or not cols:
        return None
    cols = [str(c) for c in cols]
    n = len(cols)
    norm = []
    for r in (rows if isinstance(rows, list) else []):
        if not isinstance(r, list):
            continue
        r = [("" if c is None else str(c)) for c in r][:n]
        r += [""] * (n - len(r))
        norm.append(r)
    if not norm:
        norm = [["" for _ in range(n)]]
    return {"id": new_id("b"), "type": "table", "columns": cols, "rows": norm, "caption": ""}


class TableHandler(Handler):
    kind = "table"

    def validate(self, raw, *, skill, focus_block):
        block = parse_table(raw or "")
        if block is None:
            return Outcome(False, "table", error="invalid_table",
                           answer="The model did not return a valid table. Please try again.")
        return Outcome(True, "table", table=block,
                       answer="Proposed a table with %d column(s)." % len(block["columns"]))


register(TableHandler())
