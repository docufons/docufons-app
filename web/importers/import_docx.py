"""Import a Word (.docx) document into the toolkit's section tree.

Walks the whole document in reading order, descending into table cells, so
headings authored inside tables are recovered as real sections. To stay correct
on heavily merged tables, cells are traversed as physical <w:tc> elements in
document order rather than through python-docx's merge-expanded grid view.

Tables that act as layout containers (they hold headings) are recursed into;
content tables become editable table blocks in the section body (columns kept,
rows blanked) and are also copied into the section's ``help`` as a reference
template. Guidance / instructional prose goes into ``help``.
"""
import io
import re
import uuid
from html import escape

from docx import Document
from docx.oxml.ns import qn
from docx.table import Table
from docx.text.paragraph import Paragraph

HEADING_RE = re.compile(r"Heading ([1-6])$")


def _new_id():
    return "b" + uuid.uuid4().hex[:10]


def _esc(s):
    return escape(str(s if s is not None else ""))


def _heading_level(p):
    style = p.style.name or ""
    m = HEADING_RE.match(style)
    if m:
        return int(m.group(1))
    s = style.lower()
    if s == "title" or s.startswith("toc"):
        return 0
    try:
        pPr = p._p.pPr
        if pPr is not None:
            ol = pPr.find(qn("w:outlineLvl"))
            if ol is not None:
                v = ol.get(qn("w:val"))
                if v is not None:
                    lvl = int(v) + 1
                    return lvl if 1 <= lvl <= 6 else 0
    except Exception:
        pass
    return 0


def _is_noise(style, text):
    s = (style or "").lower()
    if s.startswith("toc") or s == "table of figures" or s == "caption" or s == "title":
        return True
    if text.strip().lower() == "table of contents":
        return True
    return False


def _para_html(p):
    out = []
    for r in p.runs:
        t = r.text
        if not t:
            continue
        t = _esc(t)
        if r.bold:
            t = "<b>%s</b>" % t
        if r.italic:
            t = "<i>%s</i>" % t
        out.append(t)
    return ("".join(out)).strip() or _esc(p.text.strip())


def _blocks(el, parent):
    """Yield Paragraph / Table objects for the w:p and w:tbl children of el."""
    for ch in el.iterchildren():
        if ch.tag == qn("w:p"):
            yield Paragraph(ch, parent)
        elif ch.tag == qn("w:tbl"):
            yield Table(ch, parent)


def _cells(tbl_el):
    """Physical <w:tc> cells, each once, in document order."""
    for tr in tbl_el.iterchildren(qn("w:tr")):
        for tc in tr.iterchildren(qn("w:tc")):
            yield tc


def _has_heading(tbl_el, parent):
    for tc in _cells(tbl_el):
        for blk in _blocks(tc, parent):
            if isinstance(blk, Paragraph) and blk.text.strip() and _heading_level(blk) > 0:
                return True
            if isinstance(blk, Table) and _has_heading(blk._tbl, parent):
                return True
    return False


def _grid(tbl_el):
    grid = []
    for tr in tbl_el.iterchildren(qn("w:tr")):
        row = []
        for tc in tr.iterchildren(qn("w:tc")):
            txt = " ".join(Paragraph(p, None).text for p in tc.iterchildren(qn("w:p"))).strip()
            row.append(txt)
        if row:
            grid.append(row)
    return grid


def _numbering_for(title, seen_h1):
    t = title.strip()
    if re.match(r"^appendix\b", t, re.I) or t.lower() == "appendices":
        return "none"
    if not seen_h1:
        return "none"
    return "auto"


def build_tree(doc):
    root = []
    stack = []
    state = {"seen_h1": False, "cur": None, "list_buf": [], "last_heading": None}

    def flush_list():
        if state["list_buf"] and state["cur"] is not None:
            state["cur"]["help"] += "<ul>" + "".join("<li>%s</li>" % x for x in state["list_buf"]) + "</ul>"
        state["list_buf"] = []

    def add_heading(level, text):
        norm = (level, re.sub(r"\s+", " ", text).strip().lower())
        if state["last_heading"] == norm:
            return
        state["last_heading"] = norm
        if level == 1:
            state["seen_h1"] = True
        node = {"id": _new_id(), "type": "section", "title": text,
                "numbering": _numbering_for(text, state["seen_h1"]), "help": "", "blocks": []}
        while stack and stack[-1][0] >= level:
            stack.pop()
        (stack[-1][1]["blocks"] if stack else root).append(node)
        stack.append((level, node))
        state["cur"] = node

    def add_content_table(tbl_el):
        if state["cur"] is None:
            return
        flush_list(); state["last_heading"] = None
        grid = _grid(tbl_el)
        if not grid:
            return
        cols = grid[0]
        ncols = len(cols)
        if ncols < 2:
            for r in grid:
                for cell in r:
                    if cell.strip():
                        state["cur"]["help"] += "<p>%s</p>" % _esc(cell.strip())
            return
        data = grid[1:]
        blank = [["" for _ in range(ncols)] for _ in data] or [["" for _ in range(ncols)]]
        state["cur"]["blocks"].append(
            {"id": _new_id(), "type": "table", "columns": cols, "rows": blank, "caption": ""})
        th = "".join("<th>%s</th>" % _esc(c) for c in cols)
        trs = "".join("<tr>%s</tr>" % "".join("<td>%s</td>" % _esc(x) for x in r) for r in data)
        state["cur"]["help"] += ('<p class="help-format">Template format:</p>'
                                 '<table><thead><tr>%s</tr></thead><tbody>%s</tbody></table>' % (th, trs))

    def walk(blocks):
        for item in blocks:
            if isinstance(item, Table):
                if _has_heading(item._tbl, doc):
                    for tc in _cells(item._tbl):
                        walk(_blocks(tc, doc))
                else:
                    add_content_table(item._tbl)
                continue
            p = item
            style = p.style.name or ""
            text = p.text.strip()
            lvl = _heading_level(p)
            if lvl > 0 and text:
                flush_list(); add_heading(lvl, text)
                continue
            if not text or _is_noise(style, text) or state["cur"] is None:
                continue
            html = _para_html(p)
            if not html:
                continue
            if "list" in style.lower():
                state["list_buf"].append(html)
            else:
                flush_list(); state["last_heading"] = None
                state["cur"]["help"] += "<p>%s</p>" % html

    walk(_blocks(doc.element.body, doc))
    flush_list()
    return root


def build_tree_from_path(path):
    return build_tree(Document(path))


def build_tree_from_bytes(data):
    return build_tree(Document(io.BytesIO(data)))


def count_sections(content):
    n = 0
    for b in content:
        if b.get("type") == "section":
            n += 1 + count_sections(b.get("blocks", []))
    return n
