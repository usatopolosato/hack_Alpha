"""Pure validation shared by inference, smoke checks and regression tests."""
import json
import re
import math

TECHNOLOGIES = {"manual", "none", "rules_api", "rpa", "classic_ml", "ocr_llm_human_review", "llm_assistant", "template_automation"}


def validate_process(process):
    def fields(item, required, optional=()):
        if not isinstance(item, dict) or not set(required) <= set(item) or set(item) - set(required) - set(optional):
            raise ValueError("Отсутствуют обязательные поля или найдены неизвестные поля.")
    def string(value):
        return isinstance(value, str) and len(value) > 0
    def number(value):
        return type(value) in (int, float) and math.isfinite(value) and value >= 0
    fields(process, ["process_id", "name", "monthly_volume", "hourly_cost_rub", "steps"], ["description"])
    if not string(process["process_id"]) or not string(process["name"]):
        raise ValueError("Нужны непустые process_id и name.")
    if type(process["monthly_volume"]) is not int or process["monthly_volume"] < 1 or not number(process["hourly_cost_rub"]):
        raise ValueError("Нужны целый объём >= 1 и неотрицательная ставка.")
    if "description" in process and not isinstance(process["description"], str):
        raise ValueError("description должен быть строкой.")
    steps = process.get("steps")
    if not isinstance(steps, list) or not 1 <= len(steps) <= 30:
        raise ValueError("Процесс должен содержать от 1 до 30 этапов.")
    actions = {"data_entry", "document_analysis", "rule_check", "data_lookup", "expert_judgment", "approval", "notification", "reporting", "other"}
    for step in steps:
        fields(step, ["step_id", "name", "role", "action_type", "processing_min", "waiting_min", "automation_policy", "next_steps"], ["description", "error_rate"])
        if not all(string(step[key]) for key in ("step_id", "name", "role")):
            raise ValueError("У этапа нужны непустые step_id, name и role.")
        if not isinstance(step["action_type"], str) or step["action_type"] not in actions:
            raise ValueError("Неизвестный action_type.")
        if not isinstance(step["automation_policy"], str) or step["automation_policy"] not in {"allow", "human_review", "manual_only"}:
            raise ValueError("Неизвестная политика автоматизации.")
        if not number(step["processing_min"]) or not number(step["waiting_min"]):
            raise ValueError("Время должно быть конечным неотрицательным числом.")
        if "error_rate" in step and (not number(step["error_rate"]) or step["error_rate"] > 1):
            raise ValueError("error_rate должен находиться от 0 до 1.")
        if "description" in step and not isinstance(step["description"], str):
            raise ValueError("description этапа должен быть строкой.")
        if not isinstance(step["next_steps"], list) or not all(string(item) for item in step["next_steps"]):
            raise ValueError("next_steps должен быть массивом строк.")
    ids = [step["step_id"] for step in steps]
    if len(set(ids)) != len(ids):
        raise ValueError("Идентификаторы этапов должны быть уникальны.")
    for index, step in enumerate(steps):
        expected = [ids[index + 1]] if index + 1 < len(ids) else []
        if step.get("next_steps") != expected:
            raise ValueError(f"Этап {ids[index]}: next_steps не соответствует линейному порядку.")
    return process


def parse_result(text, process):
    cleaned = re.sub(r"^\s*```(?:json)?\s*|\s*```\s*$", "", text.strip(), flags=re.I)
    # Do not silently select a JSON fragment from an otherwise invalid response.
    result = json.loads(cleaned)
    if not isinstance(result, dict) or set(result) != {"summary", "issues", "recommendations"}:
        raise ValueError("Ответ должен содержать только summary, issues, recommendations.")
    def required_text(item, keys):
        for key in keys:
            if not isinstance(item.get(key), str) or not item[key].strip():
                raise ValueError(f"Нужна непустая строка {key}.")
    required_text(result, ["summary"])
    if not isinstance(result["issues"], list) or not isinstance(result["recommendations"], list):
        raise ValueError("issues и recommendations должны быть массивами.")
    steps = {step["step_id"]: step for step in process["steps"]}
    issues = {}
    rec_ids = set()
    for issue in result["issues"]:
        required_text(issue, ["id", "title", "signal", "evidence", "severity"])
        if issue["id"] in issues or issue["severity"] not in {"low", "medium", "high"}:
            raise ValueError("Повторный ID проблемы или неизвестная важность.")
        if issue.get("stepId") is not None and issue["stepId"] not in steps:
            raise ValueError("Проблема ссылается на неизвестный этап.")
        issues[issue["id"]] = issue
    for rec in result["recommendations"]:
        required_text(rec, ["id", "issueId", "stepId", "methodName", "technology", "rationale", "limitation"])
        if rec["id"] in rec_ids or rec["stepId"] not in steps or rec["issueId"] not in issues:
            raise ValueError("Повторный ID рекомендации или неизвестная ссылка.")
        rec_ids.add(rec["id"])
        if rec["technology"] not in TECHNOLOGIES:
            raise ValueError(f"Недопустимый technology={rec['technology'][:64]!r}. Используйте точный код: {', '.join(sorted(TECHNOLOGIES))}.")
        issue_step = issues[rec["issueId"]].get("stepId")
        if issue_step and issue_step != rec["stepId"]:
            raise ValueError("Рекомендация и проблема относятся к разным этапам.")
        policy = steps[rec["stepId"]]["automation_policy"]
        automated = rec["technology"] not in {"manual", "none"}
        if policy == "manual_only" and automated:
            raise ValueError("Автоматизация manual_only запрещена.")
        if policy == "human_review" and automated:
            required_text(rec, ["humanControl"])
    return result
