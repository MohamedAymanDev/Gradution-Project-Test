import pytest

from evaluation.metrics import (
    answer_grounding,
    classification_report,
    extraction_report,
    flatten,
    retrieval_report,
)


def test_flatten_normalises_numbers_and_case():
    flat = flatten({"vendor": " Acme ", "total": "1,500.00", "meta": {"currency": "USD"}})
    assert flat == {"vendor": "acme", "total": 1500.0, "meta.currency": "usd"}


def test_extraction_counts_false_positives_and_negatives():
    gold = [
        {"id": "1", "fields": {"vendor": "Acme", "total": 100}},
        {"id": "2", "fields": {"vendor": "Nile", "total": 50}},
    ]
    predicted = [
        {"id": "1", "fields": {"vendor": "Acme", "total": 100, "extra": "x"}},
        {"id": "2", "fields": {"vendor": "Nile"}},
    ]
    report = extraction_report(gold, predicted)
    assert report["fields"]["vendor"]["f1"] == 1.0
    assert report["fields"]["total"]["recall"] == 0.5
    assert report["fields"]["extra"]["precision"] == 0.0
    assert report["f1"] < 1.0


def test_missing_prediction_is_counted():
    report = extraction_report([{"id": "1", "fields": {"a": 1}}], [])
    assert report["documents_missing_prediction"] == 1
    assert report["recall"] == 0.0


def test_classification_report_confusion():
    report = classification_report(["invoice", "cv", "invoice", "email"],
                                   ["invoice", "cv", "cv", "email"])
    assert report["accuracy"] == 0.75
    # one invoice was predicted as cv: precision drops, recall does not
    assert report["classes"]["cv"]["precision"] == 0.5
    assert report["classes"]["cv"]["recall"] == 1.0
    assert report["confusion"]["invoice"]["cv"] == 1


def test_retrieval_report_counts_violations():
    cases = [
        {"expected": ["a"], "retrieved": ["a", "b"], "levels": [1, 1], "max_level": 1},
        {"expected": ["c"], "retrieved": ["b", "c"], "levels": [3, 1], "max_level": 1},
    ]
    report = retrieval_report(cases, k=5)
    assert report["recall@5"] == 1.0
    assert report["mrr"] == pytest.approx((1 + 0.5) / 2, abs=1e-4)
    assert report["access_control_violations"] == 1


def test_answer_grounding_rates():
    report = answer_grounding([
        {"answer": "Answer [doc]", "sources": ["doc"], "should_refuse": False},
        {"answer": "Not found in the documents.", "sources": [], "should_refuse": True},
        {"answer": "Not found in the documents.", "sources": [], "should_refuse": False},
    ])
    assert report["citation_rate"] == pytest.approx(1 / 3, abs=1e-4)
    assert report["refusal_accuracy"] == 1.0
    assert report["wrong_refusals"] == 1
