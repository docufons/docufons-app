import json
import unittest

from web.blueprints.ai.handlers.class_diagram import ClassDiagramHandler


class ClassDiagramHandlerTest(unittest.TestCase):
    def test_semantic_proposal_strips_layout_and_colors(self):
        raw = json.dumps({"classifiers": [{"id": "service", "label": "Service", "kind": "class", "x": 900,
            "appearance": {"fill": "red"}, "attributes": [{"name": "id", "type": "UUID"}]}],
            "relationships": []})
        out = ClassDiagramHandler().validate(raw, skill={}, focus_block=None)
        self.assertTrue(out.ok)
        item = out.model["spec"]["classifiers"][0]
        self.assertNotIn("x", item)
        self.assertNotIn("appearance", item)
        self.assertEqual(item["attributes"][0]["visibility"], "private")

    def test_invalid_json_fails_closed(self):
        out = ClassDiagramHandler().validate("classDiagram", skill={}, focus_block=None)
        self.assertFalse(out.ok)
        self.assertEqual(out.error, "bad_json")


if __name__ == "__main__":
    unittest.main()
