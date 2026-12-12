from __future__ import annotations

import argparse
import csv
import hashlib
import json
import math
import os
import re
import statistics
import zipfile
from collections import Counter, defaultdict
from datetime import datetime, timezone
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation
from pathlib import Path
from typing import Any

# ==============================================================================
# Agentica Email Analytics Builder (Standalone Department Module — Section 02)
# Version: 1.1.3 (Phase 1 Unified Static Public Snapshot Release — Naming & Semantic Lock)
# ==============================================================================
# Locked Analytical & Security Definitions:
#   - Two strictly separated datasets (NEVER merged into a single total):
#       * Stage 1 (emails_with_split*.csv): Spam/Ham classifier corpus (4,993)
#       * Stage 2 (dev_emails*.json / 300_7*.md): Department routing dev set (300)
#   - No Timestamps in Phase 1: time-series, peak-hour, and live SLA turnaround
#     metrics are explicitly deferred (Phase 2 / Blocked).
#   - No Model Predictions in Phase 1: Precision/Recall/F1/ROC are deferred.
#   - URL Signal Regex handles both standard URLs (https://, www.) and
#     space-tokenized Enron corpus URLs (http : / /, www .).
#   - Explicit Spoofed/BEC domain allowlist (SPOOFED_BEC_DOMAINS) rather than
#     broad substring matching; BEC amounts use Decimal + single-amount guard
#     and represent Attempted Wire Fraud, NOT actual financial loss.
#   - Static Public Snapshot Security (Fail-Closed L1-L2 ONLY):
#       * Static files under frontend/public/data/ enforce a unified ceiling
#         staticPublicAssetClassificationCeiling = 2 (L1-L2 ONLY).
#       * Level 3, Level 4, missing/invalid classification_level, and non-governance
#         documents (filenames & metadata included) are NEVER written to public JSON.
#       * Excluded above-ceiling docs (L3+L4 combined) are reported ONLY via a single
#         excludedAboveCeilingPolicyCount counter (no separate L3/L4 side-channel).
#       * Separates kbInspectionStatus="unavailable" from "inspected".
#   - Cross-Domain Benchmark (EML-V01) reads Finance avgCompleteMonthSpend from
#     finance-analytics.json dynamically, rejecting bool/NaN/Inf/<=0 values.
# ==============================================================================

ALLOWED_STAGE1_LABELS = {"ham", "spam"}
ALLOWED_STAGE1_SPLITS = {"train", "val", "test"}
EXPECTED_SPLIT_TARGETS_PCT: dict[str, float] = {
    "train": 70.0,
    "val": 15.0,
    "test": 15.0,
}
SPLIT_TOLERANCE_PCT = 0.5

ALLOWED_STAGE2_CATEGORIES = {"general", "finance", "hr", "legal", "support", "spam"}
ALLOWED_STAGE2_PRIORITIES = {"high", "medium", "low"}
OPERATIONAL_DEPARTMENTS = ("general", "finance", "hr", "legal", "support")

INTERNAL_DOMAINS = {"company-internal.com"}
SPOOFED_BEC_DOMAINS = {"company-interna1-billing.com"}

ALLOWED_GOVERNANCE_DOC_TYPES = {"policy", "procedure", "handbook"}
STATIC_PUBLIC_MAX_CLASSIFICATION_LEVEL = 2  # L1-L2 ONLY in static public/data JSON

# Single source of truth for Stage 1 Signal Lift regexes (recorded verbatim in buildMetadata)
SPAM_SIGNAL_PATTERNS: dict[str, dict[str, str]] = {
    "urlHttp": {
        "label": "HTTP/HTTPS URL Pattern",
        "pattern": r"\bhttps?\s*:\s*/\s*/",
        "note": "Matches both standard (https://, http://) and space-tokenized corpus URLs (http : / /).",
    },
    "urlHttpOrWww": {
        "label": "HTTP/HTTPS or WWW Link",
        "pattern": r"(?:\bhttps?\s*:\s*/\s*/|\bwww\s*\.)",
        "note": "Matches http(s):// and www. prefixes, including space-tokenized punctuation.",
    },
    "currencyOrOffer": {
        "label": "Currency / Promotional Offer",
        "pattern": r"\$|\b(?:usd|dollar|dollars|money|price|save|discount|offer|free|cash)\b",
        "note": "Lexical indicator for monetary/promotional vocabulary.",
    },
    "urgencyCta": {
        "label": "Urgency / Call-to-Action",
        "pattern": r"\b(?:urgent|immediately|act now|limited time|hurry|expire|asap|today only)\b",
        "note": "Lexical indicator for urgency phrasing.",
    },
    "pharmaKeywords": {
        "label": "Pharmaceutical / Meds Keywords",
        "pattern": r"\b(?:viagra|cialis|pills|medication|pharmacy|prescription|drugs|meds)\b",
        "note": "High-lift spam-specific pharmaceutical vocabulary.",
    },
}

KEYWORD_MIN_SPAM_DF_PCT = 5.0
KEYWORD_MIN_HAM_DOCS = 20
KEYWORD_STOPWORDS = {
    "the", "and", "for", "that", "this", "with", "you", "your", "from", "are",
    "have", "will", "not", "all", "can", "but", "our", "out", "has", "was",
    "were", "been", "they", "their", "what", "when", "where", "which", "who",
    "how", "why", "into", "about", "more", "some", "any", "one", "two", "get",
    "may", "would", "could", "should", "also", "just", "only", "very", "than",
    "then", "them", "these", "those", "its", "his", "her", "she", "him", "there",
    "here", "subject", "com", "www", "http", "https", "html", "net", "org",
}

VALID_USD_AMOUNT_RE = re.compile(r"^(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?$")
RAW_USD_TOKEN_RE = re.compile(r"\$([0-9][0-9.,]*)")
WORD_TOKEN_RE = re.compile(r"[a-z]{3,}")
TEMPLATE_NORM_RE = re.compile(r"\$[0-9][0-9.,]*|\bINV-[A-Z0-9-]+\b|\b\d+\b")


def round_money(val: Decimal) -> float:
    return float(val.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))


def is_valid_positive_number(val: Any) -> bool:
    """Strictly accept finite positive int/float while rejecting bool, NaN, Inf, and <= 0."""
    return (
        not isinstance(val, bool)
        and isinstance(val, (int, float))
        and math.isfinite(val)
        and val > 0
    )


def zip_members(z: zipfile.ZipFile, suffix: str) -> list[str]:
    return sorted(
        n for n in z.namelist()
        if n.lower().endswith(suffix)
        and not n.startswith("__MACOSX")
        and not Path(n).name.startswith("._")
    )


def find_file(
    base_dir: Path,
    patterns: list[str],
    required: bool = True,
    deterministic: bool = False,
) -> Path | None:
    candidates: list[Path] = []
    for pattern in patterns:
        candidates.extend(base_dir.glob(pattern))
    candidates = list(dict.fromkeys(candidates))
    if candidates:
        if deterministic:
            candidates.sort(key=lambda p: p.name)
        else:
            candidates.sort(key=lambda p: (p.stat().st_mtime, p.name), reverse=True)
        if len(candidates) > 1:
            mode = "alphabetical (deterministic)" if deterministic else "newest mtime"
            print(
                f"  [warn] {len(candidates)} files match {patterns}; using {mode}: "
                f"{candidates[0].name}"
            )
        return candidates[0]
    if required:
        raise FileNotFoundError(
            f"Could not find any file matching {patterns} in {base_dir}"
        )
    return None


def build_input_manifest_entry(path: Path | None, schema_version: str) -> dict[str, Any] | None:
    if path is None or not path.exists():
        return None
    raw = path.read_bytes()
    return {
        "fileName": path.name,
        "sizeBytes": len(raw),
        "sha256": hashlib.sha256(raw).hexdigest(),
        "inputSchemaVersion": schema_version,
    }


def quantile(sorted_vals: list[float], q: float) -> float:
    if not sorted_vals:
        return 0.0
    n = len(sorted_vals)
    pos = (n - 1) * q
    lo = math.floor(pos)
    hi = math.ceil(pos)
    if lo == hi:
        return sorted_vals[lo]
    return sorted_vals[lo] + (sorted_vals[hi] - sorted_vals[lo]) * (pos - lo)


def sample_skewness(values: list[int | float]) -> float:
    n = len(values)
    if n < 3:
        return 0.0
    mean_v = statistics.mean(values)
    std_v = statistics.stdev(values)
    if std_v == 0:
        return 0.0
    m3 = sum(((x - mean_v) / std_v) ** 3 for x in values)
    return round((n / ((n - 1) * (n - 2))) * m3, 2)


def summarize_distribution(values: list[int]) -> dict[str, Any]:
    if not values:
        return {
            "count": 0,
            "mean": 0.0,
            "median": 0.0,
            "std": 0.0,
            "p90": 0.0,
            "min": 0,
            "max": 0,
            "skewness": 0.0,
        }
    s = sorted(values)
    return {
        "count": len(values),
        "mean": round(statistics.mean(values), 1),
        "median": round(statistics.median(values), 1),
        "std": round(statistics.stdev(values), 1) if len(values) > 1 else 0.0,
        "p90": round(quantile([float(x) for x in s], 0.90), 1),
        "min": s[0],
        "max": s[-1],
        "skewness": sample_skewness(values),
    }


def parse_frontmatter(md_text: str) -> tuple[dict[str, str], str]:
    meta: dict[str, str] = {}
    title = ""
    lines = md_text.splitlines()
    body_start = 0
    if lines and lines[0].strip() == "---":
        for idx in range(1, len(lines)):
            if lines[idx].strip() == "---":
                body_start = idx + 1
                break
            if ":" in lines[idx]:
                k, v = lines[idx].split(":", 1)
                meta[k.strip()] = v.strip()
    for line in lines[body_start:]:
        stripped = line.strip()
        if stripped.startswith("# "):
            title = stripped[2:].strip()
            break
    return meta, title


def load_email_records(path: Path) -> tuple[list[dict[str, Any]], int]:
    """
    Explicit extension-aware loader for Stage 2 JSON or Markdown-wrapped JSON.
    Returns (valid_dict_records, non_dict_item_count) so malformed items are audited.
    """
    raw_text = path.read_text(encoding="utf-8-sig").strip()
    suffix = path.suffix.lower()

    if suffix == ".json":
        parsed = json.loads(raw_text)
    elif suffix == ".md":
        fenced = re.search(r"```(?:json)?\s*(\[.*?\])\s*```", raw_text, re.S)
        payload = fenced.group(1) if fenced else raw_text
        parsed = json.loads(payload)
    else:
        raise ValueError(f"Unsupported Stage 2 email dataset extension: {suffix}")

    if not isinstance(parsed, list):
        raise ValueError(f"Expected a JSON array of email records in {path.name}")

    dict_items: list[dict[str, Any]] = []
    non_dict_count = 0
    for item in parsed:
        if isinstance(item, dict):
            dict_items.append(item)
        else:
            non_dict_count += 1
    return dict_items, non_dict_count


def classify_sender_domain(domain: str, category: str) -> str:
    """Strict 4-way domain classifier using explicit allowlists (no broad substring heuristics)."""
    d = domain.strip().lower()
    if d in INTERNAL_DOMAINS:
        return "Internal"
    if d in SPOOFED_BEC_DOMAINS:
        return "Spoofed/BEC"
    if category == "spam":
        return "Other Spam/Phishing Domains"
    return "External Non-Spam"


def build_insight_catalog(
    eml_v01_ready: bool,
    eml_v02_ready: bool,
    inspected_general_l1_l2_filenames: set[str],
) -> list[dict[str, Any]]:
    """
    Approved Section 02 Email Insight Catalog with all 7 governance fields.
    Dynamically adjusts EML-V01 and EML-V02 readiness based on actual runtime inputs.
    """
    gen02_ref = (
        "general_02_it_security_acceptable_use.md (L2)"
        if "general_02_it_security_acceptable_use.md" in inspected_general_l1_l2_filenames
        else "Unverified — KB Not Inspected"
    )
    return [
        # ---- Level 1: Standard ----
        {
            "id": "EML-S01",
            "name": "Spam Class Distribution — Stage 1 Dataset",
            "level": "Standard",
            "presentation_target": "Dashboard",
            "implementation_phase": "Phase 1",
            "data_readiness": "Ready",
            "definition_status": "Approved",
            "validation_status": "Pending Runtime Verification",
            "calculation_method": "COUNT(*) + ham% / spam% on deduplicated valid Stage 1 corpus rows",
            "limitations": "Reflects offline Stage 1 training/evaluation corpus, NOT live enterprise inbox traffic.",
            "evidence_source": "CSV columns: emails_with_split.csv[label]",
        },
        {
            "id": "EML-S02",
            "name": "Stratified Split Integrity",
            "level": "Standard",
            "presentation_target": "Both",
            "implementation_phase": "Phase 1",
            "data_readiness": "Ready",
            "definition_status": "Approved",
            "validation_status": "Pending Runtime Verification",
            "calculation_method": "COUNT per split x label verified against 70/15/15 target (+/-0.5% tolerance)",
            "limitations": "Verifies dataset stratification only; does not measure classifier generalization.",
            "evidence_source": "CSV columns: emails_with_split.csv[split, label]",
        },
        {
            "id": "EML-S03",
            "name": "Message Length Distribution",
            "level": "Standard",
            "presentation_target": "AI",
            "implementation_phase": "Phase 1",
            "data_readiness": "Ready",
            "definition_status": "Approved",
            "validation_status": "Pending Runtime Verification",
            "calculation_method": "MEDIAN, AVG, P90, and sample skewness of character and word lengths (ham vs spam)",
            "limitations": "Length distributions are right-skewed; median is more robust than mean.",
            "evidence_source": "CSV columns: emails_with_split.csv[text, label]",
        },
        {
            "id": "EML-S04",
            "name": "Routed Volume by Department",
            "level": "Standard",
            "presentation_target": "Dashboard",
            "implementation_phase": "Phase 1",
            "data_readiness": "Ready",
            "definition_status": "Approved",
            "validation_status": "Pending Runtime Verification",
            "calculation_method": "COUNT and share% per category on accepted Stage 2 routing records",
            "limitations": "Reflects Stage 2 routing development set (300 records), NOT live operational mail volume.",
            "evidence_source": "JSON fields: dev_emails_final.json[category, department]",
        },
        {
            "id": "EML-S05",
            "name": "Priority Distribution",
            "level": "Standard",
            "presentation_target": "Both",
            "implementation_phase": "Phase 1",
            "data_readiness": "Ready",
            "definition_status": "Approved",
            "validation_status": "Pending Runtime Verification",
            "calculation_method": "COUNT and share% per priority (high, medium, low)",
            "limitations": "Ground-truth labels only; BEC spoofing attempts are labeled as spam with priority='low' in the Stage 2 dataset despite urgent subject lines (NOT confirmed live quarantine events).",
            "evidence_source": "JSON field: dev_emails_final.json[priority]",
        },
        {
            "id": "EML-S06",
            "name": "Attachment Rate by Department",
            "level": "Standard",
            "presentation_target": "Both",
            "implementation_phase": "Phase 1",
            "data_readiness": "Ready",
            "definition_status": "Approved",
            "validation_status": "Pending Runtime Verification",
            "calculation_method": "SUM(has_attachment) / COUNT(*) overall and per category",
            "limitations": "Boolean flag only; file types (PDF vs image) and file sizes are not present in Phase 1.",
            "evidence_source": "JSON fields: dev_emails_final.json[category, has_attachment]",
        },
        {
            "id": "EML-S07",
            "name": "Sender Domain Classification (4-Way)",
            "level": "Standard",
            "presentation_target": "Both",
            "implementation_phase": "Phase 1",
            "data_readiness": "Ready",
            "definition_status": "Approved",
            "validation_status": "Pending Runtime Verification",
            "calculation_method": "Explicit classification: Internal vs External Non-Spam vs Other Spam/Phishing Domains vs Spoofed/BEC",
            "limitations": "Uses explicit allowlists (INTERNAL_DOMAINS, SPOOFED_BEC_DOMAINS); does not replace DNS/SPF/DKIM/DMARC verification.",
            "evidence_source": "JSON fields: dev_emails_final.json[sender_domain, category]",
        },
        {
            "id": "EML-S08",
            "name": "Email Data Quality Status",
            "level": "Standard",
            "presentation_target": "Dashboard",
            "implementation_phase": "Phase 1",
            "data_readiness": "Ready",
            "definition_status": "Approved",
            "validation_status": "Pending Runtime Verification",
            "calculation_method": "Nulls, non-dict items, exact/conflicting ID duplicates, and raw vs accepted category==department parity",
            "limitations": "Measures record-level schema integrity only; see EML-A07 for synthetic template repetition.",
            "evidence_source": "Cross-stage audit over emails_with_split.csv & dev_emails_final.json",
        },
        # ---- Level 2: Advanced ----
        {
            "id": "EML-A01",
            "name": "Spam Signal Lift Analysis",
            "level": "Advanced",
            "presentation_target": "Both",
            "implementation_phase": "Phase 1",
            "data_readiness": "Ready",
            "definition_status": "Approved",
            "validation_status": "Pending Runtime Verification",
            "calculation_method": "Document-level prevalence ratio (spam% / ham%) for space-aware URL, currency/offer, urgency, and pharma regex patterns",
            "limitations": "Statistical lexical explainability only; NOT equivalent to trained classifier feature weights.",
            "evidence_source": "Statistical model over emails_with_split.csv[text, label]",
        },
        {
            "id": "EML-A02",
            "name": "Top Discriminative Spam Keywords",
            "level": "Advanced",
            "presentation_target": "Both",
            "implementation_phase": "Phase 1",
            "data_readiness": "Ready",
            "definition_status": "Approved",
            "validation_status": "Pending Runtime Verification",
            "calculation_method": f"Document frequency (>= {KEYWORD_MIN_SPAM_DF_PCT}% spam DF) split into lift-ranked (ham docs >= {KEYWORD_MIN_HAM_DOCS}) and zero-ham exclusive indicators",
            "limitations": "Tokenization regex only; ignores semantic context, n-grams, and negation.",
            "evidence_source": "Statistical model over emails_with_split.csv[text, label]",
        },
        {
            "id": "EML-A03",
            "name": "Department x Priority Pressure Matrix",
            "level": "Advanced",
            "presentation_target": "Dashboard",
            "implementation_phase": "Phase 1",
            "data_readiness": "Ready",
            "definition_status": "Approved",
            "validation_status": "Pending Runtime Verification",
            "calculation_method": "Cross-tab category x priority with high-priority share% per category",
            "limitations": "Reflects Stage 2 development dataset (300 records), not live inbox SLA load.",
            "evidence_source": "JSON fields: dev_emails_final.json[category, priority]",
        },
        {
            "id": "EML-A04",
            "name": "Attachment Distribution by Department",
            "level": "Advanced",
            "presentation_target": "Both",
            "implementation_phase": "Phase 1",
            "data_readiness": "Ready",
            "definition_status": "Approved",
            "validation_status": "Pending Runtime Verification",
            "calculation_method": "(Finance attachments + Legal attachments) / Total Stage 2 attachments and per-department attachment share",
            "limitations": "Measures attachment presence only (has_attachment flag); does NOT prove OCR processing, OCR workload, page count, or MIME type.",
            "evidence_source": "JSON fields: dev_emails_final.json[category, has_attachment]",
        },
        {
            "id": "EML-A05",
            "name": "BEC Spoofing Attempts Identified",
            "level": "Advanced",
            "presentation_target": "Dashboard",
            "implementation_phase": "Phase 1",
            "data_readiness": "Partial",
            "definition_status": "Approved",
            "validation_status": "Pending Runtime Verification",
            "calculation_method": "Explicit SPOOFED_BEC_DOMAINS match + Decimal single-amount USD extraction (ambiguous/malformed excluded from total)",
            "limitations": "Reported attempted wire amounts from Stage 2 dev text only (validated single-amount attempts) — NOT confirmed financial loss and NOT confirmed system-blocked events.",
            "evidence_source": f"Facts: dev_emails_final.json[sender_domain, body]; Policy context: {gen02_ref}",
        },
        {
            "id": "EML-A06",
            "name": "External Threat Domain Breakdown",
            "level": "Advanced",
            "presentation_target": "AI",
            "implementation_phase": "Phase 1",
            "data_readiness": "Ready",
            "definition_status": "Approved",
            "validation_status": "Pending Runtime Verification",
            "calculation_method": "COUNT per sender_domain across category='spam' separating BEC from other phishing/promo domains",
            "limitations": "Synthetic repeated templates (7 emails per spam domain in Phase 1 dev set).",
            "evidence_source": f"Facts: dev_emails_final.json[sender_domain, category]; Policy context: {gen02_ref}",
        },
        {
            "id": "EML-A07",
            "name": "Template Diversity Audit",
            "level": "Advanced",
            "presentation_target": "AI",
            "implementation_phase": "Phase 1",
            "data_readiness": "Ready",
            "definition_status": "Approved",
            "validation_status": "Pending Runtime Verification",
            "calculation_method": "Unique subject, unique body, and unique number-normalized template ratios per (category, source)",
            "limitations": "Transparency metric for synthetic template repetition; does not measure real-world linguistic diversity.",
            "evidence_source": "JSON fields: dev_emails_final.json[category, source, subject, body]",
        },
        # ---- Level 3: Very Advanced & Deferred Phase 2 ----
        {
            "id": "EML-V01",
            "name": "BEC Exposure vs. Monthly Ledger Spend (Illustrative Scale Benchmark)",
            "level": "Very Advanced",
            "presentation_target": "AI",
            "implementation_phase": "Phase 1",
            "data_readiness": "Ready" if eml_v01_ready else "Unavailable",
            "definition_status": "Approved",
            "validation_status": "Pending Runtime Verification",
            "calculation_method": "validatedSingleAmountBecTotalUsd / finance.overview.avgCompleteMonthSpend * 100",
            "limitations": "Non-temporal illustrative scale benchmark only: BEC dev set has no timestamps whereas finance average is monthly; requires valid finance-analytics.json.",
            "evidence_source": "Cross-source: dev_emails_final.json + finance-analytics.json",
        },
        {
            "id": "EML-V02",
            "name": "Legal/Support Policy Representation Gap in Phase 1 Knowledge Base",
            "level": "Very Advanced",
            "presentation_target": "Both",
            "implementation_phase": "Phase 1",
            "data_readiness": "Ready" if eml_v02_ready else "Unavailable",
            "definition_status": "Approved",
            "validation_status": "Pending Runtime Verification",
            "calculation_method": "Compare Stage 2 high-priority share per department against Fail-Closed L1-L2 governance docs (policy/procedure/handbook) in knowledge_docs_T6.zip",
            "limitations": "Reflects Phase 1 static L1-L2 governance scope only (excludes above-ceiling L3/L4 and non-governance markdown); requires verified knowledge_docs_T6.zip.",
            "evidence_source": "Cross-source: dev_emails_final.json + knowledge_docs_T6.zip",
        },
        {
            "id": "EML-V03",
            "name": "Spam Filter Model Performance (Confusion Matrix / Precision / Recall / F1 / ROC-AUC)",
            "level": "Very Advanced",
            "presentation_target": "Both",
            "implementation_phase": "Phase 2",
            "data_readiness": "Blocked",
            "definition_status": "Approved",
            "validation_status": "Needs Validation",
            "calculation_method": "Confusion matrix & Precision/Recall/F1 (requires y_true + y_pred) and ROC-AUC (requires y_true + continuous y_score) on test split (749 emails)",
            "limitations": "Deferred to Phase 2; requires y_true, y_pred, and continuous prediction scores (y_score) from modeling team.",
            "evidence_source": "Deferred — pending y_true, y_pred, and continuous y_score evaluation artifacts",
        },
        {
            "id": "EML-V04",
            "name": "Live Email Volume & Peak-Hour Trend",
            "level": "Very Advanced",
            "presentation_target": "Dashboard",
            "implementation_phase": "Phase 2",
            "data_readiness": "Blocked",
            "definition_status": "Approved",
            "validation_status": "Needs Validation",
            "calculation_method": "Time-series email volume and hour-of-day heatmap",
            "limitations": "Deferred to Phase 2; no timestamps exist in Phase 1 email datasets.",
            "evidence_source": "Deferred — pending live mail server timestamps",
        },
        {
            "id": "EML-V05",
            "name": "Triage SLA & Escalation Turnaround",
            "level": "Very Advanced",
            "presentation_target": "Dashboard",
            "implementation_phase": "Phase 2",
            "data_readiness": "Blocked",
            "definition_status": "Approved",
            "validation_status": "Needs Validation",
            "calculation_method": "Elapsed business hours between received_at and resolved_at vs general_02 SLA",
            "limitations": "Deferred to Phase 2; requires received_at and resolved_at telemetry.",
            "evidence_source": "Deferred — pending live ticket/triage timestamps",
        },
        {
            "id": "EML-V06A",
            "name": "Semantic Topic Clustering",
            "level": "Very Advanced",
            "presentation_target": "AI",
            "implementation_phase": "Phase 2",
            "data_readiness": "Blocked",
            "definition_status": "Approved",
            "validation_status": "Needs Validation",
            "calculation_method": "Embedding-based topic clustering over diverse non-template corporate email corpus",
            "limitations": "Deferred to Phase 2; Stage 2 dev dataset is heavily template-repeated.",
            "evidence_source": "Deferred — pending diverse non-template production email corpus",
        },
        {
            "id": "EML-V06B",
            "name": "Thread Resolution Analysis",
            "level": "Very Advanced",
            "presentation_target": "AI",
            "implementation_phase": "Phase 2",
            "data_readiness": "Blocked",
            "definition_status": "Approved",
            "validation_status": "Needs Validation",
            "calculation_method": "Multi-turn thread depth and resolution tracking via thread_id and linked messages",
            "limitations": "Blocked in Phase 1 — thread_id and linked conversation messages are absent.",
            "evidence_source": "Deferred — pending threaded email ingestion (thread_id)",
        },
    ]


def build_email_snapshot(
    input_dir: Path,
    output_path: Path,
    deterministic: bool = False,
    explicit_files: dict[str, Path | None] | None = None,
) -> dict[str, Any]:
    explicit = explicit_files or {}
    input_manifest: dict[str, dict[str, Any] | None] = {
        "spamCsv": None,
        "devEmails": None,
        "knowledgeDocsZip": None,
        "financeSnapshotJson": None,
    }

    # ==========================================================================
    # STAGE 1: SPAM / HAM CLASSIFIER CORPUS (emails_with_split*.csv)
    # ==========================================================================
    spam_csv = explicit.get("spamCsv") or find_file(
        input_dir, ["emails_with_split*.csv"], required=True, deterministic=deterministic
    )
    assert spam_csv is not None
    input_manifest["spamCsv"] = build_input_manifest_entry(spam_csv, "emails_with_split_csv_v1")
    print(f"[Email Stage 1] Reading {spam_csv.name}")

    s1_grouped: dict[str, list[dict[str, Any]]] = defaultdict(list)
    s1_rejection_reasons: Counter[str] = Counter()
    s1_raw_row_count = 0

    with spam_csv.open("r", encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f)
        required_cols = {"text", "label", "split"}
        if not reader.fieldnames or not required_cols.issubset(set(reader.fieldnames)):
            raise ValueError(
                f"Stage 1 CSV missing required columns {required_cols}; found {reader.fieldnames}"
            )
        for row in reader:
            s1_raw_row_count += 1
            raw_text = row.get("text")
            if raw_text is None or not str(raw_text).strip():
                s1_rejection_reasons["empty_or_null_text"] += 1
                continue
            text_val = str(raw_text)
            label_val = str(row.get("label") or "").strip().lower()
            if label_val not in ALLOWED_STAGE1_LABELS:
                s1_rejection_reasons["invalid_label"] += 1
                continue
            split_val = str(row.get("split") or "").strip().lower()
            if split_val not in ALLOWED_STAGE1_SPLITS:
                s1_rejection_reasons["invalid_split"] += 1
                continue

            # Group by exact text for two-pass exact/conflicting deduplication;
            # whitespace-normalized near-duplicates are audited separately below.
            s1_grouped[text_val].append(
                {
                    "text": text_val,
                    "label": label_val,
                    "split": split_val,
                    "signature": (label_val, split_val),
                }
            )

    # Two-pass duplicate resolution for Stage 1
    s1_rows: list[dict[str, Any]] = []
    s1_exact_dups_excluded = 0
    s1_conflict_groups = 0
    s1_conflict_rows_excluded = 0

    for text_key in sorted(s1_grouped.keys()):
        grp = s1_grouped[text_key]
        unique_labels = {item["label"] for item in grp}
        if len(unique_labels) > 1:
            s1_conflict_groups += 1
            s1_conflict_rows_excluded += len(grp)
            continue
        if len(grp) > 1:
            s1_exact_dups_excluded += len(grp) - 1
        s1_rows.append(grp[0])

    if not s1_rows:
        raise ValueError("No valid Stage 1 spam/ham records found.")

    # Audit whitespace-normalized near-duplicates & potential cross-split overlap (audit-only, not dropped)
    norm_groups: dict[str, list[tuple[str, str]]] = defaultdict(list)
    for r in s1_rows:
        nkey = re.sub(r"\s+", " ", r["text"].strip().lower())
        norm_groups[nkey].append((r["label"], r["split"]))
    s1_norm_dup_groups = sum(1 for g in norm_groups.values() if len(g) > 1)
    s1_norm_extra_rows = sum(len(g) - 1 for g in norm_groups.values() if len(g) > 1)
    s1_cross_split_overlap_groups = sum(
        1 for g in norm_groups.values() if len(g) > 1 and len({sp for _, sp in g}) > 1
    )

    s1_total = len(s1_rows)
    s1_ham_rows = [r for r in s1_rows if r["label"] == "ham"]
    s1_spam_rows = [r for r in s1_rows if r["label"] == "spam"]
    s1_ham_cnt = len(s1_ham_rows)
    s1_spam_cnt = len(s1_spam_rows)
    s1_overall_spam_pct = round(s1_spam_cnt / s1_total * 100.0, 2)
    s1_overall_ham_pct = round(s1_ham_cnt / s1_total * 100.0, 2)

    # EML-S02: Stratified Split Integrity + 70/15/15 Target Verification
    split_breakdown: list[dict[str, Any]] = []
    max_split_target_dev = 0.0
    max_class_balance_dev = 0.0
    for split_name in ("train", "val", "test"):
        sp_grp = [r for r in s1_rows if r["split"] == split_name]
        sp_tot = len(sp_grp)
        sp_ham = sum(1 for r in sp_grp if r["label"] == "ham")
        sp_spam = sum(1 for r in sp_grp if r["label"] == "spam")
        sp_share_pct = round(sp_tot / s1_total * 100.0, 2)
        sp_spam_pct = round(sp_spam / sp_tot * 100.0, 2) if sp_tot > 0 else 0.0
        target_pct = EXPECTED_SPLIT_TARGETS_PCT[split_name]
        target_dev = round(abs(sp_share_pct - target_pct), 2)
        class_dev = round(abs(sp_spam_pct - s1_overall_spam_pct), 2)
        max_split_target_dev = max(max_split_target_dev, target_dev)
        max_class_balance_dev = max(max_class_balance_dev, class_dev)
        split_breakdown.append(
            {
                "split": split_name,
                "total": sp_tot,
                "ham": sp_ham,
                "spam": sp_spam,
                "sharePct": sp_share_pct,
                "expectedSharePct": target_pct,
                "targetDeviationPct": target_dev,
                "spamRatePct": sp_spam_pct,
                "classBalanceDeviationPct": class_dev,
            }
        )

    split_target_check_status = (
        f"Within Tolerance (±{SPLIT_TOLERANCE_PCT}%)"
        if max_split_target_dev <= SPLIT_TOLERANCE_PCT and max_class_balance_dev <= SPLIT_TOLERANCE_PCT
        else "Out of Tolerance"
    )

    # EML-S03: Length Distribution (Chars & Words + Skewness)
    length_stats = {
        "charLength": {
            "ham": summarize_distribution([len(r["text"]) for r in s1_ham_rows]),
            "spam": summarize_distribution([len(r["text"]) for r in s1_spam_rows]),
        },
        "wordCount": {
            "ham": summarize_distribution([len(r["text"].split()) for r in s1_ham_rows]),
            "spam": summarize_distribution([len(r["text"].split()) for r in s1_spam_rows]),
        },
    }

    # EML-A01: Spam Signal Lift Analysis (single source of truth regexes)
    signal_lift: list[dict[str, Any]] = []
    for sig_key, sig_cfg in SPAM_SIGNAL_PATTERNS.items():
        compiled = re.compile(sig_cfg["pattern"], re.IGNORECASE)
        spam_matches = sum(1 for r in s1_spam_rows if compiled.search(r["text"]))
        ham_matches = sum(1 for r in s1_ham_rows if compiled.search(r["text"]))
        spam_pct = round(spam_matches / max(s1_spam_cnt, 1) * 100.0, 2)
        ham_pct = round(ham_matches / max(s1_ham_cnt, 1) * 100.0, 2)
        lift = (
            round((spam_matches / max(s1_spam_cnt, 1)) / (ham_matches / max(s1_ham_cnt, 1)), 2)
            if ham_matches > 0
            else None
        )
        signal_lift.append(
            {
                "signalKey": sig_key,
                "label": sig_cfg["label"],
                "regex": sig_cfg["pattern"],
                "note": sig_cfg["note"],
                "spamCount": spam_matches,
                "spamPct": spam_pct,
                "hamCount": ham_matches,
                "hamPct": ham_pct,
                "liftRatio": lift,
            }
        )

    # EML-A02: Discriminative Keywords (Lift-Ranked vs Zero-Ham Exclusive)
    spam_df: Counter[str] = Counter()
    ham_df: Counter[str] = Counter()
    for r in s1_spam_rows:
        toks = {w for w in WORD_TOKEN_RE.findall(r["text"].lower()) if w not in KEYWORD_STOPWORDS}
        spam_df.update(toks)
    for r in s1_ham_rows:
        toks = {w for w in WORD_TOKEN_RE.findall(r["text"].lower()) if w not in KEYWORD_STOPWORDS}
        ham_df.update(toks)

    lift_ranked_keywords: list[dict[str, Any]] = []
    zero_ham_indicators: list[dict[str, Any]] = []

    for word, s_cnt in spam_df.items():
        s_rate = s_cnt / max(s1_spam_cnt, 1)
        if s_rate * 100.0 < KEYWORD_MIN_SPAM_DF_PCT:
            continue
        h_cnt = ham_df.get(word, 0)
        if h_cnt == 0:
            zero_ham_indicators.append(
                {
                    "keyword": word,
                    "spamDocCount": s_cnt,
                    "spamDocPct": round(s_rate * 100.0, 2),
                    "hamDocCount": 0,
                    "hamDocPct": 0.0,
                }
            )
        elif h_cnt >= KEYWORD_MIN_HAM_DOCS:
            h_rate = h_cnt / max(s1_ham_cnt, 1)
            lift_ranked_keywords.append(
                {
                    "keyword": word,
                    "spamDocCount": s_cnt,
                    "spamDocPct": round(s_rate * 100.0, 2),
                    "hamDocCount": h_cnt,
                    "hamDocPct": round(h_rate * 100.0, 2),
                    "liftRatio": round(s_rate / h_rate, 2),
                }
            )

    zero_ham_indicators.sort(key=lambda x: (-x["spamDocCount"], x["keyword"]))
    lift_ranked_keywords.sort(key=lambda x: (-x["liftRatio"], -x["spamDocCount"], x["keyword"]))

    # ==========================================================================
    # STAGE 2: OPERATIONAL ROUTING & BEC DEV SET (dev_emails*.json / 300_7*.md)
    # ==========================================================================
    dev_emails_path = explicit.get("devEmails") or find_file(
        input_dir, ["dev_emails*.json", "300_7*.md"], required=True, deterministic=deterministic
    )
    assert dev_emails_path is not None
    input_manifest["devEmails"] = build_input_manifest_entry(dev_emails_path, "dev_emails_v1")
    print(f"[Email Stage 2] Reading {dev_emails_path.name}")

    raw_s2_dicts, s2_non_dict_count = load_email_records(dev_emails_path)
    s2_rejection_reasons: Counter[str] = Counter()
    if s2_non_dict_count > 0:
        s2_rejection_reasons["non_object_record"] += s2_non_dict_count

    s2_grouped: dict[str, list[dict[str, Any]]] = defaultdict(list)
    s2_schema_valid_for_parity = 0
    s2_parity_matches = 0

    for item in raw_s2_dicts:
        eid = str(item.get("email_id") or "").strip()
        if not eid:
            s2_rejection_reasons["missing_email_id"] += 1
            continue

        cat = str(item.get("category") or "").strip().lower()
        if cat not in ALLOWED_STAGE2_CATEGORIES:
            s2_rejection_reasons["invalid_category"] += 1
            continue

        dept = str(item.get("department") or "").strip().lower()
        if not dept:
            s2_rejection_reasons["missing_department"] += 1
            continue

        prio = str(item.get("priority") or "").strip().lower()
        if prio not in ALLOWED_STAGE2_PRIORITIES:
            s2_rejection_reasons["invalid_priority"] += 1
            continue

        has_att = item.get("has_attachment")
        if not isinstance(has_att, bool):
            s2_rejection_reasons["invalid_has_attachment_type"] += 1
            continue

        domain = str(item.get("sender_domain") or "").strip().lower()
        if not domain:
            s2_rejection_reasons["missing_sender_domain"] += 1
            continue

        subj = item.get("subject")
        body = item.get("body")
        src = str(item.get("source") or "unknown").strip()
        if not isinstance(subj, str) or not subj.strip():
            s2_rejection_reasons["missing_subject"] += 1
            continue
        if not isinstance(body, str) or not body.strip():
            s2_rejection_reasons["missing_body"] += 1
            continue

        # Measure raw schema-valid parity before enforcing category == department rule
        s2_schema_valid_for_parity += 1
        if cat == dept:
            s2_parity_matches += 1
        else:
            s2_rejection_reasons["category_department_mismatch"] += 1
            continue

        domain_class = classify_sender_domain(domain, cat)
        sig = (cat, dept, prio, has_att, domain, subj.strip(), body.strip(), src)
        s2_grouped[eid].append(
            {
                "email_id": eid,
                "category": cat,
                "department": dept,
                "priority": prio,
                "has_attachment": has_att,
                "sender_domain": domain,
                "domain_class": domain_class,
                "subject": subj.strip(),
                "body": body.strip(),
                "source": src,
                "signature": sig,
            }
        )

    # Two-pass duplicate resolution on email_id
    s2_rows: list[dict[str, Any]] = []
    s2_exact_dups_excluded = 0
    s2_conflict_groups: list[str] = []
    s2_conflict_rows_excluded = 0

    for eid in sorted(s2_grouped.keys()):
        grp = s2_grouped[eid]
        unique_sigs = {item["signature"] for item in grp}
        if len(unique_sigs) > 1:
            s2_conflict_groups.append(eid)
            s2_conflict_rows_excluded += len(grp)
            continue
        if len(grp) > 1:
            s2_exact_dups_excluded += len(grp) - 1
        s2_rows.append(grp[0])

    if not s2_rows:
        raise ValueError("No valid, conflict-free Stage 2 routing records found.")

    s2_total = len(s2_rows)
    raw_parity_pct = (
        round(s2_parity_matches / s2_schema_valid_for_parity * 100.0, 2)
        if s2_schema_valid_for_parity > 0
        else 0.0
    )
    accepted_parity_pct = round(
        sum(1 for r in s2_rows if r["category"] == r["department"]) / s2_total * 100.0, 2
    )

    # EML-S04, EML-S05, EML-S06, EML-A03: Category x Priority x Attachment Matrix
    cat_order = ("general", "finance", "hr", "legal", "support", "spam")
    by_category: list[dict[str, Any]] = []
    priority_totals: Counter[str] = Counter()
    total_attachments = 0
    total_high_priority = 0

    for cat in cat_order:
        grp = [r for r in s2_rows if r["category"] == cat]
        cnt = len(grp)
        hp = sum(1 for r in grp if r["priority"] == "high")
        mp = sum(1 for r in grp if r["priority"] == "medium")
        lp = sum(1 for r in grp if r["priority"] == "low")
        att = sum(1 for r in grp if r["has_attachment"])
        internal_cnt = sum(1 for r in grp if r["domain_class"] == "Internal")
        ext_hp = sum(1 for r in grp if r["priority"] == "high" and r["domain_class"] != "Internal")

        priority_totals["high"] += hp
        priority_totals["medium"] += mp
        priority_totals["low"] += lp
        total_attachments += att
        total_high_priority += hp

        by_category.append(
            {
                "category": cat,
                "count": cnt,
                "sharePct": round(cnt / s2_total * 100.0, 2),
                "priorityBreakdown": {"high": hp, "medium": mp, "low": lp},
                "highPriorityPct": round(hp / cnt * 100.0, 2) if cnt > 0 else 0.0,
                "attachments": att,
                "attachmentPct": round(att / cnt * 100.0, 2) if cnt > 0 else 0.0,
                "internalCount": internal_cnt,
                "externalCount": cnt - internal_cnt,
                "externalHighPriorityCount": ext_hp,
            }
        )

    priority_summary = [
        {
            "priority": p,
            "count": priority_totals[p],
            "sharePct": round(priority_totals[p] / s2_total * 100.0, 2),
        }
        for p in ("high", "medium", "low")
    ]

    # EML-A04: Attachment Distribution by Department (NO OCR workload claim)
    fin_att = next(c["attachments"] for c in by_category if c["category"] == "finance")
    leg_att = next(c["attachments"] for c in by_category if c["category"] == "legal")
    fin_leg_att = fin_att + leg_att
    high_prio_att = sum(1 for r in s2_rows if r["priority"] == "high" and r["has_attachment"])
    attachment_distribution = {
        "totalAttachments": total_attachments,
        "overallAttachmentPct": round(total_attachments / s2_total * 100.0, 2),
        "financeAttachments": fin_att,
        "legalAttachments": leg_att,
        "financePlusLegalAttachments": fin_leg_att,
        "financePlusLegalShareOfAttachmentsPct": (
            round(fin_leg_att / total_attachments * 100.0, 2) if total_attachments > 0 else 0.0
        ),
        "highPriorityWithAttachmentCount": high_prio_att,
        "highPriorityAttachmentPct": (
            round(high_prio_att / total_high_priority * 100.0, 2) if total_high_priority > 0 else 0.0
        ),
        "note": (
            "Measures attachment presence (has_attachment flag) by department only; "
            "does NOT prove OCR processing or OCR workload."
        ),
    }

    # EML-S07: 4-Way Sender Domain Classification
    domain_class_order = (
        "Internal",
        "External Non-Spam",
        "Other Spam/Phishing Domains",
        "Spoofed/BEC",
    )
    domain_class_counts = Counter(r["domain_class"] for r in s2_rows)
    sender_domain_classes = [
        {
            "domainClass": dc,
            "count": domain_class_counts[dc],
            "sharePct": round(domain_class_counts[dc] / s2_total * 100.0, 2),
        }
        for dc in domain_class_order
    ]

    # EML-A05 & EML-A06: BEC Spoofing Threat Analysis & External Threat Domains
    bec_rows = [r for r in s2_rows if r["domain_class"] == "Spoofed/BEC"]
    bec_single_amts: list[Decimal] = []
    bec_ambiguous_cnt = 0
    bec_invalid_fmt_cnt = 0
    bec_no_amt_cnt = 0
    bec_cases: list[dict[str, Any]] = []

    for r in sorted(bec_rows, key=lambda x: x["email_id"]):
        raw_tokens = [tok.rstrip(".,") for tok in RAW_USD_TOKEN_RE.findall(r["body"])]
        amt_status = "no_amount"
        amt_val: float | None = None
        if len(raw_tokens) == 0:
            bec_no_amt_cnt += 1
        else:
            invalid_toks = [tok for tok in raw_tokens if not VALID_USD_AMOUNT_RE.match(tok)]
            if invalid_toks:
                bec_invalid_fmt_cnt += 1
                amt_status = "invalid_amount_format"
            elif len(raw_tokens) > 1:
                bec_ambiguous_cnt += 1
                amt_status = "ambiguous_multiple_amounts"
            else:
                dec_amt = Decimal(raw_tokens[0].replace(",", ""))
                bec_single_amts.append(dec_amt)
                amt_val = round_money(dec_amt)
                amt_status = "validated_single_amount"

        bec_cases.append(
            {
                "emailId": r["email_id"],
                "senderDomain": r["sender_domain"],
                "subject": r["subject"],
                "assignedCategory": r["category"],
                "assignedPriority": r["priority"],
                "hasAttachment": r["has_attachment"],
                "amountStatus": amt_status,
                "attemptedAmountUsd": amt_val,
            }
        )

    bec_total_dec = sum(bec_single_amts, Decimal("0.00"))
    bec_total_usd = round_money(bec_total_dec)
    spam_total_cnt = sum(1 for r in s2_rows if r["category"] == "spam")

    bec_threat_analysis = {
        "title": "BEC Spoofing Attempts Identified",
        "isConfirmedFinancialLoss": False,
        "isConfirmedSystemBlocked": False,
        "spoofedDomainAllowlist": sorted(SPOOFED_BEC_DOMAINS),
        "totalBecAttempts": len(bec_rows),
        "shareOfStage2Pct": round(len(bec_rows) / s2_total * 100.0, 2),
        "shareOfStage2SpamPct": round(len(bec_rows) / max(spam_total_cnt, 1) * 100.0, 2),
        "singleAmountAttemptCount": len(bec_single_amts),
        "ambiguousAmountCount": bec_ambiguous_cnt,
        "invalidAmountFormatCount": bec_invalid_fmt_cnt,
        "noAmountCount": bec_no_amt_cnt,
        "validatedSingleAmountBecTotalUsd": bec_total_usd,
        "avgSingleAmountAttemptUsd": (
            round_money(bec_total_dec / Decimal(len(bec_single_amts))) if bec_single_amts else 0.0
        ),
        "minSingleAmountAttemptUsd": round_money(min(bec_single_amts)) if bec_single_amts else 0.0,
        "maxSingleAmountAttemptUsd": round_money(max(bec_single_amts)) if bec_single_amts else 0.0,
        "datasetLabelPriorityNote": (
            "All BEC attempts are labeled as category='spam' with priority='low' in the Stage 2 dataset "
            "despite urgent CEO wire-transfer subjects; this reflects ground-truth labeling only and does NOT "
            "prove confirmed live system-blocked events."
        ),
        "policyReferences": [],  # Populated dynamically below from inspected L1-L2 KB docs ONLY
        "disclaimer": (
            "validatedSingleAmountBecTotalUsd sums ONLY validated single-amount BEC attempts extracted "
            "from Stage 2 text. Represents BEC spoofing attempts identified — NOT confirmed financial loss "
            "and NOT confirmed system-blocked events."
        ),
        "cases": bec_cases,
    }

    threat_domain_buckets: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for r in s2_rows:
        if r["category"] == "spam":
            threat_domain_buckets[r["sender_domain"]].append(r)

    threat_domains: list[dict[str, Any]] = []
    for dom, grp in sorted(threat_domain_buckets.items(), key=lambda kv: (-len(kv[1]), kv[0])):
        is_bec = dom in SPOOFED_BEC_DOMAINS
        threat_domains.append(
            {
                "senderDomain": dom,
                "count": len(grp),
                "shareOfSpamPct": round(len(grp) / max(spam_total_cnt, 1) * 100.0, 2),
                "threatType": "BEC Lookalike Spoofing" if is_bec else "Phishing / Promotional Spam",
                "isBecSpoofing": is_bec,
                "uniqueSubjects": len({x["subject"] for x in grp}),
                "sampleSubject": sorted({x["subject"] for x in grp})[0],
            }
        )

    # EML-A07: Template Diversity Audit by (category, source)
    tmpl_buckets: dict[tuple[str, str], list[dict[str, Any]]] = defaultdict(list)
    for r in s2_rows:
        tmpl_buckets[(r["category"], r["source"])].append(r)

    template_diversity: list[dict[str, Any]] = []
    for (cat, src) in sorted(tmpl_buckets.keys()):
        grp = tmpl_buckets[(cat, src)]
        n_grp = len(grp)
        u_subj = len({x["subject"] for x in grp})
        u_body = len({x["body"] for x in grp})
        u_norm = len({TEMPLATE_NORM_RE.sub("<N>", x["body"]) for x in grp})
        template_diversity.append(
            {
                "category": cat,
                "source": src,
                "recordCount": n_grp,
                "uniqueSubjectCount": u_subj,
                "uniqueBodyCount": u_body,
                "uniqueNormalizedTemplateCount": u_norm,
                "subjectDiversityPct": round(u_subj / n_grp * 100.0, 1),
                "normalizedTemplateDiversityPct": round(u_norm / n_grp * 100.0, 1),
                "highTemplateRepetition": (u_subj / n_grp) < 0.25,
            }
        )

    # Interactive Stage 2 Filter Cube (category, priority, domainClass, hasAttachment, source)
    cube_map: Counter[tuple[str, str, str, bool, str]] = Counter()
    for r in s2_rows:
        cube_map[(r["category"], r["priority"], r["domain_class"], r["has_attachment"], r["source"])] += 1

    cube_rows = [
        {
            "category": cat,
            "priority": prio,
            "domainClass": dcls,
            "hasAttachment": att,
            "source": src,
            "count": cnt,
        }
        for (cat, prio, dcls, att, src), cnt in sorted(cube_map.items())
    ]

    # ==========================================================================
    # GOVERNANCE & EML-V02: FAIL-CLOSED KNOWLEDGE BASE POLICY COVERAGE GAP
    # ==========================================================================
    kb_zip = explicit.get("knowledgeDocsZip") or find_file(
        input_dir, ["knowledge_docs_T6*.zip"], required=False, deterministic=deterministic
    )
    kb_inspection_status = "unavailable"
    public_general_governance_docs: list[dict[str, Any]] = []
    kb_dept_governance_counts: Counter[str] = Counter()
    kb_dept_by_doctype: dict[str, Counter[str]] = defaultdict(Counter)
    kb_observed_l1_l2_doctypes: Counter[str] = Counter()
    kb_excluded_above_ceiling_count = 0
    kb_unclassified_or_invalid_count = 0
    kb_non_governance_doctype_count = 0

    if kb_zip and kb_zip.exists():
        input_manifest["knowledgeDocsZip"] = build_input_manifest_entry(kb_zip, "knowledge_docs_md_v1")
        kb_inspection_status = "inspected"
        with zipfile.ZipFile(kb_zip) as z:
            for name in zip_members(z, ".md"):
                txt = z.read(name).decode("utf-8-sig")
                meta, title = parse_frontmatter(txt)
                dept_id = meta.get("department_id", "").strip().lower()
                raw_lvl = meta.get("classification_level", "").strip()
                doc_type = meta.get("document_type", "").strip().lower()

                # Fail-Closed: missing, non-integer, or out-of-range classification_level -> exclude
                if not raw_lvl:
                    kb_unclassified_or_invalid_count += 1
                    continue
                try:
                    level = int(raw_lvl)
                except ValueError:
                    kb_unclassified_or_invalid_count += 1
                    continue
                if level not in (1, 2, 3, 4):
                    kb_unclassified_or_invalid_count += 1
                    continue
                if level > STATIC_PUBLIC_MAX_CLASSIFICATION_LEVEL:
                    # Strictly combined count only (L3+L4) — ZERO filenames/titles/metadata leaked
                    kb_excluded_above_ceiling_count += 1
                    continue

                kb_observed_l1_l2_doctypes[doc_type or "<missing>"] += 1

                # Strict document_type validation so arbitrary .md files are not counted as governance docs
                if doc_type not in ALLOWED_GOVERNANCE_DOC_TYPES:
                    kb_non_governance_doctype_count += 1
                    continue

                if dept_id:
                    kb_dept_governance_counts[dept_id] += 1
                    kb_dept_by_doctype[dept_id][doc_type] += 1

                if dept_id == "general":
                    public_general_governance_docs.append(
                        {
                            "fileName": Path(name).name,
                            "title": title,
                            "departmentId": dept_id,
                            "classificationLevel": level,
                            "documentType": doc_type,
                            "effectiveDate": meta.get("effective_date", ""),
                        }
                    )
        public_general_governance_docs.sort(key=lambda p: p["fileName"])
    inspected_general_l1_l2_names = {p["fileName"] for p in public_general_governance_docs}
    bec_threat_analysis["policyReferences"] = [
        fn for fn in ("general_02_it_security_acceptable_use.md",) if fn in inspected_general_l1_l2_names
    ]

    legal_high = next(c["priorityBreakdown"]["high"] for c in by_category if c["category"] == "legal")
    support_high = next(c["priorityBreakdown"]["high"] for c in by_category if c["category"] == "support")
    legal_support_high_share = (
        round((legal_high + support_high) / total_high_priority * 100.0, 2)
        if total_high_priority > 0
        else 0.0
    )

    if kb_inspection_status == "inspected":
        dept_coverage_matrix = [
            {
                "department": d,
                "stage2TotalEmails": next(c["count"] for c in by_category if c["category"] == d),
                "stage2HighPriorityEmails": next(c["priorityBreakdown"]["high"] for c in by_category if c["category"] == d),
                "stage2HighPriorityPct": next(c["highPriorityPct"] for c in by_category if c["category"] == d),
                "l1ToL2GovernanceDocCount": kb_dept_governance_counts[d],
                "strictPolicyDocCount": kb_dept_by_doctype[d]["policy"],
                "byDocumentType": {
                    dt: kb_dept_by_doctype[d][dt] for dt in sorted(ALLOWED_GOVERNANCE_DOC_TYPES)
                },
                "hasGovernanceCoverage": kb_dept_governance_counts[d] > 0,
                "hasStrictPolicyCoverage": kb_dept_by_doctype[d]["policy"] > 0,
            }
            for d in OPERATIONAL_DEPARTMENTS
        ]
        uncovered_depts = [row["department"] for row in dept_coverage_matrix if not row["hasGovernanceCoverage"]]
        gap_status = "Available — KB Inspected"
        gap_summary = (
            f"Legal + Support account for {legal_support_high_share:.1f}% ({legal_high + support_high}/{total_high_priority}) "
            f"of all Stage 2 high-priority emails while having 0 inspected L1-L2 governance documents "
            f"(policy/procedure/handbook) in knowledge_docs_T6."
            if ("legal" in uncovered_depts and "support" in uncovered_depts)
            else f"KB inspected; operational departments without L1-L2 governance documentation: {uncovered_depts}."
        )
    else:
        dept_coverage_matrix = [
            {
                "department": d,
                "stage2TotalEmails": next(c["count"] for c in by_category if c["category"] == d),
                "stage2HighPriorityEmails": next(c["priorityBreakdown"]["high"] for c in by_category if c["category"] == d),
                "stage2HighPriorityPct": next(c["highPriorityPct"] for c in by_category if c["category"] == d),
                "l1ToL2GovernanceDocCount": None,
                "strictPolicyDocCount": None,
                "byDocumentType": None,
                "hasGovernanceCoverage": None,
                "hasStrictPolicyCoverage": None,
            }
            for d in OPERATIONAL_DEPARTMENTS
        ]
        uncovered_depts = []
        gap_status = "Unavailable — Knowledge Base Not Provided"
        gap_summary = "Knowledge base archive was not provided; governance documentation coverage gap cannot be verified."

    governance_doc_coverage_gap = {
        "metricScope": "L1-L2 Static Public Governance Documentation Coverage (policy + procedure + handbook), with strictPolicyDocCount reported separately.",
        "kbInspectionStatus": kb_inspection_status,
        "staticPublicClassificationCeiling": STATIC_PUBLIC_MAX_CLASSIFICATION_LEVEL,
        "status": gap_status,
        "allowedGovernanceDocTypes": sorted(ALLOWED_GOVERNANCE_DOC_TYPES),
        "legalPlusSupportHighPriorityCount": legal_high + support_high,
        "legalPlusSupportHighPrioritySharePct": legal_support_high_share,
        "uncoveredOperationalDepartments": uncovered_depts,
        "departmentCoverageMatrix": dept_coverage_matrix,
        "publicGeneralGovernanceDocsL1ToL2": public_general_governance_docs,
        "excludedAboveCeilingPolicyCount": kb_excluded_above_ceiling_count,
        "unclassifiedOrInvalidPolicyCount": kb_unclassified_or_invalid_count,
        "nonGovernanceDocTypeExcludedCount": kb_non_governance_doctype_count,
        "observedL1ToL2DocTypes": dict(sorted(kb_observed_l1_l2_doctypes.items())),
        "summary": gap_summary,
        "classificationSecurityNote": (
            "Fail-Closed static snapshot policy: only L1-L2 governance docs are exported or counted in public/data JSON. "
            "Documents above the static publication ceiling (L3/L4) and unclassified/invalid/non-governance docs "
            "(including filenames, titles, and metadata) are strictly excluded; serving restricted docs requires a "
            "server-side RBAC-protected backend endpoint."
        ),
    }

    # ==========================================================================
    # CROSS-DOMAIN BENCHMARK (EML-V01): BEC vs FINANCE AVG MONTHLY SPEND
    # ==========================================================================
    finance_snapshot_path = explicit.get("financeSnapshotJson")
    if finance_snapshot_path is None:
        sibling_fin = output_path.parent / "finance-analytics.json"
        input_fin = input_dir / "finance-analytics.json"
        if sibling_fin.exists():
            finance_snapshot_path = sibling_fin
        elif input_fin.exists():
            finance_snapshot_path = input_fin

    cross_domain_benchmark: dict[str, Any] = {
        "status": "Unavailable",
        "presentationTarget": "AI",
        "isTemporalComparison": False,
        "validatedSingleAmountBecTotalUsd": bec_total_usd,
        "financeAvgCompleteMonthSpendUsd": None,
        "becToAvgMonthlySpendRatioPct": None,
        "disclaimer": (
            "Non-temporal illustrative scale benchmark only: BEC attempts come from an undated Stage 2 "
            "development set whereas Finance monthly average is a historical ledger rate."
        ),
    }

    if finance_snapshot_path and finance_snapshot_path.exists():
        try:
            fin_payload = json.loads(finance_snapshot_path.read_text(encoding="utf-8-sig"))
            fin_overview = fin_payload.get("overview") if isinstance(fin_payload, dict) else None
            avg_m_spend = fin_overview.get("avgCompleteMonthSpend") if isinstance(fin_overview, dict) else None
            cm_status = fin_overview.get("completeMonthStatsStatus") if isinstance(fin_overview, dict) else None
            if (
                is_valid_positive_number(avg_m_spend)
                and cm_status != "Unavailable"
                and bec_total_dec > Decimal("0")
            ):
                input_manifest["financeSnapshotJson"] = build_input_manifest_entry(
                    finance_snapshot_path,
                    f"finance_analytics_v{fin_payload.get('schemaVersion', 'unknown')}",
                )
                avg_m_dec = Decimal(str(avg_m_spend))
                ratio_pct = round(float(bec_total_dec / avg_m_dec * Decimal("100")), 2)
                cross_domain_benchmark.update(
                    {
                        "status": "Available — Non-Temporal Illustrative Scale Benchmark",
                        "financeAvgCompleteMonthSpendUsd": round_money(avg_m_dec),
                        "becToAvgMonthlySpendRatioPct": ratio_pct,
                    }
                )
        except (OSError, ValueError, json.JSONDecodeError, InvalidOperation):
            # Keep benchmark cleanly Unavailable on unreadable or malformed finance snapshot
            pass

    eml_v01_ready = cross_domain_benchmark["status"].startswith("Available")
    eml_v02_ready = kb_inspection_status == "inspected"

    # ==========================================================================
    # FINAL SNAPSHOT ASSEMBLY
    # ==========================================================================
    snapshot: dict[str, Any] = {
        "schemaVersion": "1.1.3",
        "department": "email",
        "generatedAt": (
            "1970-01-01T00:00:00+00:00" if deterministic else datetime.now(timezone.utc).isoformat()
        ),
        "buildMetadata": {
            "deterministicMode": deterministic,
            "staticPublicAssetClassificationCeiling": STATIC_PUBLIC_MAX_CLASSIFICATION_LEVEL,
            "datasetSeparationRule": (
                "Stage 1 (spam classifier corpus) and Stage 2 (department routing dev set) are strictly "
                "separated and NEVER merged into a single inbox total."
            ),
            "inputManifest": input_manifest,
            "signalRegexDefinitions": {
                k: v["pattern"] for k, v in SPAM_SIGNAL_PATTERNS.items()
            },
            "keywordThresholds": {
                "minSpamDocFreqPct": KEYWORD_MIN_SPAM_DF_PCT,
                "minHamDocCountForLiftRanking": KEYWORD_MIN_HAM_DOCS,
                "zeroHamExclusiveMinSpamDocFreqPct": KEYWORD_MIN_SPAM_DF_PCT,
            },
            "domainAllowlists": {
                "internalDomains": sorted(INTERNAL_DOMAINS),
                "spoofedBecDomains": sorted(SPOOFED_BEC_DOMAINS),
            },
            "timestampsAvailableInPhase1": False,
            "modelPredictionsAvailableInPhase1": False,
        },
        "dataQuality": {
            "stage1SpamCorpus": {
                "rawRowsRead": s1_raw_row_count,
                "validDeduplicatedRecords": s1_total,
                "rejectedRows": sum(s1_rejection_reasons.values()),
                "rejectionReasons": dict(sorted(s1_rejection_reasons.items())),
                "exactDuplicatesExcluded": s1_exact_dups_excluded,
                "conflictingDuplicateGroupCount": s1_conflict_groups,
                "conflictingDuplicateRowsExcluded": s1_conflict_rows_excluded,
                "whitespaceNormalizedNearDuplicateGroups": s1_norm_dup_groups,
                "whitespaceNormalizedNearDuplicateExtraRows": s1_norm_extra_rows,
                "crossSplitNearDuplicateOverlapGroups": s1_cross_split_overlap_groups,
            },
            "stage2RoutingDev": {
                "rawItemsRead": len(raw_s2_dicts) + s2_non_dict_count,
                "validDeduplicatedRecords": s2_total,
                "rejectedItems": sum(s2_rejection_reasons.values()),
                "rejectionReasons": dict(sorted(s2_rejection_reasons.items())),
                "exactIdDuplicatesExcluded": s2_exact_dups_excluded,
                "conflictingIdDuplicateGroupCount": len(s2_conflict_groups),
                "conflictingIdDuplicateRowsExcluded": s2_conflict_rows_excluded,
                "conflictingIdDuplicateSample": s2_conflict_groups[:10],
                "rawValidSchemaParityPct": raw_parity_pct,
                "acceptedRecordsCategoryDepartmentParityPct": accepted_parity_pct,
                "templateRepetitionReference": "See stage2RoutingDev.templateDiversityAudit (EML-A07).",
            },
            "knowledgeBase": {
                "kbInspectionStatus": kb_inspection_status,
                "staticPublicClassificationCeiling": STATIC_PUBLIC_MAX_CLASSIFICATION_LEVEL,
                "excludedAboveCeilingPolicyCount": kb_excluded_above_ceiling_count,
                "unclassifiedOrInvalidPolicyCount": kb_unclassified_or_invalid_count,
                "nonGovernanceDocTypeExcludedCount": kb_non_governance_doctype_count,
            },
        },
        "overview": {
            "stage1TotalEmails": s1_total,
            "stage1HamCount": s1_ham_cnt,
            "stage1SpamCount": s1_spam_cnt,
            "stage1HamPct": s1_overall_ham_pct,
            "stage1SpamPct": s1_overall_spam_pct,
            "stage1SplitTargetCheckStatus": split_target_check_status,
            "stage2TotalEmails": s2_total,
            "stage2HighPriorityCount": total_high_priority,
            "stage2HighPriorityPct": round(total_high_priority / s2_total * 100.0, 2),
            "stage2AttachmentCount": total_attachments,
            "stage2AttachmentPct": attachment_distribution["overallAttachmentPct"],
            "stage2FinancePlusLegalAttachmentSharePct": attachment_distribution["financePlusLegalShareOfAttachmentsPct"],
            "becAttemptCount": len(bec_rows),
            "validatedSingleAmountBecTotalUsd": bec_total_usd,
            "kbInspectionStatus": kb_inspection_status,
            "uncoveredOperationalDepartmentsCount": len(uncovered_depts) if kb_inspection_status == "inspected" else None,
        },
        "stage1SpamCorpus": {
            "isLiveInboxTraffic": False,
            "classBalance": [
                {"label": "ham", "count": s1_ham_cnt, "sharePct": s1_overall_ham_pct},
                {"label": "spam", "count": s1_spam_cnt, "sharePct": s1_overall_spam_pct},
            ],
            "splitIntegrity": {
                "expectedTargetsPct": EXPECTED_SPLIT_TARGETS_PCT,
                "tolerancePct": SPLIT_TOLERANCE_PCT,
                "maxSplitTargetDeviationPct": max_split_target_dev,
                "maxClassBalanceDeviationPct": max_class_balance_dev,
                "status": split_target_check_status,
                "splits": split_breakdown,
            },
            "lengthDistribution": length_stats,
            "signalLift": signal_lift,
            "keywords": {
                "liftRankedTop15": lift_ranked_keywords[:15],
                "zeroHamExclusiveIndicators": zero_ham_indicators[:15],
            },
        },
        "stage2RoutingDev": {
            "isLiveInboxTraffic": False,
            "hasTimestamps": False,
            "byCategory": by_category,
            "prioritySummary": priority_summary,
            "attachmentDistribution": attachment_distribution,
            "senderDomainClassification": sender_domain_classes,
            "becSpoofingAnalysis": bec_threat_analysis,
            "externalThreatDomains": threat_domains,
            "templateDiversityAudit": template_diversity,
        },
        "governanceAndCrossDomain": {
            "governanceDocCoverageGap": governance_doc_coverage_gap,
            "crossDomainScaleBenchmark": cross_domain_benchmark,
        },
        "cube": cube_rows,
        "insightCatalog": build_insight_catalog(
            eml_v01_ready=eml_v01_ready,
            eml_v02_ready=eml_v02_ready,
            inspected_general_l1_l2_filenames=inspected_general_l1_l2_names,
        ),
    }

    output_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = output_path.with_suffix(output_path.suffix + ".tmp")
    tmp_path.write_text(
        json.dumps(snapshot, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )
    os.replace(tmp_path, output_path)
    size_kb = output_path.stat().st_size / 1024

    print(f"\nSUCCESS -> {output_path} ({size_kb:.1f} KB)")
    print(f"  Input Manifest Files: { {k: (v['fileName'] if v else None) for k, v in input_manifest.items()} }")
    print(
        f"  Stage 1 Spam Corpus: total={s1_total:,} | ham={s1_ham_cnt:,} ({s1_overall_ham_pct}%) | "
        f"spam={s1_spam_cnt:,} ({s1_overall_spam_pct}%) | splits='{split_target_check_status}'"
    )
    print(
        f"  Stage 2 Routing Dev: total={s2_total:,} | High={total_high_priority} | "
        f"Attachments={total_attachments} ({attachment_distribution['overallAttachmentPct']}%, "
        f"Fin+Legal={attachment_distribution['financePlusLegalShareOfAttachmentsPct']}%)"
    )
    print(
        f"  BEC Spoofing: attempts={len(bec_rows)} | validatedSingleAmtTotal=${bec_total_usd:,.2f} "
        f"(single={len(bec_single_amts)}, ambiguous={bec_ambiguous_cnt}, invalidFmt={bec_invalid_fmt_cnt})"
    )
    print(
        f"  Governance (Fail-Closed L1-L2): kbStatus='{kb_inspection_status}' | excludedAboveCeiling={kb_excluded_above_ceiling_count} | "
        f"unclassified={kb_unclassified_or_invalid_count} | nonGovDocType={kb_non_governance_doctype_count}"
    )
    print(
        f"  Cross-Domain Benchmark (EML-V01): status='{cross_domain_benchmark['status']}' | "
        f"ratio={cross_domain_benchmark['becToAvgMonthlySpendRatioPct']}%"
    )
    print(
        f"  Data Quality: S1_rejected={sum(s1_rejection_reasons.values())}, "
        f"S2_rejected={sum(s2_rejection_reasons.values())}, "
        f"S2_rawParity={raw_parity_pct}%, S2_acceptedParity={accepted_parity_pct}%"
    )
    return snapshot


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Build standalone Agentica Email Analytics JSON snapshot (Section 02, v1.1.3)."
    )
    parser.add_argument(
        "--input",
        type=Path,
        default=Path.home() / "Downloads",
        help="Folder containing Phase 1 Email datasets (default: user Downloads).",
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=Path(__file__).resolve().parents[1]
        / "public"
        / "data"
        / "email-analytics.json",
        help="Destination JSON path (default: frontend/public/data/email-analytics.json).",
    )
    parser.add_argument(
        "--deterministic",
        action="store_true",
        help="Use fixed generatedAt and alphabetical file selection for byte-identical builds.",
    )
    parser.add_argument("--spam-csv", type=Path, default=None, help="Explicit path to emails_with_split.csv.")
    parser.add_argument("--dev-emails", type=Path, default=None, help="Explicit path to dev_emails JSON/MD.")
    parser.add_argument("--knowledge-zip", type=Path, default=None, help="Explicit path to knowledge_docs_T6 zip.")
    parser.add_argument(
        "--finance-snapshot",
        type=Path,
        default=None,
        help="Optional explicit path to finance-analytics.json for EML-V01 illustrative benchmark.",
    )
    args = parser.parse_args()
    build_email_snapshot(
        args.input,
        args.output,
        deterministic=args.deterministic,
        explicit_files={
            "spamCsv": args.spam_csv,
            "devEmails": args.dev_emails,
            "knowledgeDocsZip": args.knowledge_zip,
            "financeSnapshotJson": args.finance_snapshot,
        },
    )


if __name__ == "__main__":
    main()