import json
from pathlib import Path

from evaluation.report import build_markdown
from evaluation.runner import evaluate, load_jsonl, main

GOLD = Path(__file__).resolve().parents[1] / "gold" / "sample_gold.jsonl"
PREDICTIONS = Path(__file__).resolve().parents[1] / "gold" / "sample_predictions.jsonl"


def test_sample_evaluation_produces_all_sections():
    report = evaluate(load_jsonl(GOLD), load_jsonl(PREDICTIONS))
    assert set(report["tasks"]) == {"extraction", "classification", "retrieval", "answer"}
    assert report["tasks"]["classification"]["accuracy"] == 0.75
    assert report["tasks"]["retrieval"]["access_control_violations"] == 1
    assert report["passed"] is False
    markdown = build_markdown(report)
    for heading in ("Extraction", "Classification", "Retrieval", "Answers", "Gates"):
        assert heading in markdown


def test_cli_writes_both_files(tmp_path):
    out_md = tmp_path / "report.md"
    out_json = tmp_path / "report.json"
    code = main(["--gold", str(GOLD), "--predictions", str(PREDICTIONS),
                 "--out-md", str(out_md), "--out-json", str(out_json)])
    assert code == 1
    assert "AGENTICA Phase 1" in out_md.read_text(encoding="utf-8")
    assert json.loads(out_json.read_text(encoding="utf-8"))["gates"]
