"""Self-contained HTML export, driven by the shared resolver.

Produces a single styled HTML file (images embedded as data URIs, model diagrams
inline as SVG, a clickable contents list, and resolved cross-reference links).
Also the basis for PDF export.
"""
import html as _h

from web.shared import render_model as rm

CSS = """
:root{--ink:#23221f;--soft:#5f5e5a;--line:#d9d6cd;--accent:#0f6e56;--accentbg:#e1f5ee;}
*{box-sizing:border-box;}
body{font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:var(--ink);max-width:8.5in;margin:0 auto;padding:0 0.9in 1in;line-height:1.6;font-size:11.5pt;}
h1,h2,h3,h4{font-family:inherit;color:#161513;line-height:1.25;margin:1.4em 0 .5em;}
h1{font-size:20pt;} h2{font-size:16pt;} h3{font-size:13.5pt;} h4{font-size:12pt;}
a{color:var(--accent);text-decoration:none;} a:hover{text-decoration:underline;}
.title-page{text-align:center;padding:2.2in 0 1in;}
.title-page .doc-title{font-size:28pt;font-weight:700;margin:0 0 .3em;}
.title-page .sub{font-size:14pt;color:var(--soft);} .title-page .meta{color:var(--soft);margin-top:.2em;}
.tags{margin-top:1.2em;}
.tag{display:inline-block;background:var(--accentbg);color:#085041;border-radius:20px;padding:2px 11px;margin:2px;font-size:9.5pt;}
.toc{border:1px solid var(--line);border-radius:8px;padding:14px 20px;margin:1em 0 2em;}
.toc h2{margin:.2em 0 .6em;font-size:13pt;}
.toc ul{list-style:none;margin:0;padding-left:1em;} .toc>ul{padding-left:0;}
.toc li{margin:3px 0;} .toc .n{color:var(--soft);display:inline-block;min-width:2.6em;}
.rt p{margin:.5em 0;} .rt ul,.rt ol{margin:.5em 0 .5em 1.4em;}
.xref{font-weight:500;} .xref-broken{color:#a32d2d;font-style:italic;}
figure{margin:1.2em 0;text-align:center;} figure img,figure svg{max-width:100%;height:auto;border:1px solid var(--line);border-radius:6px;}
figcaption{color:var(--soft);font-style:italic;font-size:9.5pt;margin-top:.4em;}
table{border-collapse:collapse;width:100%;margin:0 auto;font-size:10.5pt;}
th,td{border:1px solid var(--line);padding:6px 10px;text-align:left;vertical-align:top;}
th{background:var(--accentbg);}
.placeholder{color:#8a8985;font-style:italic;}
.part-banner{margin:1.6em 0 .4em;padding:6px 12px;background:var(--accentbg);border-radius:6px;color:#085041;font-weight:600;}
@page{size:Letter;margin:0.9in;@bottom-center{content:counter(page);color:#888;font-size:9pt;}}
"""


def _esc(s):
    return _h.escape(str(s if s is not None else ""))


def render_rich(html, refmap, current_doc_id, cross_lookup, combined):
    if not html:
        return ""

    def repl(m):
        attrs = rm.parse_xref(m.group(0))
        text, anchor, doc_id = rm.resolve_xref(attrs, refmap, current_doc_id, cross_lookup)
        if text == "[broken reference]":
            return '<span class="xref xref-broken">%s</span>' % _esc(text)
        if anchor and (not doc_id or combined):
            return '<a class="xref" href="#%s">%s</a>' % (_esc(anchor), _esc(text))
        return '<span class="xref">%s</span>' % _esc(text)

    return rm.XREF_RE.sub(repl, html)


def _toc(content):
    out = ["<ul>"]

    def walk(items):
        for b in items:
            if b.get("type") != "section":
                continue
            num = b.get("_num", "")
            out.append('<li><span class="n">%s</span><a href="#sec-%s">%s</a>' % (
                _esc(num), _esc(b.get("id", "")), _esc(b.get("title", "Untitled"))))
            kids = [k for k in b.get("blocks", []) if k.get("type") == "section"]
            if kids:
                out.append("<ul>"); walk(b.get("blocks", [])); out.append("</ul>")
            out.append("</li>")

    walk(content)
    out.append("</ul>")
    return "".join(out)


def _body(doc_row, meta, content, refmap, asset_datauri, model_svg,
          tag_names, current_doc_id, cross_lookup, combined, part_banner=False):
    parts = []
    if part_banner:
        parts.append('<div class="part-banner">%s</div>' % _esc(doc_row["title"]))
    else:
        parts.append('<div class="title-page">')
        parts.append('<div class="doc-title">%s</div>' % _esc(doc_row["title"]))
        if meta.get("subtitle"):
            parts.append('<div class="sub">%s</div>' % _esc(meta["subtitle"]))
        for key in ("author", "version", "status", "date"):
            if meta.get(key):
                parts.append('<div class="meta">%s: %s</div>' % (key.capitalize(), _esc(meta[key])))
        if tag_names:
            parts.append('<div class="tags">' + "".join(
                '<span class="tag">%s</span>' % _esc(t) for t in tag_names) + "</div>")
        parts.append("</div>")
        parts.append('<nav class="toc"><h2>Contents</h2>%s</nav>' % _toc(content))

    def walk(items, depth):
        for b in items:
            t = b.get("type")
            bid = b.get("id", "")
            if t == "section":
                lvl = min(max(depth, 1), 4)
                num = b.get("_num", "")
                parts.append('<h%d id="sec-%s">%s %s</h%d>' % (
                    lvl, _esc(bid), _esc(num), _esc(b.get("title", "Untitled")), lvl))
                walk(b.get("blocks", []), depth + 1)
            elif t == "rich_text":
                parts.append('<div class="rt">%s</div>' % render_rich(
                    b.get("html", ""), refmap, current_doc_id, cross_lookup, combined))
            elif t in ("image", "model"):
                r = refmap.get(bid, {})
                cap = b.get("caption", "") or r.get("title", "")
                inner = None
                if t == "image":
                    uri = asset_datauri(b.get("asset_id"))
                    if uri:
                        inner = '<img src="%s" alt="">' % uri
                else:
                    svg = model_svg(b.get("model_id"))
                    if svg:
                        inner = svg
                if inner is None:
                    inner = '<div class="placeholder">(diagram to be added)</div>'
                label = ("Figure %s." % r.get("number", "")) if r else ""
                parts.append('<figure id="fig-%s">%s<figcaption>%s %s</figcaption></figure>' % (
                    _esc(bid), inner, _esc(label), _esc(cap)))
            elif t == "table":
                r = refmap.get(bid, {})
                cols = b.get("columns", []); rows = b.get("rows", [])
                th = "".join("<th>%s</th>" % _esc(c) for c in cols)
                trs = ""
                for row in rows:
                    tds = "".join("<td>%s</td>" % _esc(row[i] if i < len(row) else "")
                                  for i in range(len(cols)))
                    trs += "<tr>%s</tr>" % tds
                label = ("Table %s." % r.get("number", "")) if r else ""
                cap = b.get("caption", "")
                parts.append(
                    '<figure id="tbl-%s"><table><thead><tr>%s</tr></thead><tbody>%s</tbody></table>'
                    '<figcaption>%s %s</figcaption></figure>' % (
                        _esc(bid), th, trs, _esc(label), _esc(cap)))

    walk(content, 1)
    return "".join(parts)


def _wrap(title, body):
    return ("<!DOCTYPE html><html lang=\"en\"><head><meta charset=\"utf-8\">"
            "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">"
            "<title>%s</title><style>%s</style></head><body>%s</body></html>") % (
        _esc(title), CSS, body)


def build_html(doc_row, meta, content, asset_datauri, model_svg, tag_names,
               cross_lookup=None):
    refmap = rm.resolve(content)
    body = _body(doc_row, meta, content, refmap, asset_datauri, model_svg,
                 tag_names, doc_row["id"], cross_lookup, combined=False)
    return _wrap(doc_row["title"], body)


def build_project_html(project, docs):
    """docs: list of dicts {row, meta, content, asset_datauri, model_svg, tags}."""
    combined_refmap = {}
    titles = {}
    for d in docs:
        rmp = rm.resolve(d["content"])
        d["refmap"] = rmp
        combined_refmap.update(rmp)
        titles[d["row"]["id"]] = d["row"]["title"]

    def cross_lookup(doc_id):
        if doc_id in titles:
            for d in docs:
                if d["row"]["id"] == doc_id:
                    return {"title": titles[doc_id], "refmap": d["refmap"]}
        return None

    sections = ['<div class="title-page"><div class="doc-title">%s</div>'
                '<div class="sub">%s</div></div>' % (_esc(project["name"]),
                                                     _esc(project.get("description", "")))]
    for d in docs:
        sections.append(_body(d["row"], d["meta"], d["content"], combined_refmap,
                              d["asset_datauri"], d["model_svg"], d["tags"],
                              d["row"]["id"], cross_lookup, combined=True, part_banner=True))
    return _wrap(project["name"], "".join(sections))
