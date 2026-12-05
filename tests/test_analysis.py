import copy
import json
from pathlib import Path
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "inference"))
from analysis_core import parse_result, validate_process


class AnalysisTests(unittest.TestCase):
    def setUp(self):
        self.process = json.loads((ROOT / "Test data/processes/P001.json").read_text(encoding="utf-8-sig"))
        self.result = {"summary": "Учебный анализ", "issues": [{"id": "i1", "title": "Проверка", "severity": "medium", "stepId": "s2", "signal": "18 минут", "evidence": "processing_min=18"}], "recommendations": [{"id": "r1", "issueId": "i1", "stepId": "s2", "methodName": "Извлечение", "technology": "ocr_llm_human_review", "rationale": "Документы", "limitation": "Ошибки OCR", "humanControl": "Сотрудник проверяет все поля"}]}

    def test_public_processes(self):
        for path in (ROOT / "Test data/processes").glob("*.json"):
            validate_process(json.loads(path.read_text(encoding="utf-8-sig")))

    def test_valid_result(self):
        self.assertEqual(parse_result(json.dumps(self.result), self.process), self.result)

    def test_no_changes_is_valid(self):
        parse_result('{"summary":"Изменения не обоснованы","issues":[],"recommendations":[]}', self.process)

    def test_invalid_recommendations(self):
        for field, value in [("stepId", "missing"), ("issueId", "missing"), ("technology", "magic"), ("humanControl", " "), ("rationale", "")]:
            with self.subTest(field=field):
                result = copy.deepcopy(self.result)
                result["recommendations"][0][field] = value
                with self.assertRaises(ValueError):
                    parse_result(json.dumps(result), self.process)

    def test_manual_only_rejected(self):
        self.result["recommendations"][0]["stepId"] = "s4"
        self.result["issues"][0]["stepId"] = "s4"
        with self.assertRaisesRegex(ValueError, "manual_only"):
            parse_result(json.dumps(self.result), self.process)

    def test_duplicate_recommendations(self):
        self.result["recommendations"] *= 2
        with self.assertRaises(ValueError):
            parse_result(json.dumps(self.result), self.process)

    def test_duplicate_issues(self):
        self.result["issues"] *= 2
        with self.assertRaises(ValueError):
            parse_result(json.dumps(self.result), self.process)

    def test_unknown_issue_step(self):
        self.result["issues"][0]["stepId"] = "missing"
        with self.assertRaises(ValueError):
            parse_result(json.dumps(self.result), self.process)

    def test_graph_errors(self):
        for change in (lambda p: p["steps"][0].update(next_steps=["missing"]), lambda p: p["steps"][1].update(step_id="s1")):
            process = copy.deepcopy(self.process)
            change(process)
            with self.assertRaises(ValueError):
                validate_process(process)

    def test_no_json_fragment_salvage(self):
        with self.assertRaises(ValueError):
            parse_result("some commentary " + json.dumps(self.result), self.process)

    def test_fenced_json(self):
        parse_result("```json\n" + json.dumps(self.result) + "\n```", self.process)


if __name__ == "__main__":
    unittest.main()
