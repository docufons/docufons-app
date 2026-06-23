"""Standalone archive database for AI usage.

Kept in its own SQLite file (separate from the workspace DB) so chat history and
raw interaction logs can grow, be rotated, and be mined for analytics or ML
training without bloating or locking the main app. WAL mode keeps reads cheap
while writes append.

Captured per interaction: the full request, the assembled-context references,
the model/provider/version, the response, token counts, estimated cost, latency,
and — via the feedback table — the human verdict and the text actually kept. That
proposed-vs-kept signal is the supervised label for a future in-house model.
"""
import json
import sqlite3
import time
import uuid

_SCHEMA = """
CREATE TABLE IF NOT EXISTS interactions (
  id            TEXT PRIMARY KEY,
  ts            REAL,
  thread_id     TEXT,
  project_id    TEXT,
  document_id   TEXT,
  section_id    TEXT,
  skill         TEXT,
  model         TEXT,
  provider      TEXT,
  request       TEXT,
  context_refs  TEXT,
  response_text TEXT,
  response_json TEXT,
  input_tokens  INTEGER,
  output_tokens INTEGER,
  cost_usd      REAL,
  latency_ms    INTEGER,
  tool_calls    INTEGER,
  status        TEXT
);
CREATE INDEX IF NOT EXISTS ix_inter_thread ON interactions(thread_id);
CREATE INDEX IF NOT EXISTS ix_inter_doc ON interactions(document_id);

CREATE TABLE IF NOT EXISTS messages (
  id             TEXT PRIMARY KEY,
  thread_id      TEXT,
  ts             REAL,
  role           TEXT,
  content        TEXT,
  interaction_id TEXT
);
CREATE INDEX IF NOT EXISTS ix_msg_thread ON messages(thread_id, ts);

CREATE TABLE IF NOT EXISTS feedback (
  id             TEXT PRIMARY KEY,
  interaction_id TEXT,
  ts             REAL,
  verdict        TEXT,
  kept_text      TEXT
);

CREATE TABLE IF NOT EXISTS usage_daily (
  day           TEXT PRIMARY KEY,
  requests      INTEGER DEFAULT 0,
  input_tokens  INTEGER DEFAULT 0,
  output_tokens INTEGER DEFAULT 0,
  cost_usd      REAL DEFAULT 0
);
"""


class Archive:
    def __init__(self, path):
        self.path = path

    def _conn(self):
        conn = sqlite3.connect(self.path)
        conn.row_factory = sqlite3.Row
        return conn

    def init(self):
        conn = self._conn()
        try:
            conn.execute("PRAGMA journal_mode=WAL")
            conn.executescript(_SCHEMA)
            conn.commit()
        finally:
            conn.close()

    # ---- writes ----
    def add_message(self, thread_id, role, content, interaction_id=None):
        conn = self._conn()
        try:
            conn.execute(
                "INSERT INTO messages(id,thread_id,ts,role,content,interaction_id) "
                "VALUES (?,?,?,?,?,?)",
                ("msg_" + uuid.uuid4().hex[:12], thread_id, time.time(), role,
                 content, interaction_id))
            conn.commit()
        finally:
            conn.close()

    def log_interaction(self, rec):
        day = time.strftime("%Y-%m-%d", time.gmtime())
        conn = self._conn()
        try:
            conn.execute(
                "INSERT INTO interactions(id,ts,thread_id,project_id,document_id,section_id,"
                "skill,model,provider,request,context_refs,response_text,response_json,"
                "input_tokens,output_tokens,cost_usd,latency_ms,tool_calls,status) "
                "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                (rec["id"], time.time(), rec.get("thread_id"), rec.get("project_id"),
                 rec.get("document_id"), rec.get("section_id"), rec.get("skill"),
                 rec.get("model"), rec.get("provider"), rec.get("request"),
                 json.dumps(rec.get("context_refs") or {}), rec.get("response_text"),
                 json.dumps(rec.get("response_json")) if rec.get("response_json") is not None else None,
                 rec.get("input_tokens", 0), rec.get("output_tokens", 0),
                 rec.get("cost_usd", 0.0), rec.get("latency_ms", 0),
                 rec.get("tool_calls", 0), rec.get("status", "ok")))
            conn.execute(
                "INSERT INTO usage_daily(day,requests,input_tokens,output_tokens,cost_usd) "
                "VALUES (?,1,?,?,?) ON CONFLICT(day) DO UPDATE SET "
                "requests=requests+1, input_tokens=input_tokens+excluded.input_tokens, "
                "output_tokens=output_tokens+excluded.output_tokens, "
                "cost_usd=cost_usd+excluded.cost_usd",
                (day, rec.get("input_tokens", 0), rec.get("output_tokens", 0),
                 rec.get("cost_usd", 0.0)))
            conn.commit()
        finally:
            conn.close()

    def add_feedback(self, interaction_id, verdict, kept_text=""):
        conn = self._conn()
        try:
            conn.execute(
                "INSERT INTO feedback(id,interaction_id,ts,verdict,kept_text) VALUES (?,?,?,?,?)",
                ("fb_" + uuid.uuid4().hex[:12], interaction_id, time.time(), verdict, kept_text))
            conn.commit()
        finally:
            conn.close()

    # ---- reads ----
    def today_cost(self):
        day = time.strftime("%Y-%m-%d", time.gmtime())
        conn = self._conn()
        try:
            row = conn.execute("SELECT cost_usd FROM usage_daily WHERE day=?", (day,)).fetchone()
            return float(row["cost_usd"]) if row else 0.0
        finally:
            conn.close()

    def thread_messages(self, thread_id, limit=20):
        conn = self._conn()
        try:
            rows = conn.execute(
                "SELECT role, content FROM messages WHERE thread_id=? ORDER BY ts DESC LIMIT ?",
                (thread_id, limit)).fetchall()
            return [{"role": r["role"], "content": r["content"]} for r in reversed(rows)]
        finally:
            conn.close()

    def thread_turns(self, thread_id, limit=50):
        """Enriched turns for the chat-history UI: each message joined to its
        interaction so the original structured proposal (e.g. a table), token
        counts, cost, timestamp, and the focus reference travel with it."""
        conn = self._conn()
        try:
            rows = conn.execute(
                "SELECT m.role, m.content, m.ts, m.interaction_id, "
                "       i.skill, i.section_id, i.context_refs, i.response_json, "
                "       i.input_tokens, i.output_tokens, i.cost_usd "
                "FROM messages m LEFT JOIN interactions i ON m.interaction_id = i.id "
                "WHERE m.thread_id=? ORDER BY m.ts DESC LIMIT ?",
                (thread_id, limit)).fetchall()
            out = []
            for r in reversed(rows):
                refs = {}
                if r["context_refs"]:
                    try:
                        refs = json.loads(r["context_refs"])
                    except Exception:
                        refs = {}
                rjson = None
                if r["response_json"]:
                    try:
                        rjson = json.loads(r["response_json"])
                    except Exception:
                        rjson = None
                table = rjson if (isinstance(rjson, dict) and rjson.get("type") == "table") else None
                turn = {
                    "role": r["role"], "content": r["content"], "ts": r["ts"],
                    "skill": r["skill"], "section_id": r["section_id"],
                    "focus_block_id": refs.get("focus_block_id"),
                    "model_type": refs.get("model_type"),
                    "table": table if r["role"] == "assistant" else None,
                }
                if r["role"] == "assistant" and r["input_tokens"] is not None:
                    turn["tokens"] = {"input": r["input_tokens"] or 0, "output": r["output_tokens"] or 0}
                    turn["cost"] = r["cost_usd"] or 0.0
                out.append(turn)
            return out
        finally:
            conn.close()

    def usage_summary(self, days=30):
        conn = self._conn()
        try:
            rows = conn.execute(
                "SELECT day, requests, input_tokens, output_tokens, cost_usd "
                "FROM usage_daily ORDER BY day DESC LIMIT ?", (days,)).fetchall()
            return [dict(r) for r in rows]
        finally:
            conn.close()

    def export_jsonl(self):
        """Yield one training-ready JSON object per interaction joined with feedback."""
        conn = self._conn()
        try:
            rows = conn.execute(
                "SELECT i.*, f.verdict AS verdict, f.kept_text AS kept_text "
                "FROM interactions i LEFT JOIN feedback f ON f.interaction_id=i.id "
                "ORDER BY i.ts").fetchall()
            for r in rows:
                yield {
                    "id": r["id"], "skill": r["skill"], "model": r["model"],
                    "request": r["request"],
                    "context_refs": json.loads(r["context_refs"] or "{}"),
                    "response": r["response_text"],
                    "verdict": r["verdict"], "kept_text": r["kept_text"],
                    "input_tokens": r["input_tokens"], "output_tokens": r["output_tokens"],
                    "cost_usd": r["cost_usd"],
                }
        finally:
            conn.close()
