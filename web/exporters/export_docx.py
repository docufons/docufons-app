"""Render a document (or whole project) to a professional .docx.

Applies the docx skill's rules in python-docx form: US-Letter pages, built-in
heading styles (so the auto-TOC works), real list numbering, dual-width tables
with CLEAR shading, embedded images, and a page-number footer. Section numbers
and figure/table numbers come from the shared resolver, and cross-references
become internal hyperlinks to bookmarks.
"""
import io
import os
from html.parser import HTMLParser

from docx import Document
from docx.shared import Pt, Inches, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.opc.constants import RELATIONSHIP_TYPE as RT

from web.shared import render_model as rm

_BM = [0]


# ------------------------------------------------------------- docx plumbing
def _set_page(section):
    section.page_width = Inches(8.5)
    section.page_height = Inches(11)
    for m in ("top_margin", "bottom_margin", "left_margin", "right_margin"):
        setattr(section, m, Inches(1))


def _base_styles(doc):
    normal = doc.styles["Normal"]
    normal.font.name = "Arial"
    normal.font.size = Pt(11)
    for i, size in [(1, 18), (2, 15), (3, 13), (4, 12)]:
        try:
            st = doc.styles["Heading %d" % i]
            st.font.name = "Arial"
            st.font.size = Pt(size)
            st.font.color.rgb = RGBColor(0x1A, 0x1A, 0x1A)
        except KeyError:
            pass


def _add_field(paragraph, instr):
    run = paragraph.add_run()
    b = OxmlElement("w:fldChar"); b.set(qn("w:fldCharType"), "begin")
    it = OxmlElement("w:instrText"); it.set(qn("xml:space"), "preserve"); it.text = instr
    sep = OxmlElement("w:fldChar"); sep.set(qn("w:fldCharType"), "separate")
    end = OxmlElement("w:fldChar"); end.set(qn("w:fldCharType"), "end")
    for el in (b, it, sep, end):
        run._r.append(el)


def _add_toc(doc):
    p = doc.add_paragraph()
    run = p.add_run()
    b = OxmlElement("w:fldChar")
    b.set(qn("w:fldCharType"), "begin")
    b.set(qn("w:dirty"), "true")
    it = OxmlElement("w:instrText"); it.set(qn("xml:space"), "preserve")
    it.text = 'TOC \\o "1-4" \\h \\z \\u'
    sep = OxmlElement("w:fldChar"); sep.set(qn("w:fldCharType"), "separate")
    t = OxmlElement("w:t")
    t.text = "Update this field (select all, press F9) to build the table of contents."
    end = OxmlElement("w:fldChar"); end.set(qn("w:fldCharType"), "end")
    run._r.append(b); run._r.append(it); run._r.append(sep)
    run2 = p.add_run(); run2._r.append(t)
    run3 = p.add_run(); run3._r.append(end)


def _enable_update_fields(doc):
    settings = doc.settings.element
    zoom = settings.find(qn("w:zoom"))
    if zoom is not None and zoom.get(qn("w:percent")) is None:
        zoom.set(qn("w:percent"), "100")
    el = OxmlElement("w:updateFields"); el.set(qn("w:val"), "true")
    compat = settings.find(qn("w:compat"))
    if compat is not None:
        compat.addprevious(el)
    else:
        settings.append(el)


def _footer_page_numbers(doc):
    footer = doc.sections[0].footer
    p = footer.paragraphs[0]
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    _add_field(p, "PAGE")


def _add_hyperlink(paragraph, url, text):
    part = paragraph.part
    r_id = part.relate_to(url, RT.HYPERLINK, is_external=True)
    link = OxmlElement("w:hyperlink"); link.set(qn("r:id"), r_id)
    run = OxmlElement("w:r")
    rpr = OxmlElement("w:rPr")
    color = OxmlElement("w:color"); color.set(qn("w:val"), "0563C1"); rpr.append(color)
    u = OxmlElement("w:u"); u.set(qn("w:val"), "single"); rpr.append(u)
    run.append(rpr)
    t = OxmlElement("w:t"); t.set(qn("xml:space"), "preserve"); t.text = text
    run.append(t); link.append(run)
    paragraph._p.append(link)


def _add_internal_link(paragraph, anchor, text):
    link = OxmlElement("w:hyperlink"); link.set(qn("w:anchor"), anchor)
    run = OxmlElement("w:r")
    rpr = OxmlElement("w:rPr")
    color = OxmlElement("w:color"); color.set(qn("w:val"), "0563C1"); rpr.append(color)
    u = OxmlElement("w:u"); u.set(qn("w:val"), "single"); rpr.append(u)
    run.append(rpr)
    t = OxmlElement("w:t"); t.set(qn("xml:space"), "preserve"); t.text = text
    run.append(t); link.append(run)
    paragraph._p.append(link)


def _add_bookmark(paragraph, name):
    _BM[0] += 1
    bid = str(_BM[0])
    start = OxmlElement("w:bookmarkStart"); start.set(qn("w:id"), bid); start.set(qn("w:name"), name)
    end = OxmlElement("w:bookmarkEnd"); end.set(qn("w:id"), bid)
    p = paragraph._p
    if p.pPr is not None:
        p.pPr.addnext(start)
    else:
        p.insert(0, start)
    p.append(end)


def _png_size(path):
    try:
        with open(path, "rb") as f:
            head = f.read(24)
        if head[:8] == b"\x89PNG\r\n\x1a\n":
            return int.from_bytes(head[16:20], "big"), int.from_bytes(head[20:24], "big")
    except OSError:
        pass
    return None


# ------------------------------------------------------------- rich text
class _RichText(HTMLParser):
    def __init__(self, doc, refmap, current_doc_id, cross_lookup):
        super().__init__(convert_charrefs=True)
        self.doc = doc
        self.refmap = refmap or {}
        self.current_doc_id = current_doc_id
        self.cross_lookup = cross_lookup
        self.para = None
        self.bold = self.ital = self.under = self.mono = False
        self.list_stack = []
        self.link = None
        self.link_text = ""
        self.xref = None
        self.xref_text = ""

    def _new_para(self, style=None):
        self.para = self.doc.add_paragraph(style=style)

    def _run(self, text):
        if not text:
            return
        if self.para is None:
            self._new_para()
        r = self.para.add_run(text)
        r.bold = self.bold or None
        r.italic = self.ital or None
        r.underline = self.under or None
        if self.mono:
            r.font.name = "Consolas"
        return r

    def handle_starttag(self, tag, attrs):
        d = dict(attrs)
        if tag == "span" and d.get("class") == "xref":
            self.xref = {"id": d.get("data-ref-id", ""), "kind": d.get("data-ref-kind", ""),
                         "doc": d.get("data-ref-doc", "")}
            self.xref_text = ""
            return
        if self.xref is not None:
            return
        if tag in ("b", "strong"):
            self.bold = True
        elif tag in ("i", "em"):
            self.ital = True
        elif tag == "u":
            self.under = True
        elif tag == "code":
            self.mono = True
        elif tag == "br":
            if self.para is None:
                self._new_para()
            self.para.add_run().add_break()
        elif tag in ("ul", "ol"):
            self.list_stack.append("List Bullet" if tag == "ul" else "List Number")
        elif tag == "li":
            self._new_para(self.list_stack[-1] if self.list_stack else None)
        elif tag in ("p", "div", "h1", "h2", "h3", "h4"):
            self._new_para()
            self.bold = tag.startswith("h")
        elif tag == "a":
            self.link = d.get("href", "")
            self.link_text = ""

    def handle_endtag(self, tag):
        if tag == "span" and self.xref is not None:
            text, anchor, doc_id = rm.resolve_xref(self.xref, self.refmap,
                                                   self.current_doc_id, self.cross_lookup)
            if self.para is None:
                self._new_para()
            if anchor and not doc_id:
                _add_internal_link(self.para, anchor, text)
            else:
                r = self.para.add_run(text)
                if text == "[broken reference]":
                    r.italic = True; r.font.color.rgb = RGBColor(0xA3, 0x2D, 0x2D)
                else:
                    r.bold = True
            self.xref = None; self.xref_text = ""
            return
        if self.xref is not None:
            return
        if tag in ("b", "strong"):
            self.bold = False
        elif tag in ("i", "em"):
            self.ital = False
        elif tag == "u":
            self.under = False
        elif tag == "code":
            self.mono = False
        elif tag in ("ul", "ol") and self.list_stack:
            self.list_stack.pop()
        elif tag in ("h1", "h2", "h3", "h4"):
            self.bold = False
        elif tag == "a":
            if self.para is None:
                self._new_para()
            if self.link:
                _add_hyperlink(self.para, self.link, self.link_text or self.link)
            else:
                self._run(self.link_text)
            self.link = None
            self.link_text = ""

    def handle_data(self, data):
        if self.xref is not None:
            self.xref_text += data
        elif self.link is not None:
            self.link_text += data
        else:
            self._run(data)


def _add_rich_text(doc, html, refmap, current_doc_id, cross_lookup):
    if not html or not html.strip():
        return
    _RichText(doc, refmap, current_doc_id, cross_lookup).feed(html)


# ------------------------------------------------------------- tables
def _set_cell_bg(cell, hex_fill):
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), hex_fill)
    cell._tc.get_or_add_tcPr().append(shd)


def _add_table(doc, columns, rows):
    ncol = max(1, len(columns))
    total = 9360
    colw = total // ncol
    table = doc.add_table(rows=1, cols=ncol)
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.style = "Table Grid"
    table.autofit = False
    table.width = Inches(6.5)
    hdr = table.rows[0].cells
    for i, c in enumerate(columns):
        hdr[i].width = Inches(colw / 1440)
        _set_cell_bg(hdr[i], "E6F1FB")
        run = hdr[i].paragraphs[0].add_run(str(c))
        run.bold = True
    for row in rows:
        cells = table.add_row().cells
        for i in range(ncol):
            cells[i].width = Inches(colw / 1440)
            cells[i].text = str(row[i]) if i < len(row) else ""


# ------------------------------------------------------------- figures/captions
def _caption(doc, label, text, anchor=None):
    p = doc.add_paragraph(); p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    if anchor:
        _add_bookmark(p, anchor)
    run = p.add_run((label + " " + text).strip())
    run.italic = True
    run.font.size = Pt(9)
    run.font.color.rgb = RGBColor(0x5F, 0x5E, 0x5A)


def _embed_image(doc, path, caption, number, anchor):
    p = doc.add_paragraph(); p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    placed = False
    if path and os.path.exists(path):
        size = _png_size(path)
        width = Inches(6.0)
        if size:
            width = Inches(min(6.0, size[0] / 96.0))
        try:
            p.add_run().add_picture(path, width=width)
            placed = True
        except Exception:
            placed = False
    if placed:
        _caption(doc, "Figure %s." % number, caption or "", anchor)
        return
    # missing or unreadable image — degrade to a placeholder, keep the bookmark here
    if anchor:
        _add_bookmark(p, anchor)
    run = p.add_run("(diagram to be added)")
    run.italic = True; run.font.size = Pt(9)
    run.font.color.rgb = RGBColor(0x8A, 0x89, 0x85)


# ------------------------------------------------------------- walk
def _heading(doc, text, depth, anchor):
    p = doc.add_heading(text, level=min(max(depth, 1), 4))
    if anchor:
        _add_bookmark(p, anchor)


def _walk(doc, blocks, depth, refmap, model_lookup, image_lookup, current_doc_id, cross_lookup):
    for b in blocks:
        t = b.get("type")
        bid = b.get("id", "")
        r = refmap.get(bid, {})
        if t == "section":
            num = b.get("_num", "")
            title = b.get("title", "Untitled section")
            _heading(doc, (num + " " + title).strip(), depth, "sec-" + bid)
            _walk(doc, b.get("blocks", []), depth + 1, refmap, model_lookup,
                  image_lookup, current_doc_id, cross_lookup)
        elif t == "rich_text":
            _add_rich_text(doc, b.get("html", ""), refmap, current_doc_id, cross_lookup)
        elif t == "image":
            path, cap = image_lookup(b.get("asset_id"))
            _embed_image(doc, path, b.get("caption") or cap, r.get("number", ""), "fig-" + bid)
        elif t == "model":
            path, mtitle = model_lookup(b.get("model_id"))
            _embed_image(doc, path, b.get("caption") or mtitle, r.get("number", ""), "fig-" + bid)
        elif t == "table":
            _add_table(doc, b.get("columns", []), b.get("rows", []))
            _caption(doc, "Table %s." % r.get("number", ""), b.get("caption", ""), "tbl-" + bid)


def _title_page(doc, title, meta, tag_names=None):
    title_p = doc.add_paragraph(); title_p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    tr = title_p.add_run(title); tr.bold = True; tr.font.size = Pt(26)
    for key in ("subtitle", "author", "version", "status", "date"):
        val = meta.get(key)
        if val:
            mp = doc.add_paragraph(); mp.alignment = WD_ALIGN_PARAGRAPH.CENTER
            label = key.capitalize() + ": " if key != "subtitle" else ""
            run = mp.add_run(label + str(val))
            run.font.size = Pt(12) if key == "subtitle" else Pt(10)
    if tag_names:
        tp = doc.add_paragraph(); tp.alignment = WD_ALIGN_PARAGRAPH.CENTER
        run = tp.add_run("Tags: " + ", ".join(tag_names)); run.font.size = Pt(9)
        run.font.color.rgb = RGBColor(0x5F, 0x5E, 0x5A)


def build_docx(doc_row, meta, content, model_lookup, image_lookup,
               cross_lookup=None, tag_names=None):
    _BM[0] = 0
    refmap = rm.resolve(content)
    docx = Document()
    _set_page(docx.sections[0])
    _base_styles(docx)
    _title_page(docx, doc_row["title"], meta, tag_names)
    docx.add_page_break()
    h = docx.add_paragraph(); h.add_run("Table of contents").bold = True
    _add_toc(docx)
    docx.add_page_break()
    _walk(docx, content, 1, refmap, model_lookup, image_lookup, doc_row["id"], cross_lookup)
    _footer_page_numbers(docx)
    _enable_update_fields(docx)
    buf = io.BytesIO(); docx.save(buf); buf.seek(0)
    return buf


def build_project_docx(project, docs):
    """docs: list of {row, meta, content, model_lookup, image_lookup, tags}."""
    _BM[0] = 0
    combined = {}
    titles = {}
    for d in docs:
        d["refmap"] = rm.resolve(d["content"])
        combined.update(d["refmap"])
        titles[d["row"]["id"]] = d["row"]["title"]

    def cross_lookup(doc_id):
        for d in docs:
            if d["row"]["id"] == doc_id:
                return {"title": titles[doc_id], "refmap": d["refmap"]}
        return None

    docx = Document()
    _set_page(docx.sections[0])
    _base_styles(docx)
    _title_page(docx, project["name"], {"subtitle": project.get("description", "")})
    docx.add_page_break()
    h = docx.add_paragraph(); h.add_run("Table of contents").bold = True
    _add_toc(docx)

    for d in docs:
        docx.add_page_break()
        banner = docx.add_paragraph(); banner.alignment = WD_ALIGN_PARAGRAPH.CENTER
        run = banner.add_run(d["row"]["title"]); run.bold = True; run.font.size = Pt(16)
        _walk(docx, d["content"], 1, combined, d["model_lookup"], d["image_lookup"],
              d["row"]["id"], cross_lookup)

    _footer_page_numbers(docx)
    _enable_update_fields(docx)
    buf = io.BytesIO(); docx.save(buf); buf.seek(0)
    return buf
