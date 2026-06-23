"""Small read helpers shared by the AI layer to gather context from the main DB."""
import json

from . import db
from . import render_model as rm


def load_doc(conn, did):
    return conn.execute("SELECT * FROM documents WHERE id=?", (did,)).fetchone()


def load_project(conn, pid):
    return conn.execute("SELECT * FROM projects WHERE id=?", (pid,)).fetchone()


def doc_content(row):
    return json.loads(row["content_json"] or "[]") if row else []


def doc_meta(row):
    try:
        return json.loads(row["meta_json"] or "{}") if row else {}
    except Exception:
        return {}


def _walk(items, fn, parent=None):
    for b in items:
        if b.get("type") == "section":
            fn(b, parent)
            _walk(b.get("blocks", []), fn, b)


def find_section(content, section_id):
    found = {"node": None}

    def visit(node, parent):
        if node.get("id") == section_id:
            found["node"] = node
    _walk(content, visit)
    return found["node"]


def find_block(content, block_id):
    """Find any block (section or content block) by id, anywhere in the tree."""
    found = {"node": None}

    def rec(items):
        for b in items:
            if b.get("id") == block_id:
                found["node"] = b
                return True
            if b.get("type") == "section" and rec(b.get("blocks", [])):
                return True
        return False
    rec(content)
    return found["node"]


def block_plain(block):
    """Plain-text rendering of a single content block, for focused AI context."""
    if not block:
        return ""
    t = block.get("type")
    if t == "rich_text":
        return rm.strip_html(block.get("html", ""))
    if t == "table":
        out = ["Table columns: " + ", ".join(block.get("columns", []))]
        for r in (block.get("rows") or [])[:20]:
            cells = [str(c) for c in r]
            if any(c.strip() for c in cells):
                out.append(" | ".join(cells))
        return "\n".join(out)
    if t == "model":
        cap = block.get("caption", "")
        return "Diagram/model" + ((": " + cap) if cap else "")
    if t == "image":
        cap = block.get("caption", "")
        return "Image" + ((": " + cap) if cap else "")
    return ""


def section_plain(node):
    """Title, guidance (as text) and current authored text for one section."""
    if not node:
        return ""
    parts = ["Section: " + (node.get("title") or "")]
    if node.get("help"):
        parts.append("Guidance: " + rm.strip_html(node["help"]))
    body = []
    for b in node.get("blocks", []):
        t = b.get("type")
        if t == "rich_text":
            body.append(rm.strip_html(b.get("html", "")))
        elif t == "table":
            cols = ", ".join(b.get("columns", []))
            body.append("Table columns: " + cols)
    body = [x for x in body if x.strip()]
    if body:
        parts.append("Current content: " + "\n".join(body))
    return "\n".join(parts)


def outline(content, max_lines=60):
    """A compact numbered outline used as a cheap document summary."""
    refmap = rm.resolve(content)
    lines = []

    def visit(node, parent):
        info = refmap.get(node.get("id"))
        num = (info["number"] + " ") if info and info.get("number") else ""
        lines.append((num + (node.get("title") or "")).strip())
    _walk(content, visit)
    if len(lines) > max_lines:
        lines = lines[:max_lines] + ["… (%d more sections)" % (len(lines) - max_lines)]
    return "\n".join(lines)


def project_summary(conn, prow):
    if not prow:
        return ""
    docs = conn.execute("SELECT title FROM documents WHERE project_id=? ORDER BY position",
                        (prow["id"],)).fetchall()
    titles = ", ".join(d["title"] for d in docs)
    desc = (prow["description"] or "").strip()
    s = "Project: " + prow["name"]
    if desc:
        s += "\n" + desc
    if titles:
        s += "\nDocuments: " + titles
    return s


def document_summary(row):
    if not row:
        return ""
    meta = doc_meta(row)
    head = "Document: " + (row["title"] or "")
    if meta.get("subtitle"):
        head += " — " + meta["subtitle"]
    return head + "\nOutline:\n" + outline(doc_content(row))
