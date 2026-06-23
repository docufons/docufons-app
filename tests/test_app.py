import base64
import io
import os
import tempfile
import unittest

from web import create_app
from web.config import Config
from web.shared import db


PNG_1X1 = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=")


class AppSmokeTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        root = self.temp.name
        db.DB_PATH = os.path.join(root, "workspace.db")
        db.UPLOAD_DIR = os.path.join(root, "uploads")
        db.IMAGE_DIR = os.path.join(db.UPLOAD_DIR, "images")
        db.MODEL_DIR = os.path.join(db.UPLOAD_DIR, "models")
        for path in (db.UPLOAD_DIR, db.IMAGE_DIR, db.MODEL_DIR):
            os.makedirs(path, exist_ok=True)

        class TestConfig(Config):
            TESTING = True
            AI_ENABLED = True
            LLM_MODEL = "mock"
            OPENAI_API_KEY = ""
            ARCHIVE_DB_PATH = os.path.join(root, "archive.db")
            ADMIN_API_ENABLED = False
            MAX_CONTENT_LENGTH = 2 * 1024 * 1024

        self.client = create_app(TestConfig).test_client()

    def tearDown(self):
        self.temp.cleanup()

    def test_workspace_model_table_and_security_smoke(self):
        health = self.client.get("/healthz")
        self.assertEqual(health.status_code, 200)
        self.assertEqual(health.json["ok"], True)
        self.assertEqual(health.headers["X-Content-Type-Options"], "nosniff")
        self.assertIn("default-src 'self'", health.headers["Content-Security-Policy"])

        ai_status = self.client.get("/api/ai/status")
        self.assertEqual(ai_status.status_code, 200)
        self.assertIn("bpmn_generate", {item["id"] for item in ai_status.json["skills"]})
        plugin_asset = self.client.get("/plugins/arch-canvas/frontend/plugin.js")
        self.assertEqual(plugin_asset.status_code, 200)
        self.assertIn(b"arch-canvas", plugin_asset.data)
        self.assertEqual(
            self.client.get("/plugins/arch-canvas/skills/generate/SKILL.md").status_code, 404)

        project = self.client.post("/api/projects", json={"name": "Test project", "description": ""})
        self.assertEqual(project.status_code, 200)
        pid = project.json["id"]
        document = self.client.post(f"/api/projects/{pid}/documents", json={"title": "Test document"})
        did = document.json["id"]
        content = [{"id": "s1", "type": "section", "title": "Data", "numbering": "auto", "blocks": [
            {"id": "t1", "type": "table", "caption": "Interfaces", "columns": ["Name", "Owner"],
             "rows": [["API", "Team"]]}
        ]}]
        saved = self.client.put(f"/api/documents/{did}", json={"title": "Test document", "content": content, "meta": {}})
        self.assertEqual(saved.status_code, 200)
        loaded = self.client.get(f"/api/documents/{did}")
        self.assertEqual(loaded.json["content"][0]["blocks"][0]["rows"][0][0], "API")

        model = self.client.post(f"/api/projects/{pid}/models", json={
            "model_type": "arch-canvas", "title": "Context", "spec": {"schemaVersion": 2, "blocks": [], "connectors": []},
            "svg": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>'})
        self.assertEqual(model.status_code, 200)
        stored = self.client.get(f"/api/models/{model.json['id']}")
        self.assertTrue(stored.json["preview_svg"].startswith("<svg"))

        unsafe = self.client.post(f"/api/projects/{pid}/models", json={
            "model_type": "arch-canvas", "title": "Unsafe", "spec": {},
            "svg": '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'})
        unsafe_stored = self.client.get(f"/api/models/{unsafe.json['id']}")
        self.assertEqual(unsafe_stored.json["preview_svg"], "")

        upload = self.client.post(f"/api/projects/{pid}/images", data={
            "file": (io.BytesIO(PNG_1X1), "pixel.png")
        }, content_type="multipart/form-data")
        self.assertEqual(upload.status_code, 200)
        self.assertTrue(upload.json["url"].startswith("/api/assets/"))
        self.assertEqual(self.client.get("/api/admin/ai/export.jsonl").status_code, 404)


if __name__ == "__main__":
    unittest.main()
