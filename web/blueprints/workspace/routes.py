"""Workspace blueprint — EA authoring routes (projects, documents, models, exports)."""
import base64
import binascii
import json
import mimetypes
import os
import xml.etree.ElementTree as ET

from flask import (render_template, request, jsonify, abort,
                   send_file, Response, Blueprint)

from web.shared import db
from web.shared import search
from web.importers import import_docx
from web.shared import render_model as rm
from web.exporters.export_docx import build_docx, build_project_docx
from web.exporters.export_html import build_html, build_project_html
from web.exporters.export_pdf import html_to_pdf, PdfUnavailable

from . import bp


MAX_IMAGE_BYTES = 12 * 1024 * 1024
MAX_SVG_BYTES = 2 * 1024 * 1024


def _image_type(raw):
    if raw.startswith(b"\x89PNG\r\n\x1a\n"):
        return ".png", "image/png"
    if raw.startswith(b"\xff\xd8\xff"):
        return ".jpg", "image/jpeg"
    if raw.startswith((b"GIF87a", b"GIF89a")):
        return ".gif", "image/gif"
    if len(raw) >= 12 and raw[:4] == b"RIFF" and raw[8:12] == b"WEBP":
        return ".webp", "image/webp"
    return None


def _safe_svg(value):
    if not isinstance(value, str) or not value.strip():
        return ""
    if len(value.encode("utf-8")) > MAX_SVG_BYTES:
        return ""
    try:
        root = ET.fromstring(value)
    except ET.ParseError:
        return ""
    local = lambda name: name.rsplit("}", 1)[-1].lower()
    if local(root.tag) != "svg":
        return ""
    blocked = {"script", "foreignobject", "iframe", "object", "embed", "audio", "video"}
    for element in root.iter():
        if local(element.tag) in blocked:
            return ""
        for key, raw in element.attrib.items():
            name, attr = local(key), str(raw).strip().lower()
            if name.startswith("on") or "javascript:" in attr or "data:text/html" in attr:
                return ""
        if element.text and ("javascript:" in element.text.lower() or "@import" in element.text.lower()):
            return ""
    return value


# ===================================================================== helpers
def _load_doc(conn, did):
    return conn.execute("SELECT * FROM documents WHERE id=?", (did,)).fetchone()


def _doc_tag_names(conn, did):
    rows = conn.execute(
        "SELECT t.name FROM tags t JOIN document_tags dt ON dt.tag_id=t.id "
        "WHERE dt.document_id=? ORDER BY t.name", (did,)).fetchall()
    return [r["name"] for r in rows]


def _project_lookups(conn, project_id):
    models = {m["id"]: m for m in
              conn.execute("SELECT * FROM models WHERE project_id=?", (project_id,)).fetchall()}
    assets = {a["id"]: a for a in
              conn.execute("SELECT * FROM assets WHERE project_id=?", (project_id,)).fetchall()}

    def model_lookup(mid):
        m = models.get(mid)
        return (m["preview_png"], m["title"]) if m else (None, "")

    def image_lookup(aid):
        a = assets.get(aid)
        return (a["file_path"], a["original_name"] or "") if a else (None, "")

    def asset_datauri(aid):
        a = assets.get(aid)
        if not a or not a["file_path"] or not os.path.exists(a["file_path"]):
            return None
        mime = a["mime"] or mimetypes.guess_type(a["file_path"])[0] or "image/png"
        with open(a["file_path"], "rb") as f:
            b64 = base64.b64encode(f.read()).decode()
        return "data:%s;base64,%s" % (mime, b64)

    def model_svg(mid):
        m = models.get(mid)
        return (m["preview_svg"] or None) if m else None

    return model_lookup, image_lookup, asset_datauri, model_svg


def _cross_lookup_factory(conn):
    cache = {}

    def lookup(doc_id):
        if doc_id in cache:
            return cache[doc_id]
        row = _load_doc(conn, doc_id)
        if not row:
            cache[doc_id] = None
            return None
        content = json.loads(row["content_json"] or "[]")
        refmap = rm.resolve(content)
        cache[doc_id] = {"title": row["title"], "refmap": refmap}
        return cache[doc_id]

    return lookup


def _reindex(conn, did):
    row = _load_doc(conn, did)
    if not row:
        return
    content = json.loads(row["content_json"] or "[]")
    search.reindex_document(conn, did, row["project_id"], row["title"], content,
                            _doc_tag_names(conn, did))


# --------------------------------------------------------------------- pages
@bp.route("/")
def page_landing():
    return render_template("landing_page.html")


@bp.route("/workspace")
def page_projects():
    return render_template("projects.html")


@bp.route("/projects/<pid>")
def page_project(pid):
    conn = db.get_db()
    row = conn.execute("SELECT * FROM projects WHERE id=?", (pid,)).fetchone()
    conn.close()
    if not row:
        abort(404)
    return render_template("project.html", project=dict(row))


@bp.route("/documents/<did>")
def page_document(did):
    conn = db.get_db()
    row = _load_doc(conn, did)
    conn.close()
    if not row:
        abort(404)
    return render_template("document.html", document=dict(row))


# ------------------------------------------------------------------ projects
@bp.route("/api/projects", methods=["GET"])
def projects_list():
    conn = db.get_db()
    rows = conn.execute("SELECT * FROM projects ORDER BY updated_at DESC").fetchall()
    conn.close()
    return jsonify([dict(r) for r in rows])


@bp.route("/api/projects", methods=["POST"])
def projects_create():
    data = request.get_json(force=True, silent=True) or {}
    pid = db.new_id("prj")
    conn = db.get_db()
    conn.execute(
        "INSERT INTO projects(id,name,description,created_at,updated_at) VALUES (?,?,?,?,?)",
        (pid, data.get("name") or "Untitled project", data.get("description", ""),
         db.now(), db.now()))
    conn.commit(); conn.close()
    return jsonify({"id": pid})


@bp.route("/api/projects/<pid>", methods=["PATCH"])
def projects_update(pid):
    data = request.get_json(force=True, silent=True) or {}
    conn = db.get_db()
    conn.execute("UPDATE projects SET name=?, description=?, updated_at=? WHERE id=?",
                 (data.get("name", "Untitled project"), data.get("description", ""),
                  db.now(), pid))
    conn.commit(); conn.close()
    return jsonify({"ok": True})


@bp.route("/api/projects/<pid>", methods=["DELETE"])
def projects_delete(pid):
    conn = db.get_db()
    dids = [r["id"] for r in conn.execute("SELECT id FROM documents WHERE project_id=?", (pid,)).fetchall()]
    for did in dids:
        conn.execute("DELETE FROM document_versions WHERE document_id=?", (did,))
        conn.execute("DELETE FROM document_tags WHERE document_id=?", (did,))
    search.remove_project(conn, pid)
    conn.execute("DELETE FROM documents WHERE project_id=?", (pid,))
    conn.execute("DELETE FROM models WHERE project_id=?", (pid,))
    conn.execute("DELETE FROM assets WHERE project_id=?", (pid,))
    conn.execute("DELETE FROM projects WHERE id=?", (pid,))
    conn.commit(); conn.close()
    return jsonify({"ok": True})


# ----------------------------------------------------------------- documents
@bp.route("/api/projects/<pid>/documents", methods=["GET"])
def documents_list(pid):
    conn = db.get_db()
    rows = conn.execute(
        "SELECT id,title,position,updated_at FROM documents WHERE project_id=? "
        "ORDER BY position, created_at", (pid,)).fetchall()
    out = []
    for r in rows:
        d = dict(r)
        d["tags"] = _doc_tag_names(conn, r["id"])
        out.append(d)
    conn.close()
    return jsonify(out)


@bp.route("/api/projects/<pid>/documents", methods=["POST"])
def documents_create(pid):
    data = request.get_json(force=True, silent=True) or {}
    did = db.new_id("doc")
    content, meta, title = [], {}, data.get("title") or "Untitled document"
    tid = data.get("template_id")
    conn = db.get_db()
    if tid:
        t = conn.execute("SELECT * FROM templates WHERE id=?", (tid,)).fetchone()
        if t:
            content = rm.new_ids(json.loads(t["content_json"] or "[]"),
                                 lambda: db.new_id("b"))
            meta = json.loads(t["meta_json"] or "{}")
    conn.execute(
        "INSERT INTO documents(id,project_id,title,content_json,meta_json,position,"
        "created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)",
        (did, pid, title, json.dumps(content), json.dumps(meta), 0, db.now(), db.now()))
    _reindex(conn, did)
    conn.commit(); conn.close()
    return jsonify({"id": did})


@bp.route("/api/projects/<pid>/documents/import", methods=["POST"])
def documents_import(pid):
    if "file" not in request.files:
        abort(400, "no file")
    f = request.files["file"]
    try:
        content = import_docx.build_tree_from_bytes(f.read())
    except Exception as e:
        return Response("Could not read that .docx: %s" % e, status=400, mimetype="text/plain")
    title = os.path.splitext(os.path.basename(f.filename or ""))[0] or "Imported document"
    did = db.new_id("doc")
    conn = db.get_db()
    conn.execute(
        "INSERT INTO documents(id,project_id,title,content_json,meta_json,position,"
        "created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)",
        (did, pid, title, json.dumps(content), json.dumps({}), 0, db.now(), db.now()))
    _reindex(conn, did)
    conn.commit(); conn.close()
    return jsonify({"id": did, "title": title})


@bp.route("/api/documents/<did>", methods=["GET"])
def documents_get(did):
    conn = db.get_db()
    row = _load_doc(conn, did)
    if not row:
        conn.close(); abort(404)
    d = dict(row)
    d["content"] = json.loads(d.pop("content_json") or "[]")
    d["meta"] = json.loads(d.pop("meta_json") or "{}")
    d["tags"] = _doc_tag_names(conn, did)
    conn.close()
    return jsonify(d)


@bp.route("/api/documents/<did>", methods=["PUT"])
def documents_save(did):
    data = request.get_json(force=True, silent=True) or {}
    conn = db.get_db()
    conn.execute(
        "UPDATE documents SET title=?, content_json=?, meta_json=?, updated_at=? WHERE id=?",
        (data.get("title", "Untitled document"),
         json.dumps(data.get("content", [])), json.dumps(data.get("meta", {})),
         db.now(), did))
    _reindex(conn, did)
    conn.commit(); conn.close()
    return jsonify({"ok": True})


@bp.route("/api/documents/<did>", methods=["DELETE"])
def documents_delete(did):
    conn = db.get_db()
    conn.execute("DELETE FROM document_versions WHERE document_id=?", (did,))
    conn.execute("DELETE FROM document_tags WHERE document_id=?", (did,))
    search.remove_document(conn, did)
    conn.execute("DELETE FROM documents WHERE id=?", (did,))
    conn.commit(); conn.close()
    return jsonify({"ok": True})


# -------------------------------------------------------------------- images
@bp.route("/api/projects/<pid>/images", methods=["POST"])
def images_upload(pid):
    if "file" not in request.files:
        abort(400, "no file")
    f = request.files["file"]
    raw = f.read(MAX_IMAGE_BYTES + 1)
    if len(raw) > MAX_IMAGE_BYTES:
        abort(413, "image is too large")
    detected = _image_type(raw)
    if not detected:
        abort(400, "unsupported image; use PNG, JPEG, GIF, or WebP")
    ext, mime = detected
    aid = db.new_id("img")
    path = os.path.join(db.IMAGE_DIR, aid + ext)
    with open(path, "wb") as out:
        out.write(raw)
    conn = db.get_db()
    conn.execute(
        "INSERT INTO assets(id,project_id,kind,file_path,mime,original_name,created_at) "
        "VALUES (?,?,?,?,?,?,?)",
        (aid, pid, "image", path, mime, f.filename, db.now()))
    conn.commit(); conn.close()
    return jsonify({"id": aid, "url": "/api/assets/" + aid})


@bp.route("/api/assets/<aid>", methods=["GET"])
def assets_get(aid):
    conn = db.get_db()
    row = conn.execute("SELECT * FROM assets WHERE id=?", (aid,)).fetchone()
    conn.close()
    if not row or not os.path.exists(row["file_path"]):
        abort(404)
    if (row["mime"] or "").lower() == "image/svg+xml" or str(row["file_path"]).lower().endswith(".svg"):
        abort(415, "SVG uploads are not served")
    return send_file(row["file_path"], mimetype=row["mime"] or "image/png")


# -------------------------------------------------------------------- models
def _save_png(mid, png_data_url):
    if not png_data_url or not png_data_url.startswith("data:image/png;base64,"):
        return None
    try:
        raw = base64.b64decode(png_data_url.split(",", 1)[1], validate=True)
    except (binascii.Error, ValueError):
        return None
    if not raw.startswith(b"\x89PNG\r\n\x1a\n") or len(raw) > MAX_IMAGE_BYTES:
        return None
    path = os.path.join(db.MODEL_DIR, mid + ".png")
    with open(path, "wb") as f:
        f.write(raw)
    return path


@bp.route("/api/projects/<pid>/models", methods=["POST"])
def models_create(pid):
    data = request.get_json(force=True, silent=True) or {}
    mid = db.new_id("mdl")
    png_path = _save_png(mid, data.get("png"))
    conn = db.get_db()
    conn.execute(
        "INSERT INTO models(id,project_id,model_type,title,spec_json,preview_svg,"
        "preview_png,updated_at) VALUES (?,?,?,?,?,?,?,?)",
        (mid, pid, data.get("model_type", "arch-canvas"), data.get("title", ""),
         json.dumps(data.get("spec", {})), _safe_svg(data.get("svg", "")), png_path, db.now()))
    conn.commit(); conn.close()
    return jsonify({"id": mid})


@bp.route("/api/models/<mid>", methods=["PUT"])
def models_update(mid):
    data = request.get_json(force=True, silent=True) or {}
    png_path = _save_png(mid, data.get("png"))
    conn = db.get_db()
    if png_path:
        conn.execute(
            "UPDATE models SET title=?, spec_json=?, preview_svg=?, preview_png=?, "
            "updated_at=? WHERE id=?",
            (data.get("title", ""), json.dumps(data.get("spec", {})),
             _safe_svg(data.get("svg", "")), png_path, db.now(), mid))
    else:
        conn.execute(
            "UPDATE models SET title=?, spec_json=?, preview_svg=?, updated_at=? WHERE id=?",
            (data.get("title", ""), json.dumps(data.get("spec", {})),
             _safe_svg(data.get("svg", "")), db.now(), mid))
    conn.commit(); conn.close()
    return jsonify({"ok": True})


@bp.route("/api/models/<mid>", methods=["GET"])
def models_get(mid):
    conn = db.get_db()
    row = conn.execute("SELECT * FROM models WHERE id=?", (mid,)).fetchone()
    conn.close()
    if not row:
        abort(404)
    d = dict(row)
    d["spec"] = json.loads(d.pop("spec_json") or "{}")
    d["preview_svg"] = _safe_svg(d.get("preview_svg", ""))
    d.pop("preview_png", None)
    return jsonify(d)


@bp.route("/api/models/<mid>/svg", methods=["GET"])
def models_svg(mid):
    conn = db.get_db()
    row = conn.execute("SELECT preview_svg FROM models WHERE id=?", (mid,)).fetchone()
    conn.close()
    if not row:
        abort(404)
    return Response(_safe_svg(row["preview_svg"] or ""), mimetype="image/svg+xml")


# ------------------------------------------------------------------ templates
@bp.route("/api/templates", methods=["GET"])
def templates_list():
    conn = db.get_db()
    rows = conn.execute(
        "SELECT id,name,description,kind,created_at FROM templates "
        "ORDER BY kind DESC, name").fetchall()
    conn.close()
    return jsonify([dict(r) for r in rows])


@bp.route("/api/templates", methods=["POST"])
def templates_create():
    data = request.get_json(force=True, silent=True) or {}
    tid = db.new_id("tpl")
    content = rm.strip_references(data.get("content", []))
    conn = db.get_db()
    conn.execute(
        "INSERT INTO templates(id,name,description,content_json,meta_json,kind,created_at) "
        "VALUES (?,?,?,?,?,?,?)",
        (tid, data.get("name") or "Untitled template", data.get("description", ""),
         json.dumps(content), json.dumps(data.get("meta", {})), "user", db.now()))
    conn.commit(); conn.close()
    return jsonify({"id": tid})


@bp.route("/api/templates/<tid>", methods=["DELETE"])
def templates_delete(tid):
    conn = db.get_db()
    row = conn.execute("SELECT kind FROM templates WHERE id=?", (tid,)).fetchone()
    if row and row["kind"] == "builtin":
        conn.close(); abort(403, "built-in templates cannot be deleted")
    conn.execute("DELETE FROM templates WHERE id=?", (tid,))
    conn.commit(); conn.close()
    return jsonify({"ok": True})


# ------------------------------------------------------------------- versions
@bp.route("/api/documents/<did>/versions", methods=["POST"])
def version_create(did):
    data = request.get_json(force=True, silent=True) or {}
    conn = db.get_db()
    row = _load_doc(conn, did)
    if not row:
        conn.close(); abort(404)
    vid = db.new_id("ver")
    conn.execute(
        "INSERT INTO document_versions(id,document_id,label,title,content_json,meta_json,"
        "kind,created_at) VALUES (?,?,?,?,?,?,?,?)",
        (vid, did, data.get("label", ""), row["title"], row["content_json"],
         row["meta_json"], data.get("kind", "manual"), db.now()))
    conn.commit(); conn.close()
    return jsonify({"id": vid})


@bp.route("/api/documents/<did>/versions", methods=["GET"])
def version_list(did):
    conn = db.get_db()
    rows = conn.execute(
        "SELECT id,label,title,kind,created_at FROM document_versions "
        "WHERE document_id=? ORDER BY created_at DESC", (did,)).fetchall()
    conn.close()
    return jsonify([dict(r) for r in rows])


@bp.route("/api/versions/<vid>", methods=["GET"])
def version_get(vid):
    conn = db.get_db()
    row = conn.execute("SELECT * FROM document_versions WHERE id=?", (vid,)).fetchone()
    conn.close()
    if not row:
        abort(404)
    d = dict(row)
    d["content"] = json.loads(d.pop("content_json") or "[]")
    d["meta"] = json.loads(d.pop("meta_json") or "{}")
    return jsonify(d)


@bp.route("/api/documents/<did>/restore/<vid>", methods=["POST"])
def version_restore(did, vid):
    conn = db.get_db()
    cur = _load_doc(conn, did)
    ver = conn.execute("SELECT * FROM document_versions WHERE id=?", (vid,)).fetchone()
    if not cur or not ver:
        conn.close(); abort(404)
    # snapshot the current state first so the restore itself is reversible
    sid = db.new_id("ver")
    conn.execute(
        "INSERT INTO document_versions(id,document_id,label,title,content_json,meta_json,"
        "kind,created_at) VALUES (?,?,?,?,?,?,?,?)",
        (sid, did, "before restore", cur["title"], cur["content_json"],
         cur["meta_json"], "auto", db.now()))
    conn.execute("UPDATE documents SET title=?, content_json=?, meta_json=?, updated_at=? WHERE id=?",
                 (ver["title"], ver["content_json"], ver["meta_json"], db.now(), did))
    _reindex(conn, did)
    conn.commit(); conn.close()
    return jsonify({"ok": True})


@bp.route("/api/versions/<vid>", methods=["DELETE"])
def version_delete(vid):
    conn = db.get_db()
    conn.execute("DELETE FROM document_versions WHERE id=?", (vid,))
    conn.commit(); conn.close()
    return jsonify({"ok": True})


# ----------------------------------------------------------------------- tags
@bp.route("/api/tags", methods=["GET"])
def tags_list():
    conn = db.get_db()
    rows = conn.execute(
        "SELECT t.id,t.name,t.color,COUNT(dt.document_id) AS count FROM tags t "
        "LEFT JOIN document_tags dt ON dt.tag_id=t.id GROUP BY t.id ORDER BY t.name").fetchall()
    conn.close()
    return jsonify([dict(r) for r in rows])


def _upsert_tag(conn, name, color=""):
    name = name.strip()
    if not name:
        return None
    row = conn.execute("SELECT id FROM tags WHERE name=?", (name,)).fetchone()
    if row:
        return row["id"]
    tid = db.new_id("tag")
    conn.execute("INSERT INTO tags(id,name,color) VALUES (?,?,?)", (tid, name, color))
    return tid


@bp.route("/api/documents/<did>/tags", methods=["PUT"])
def document_set_tags(did):
    data = request.get_json(force=True, silent=True) or {}
    names = [n for n in (data.get("tags") or []) if n and n.strip()]
    conn = db.get_db()
    conn.execute("DELETE FROM document_tags WHERE document_id=?", (did,))
    for n in names:
        tid = _upsert_tag(conn, n)
        if tid:
            conn.execute("INSERT OR IGNORE INTO document_tags(document_id,tag_id) VALUES (?,?)",
                         (did, tid))
    _reindex(conn, did)
    conn.commit(); conn.close()
    return jsonify({"tags": names})


@bp.route("/api/tags/<tid>", methods=["DELETE"])
def tags_delete(tid):
    conn = db.get_db()
    conn.execute("DELETE FROM document_tags WHERE tag_id=?", (tid,))
    conn.execute("DELETE FROM tags WHERE id=?", (tid,))
    conn.commit(); conn.close()
    return jsonify({"ok": True})


# --------------------------------------------------------------------- search
@bp.route("/api/search", methods=["GET"])
def api_search():
    q = request.args.get("q", "")
    project = request.args.get("project") or None
    conn = db.get_db()
    hits = search.search(conn, q, project)
    conn.close()
    return jsonify(hits)


# --------------------------------------------------------------------- export
def _doc_export_payload(conn, did):
    row = _load_doc(conn, did)
    if not row:
        return None
    content = json.loads(row["content_json"] or "[]")
    meta = json.loads(row["meta_json"] or "{}")
    ml, il, au, ms = _project_lookups(conn, row["project_id"])
    tags = _doc_tag_names(conn, did)
    return row, content, meta, ml, il, au, ms, tags


@bp.route("/api/documents/<did>/export.docx", methods=["GET"])
def export_docx_route(did):
    conn = db.get_db()
    p = _doc_export_payload(conn, did)
    if not p:
        conn.close(); abort(404)
    row, content, meta, ml, il, au, ms, tags = p
    cross = _cross_lookup_factory(conn)
    buf = build_docx(row, meta, content, ml, il, cross_lookup=cross, tag_names=tags)
    conn.close()
    return _send(buf.read(), did, row["title"], "docx")


@bp.route("/api/documents/<did>/export.html", methods=["GET"])
def export_html_route(did):
    conn = db.get_db()
    p = _doc_export_payload(conn, did)
    if not p:
        conn.close(); abort(404)
    row, content, meta, ml, il, au, ms, tags = p
    cross = _cross_lookup_factory(conn)
    html = build_html(row, meta, content, au, ms, tags, cross_lookup=cross)
    conn.close()
    return _send(html.encode("utf-8"), did, row["title"], "html")


@bp.route("/api/documents/<did>/export.pdf", methods=["GET"])
def export_pdf_route(did):
    conn = db.get_db()
    p = _doc_export_payload(conn, did)
    if not p:
        conn.close(); abort(404)
    row, content, meta, ml, il, au, ms, tags = p
    cross = _cross_lookup_factory(conn)
    html = build_html(row, meta, content, au, ms, tags, cross_lookup=cross)
    conn.close()
    try:
        pdf = html_to_pdf(html)
    except PdfUnavailable as e:
        return Response(str(e), status=501, mimetype="text/plain")
    return _send(pdf, did, row["title"], "pdf")


def _project_export_docs(conn, pid):
    drows = conn.execute(
        "SELECT * FROM documents WHERE project_id=? ORDER BY position, created_at",
        (pid,)).fetchall()
    ml, il, au, ms = _project_lookups(conn, pid)
    docs = []
    for r in drows:
        docs.append({
            "row": dict(r),
            "content": json.loads(r["content_json"] or "[]"),
            "meta": json.loads(r["meta_json"] or "{}"),
            "model_lookup": ml, "image_lookup": il,
            "asset_datauri": au, "model_svg": ms,
            "tags": _doc_tag_names(conn, r["id"]),
        })
    return docs


@bp.route("/api/projects/<pid>/export.<fmt>", methods=["GET"])
def export_project_route(pid, fmt):
    conn = db.get_db()
    project = conn.execute("SELECT * FROM projects WHERE id=?", (pid,)).fetchone()
    if not project:
        conn.close(); abort(404)
    project = dict(project)
    docs = _project_export_docs(conn, pid)
    conn.close()
    if fmt == "docx":
        buf = build_project_docx(project, docs)
        return _send(buf.read(), pid, project["name"], "docx")
    if fmt in ("html", "pdf"):
        html = build_project_html(project, docs)
        if fmt == "html":
            return _send(html.encode("utf-8"), pid, project["name"], "html")
        try:
            pdf = html_to_pdf(html)
        except PdfUnavailable as e:
            return Response(str(e), status=501, mimetype="text/plain")
        return _send(pdf, pid, project["name"], "pdf")
    abort(400)


_MIME = {
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "html": "text/html", "pdf": "application/pdf",
}


def _send(data, ident, title, fmt):
    import io as _io
    fname = (title or "document").strip().replace(" ", "-").lower() + "." + fmt
    return send_file(_io.BytesIO(data), as_attachment=True, download_name=fname,
                     mimetype=_MIME[fmt])
