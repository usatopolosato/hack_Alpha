"""Constrain syntax during generation; validate domain meaning afterwards."""
import copy
import json
from analysis_core import parse_result, TECHNOLOGIES


def generation_schema(base, process):
    schema = copy.deepcopy(base)
    ids = [step["step_id"] for step in process["steps"]]
    schema["additionalProperties"] = False
    for definition in schema.get("$defs", {}).values():
        if definition.get("type") == "object":
            definition["additionalProperties"] = False
    rec = schema["$defs"]["Recommendation"]["properties"]
    rec["technology"] = {"type": "string", "enum": sorted(TECHNOLOGIES)}
    rec["stepId"] = {"type": "string", "enum": ids}
    issue = schema["$defs"]["Issue"]["properties"]
    issue["stepId"] = {"anyOf": [{"type": "string", "enum": ids}, {"type": "null"}]}
    for field in ("issues", "recommendations"):
        schema["properties"][field]["maxItems"] = 3
    return schema


def validated_generation(process, generate):
    """generate(previous_response, validation_error) must call the actual model."""
    previous, error = None, None
    for attempt in range(2):
        previous = generate(previous, error)
        try:
            return parse_result(previous, process)
        except (ValueError, TypeError, KeyError) as problem:
            error = str(problem)
    raise ValueError(f"Ответ модели не прошёл проверку после двух попыток: {error}")


def constrained_tokens(tokenizer, schema):
    try:
        from lmformatenforcer import JsonSchemaParser
        from lmformatenforcer.integrations.transformers import build_transformers_prefix_allowed_tokens_fn
    except ImportError as error:
        raise RuntimeError("Не установлен lm-format-enforcer. Выполните шаг установки в новом notebook.") from error
    return build_transformers_prefix_allowed_tokens_fn(tokenizer, JsonSchemaParser(schema))
