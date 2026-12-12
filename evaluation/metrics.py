"""Metrics for the three things the project promises to measure.

* extraction  - field-level precision / recall / F1 on nested structured data
* classifier  - accuracy, per-class precision/recall/F1, confusion matrix
* retrieval   - recall@k, precision@k, MRR, and access-control violations
* answer      - did the answer cite a source, and did it answer at all
"""

from __future__ import annotations

import re
from collections import Counter, defaultdict
from typing import Any

DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def _normalise(value: Any) -> Any:
    """Make '1,500.00', '1500' and 1500.0 compare equal, and case-fold text."""
    if isinstance(value, str):
        text = value.strip()
        if DATE_RE.match(text):
            return text
        number = re.fullmatch(r"[-+]?[\d,]+(?:\.\d+)?", text)
        if number:
            return round(float(text.replace(",", "")), 2)
        return re.sub(r"\s+", " ", text).lower()
    if isinstance(value, (int, float)):
        return round(float(value), 2)
    return value


def flatten(data: Any, prefix: str = "") -> dict[str, Any]:
    """Flatten nested dicts/lists into dotted paths so fields can be compared."""
    flat: dict[str, Any] = {}
    if isinstance(data, dict):
        for key, value in data.items():
            flat.update(flatten(value, f"{prefix}.{key}" if prefix else str(key)))
    elif isinstance(data, list):
        for index, value in enumerate(data):
            flat.update(flatten(value, f"{prefix}[{index}]"))
    else:
        flat[prefix] = _normalise(data)
    return flat


def extraction_report(gold: list[dict[str, Any]],
                      predicted: list[dict[str, Any]]) -> dict[str, Any]:
    """Field-level P/R/F1 between two aligned lists of ``structured_data``.

    Each item needs ``id`` and ``fields`` (a dict). Extra predicted fields count
    as precision errors, exactly like a false positive.
    """
    by_id = {item["id"]: item for item in predicted}
    per_field: dict[str, dict[str, int]] = defaultdict(
        lambda: {"tp": 0, "fp": 0, "fn": 0})
    missing = 0
    for item in gold:
        match = by_id.get(item["id"])
        if match is None:
            missing += 1
            truth = flatten(item.get("fields", {}))
            for key in truth:
                per_field[key]["fn"] += 1
            continue
        truth = flatten(item.get("fields", {}))
        guess = flatten(match.get("fields", {}))
        for key, expected in truth.items():
            actual = guess.get(key)
            if actual is not None and actual == expected:
                per_field[key]["tp"] += 1
            else:
                per_field[key]["fn"] += 1
        for key in guess:
            if key not in truth:
                per_field[key]["fp"] += 1

    fields = {}
    totals = {"tp": 0, "fp": 0, "fn": 0}
    for key, counts in sorted(per_field.items()):
        tp, fp, fn = counts["tp"], counts["fp"], counts["fn"]
        precision = tp / (tp + fp) if tp + fp else 0.0
        recall = tp / (tp + fn) if tp + fn else 0.0
        f1 = 2 * precision * recall / (precision + recall) if precision + recall else 0.0
        fields[key] = {"precision": round(precision, 4), "recall": round(recall, 4),
                       "f1": round(f1, 4), "support": tp + fn}
        for name, value in (("tp", tp), ("fp", fp), ("fn", fn)):
            totals[name] += value

    precision = totals["tp"] / (totals["tp"] + totals["fp"]) if totals["tp"] + totals["fp"] else 0.0
    recall = totals["tp"] / (totals["tp"] + totals["fn"]) if totals["tp"] + totals["fn"] else 0.0
    f1 = 2 * precision * recall / (precision + recall) if precision + recall else 0.0
    return {
        "documents": len(gold),
        "documents_missing_prediction": missing,
        "precision": round(precision, 4),
        "recall": round(recall, 4),
        "f1": round(f1, 4),
        "fields": fields,
    }


def classification_report(gold: list[str], predicted: list[str]) -> dict[str, Any]:
    """Accuracy plus per-class precision/recall/F1 and a confusion matrix."""
    if len(gold) != len(predicted):
        raise ValueError("gold and predicted must have the same length")
    labels = sorted(set(gold) | set(predicted))
    confusion: dict[str, Counter] = {label: Counter() for label in labels}
    for truth, guess in zip(gold, predicted, strict=True):
        confusion[truth][guess] += 1

    per_class = {}
    for label in labels:
        tp = confusion[label][label]
        fp = sum(confusion[other][label] for other in labels if other != label)
        fn = sum(count for guess, count in confusion[label].items() if guess != label)
        precision = tp / (tp + fp) if tp + fp else 0.0
        recall = tp / (tp + fn) if tp + fn else 0.0
        f1 = 2 * precision * recall / (precision + recall) if precision + recall else 0.0
        per_class[label] = {"precision": round(precision, 4), "recall": round(recall, 4),
                            "f1": round(f1, 4), "support": tp + fn}
    correct = sum(confusion[label][label] for label in labels)
    return {
        "samples": len(gold),
        "accuracy": round(correct / len(gold), 4) if gold else 0.0,
        "classes": per_class,
        "confusion": {label: dict(confusion[label]) for label in labels},
    }


def retrieval_report(cases: list[dict[str, Any]], k: int = 5) -> dict[str, Any]:
    """recall@k, precision@k, MRR and permission violations.

    A case looks like ``{"expected": ["finance_01"], "retrieved": ["finance_01", ...],
    "max_level": 1, "levels": [1, 2]}``.
    """
    recalls, precisions, reciprocal_ranks, violations = [], [], [], 0
    for case in cases:
        expected = set(case.get("expected", []))
        retrieved = case.get("retrieved", [])[:k]
        hits = [doc for doc in retrieved if doc in expected]
        recalls.append(len(hits) / len(expected) if expected else 0.0)
        precisions.append(len(hits) / len(retrieved) if retrieved else 0.0)
        rank = next((i + 1 for i, doc in enumerate(retrieved) if doc in expected), None)
        reciprocal_ranks.append(1 / rank if rank else 0.0)
        max_level = case.get("max_level")
        if max_level is not None:
            violations += sum(1 for level in case.get("levels", []) if level > max_level)
    count = len(cases) or 1
    return {
        "cases": len(cases),
        f"recall@{k}": round(sum(recalls) / count, 4),
        f"precision@{k}": round(sum(precisions) / count, 4),
        "mrr": round(sum(reciprocal_ranks) / count, 4),
        "access_control_violations": violations,
    }


NOT_FOUND_MARKERS = ("not found in the documents", "المعلومة غير موجودة")


def answer_grounding(answers: list[dict[str, Any]]) -> dict[str, Any]:
    """Citation coverage and refusal handling.

    Each answer is ``{"answer": str, "sources": [...], "should_refuse": bool}``.
    """
    cited = 0
    refused_correctly = 0
    refused_wrongly = 0
    for item in answers:
        text = (item.get("answer") or "").lower()
        refused = any(marker in text for marker in NOT_FOUND_MARKERS)
        if item.get("sources"):
            cited += 1
        if item.get("should_refuse"):
            refused_correctly += int(refused)
        elif refused:
            refused_wrongly += 1
    total = len(answers) or 1
    must_refuse = sum(1 for a in answers if a.get("should_refuse")) or 1
    return {
        "answers": len(answers),
        "citation_rate": round(cited / total, 4),
        "refusal_accuracy": round(refused_correctly / must_refuse, 4),
        "wrong_refusals": refused_wrongly,
    }
