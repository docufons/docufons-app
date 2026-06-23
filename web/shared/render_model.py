"""Shared document resolver for DocuFons (Phase 2).

One traversal of a document's block tree produces:
  * computed section numbers (1, 1.1, A ...) attached as ``_num`` on section blocks,
  * sequential figure / table numbers (document order),
  * a reference map ``{block_id: {kind, number, label, title, anchor}}`` used by
    cross-references and every exporter,
and helpers to extract plain text for search and to resolve cross-reference chips.
"""
import re
from html.parser import HTMLParser


def letter(n):
    s = ""
    while n > 0:
        n, r = divmod(n - 1, 26)
        s = chr(65 + r) + s
    return s


def resolve(content):
    """Walk ``content`` once. Mutates section blocks with ``_num`` and returns a
    reference map keyed by block id."""
    refmap = {}
    counters = {"n": 0, "a": 0, "fig": 0, "tbl": 0}

    def walk(items, prefix, mode):
        child = 0
        for b in items:
            t = b.get("type")
            bid = b.get("id", "")
            if t == "section":
                numbering = b.get("numbering", "auto")
                title = b.get("title", "")
                if mode == "none" or numbering == "none":
                    b["_num"] = ""
                    refmap[bid] = {"kind": "section", "number": "", "label": "this section",
                                   "title": title, "anchor": "sec-" + bid}
                    walk(b.get("blocks", []), "", "none")
                elif prefix == "" and numbering == "appendix":
                    counters["a"] += 1
                    lab = letter(counters["a"]); b["_num"] = lab
                    refmap[bid] = {"kind": "section", "number": lab, "label": "Appendix " + lab,
                                   "title": title, "anchor": "sec-" + bid}
                    walk(b.get("blocks", []), lab, "num")
                elif prefix == "":
                    counters["n"] += 1
                    lab = str(counters["n"]); b["_num"] = lab
                    refmap[bid] = {"kind": "section", "number": lab, "label": "Section " + lab,
                                   "title": title, "anchor": "sec-" + bid}
                    walk(b.get("blocks", []), lab, "num")
                else:
                    child += 1
                    lab = prefix + "." + str(child); b["_num"] = lab
                    refmap[bid] = {"kind": "section", "number": lab, "label": "Section " + lab,
                                   "title": title, "anchor": "sec-" + bid}
                    walk(b.get("blocks", []), lab, "num")
            elif t in ("image", "model"):
                counters["fig"] += 1
                n = str(counters["fig"])
                refmap[bid] = {"kind": "figure", "number": n, "label": "Figure " + n,
                               "title": b.get("caption", ""), "anchor": "fig-" + bid}
            elif t == "table":
                counters["tbl"] += 1
                n = str(counters["tbl"])
                refmap[bid] = {"kind": "table", "number": n, "label": "Table " + n,
                               "title": b.get("caption", ""), "anchor": "tbl-" + bid}

    walk(content, "", "num")
    return refmap


# --------------------------------------------------------------- cross-references
# Chip markup written by the editor:
#   <span class="xref" data-ref-id="ID" data-ref-kind="KIND" data-ref-doc="DOCID">label</span>
XREF_RE = re.compile(r'<span\b[^>]*\bclass="xref"[^>]*>.*?</span>', re.IGNORECASE | re.DOTALL)
_ATTR_RE = {
    "id": re.compile(r'data-ref-id="([^"]*)"'),
    "kind": re.compile(r'data-ref-kind="([^"]*)"'),
    "doc": re.compile(r'data-ref-doc="([^"]*)"'),
}


def parse_xref(tag_html):
    out = {}
    for k, rx in _ATTR_RE.items():
        m = rx.search(tag_html)
        out[k] = m.group(1) if m else ""
    return out


def resolve_xref(attrs, refmap, current_doc_id, cross_lookup=None):
    """Return (text, anchor, doc_id). doc_id is '' for a same-document link."""
    kind = attrs.get("kind", "")
    rid = attrs.get("id", "")
    rdoc = attrs.get("doc", "") or ""
    same_doc = (not rdoc) or rdoc == current_doc_id

    if kind == "document":
        if cross_lookup:
            info = cross_lookup(rid)
            if info:
                return info["title"], "", rid
        return "[broken reference]", "", ""

    if same_doc:
        r = refmap.get(rid)
        if r:
            return r["label"], r["anchor"], ""
        return "[broken reference]", "", ""

    # cross-document section/figure/table
    if cross_lookup:
        info = cross_lookup(rdoc)
        if info and rid in info["refmap"]:
            r = info["refmap"][rid]
            return "%s (%s)" % (r["label"], info["title"]), r["anchor"], rdoc
    return "[broken reference]", "", ""


# --------------------------------------------------------------- plain-text helpers
class _Stripper(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts = []

    def handle_data(self, d):
        self.parts.append(d)

    def text(self):
        return re.sub(r"\s+", " ", " ".join(self.parts)).strip()


def strip_html(html):
    if not html:
        return ""
    s = _Stripper(); s.feed(html or "")
    return s.text()


def iter_search_rows(document_id, project_id, doc_title, content, tag_names):
    """Yield (document_id, project_id, block_id, kind, doc_title, heading, body)."""
    yield (document_id, project_id, "", "doc", doc_title, doc_title,
           " ".join(tag_names or []))

    def walk(items):
        for b in items:
            t = b.get("type")
            bid = b.get("id", "")
            if t == "section":
                yield (document_id, project_id, bid, "section", doc_title,
                       b.get("title", ""), "")
                yield from walk(b.get("blocks", []))
            elif t == "rich_text":
                yield (document_id, project_id, bid, "rich_text", doc_title, "",
                       strip_html(b.get("html", "")))
            elif t == "table":
                cells = " ".join(str(c) for c in (b.get("columns") or []))
                for row in b.get("rows") or []:
                    cells += " " + " ".join(str(c) for c in row)
                yield (document_id, project_id, bid, "table", doc_title,
                       b.get("caption", ""), cells)
            elif t in ("image", "model"):
                yield (document_id, project_id, bid, t, doc_title,
                       b.get("caption", ""), "")

    yield from walk(content)


def strip_references(content):
    """Return a deep-ish copy with asset/model ids cleared — for saving templates."""
    import copy
    c = copy.deepcopy(content)

    def walk(items):
        for b in items:
            if b.get("type") == "image":
                b["asset_id"] = None
            elif b.get("type") == "model":
                b["model_id"] = None
                b["model_type"] = None
            elif b.get("type") == "section":
                walk(b.get("blocks", []))

    walk(c)
    return c


def new_ids(content, gen):
    """Assign fresh ids to every block (for template instantiation / duplication)."""
    def walk(items):
        for b in items:
            b["id"] = gen()
            if b.get("type") == "section":
                walk(b.get("blocks", []))
    walk(content)
    return content
