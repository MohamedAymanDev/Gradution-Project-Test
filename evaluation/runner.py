"""Run the Phase-1 evaluation and write a report.

Usage:

    python -m evaluation.runner --gold evaluation/gold/sample_gold.jsonl \
        --predictions evaluation/gold/sample_predictions.jsonl \
        --out-md evaluation/out/report.md --out-json evaluation/out/report.json

Exit code is 1 when a gate fails, so the same command can run in CI.

Both files are JSONL with the same ``id`` per row. The ``task`` field says which
metric the row feeds:

    {"id": "inv-01", "task": "extraction", "fields": {"vendor": "Acme", "total": 1500}}
    {"id": "doc-01", "task": "classification", "label": "invoice"}
    {"id": "q-01",  "task": "retrieval", "expected": ["finance_01"], "max_level": 1}
    {"id": "a-01",  "task": "answer", "should_refuse": false}
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

from evaluation.metrics import (
    answer_grounding,
    classification_report,
    extraction_report,
    retrieval_report,
)
from evaluation.report import build_markdown

# Phase-1 acceptance gates from the plan the team agreed on.
GATES = {"extraction_f1": 0.85, "classification_accuracy": 0.90}


def load_jsonl(path: str | Path) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    with Path(path).open(encoding="utf-8") as handle:
        for number, line in enumerate(handle, start=1):
            line = line.strip()
            if not line:
                continue
            try:
                rows.append(json.loads(line))
            except json.JSONDecodeError as exc:
                raise ValueError(f"{path}:{number} is not valid JSON: {exc}") from exc
    return rows


def _by_task(rows: list[dict[str, Any]], task: str) -> dict[str, dict[str, Any]]:
    return {row["id"]: row for row in rows if row.get("task") == task}


def evaluate(gold: list[dict[str, Any]], predictions: list[dict[str, Any]],
             k: int = 5) -> dict[str, Any]:
    """Compare predictions with gold and return every metric plus the gates."""
    gold_extraction = _by_task(gold, "extraction")
    pred_extraction = _by_task(predictions, "extraction")
    gold_classification = _by_task(gold, "classification")
    pred_classification = _by_task(predictions, "classification")

    report: dict[str, Any] = {"k": k, "tasks": {}}

    if gold_extraction:
        report["tasks"]["extraction"] = extraction_report(
            [{"id": key, "fields": value.get("fields", {})}
             for key, value in gold_extraction.items()],
            [{"id": key, "fields": value.get("fields", {})}
             for key, value in pred_extraction.items()],
        )

    if gold_classification:
        ids = list(gold_classification)
        report["tasks"]["classification"] = classification_report(
            [gold_classification[i].get("label", "") for i in ids],
            [pred_classification.get(i, {}).get("label", "") for i in ids],
        )

    retrieval_cases = []
    for key, value in _by_task(gold, "retrieval").items():
        prediction = _by_task(predictions, "retrieval").get(key, {})
        retrieval_cases.append({
            "expected": value.get("expected", []),
            "retrieved": prediction.get("retrieved", []),
            "levels": prediction.get("levels", []),
            "max_level": value.get("max_level"),
        })
    if retrieval_cases:
        report["tasks"]["retrieval"] = retrieval_report(retrieval_cases, k=k)

    answer_rows = []
    for key, value in _by_task(gold, "answer").items():
        prediction = _by_task(predictions, "answer").get(key, {})
        answer_rows.append({
            "answer": prediction.get("answer", ""),
            "sources": prediction.get("sources", []),
            "should_refuse": bool(value.get("should_refuse")),
        })
    if answer_rows:
        report["tasks"]["answer"] = answer_grounding(answer_rows)

    gates = {
        "extraction_f1": report["tasks"].get("extraction", {}).get("f1", 0.0)
        >= GATES["extraction_f1"],
        "classification_accuracy": report["tasks"].get("classification", {})
        .get("accuracy", 0.0) >= GATES["classification_accuracy"],
        "no_access_control_violations": report["tasks"].get("retrieval", {})
        .get("access_control_violations", 0) == 0,
    }
    report["gates"] = gates
    report["passed"] = all(gates.values())
    return report


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="AGENTICA evaluation runner (P7)")
    parser.add_argument("--gold", required=True, help="gold JSONL")
    parser.add_argument("--predictions", required=True, help="predictions JSONL")
    parser.add_argument("--out-md", help="write a markdown report here")
    parser.add_argument("--out-json", help="write the raw report here")
    parser.add_argument("--k", type=int, default=5, help="retrieval cut-off")
    args = parser.parse_args(argv)

    report = evaluate(load_jsonl(args.gold), load_jsonl(args.predictions), k=args.k)
    markdown = build_markdown(report)

    if args.out_md:
        Path(args.out_md).parent.mkdir(parents=True, exist_ok=True)
        Path(args.out_md).write_text(markdown, encoding="utf-8")
    else:
        print(markdown)
    if args.out_json:
        Path(args.out_json).parent.mkdir(parents=True, exist_ok=True)
        Path(args.out_json).write_text(json.dumps(report, indent=2), encoding="utf-8")

    return 0 if report["passed"] else 1


if __name__ == "__main__":
    sys.exit(main())
