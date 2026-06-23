"""SQLite storage for DocuFons (Phase 2, single user)."""
import json
import os
import sqlite3
import time
import uuid

from web.config import Config, DATA_DIR  # single source of truth for the project data dir
UPLOAD_DIR = os.path.join(DATA_DIR, "uploads")
IMAGE_DIR = os.path.join(UPLOAD_DIR, "images")
MODEL_DIR = os.path.join(UPLOAD_DIR, "models")
DB_PATH = Config.DB_PATH

for d in (DATA_DIR, UPLOAD_DIR, IMAGE_DIR, MODEL_DIR):
    os.makedirs(d, exist_ok=True)

SCHEMA = """
CREATE TABLE IF NOT EXISTS projects (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  created_at  REAL,
  updated_at  REAL
);
CREATE TABLE IF NOT EXISTS documents (
  id           TEXT PRIMARY KEY,
  project_id   TEXT NOT NULL,
  title        TEXT NOT NULL,
  content_json TEXT NOT NULL DEFAULT '[]',
  meta_json    TEXT NOT NULL DEFAULT '{}',
  position     INTEGER NOT NULL DEFAULT 0,
  created_at   REAL,
  updated_at   REAL
);
CREATE TABLE IF NOT EXISTS assets (
  id            TEXT PRIMARY KEY,
  project_id    TEXT,
  kind          TEXT NOT NULL DEFAULT 'image',
  file_path     TEXT,
  mime          TEXT,
  original_name TEXT,
  created_at    REAL
);
CREATE TABLE IF NOT EXISTS models (
  id          TEXT PRIMARY KEY,
  project_id  TEXT,
  model_type  TEXT NOT NULL,
  title       TEXT NOT NULL DEFAULT '',
  spec_json   TEXT NOT NULL DEFAULT '{}',
  preview_svg TEXT NOT NULL DEFAULT '',
  preview_png TEXT,
  updated_at  REAL
);
CREATE TABLE IF NOT EXISTS templates (
  id           TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  description  TEXT NOT NULL DEFAULT '',
  content_json TEXT NOT NULL DEFAULT '[]',
  meta_json    TEXT NOT NULL DEFAULT '{}',
  kind         TEXT NOT NULL DEFAULT 'user',
  created_at   REAL
);
CREATE TABLE IF NOT EXISTS document_versions (
  id           TEXT PRIMARY KEY,
  document_id  TEXT NOT NULL,
  label        TEXT NOT NULL DEFAULT '',
  title        TEXT,
  content_json TEXT,
  meta_json    TEXT,
  kind         TEXT NOT NULL DEFAULT 'manual',
  created_at   REAL
);
CREATE TABLE IF NOT EXISTS tags (
  id    TEXT PRIMARY KEY,
  name  TEXT UNIQUE NOT NULL,
  color TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS document_tags (
  document_id TEXT NOT NULL,
  tag_id      TEXT NOT NULL,
  PRIMARY KEY (document_id, tag_id)
);
"""


def now():
    return time.time()


def new_id(prefix):
    return prefix + "_" + uuid.uuid4().hex[:10]


def get_db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


FTS_OK = False


def _tpl_section(title, body, numbering="auto"):
    blocks = []
    if body:
        blocks.append({"id": new_id("b"), "type": "rich_text", "html": "<p>" + body + "</p>"})
    return {"id": new_id("b"), "type": "section", "title": title,
            "numbering": numbering, "blocks": blocks}


def _builtin_templates():
    add = [
        _tpl_section("Introduction", "Purpose, scope, and how to read this document."),
        _tpl_section("Architecture Vision", "The target state and the value it delivers."),
        _tpl_section("Business Architecture", "Capabilities, value streams, and organisation."),
        _tpl_section("Data Architecture", "Key data entities and their relationships."),
        _tpl_section("Application Architecture", "Application components and their interactions."),
        _tpl_section("Technology Architecture", "Platforms, infrastructure, and standards."),
        _tpl_section("Architecture Roadmap", "Work packages and transition states."),
        _tpl_section("Risks, Assumptions, and Dependencies", "Known risks and how they are mitigated."),
        _tpl_section("References", "", numbering="appendix"),
    ]
    soln = [
        _tpl_section("Solution Overview", "A short summary of the solution and its intent."),
        _tpl_section("Context", "Systems, actors, and external dependencies."),
        _tpl_section("Logical View", "The main components and how they collaborate."),
        _tpl_section("Deployment View", "How the solution is deployed and operated."),
        _tpl_section("Cross-cutting Concerns", "Security, performance, resilience, and observability."),
    ]
    return [
        ("TOGAF Architecture Definition Document",
         "Standard ADD outline spanning business, data, application, and technology.", add),
        ("Solution Overview",
         "A concise solution architecture for a single initiative.", soln),
    ]


def _seed_builtin_templates(conn):
    conn.execute(
        "DELETE FROM templates WHERE kind='builtin' AND name IN (?, ?)",
        ("Architecture Decision Record (ADR)", "ADR"))
    if conn.execute("SELECT COUNT(*) FROM templates WHERE kind='builtin'").fetchone()[0]:
        return
    for name, desc, content in _builtin_templates():
        conn.execute(
            "INSERT INTO templates(id,name,description,content_json,meta_json,kind,created_at) "
            "VALUES (?,?,?,?,?,?,?)",
            (new_id("tpl"), name, desc, json.dumps(content), "{}", "builtin", now()))


def init_db():
    global FTS_OK
    conn = get_db()
    conn.executescript(SCHEMA)
    # full-text search index: prefer FTS5, fall back to a plain table + LIKE
    try:
        conn.execute(
            "CREATE VIRTUAL TABLE IF NOT EXISTS search_index USING fts5("
            "document_id UNINDEXED, project_id UNINDEXED, block_id UNINDEXED, "
            "kind UNINDEXED, doc_title, heading, body, tokenize='unicode61')")
        FTS_OK = True
    except sqlite3.OperationalError:
        conn.execute(
            "CREATE TABLE IF NOT EXISTS search_index ("
            "document_id TEXT, project_id TEXT, block_id TEXT, kind TEXT, "
            "doc_title TEXT, heading TEXT, body TEXT)")
        FTS_OK = False
    _seed_builtin_templates(conn)
    conn.commit()
    conn.close()
