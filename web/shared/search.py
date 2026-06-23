"""Full-text search over documents. Uses FTS5 when available (db.FTS_OK),
otherwise a LIKE-based fallback over the same table."""
import re

from . import db
from . import render_model as rm

_TERM = re.compile(r"[^\w]+", re.UNICODE)


def reindex_document(conn, document_id, project_id, doc_title, content, tag_names):
    conn.execute("DELETE FROM search_index WHERE document_id=?", (document_id,))
    rows = list(rm.iter_search_rows(document_id, project_id, doc_title, content, tag_names))
    conn.executemany(
        "INSERT INTO search_index(document_id,project_id,block_id,kind,doc_title,heading,body) "
        "VALUES (?,?,?,?,?,?,?)", rows)


def remove_document(conn, document_id):
    conn.execute("DELETE FROM search_index WHERE document_id=?", (document_id,))


def remove_project(conn, project_id):
    conn.execute("DELETE FROM search_index WHERE project_id=?", (project_id,))


def _fts_query(q):
    terms = [t for t in _TERM.split(q or "") if t]
    return " ".join(t + "*" for t in terms)


def search(conn, q, project_id=None, limit=50):
    q = (q or "").strip()
    if not q:
        return []
    if db.FTS_OK:
        match = _fts_query(q)
        if not match:
            return []
        sql = ("SELECT document_id, project_id, block_id, kind, doc_title, heading, "
               "snippet(search_index, 6, '[[', ']]', '…', 10) AS snip "
               "FROM search_index WHERE search_index MATCH ?")
        args = [match]
        if project_id:
            sql += " AND project_id=?"; args.append(project_id)
        sql += " ORDER BY rank LIMIT ?"; args.append(limit)
        rows = conn.execute(sql, args).fetchall()
    else:
        like = "%" + q + "%"
        sql = ("SELECT document_id, project_id, block_id, kind, doc_title, heading, "
               "substr(body,1,180) AS snip FROM search_index "
               "WHERE (heading LIKE ? OR body LIKE ? OR doc_title LIKE ?)")
        args = [like, like, like]
        if project_id:
            sql += " AND project_id=?"; args.append(project_id)
        sql += " LIMIT ?"; args.append(limit)
        rows = conn.execute(sql, args).fetchall()

    out = []
    for r in rows:
        kind = r["kind"]
        anchor = ""
        if kind == "section":
            anchor = "sec-" + r["block_id"]
        elif kind in ("image", "model"):
            anchor = "fig-" + r["block_id"]
        elif kind == "table":
            anchor = "tbl-" + r["block_id"]
        out.append({
            "document_id": r["document_id"], "doc_title": r["doc_title"],
            "block_id": r["block_id"], "kind": kind, "anchor": anchor,
            "heading": r["heading"] or "", "snippet": (r["snip"] or "").strip(),
        })
    return out
