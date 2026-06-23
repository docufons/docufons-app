import os
import unittest

from web.plugin_loader import load_plugins
from web.blueprints.ai import skills
from web.blueprints.ai.skill_loader import load_all


ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


class PluginDiscoveryTest(unittest.TestCase):
    def test_manifests_handlers_and_skill_markdown_load(self):
        manifests = load_plugins(ROOT)
        self.assertEqual(
            {item["id"] for item in manifests},
            {"arch-canvas", "iac-canvas", "sequence", "class", "bpmn"})
        loaded = load_all(ROOT, manifests)
        self.assertEqual(len(loaded), 15)
        self.assertEqual(skills.get("bpmn_generate")["kind"], "bpmn")
        self.assertIn("business process", skills.get("bpmn_generate")["system"].lower())
        self.assertEqual(skills.get("class_generate")["kind"], "class-diagram")
        self.assertNotIn("mermaid_kind", skills.get("class_generate"))
        self.assertEqual(skills.skill_for_focus("table"), "generate_table")
        for path in loaded:
            self.assertTrue(path.endswith("SKILL.md"))


if __name__ == "__main__":
    unittest.main()
