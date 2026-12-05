import copy
import json
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "inference"))
from analysis_core import TECHNOLOGIES, parse_result
from structured_output import generation_schema, validated_generation


class StructuredTests(unittest.TestCase):
    def setUp(self):
        root = Path(__file__).resolve().parents[1]
        self.process = json.loads((root / "Test data/processes/P001.json").read_text(encoding="utf-8-sig"))
        self.good = {"summary": "Анализ", "issues": [{"id": "i1", "title": "Документы", "severity": "medium", "stepId": "s2", "signal": "18 минут", "evidence": "processing_min=18"}], "recommendations": [{"id": "r1", "issueId": "i1", "stepId": "s2", "methodName": "Извлечение", "technology": "ocr_llm_human_review", "rationale": "Документы", "limitation": "Ошибки OCR", "humanControl": "Сотрудник проверяет поля"}]}

    def test_unknown_technology_has_actionable_error(self):
        bad = copy.deepcopy(self.good)
        bad["recommendations"][0]["technology"] = "AI magic"
        with self.assertRaises(ValueError) as error:
            parse_result(json.dumps(bad), self.process)
        self.assertIn("AI magic", str(error.exception))
        self.assertIn("ocr_llm_human_review", str(error.exception))

    def test_repair_uses_real_second_generation(self):
        bad = copy.deepcopy(self.good)
        bad["recommendations"][0]["technology"] = "AI magic"
        calls = []
        def generate(previous, error):
            calls.append((previous, error))
            return json.dumps(bad if len(calls) == 1 else self.good)
        result = validated_generation(self.process, generate)
        self.assertEqual(len(calls), 2)
        self.assertIn("AI magic", calls[1][1])
        self.assertEqual(result, self.good)

    def test_no_unknown_technology_fallback(self):
        bad = copy.deepcopy(self.good)
        bad["recommendations"][0]["technology"] = "unknown"
        with self.assertRaises(ValueError):
            validated_generation(self.process, lambda *args: json.dumps(bad))

    def test_manual_policy_still_checked(self):
        self.good["recommendations"][0]["stepId"] = "s4"
        self.good["issues"][0]["stepId"] = "s4"
        with self.assertRaisesRegex(ValueError, "manual_only"):
            validated_generation(self.process, lambda *args: json.dumps(self.good))

    @unittest.skipUnless(__import__("importlib.util").util.find_spec("fastapi"), "Runtime dependencies required")
    def test_schema_restricts_codes_and_existing_steps(self):
        import inference_server as server
        schema = generation_schema(server.AnalysisResult.model_json_schema(), self.process)
        props = schema["$defs"]["Recommendation"]["properties"]
        self.assertEqual(set(props["technology"]["enum"]), TECHNOLOGIES)
        self.assertEqual(props["stepId"]["enum"], [s["step_id"] for s in self.process["steps"]])
        self.assertFalse(schema["additionalProperties"])

    @unittest.skipUnless(__import__("importlib.util").util.find_spec("fastapi"), "Runtime dependencies required")
    def test_inference_passes_token_constraint_and_repairs(self):
        import inference_server as server
        import contextlib
        from types import SimpleNamespace
        from unittest.mock import patch
        bad = copy.deepcopy(self.good)
        bad["recommendations"][0]["technology"] = "AI magic"
        replies = [json.dumps(bad), json.dumps(self.good)]
        calls = []
        class Output:
            def __init__(self, value): self.value = value
            def __getitem__(self, key): return self.value
        class Batch(dict):
            input_ids = SimpleNamespace(shape=(1, 100))
            def to(self, device): return self
        class Tokenizer:
            eos_token_id = 1
            def apply_chat_template(self, *args, **kwargs): return "prompt"
            def __call__(self, *args, **kwargs): return Batch(input_ids="test")
            def decode(self, value, **kwargs): return value
        def generate(**kwargs):
            calls.append(kwargs)
            return Output(replies.pop(0))
        prefix = lambda *args: [1]
        model = SimpleNamespace(device="test", generate=generate)
        with patch.dict(sys.modules, {"torch": SimpleNamespace(inference_mode=contextlib.nullcontext)}), patch.object(server, "get_model", return_value=model), patch.object(server, "tokenizer", Tokenizer()), patch.object(server, "constrained_tokens", return_value=prefix):
            result = server.infer(server.AnalyzeRequest(fileName="P001.json", format="json", content=json.dumps(self.process)))
        self.assertEqual(len(calls), 2)
        self.assertTrue(all(call["prefix_allowed_tokens_fn"] is prefix for call in calls))
        self.assertEqual(result.recommendations[0].technology, "ocr_llm_human_review")


if __name__ == "__main__":
    unittest.main()
