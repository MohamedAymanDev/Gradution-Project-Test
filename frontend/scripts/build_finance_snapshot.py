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
from datetime import datetime, timedelta, timezone
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation
from pathlib import Path
from typing import Any

# ==============================================================================
# Agentica Finance Analytics Builder (Standalone Department Module — Section 01)
# Version: 1.4.1 (Phase 1 Unified Static Public Snapshot Release)
# ==============================================================================
# Locked Analytical & Security Definitions:
#   - Total Invoice Spend     = SUM(amount) via Decimal arithmetic (max 2 d.p.)
#   - Average Invoice Amount  = AVG(amount)
#   - Median Invoice Amount   = MEDIAN(amount)
#   - Weighted Unit Price     = SUM(amount) / SUM(qty)  [qty > 0]
#   - Invoice Count           = COUNT(DISTINCT invoice_number)
#   - NEVER multiply amount * qty (verified against invoice_001.pdf: amount IS total)
#   - Two-pass duplicate handling:
#       * Exact duplicates: keep 1, exclude rest.
#       * Conflicting duplicates: exclude ALL rows for that invoice_number.
#   - Static Public Snapshot Security (Fail-Closed L1-L2 ONLY):
#       * Static files under frontend/public/data/ enforce a unified ceiling
#         staticPublicAssetClassificationCeiling = 2 (L1-L2 ONLY).
#       * Level 3, Level 4, missing/invalid classification_level, and non-governance
#         documents (filenames & metadata included) are NEVER written to public JSON.
#       * Excluded above-ceiling docs (L3+L4 combined) are reported ONLY via a single
#         excludedAboveCeilingPolicyCount counter (no separate L3/L4 side-channel).
#       * Serving L3+ metadata requires a server-side RBAC-protected backend endpoint.
#   - Calendar Boundary Coverage vs Source Data Coverage vs Transaction Activity
#     are tracked as separate concepts; YTD vs SPLY, MAT, and Run-Rate carry
#     explicit coverage statuses and never claim verified source completeness.
#   - Finance email amounts are strictly separated from executed ledger spend;
#     multi-amount -> Ambiguous Amount, malformed -> Invalid Amount Format.
#   - Scanned OCR images (invoices_batch2_50.zip) are strictly isolated from ledger
#     and validated against canonical label filenames and schema.
#   - HHI is reported on the 0-10,000 scale: SUM((100 * s_i)^2) with dynamic tiering.
# ==============================================================================

THREE_WAY_MATCH_THRESHOLD_USD = Decimal("500.00")
STATIC_PUBLIC_MAX_CLASSIFICATION_LEVEL = 2  # L1-L2 ONLY in static public/data JSON
ALLOWED_GOVERNANCE_DOC_TYPES = {"policy", "procedure", "handbook"}
APPROVAL_BRACKETS = [
    ("Up to $1,000.00", Decimal("0.00"), Decimal("1000.00"), "Automated Finance Agent / Junior Accountant", 1),
    ("$1,000.01 - $10,000.00", Decimal("1000.00"), Decimal("10000.00"), "Finance Manager", 2),
    ("$10,000.01 - $50,000.00", Decimal("10000.00"), Decimal("50000.00"), "Director of Finance", 3),
    ("Above $50,000.00", Decimal("50000.00"), None, "Chief Financial Officer (CFO)", 5),
]

# Derived dimension: static vendor -> sector mapping (not an original CSV column)
SECTOR_MAPPING_VERSION = "1.0.0"
VENDOR_TO_SECTOR: dict[str, str] = {
    "Alexandria Logistics": "Logistics & Supply",
    "Blue Nile Transport": "Logistics & Supply",
    "Port Said Shipping Agency": "Logistics & Supply",
    "Red Sea Imports": "Logistics & Supply",
    "Sahara Packaging": "Logistics & Supply",
    "Mediterranean Foods": "Food & Hospitality",
    "Rosetta Seafood Co.": "Food & Hospitality",
    "Golden Wheat Mills": "Food & Hospitality",
    "Siwa Organic Dates": "Food & Hospitality",
    "Zamalek Catering": "Food & Hospitality",
    "Fayoum Farms Co.": "Food & Hospitality",
    "Giza Industrial Co.": "Industrial & Construction",
    "Helwan Steel Works": "Industrial & Construction",
    "Aswan Stone & Marble": "Industrial & Construction",
    "Suez Equipment Rental": "Industrial & Construction",
    "Karnak Hardware": "Industrial & Construction",
    "Delta Fertilizers": "Industrial & Construction",
    "Memphis Auto Parts": "Industrial & Construction",
    "Cairo Office Solutions": "Office, Tech & Print",
    "Al-Amal Stationery": "Office, Tech & Print",
    "Nefertari Printing House": "Office, Tech & Print",
    "Horus Electronics": "Office, Tech & Print",
    "Pyramid Tech Services": "Office, Tech & Print",
    "Luxor Furniture": "Office, Tech & Print",
    "Oasis Cleaning Services": "Services & Trade",
    "Dahab Travel Services": "Services & Trade",
    "Delta Trading Co.": "Services & Trade",
    "Nile Supplies Ltd.": "Services & Trade",
    "Mansoura Medical Supplies": "Services & Trade",
    "Tanta Textiles": "Services & Trade",
}

DAYS_IN_MONTH = {
    1: 31, 2: 28, 3: 31, 4: 30, 5: 31, 6: 30,
    7: 31, 8: 31, 9: 30, 10: 31, 11: 30, 12: 31,
}
MONTH_NAMES = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
]

VALID_USD_AMOUNT_RE = re.compile(r"^(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?$")
RAW_USD_TOKEN_RE = re.compile(r"\$([0-9][0-9.,]*)")


def round_money(val: Decimal) -> float:
    return float(val.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))


def is_leap_year(year: int) -> bool:
    return (year % 4 == 0 and year % 100 != 0) or (year % 400 == 0)


def expected_days_in_month(year: int, month: int) -> int:
    if month == 2 and is_leap_year(year):
        return 29
    return DAYS_IN_MONTH[month]


def quarter_bounds(year: int, q_num: int) -> tuple[datetime, datetime]:
    start_month = (q_num - 1) * 3 + 1
    end_month = start_month + 2
    end_day = expected_days_in_month(year, end_month)
    return datetime(year, start_month, 1), datetime(year, end_month, end_day)


def shift_year_safe(dt: datetime, delta_years: int) -> datetime:
    """Safely shift a datetime by delta_years, clamping Feb 29 -> Feb 28 on non-leap years."""
    target_year = dt.year + delta_years
    max_day = expected_days_in_month(target_year, dt.month)
    return dt.replace(year=target_year, day=min(dt.day, max_day))


def prev_calendar_ym(year: int, month: int) -> str:
    if month == 1:
        return f"{year - 1}-12"
    return f"{year}-{month - 1:02d}"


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
    if path is None:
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


def iqr_upper_bound(values: list[float]) -> tuple[float, float, float]:
    if len(values) < 4:
        return 0.0, 0.0, float("inf")
    s = sorted(values)
    q1 = quantile(s, 0.25)
    q3 = quantile(s, 0.75)
    iqr = q3 - q1
    return q1, q3, q3 + 1.5 * iqr


def classify_approval_bracket(amount: Decimal) -> str:
    for label, lo, hi, _, _ in APPROVAL_BRACKETS:
        if hi is None:
            if amount > lo:
                return label
        elif lo == Decimal("0.00"):
            if amount <= hi:
                return label
        else:
            if lo < amount <= hi:
                return label
    return APPROVAL_BRACKETS[-1][0]


def interpret_hhi(hhi_value: float) -> dict[str, str]:
    """Dynamic DOJ/FTC-aligned HHI concentration tier on 0-10,000 scale."""
    if hhi_value < 1500.0:
        tier = "Unconcentrated"
        summary = f"Unconcentrated spend distribution across vendors (HHI = {hhi_value:.1f} < 1,500)."
    elif hhi_value <= 2500.0:
        tier = "Moderately Concentrated"
        summary = f"Moderately concentrated spend distribution across vendors (1,500 <= HHI = {hhi_value:.1f} <= 2,500)."
    else:
        tier = "Highly Concentrated"
        summary = f"Highly concentrated spend distribution across vendors (HHI = {hhi_value:.1f} > 2,500)."
    return {
        "tier": tier,
        "interpretation": (
            f"{summary} Note: HHI measures spend concentration only and does not independently "
            "determine overall supplier or operational risk."
        ),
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


def load_email_records(path: Path) -> list[dict[str, Any]]:
    """Explicit extension-aware loader for email JSON or Markdown-wrapped JSON."""
    raw_text = path.read_text(encoding="utf-8-sig").strip()
    suffix = path.suffix.lower()

    if suffix == ".json":
        parsed = json.loads(raw_text)
    elif suffix == ".md":
        fenced = re.search(r"```(?:json)?\s*(\[.*?\])\s*```", raw_text, re.S)
        payload = fenced.group(1) if fenced else raw_text
        parsed = json.loads(payload)
    else:
        raise ValueError(f"Unsupported email dataset extension: {suffix}")

    if not isinstance(parsed, list):
        raise ValueError(f"Expected a JSON array of email records in {path.name}")
    return [item for item in parsed if isinstance(item, dict)]


def count_ocr_label_documents(
    zip_path: Path, expected_filenames: tuple[str, ...]
) -> tuple[int, str, str | None]:
    """Locate canonical OCR ground-truth label file and validate expected schema."""
    required_gt_keys = {"invoice_number", "vendor", "date", "amount"}
    with zipfile.ZipFile(zip_path) as z:
        lbls = zip_members(z, ".json")
        if not lbls:
            return 0, "no_label_json_found", None
        target = next((n for n in lbls if Path(n).name in expected_filenames), None)
        if target is None:
            return 0, "canonical_label_file_not_found", None
        parsed = json.loads(z.read(target).decode("utf-8-sig"))
        if not isinstance(parsed, list):
            return 0, "invalid_root_expected_list", Path(target).name
        valid_items = sum(
            1
            for item in parsed
            if isinstance(item, dict)
            and isinstance(item.get("document_id"), str)
            and isinstance(item.get("ground_truth"), dict)
            and required_gt_keys.issubset(item["ground_truth"].keys())
        )
        status = (
            "valid_canonical_schema"
            if valid_items == len(parsed) and valid_items > 0
            else "partial_or_invalid_schema"
        )
        return valid_items, status, Path(target).name


def build_insight_catalog(inspected_l1_l2_filenames: set[str]) -> list[dict[str, Any]]:
    """
    Approved Finance Insight Catalog with all 7 governance fields.
    Separates formula definition_status from runtime validation_status.
    """
    fin01_ref = (
        "finance_01_invoice_approval.md (L2)"
        if "finance_01_invoice_approval.md" in inspected_l1_l2_filenames
        else "Unverified — KB Not Inspected"
    )
    return [
        {
            "id": "FIN-S01",
            "name": "Total Invoice Spend",
            "level": "Standard",
            "presentation_target": "Both",
            "implementation_phase": "Phase 1",
            "data_readiness": "Ready",
            "definition_status": "Approved",
            "validation_status": "Pending Runtime Verification",
            "calculation_method": "SUM(amount) via Decimal arithmetic on deduplicated, conflict-free valid invoices",
            "limitations": "Reflects historical ledger through cutoff date only.",
            "evidence_source": "CSV column: invoices.csv[amount] verified against invoice_001.pdf",
        },
        {
            "id": "FIN-S02",
            "name": "Total Invoices",
            "level": "Standard",
            "presentation_target": "Both",
            "implementation_phase": "Phase 1",
            "data_readiness": "Ready",
            "definition_status": "Approved",
            "validation_status": "Pending Runtime Verification",
            "calculation_method": "COUNT(DISTINCT invoice_number) excluding conflicting duplicate groups",
            "limitations": "Covers ledger rows only; excludes isolated OCR batch2 images.",
            "evidence_source": "CSV column: invoices.csv[invoice_number]",
        },
        {
            "id": "FIN-S03",
            "name": "Average & Median Invoice Amount",
            "level": "Standard",
            "presentation_target": "Both",
            "implementation_phase": "Phase 1",
            "data_readiness": "Ready",
            "definition_status": "Approved",
            "validation_status": "Pending Runtime Verification",
            "calculation_method": "AVG(amount), MEDIAN(amount)",
            "limitations": "Synthetic invoice amounts are bounded in a narrow range ($5.01-$99.99).",
            "evidence_source": "CSV column: invoices.csv[amount]",
        },
        {
            "id": "FIN-S10",
            "name": "Monthly Spend Trend & Period Comparisons (MoM / YoY)",
            "level": "Standard",
            "presentation_target": "Both",
            "implementation_phase": "Phase 1",
            "data_readiness": "Ready",
            "definition_status": "Approved",
            "validation_status": "Pending Runtime Verification",
            "calculation_method": "SUM(amount) by YYYY-MM; MoM requires consecutive full-boundary months; YoY requires full-boundary prior-year month",
            "limitations": "calendarBoundaryCoverage='full' reflects file boundary range only; sourceDataCoverage remains 'unverified' without ingestion metadata.",
            "evidence_source": "CSV columns: invoices.csv[invoice_date, amount]",
        },
        {
            "id": "FIN-S14R",
            "name": "Historical Run-Rate Estimate (Incomplete Final Month)",
            "level": "Very Advanced",
            "presentation_target": "Both",
            "implementation_phase": "Phase 1",
            "data_readiness": "Ready",
            "definition_status": "Approved",
            "validation_status": "Pending Runtime Verification",
            "calculation_method": "(Actual Partial-Month Spend / Days Elapsed) * Calendar Days in Month",
            "limitations": "Arithmetic run-rate assuming constant daily spend from day 1; status is 'Estimate Available — Source Coverage Unverified' or 'Unavailable'. NOT a forecast model.",
            "evidence_source": "CSV columns: invoices.csv[invoice_date, amount]",
        },
        {
            "id": "FIN-A01",
            "name": "Vendor Concentration (HHI & Top-5 Share)",
            "level": "Advanced",
            "presentation_target": "Both",
            "implementation_phase": "Phase 1",
            "data_readiness": "Ready",
            "definition_status": "Approved",
            "validation_status": "Pending Runtime Verification",
            "calculation_method": "HHI = SUM((100 * s_i)^2) on 0-10,000 scale with dynamic tiering + Top-5 vendor spend share",
            "limitations": "Measures spend concentration only; does not independently determine supplier risk.",
            "evidence_source": "Statistical model over invoices.csv[vendor, amount]",
        },
        {
            "id": "FIN-A09",
            "name": "Weighted Unit Price by Product",
            "level": "Advanced",
            "presentation_target": "AI",
            "implementation_phase": "Phase 1",
            "data_readiness": "Ready",
            "definition_status": "Approved",
            "validation_status": "Pending Runtime Verification",
            "calculation_method": "SUM(amount) / SUM(qty) per product_id",
            "limitations": "product_id lacks a Product Master catalog (no product names or categories).",
            "evidence_source": "CSV columns: invoices.csv[product_id, amount, qty]",
        },
        {
            "id": "FIN-A12",
            "name": "Unit Price Anomaly Investigation",
            "level": "Advanced",
            "presentation_target": "AI",
            "implementation_phase": "Phase 1",
            "data_readiness": "Ready",
            "definition_status": "Approved",
            "validation_status": "Needs Validation",
            "calculation_method": "Global IQR + Within-product_id IQR + Within-(vendor, product_id) IQR on (amount / qty)",
            "limitations": "Dividing bounded amounts by small quantities (qty=1 or 2) produces mathematical outliers; requires group-level investigation.",
            "evidence_source": "Statistical model over invoices.csv[product_id, vendor, amount, qty]",
        },
        {
            "id": "FIN-A21",
            "name": "Unusual Spending Days",
            "level": "Advanced",
            "presentation_target": "Both",
            "implementation_phase": "Phase 1",
            "data_readiness": "Ready",
            "definition_status": "Approved",
            "validation_status": "Pending Runtime Verification",
            "calculation_method": "Full-period P95 threshold and Z-Score > 2.0 on Active Transaction Days daily SUM(amount)",
            "limitations": "Computed over Active Transaction Days only; P95 and Z-Score are alternative detectors, not independent proofs of incidents.",
            "evidence_source": "Statistical model over invoices.csv[invoice_date, amount]",
        },
        {
            "id": "FIN-A23",
            "name": "Three-Way Matching Eligibility",
            "level": "Advanced",
            "presentation_target": "Both",
            "implementation_phase": "Phase 1",
            "data_readiness": "Partial",
            "definition_status": "Approved",
            "validation_status": "Pending Runtime Verification",
            "calculation_method": "Rule check: amount > $500.00 (separate from Approval Routing)",
            "limitations": "Identifies eligibility only; cannot verify matching completion without PO and GRN records.",
            "evidence_source": f"Policy document: {fin01_ref} + invoices.csv[amount]",
        },
        {
            "id": "FIN-A24",
            "name": "Approval Routing Classification",
            "level": "Advanced",
            "presentation_target": "Both",
            "implementation_phase": "Phase 1",
            "data_readiness": "Ready",
            "definition_status": "Approved",
            "validation_status": "Pending Runtime Verification",
            "calculation_method": "Threshold routing: <=$1k Auto/Junior; $1k.01-$10k Finance Mgr; $10k.01-$50k Director; >$50k CFO",
            "limitations": "Displays policy SLA targets only; cannot measure actual approval turnaround without approval timestamps.",
            "evidence_source": f"Policy document: {fin01_ref}",
        },
        {
            "id": "FIN-V13",
            "name": "What-If Spending & Sensitivity Simulation",
            "level": "Very Advanced",
            "presentation_target": "AI",
            "implementation_phase": "Phase 1",
            "data_readiness": "Ready",
            "definition_status": "Approved",
            "validation_status": "Pending Runtime Verification",
            "calculation_method": "Deterministic sensitivity over baseline spend, weighted unit price, qty, and vendor share",
            "limitations": "Assumes linear elasticity without contract volume tiers or budget ceilings.",
            "evidence_source": "Statistical model over invoices.csv baseline aggregates",
        },
        {
            "id": "FIN-E02",
            "name": "Reported Financial Amount in Emails",
            "level": "Finance Email",
            "presentation_target": "Both",
            "implementation_phase": "Phase 1",
            "data_readiness": "Partial",
            "definition_status": "Approved",
            "validation_status": "Pending Runtime Verification",
            "calculation_method": "Validated single-amount USD extraction on category='finance' emails; multi-amount -> Ambiguous Amount; malformed -> Invalid Amount Format",
            "limitations": "Reported in emails only — NOT executed spend and NOT added to Total Invoice Spend; semantic role extraction is deferred to Phase 2.",
            "evidence_source": f"Cross-source: dev_emails_final.json + {fin01_ref}",
        },
        {
            "id": "FIN-V01",
            "name": "Time-Series Spending Forecast (ARIMA/ETS/Prophet)",
            "level": "Very Advanced",
            "presentation_target": "AI",
            "implementation_phase": "Phase 2",
            "data_readiness": "Blocked",
            "definition_status": "Approved",
            "validation_status": "Needs Validation",
            "calculation_method": "Requires validated real enterprise time-series with seasonality & error metrics",
            "limitations": "Deferred to Phase 2; synthetic Phase 1 series lacks true business seasonality.",
            "evidence_source": "Deferred — pending live ERP time-series",
        },
        {
            "id": "FIN-V17",
            "name": "Budget Deviation & Cash Flow Forecast",
            "level": "Very Advanced",
            "presentation_target": "Both",
            "implementation_phase": "Phase 2",
            "data_readiness": "Blocked",
            "definition_status": "Approved",
            "validation_status": "Needs Validation",
            "calculation_method": "Actual vs Budget & Payment Status schedules",
            "limitations": "Requires Budget tables, Payment Status, and Payment Dates not present in Phase 1.",
            "evidence_source": "Deferred — pending ERP Budget & AP tables",
        },
    ]


def build_finance_snapshot(
    input_dir: Path,
    output_path: Path,
    deterministic: bool = False,
    explicit_files: dict[str, Path | None] | None = None,
) -> dict[str, Any]:
    explicit = explicit_files or {}
    input_manifest: dict[str, dict[str, Any] | None] = {
        "invoicesCsv": None,
        "devEmails": None,
        "ocrDigitalPdfZip": None,
        "ocrScannedImageZip": None,
        "knowledgeDocsZip": None,
    }

    invoices_csv = explicit.get("invoicesCsv") or find_file(
        input_dir, ["invoices*.csv"], required=True, deterministic=deterministic
    )
    assert invoices_csv is not None
    input_manifest["invoicesCsv"] = build_input_manifest_entry(invoices_csv, "invoices_csv_v1")
    print(f"[Finance] Reading {invoices_csv.name}")

    # Pass 1: Validate every row with Decimal amount parsing (max 2 d.p.) and group by invoice_number
    grouped_candidates: dict[str, list[dict[str, Any]]] = defaultdict(list)
    rejection_reasons: Counter[str] = Counter()

    with invoices_csv.open("r", encoding="utf-8-sig", newline="") as f:
        for row in csv.DictReader(f):
            inv_no = str(row.get("invoice_number") or "").strip()
            if not inv_no:
                rejection_reasons["missing_invoice_number"] += 1
                continue

            vendor = str(row.get("vendor") or "").strip()
            if not vendor:
                rejection_reasons["missing_vendor"] += 1
                continue

            d_str = str(row.get("invoice_date") or "").strip()
            try:
                dt = datetime.strptime(d_str, "%Y-%m-%d")
            except ValueError:
                rejection_reasons["invalid_date"] += 1
                continue

            raw_amt = str(row.get("amount") or "").strip()
            try:
                amount_dec = Decimal(raw_amt)
            except (InvalidOperation, TypeError):
                rejection_reasons["invalid_amount_format"] += 1
                continue
            if not amount_dec.is_finite() or amount_dec <= Decimal("0"):
                rejection_reasons["non_positive_or_non_finite_amount"] += 1
                continue
            exp = amount_dec.normalize().as_tuple().exponent
            if isinstance(exp, int) and exp < -2:
                rejection_reasons["excessive_amount_decimal_precision"] += 1
                continue

            try:
                qty_raw = float(row["qty"])
            except (KeyError, ValueError, TypeError):
                rejection_reasons["invalid_qty_format"] += 1
                continue
            if not math.isfinite(qty_raw) or not qty_raw.is_integer() or qty_raw <= 0:
                rejection_reasons["non_positive_or_fractional_qty"] += 1
                continue
            qty = int(qty_raw)

            try:
                pid_raw = float(row["product_id"])
            except (KeyError, ValueError, TypeError):
                rejection_reasons["invalid_product_id"] += 1
                continue
            if not math.isfinite(pid_raw) or not pid_raw.is_integer() or pid_raw < 0:
                rejection_reasons["negative_or_invalid_product_id"] += 1
                continue
            product_id = int(pid_raw)

            grouped_candidates[inv_no].append(
                {
                    "invoice_number": inv_no,
                    "date": d_str,
                    "dt": dt,
                    "year": dt.year,
                    "month": dt.month,
                    "ym": d_str[:7],
                    "q_num": (dt.month - 1) // 3 + 1,
                    "quarter": f"{dt.year}-Q{(dt.month - 1) // 3 + 1}",
                    "vendor": vendor,
                    "amount_dec": amount_dec,
                    "amount": float(amount_dec),
                    "qty": qty,
                    "product_id": product_id,
                    "signature": (vendor, d_str, amount_dec.normalize(), qty, product_id),
                }
            )

    # Pass 2: Resolve duplicates strictly
    rows: list[dict[str, Any]] = []
    exact_duplicates_excluded = 0
    conflicting_duplicate_groups: list[str] = []
    conflicting_duplicate_rows_excluded = 0
    unmapped_vendors: Counter[str] = Counter()

    for inv_no in sorted(grouped_candidates.keys()):
        grp = grouped_candidates[inv_no]
        unique_sigs = {item["signature"] for item in grp}
        if len(unique_sigs) > 1:
            conflicting_duplicate_groups.append(inv_no)
            conflicting_duplicate_rows_excluded += len(grp)
            continue

        if len(grp) > 1:
            exact_duplicates_excluded += len(grp) - 1

        chosen = grp[0]
        sector = VENDOR_TO_SECTOR.get(chosen["vendor"], "Other")
        if sector == "Other":
            unmapped_vendors[chosen["vendor"]] += 1

        rows.append(
            {
                "invoice_number": chosen["invoice_number"],
                "date": chosen["date"],
                "dt": chosen["dt"],
                "year": chosen["year"],
                "month": chosen["month"],
                "ym": chosen["ym"],
                "q_num": chosen["q_num"],
                "quarter": chosen["quarter"],
                "vendor": chosen["vendor"],
                "sector": sector,
                "amount_dec": chosen["amount_dec"],
                "amount": chosen["amount"],
                "qty": chosen["qty"],
                "product_id": chosen["product_id"],
                "unit_price": float(
                    (chosen["amount_dec"] / Decimal(chosen["qty"])).quantize(
                        Decimal("0.0001"), rounding=ROUND_HALF_UP
                    )
                ),
            }
        )

    if not rows:
        raise ValueError("No valid, conflict-free invoice rows found.")

    total_invoices = len(rows)
    amounts_dec = [r["amount_dec"] for r in rows]
    amounts = [r["amount"] for r in rows]
    qtys = [r["qty"] for r in rows]
    unit_prices = [r["unit_price"] for r in rows]

    total_spend_dec = sum(amounts_dec, Decimal("0.00"))
    total_spend = round_money(total_spend_dec)
    total_qty = sum(qtys)
    avg_invoice = round_money(total_spend_dec / Decimal(total_invoices))
    median_invoice = round(statistics.median(amounts), 2)
    std_invoice = round(statistics.stdev(amounts), 2) if total_invoices > 1 else 0.0
    weighted_unit_price = round_money(total_spend_dec / Decimal(total_qty)) if total_qty > 0 else 0.0
    median_unit_price = round(statistics.median(unit_prices), 2) if unit_prices else 0.0

    min_row = min(rows, key=lambda r: (r["amount_dec"], r["invoice_number"]))
    max_row = max(rows, key=lambda r: (r["amount_dec"], r["invoice_number"]))

    dates = [r["dt"] for r in rows]
    min_dt, max_dt = min(dates), max(dates)
    min_date_str = min_dt.strftime("%Y-%m-%d")
    max_date_str = max_dt.strftime("%Y-%m-%d")
    calendar_days = (max_dt - min_dt).days + 1
    active_invoice_days = len({r["date"] for r in rows})

    # ---- Monthly, Quarterly, YoY & Run-Rate ----
    monthly_buckets: dict[str, list[dict[str, Any]]] = defaultdict(list)
    quarterly_buckets: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for r in rows:
        monthly_buckets[r["ym"]].append(r)
        quarterly_buckets[r["quarter"]].append(r)

    sorted_yms = sorted(monthly_buckets.keys())
    monthly_series: list[dict[str, Any]] = []
    running_total_dec = Decimal("0.00")
    month_meta_by_ym: dict[str, tuple[Decimal, str]] = {}

    for ym in sorted_yms:
        grp = monthly_buckets[ym]
        y, m = int(ym[:4]), int(ym[5:7])
        exp_days = expected_days_in_month(y, m)
        min_day_in_m = min(r["dt"].day for r in grp)
        max_day_in_m = max(r["dt"].day for r in grp)
        active_tx_days = len({r["date"] for r in grp})

        is_first_partial = (y == min_dt.year and m == min_dt.month and min_day_in_m > 1)
        is_last_partial = (y == max_dt.year and m == max_dt.month and max_day_in_m < exp_days)
        if is_first_partial and is_last_partial:
            boundary_coverage = "partial_both"
        elif is_first_partial:
            boundary_coverage = "partial_start"
        elif is_last_partial:
            boundary_coverage = "partial_end"
        else:
            boundary_coverage = "full"

        elapsed_days = max_day_in_m if is_last_partial else exp_days
        m_spend_dec = sum((r["amount_dec"] for r in grp), Decimal("0.00"))
        m_spend = round_money(m_spend_dec)
        m_qty = sum(r["qty"] for r in grp)
        m_cnt = len(grp)
        running_total_dec += m_spend_dec
        month_meta_by_ym[ym] = (m_spend_dec, boundary_coverage)

        monthly_series.append(
            {
                "monthKey": ym,
                "label": f"{MONTH_NAMES[m - 1]} {str(y)[2:]}" + ("" if boundary_coverage == "full" else " (Partial)"),
                "year": y,
                "month": m,
                "quarter": f"{y}-Q{(m - 1) // 3 + 1}",
                "invoices": m_cnt,
                "spend": m_spend,
                "avgInvoice": round_money(m_spend_dec / Decimal(m_cnt)),
                "qty": m_qty,
                "runningTotal": round_money(running_total_dec),
                "minDayObserved": min_day_in_m,
                "maxDayObserved": max_day_in_m,
                "elapsedDays": elapsed_days,
                "calendarDays": exp_days,
                "activeTransactionDays": active_tx_days,
                "dailyRunRate": round_money(m_spend_dec / Decimal(elapsed_days)),
                "calendarBoundaryCoverage": boundary_coverage,
                "sourceDataCoverage": "unverified",
                "momChangePct": None,
                "yoyChangePct": None,
                "comparisonBasis": None,
            }
        )

    for item in monthly_series:
        if item["calendarBoundaryCoverage"] != "full":
            continue
        curr_dec = month_meta_by_ym[item["monthKey"]][0]
        prev_ym = prev_calendar_ym(item["year"], item["month"])
        if prev_ym in month_meta_by_ym:
            pm_dec, pm_cov = month_meta_by_ym[prev_ym]
            if pm_cov == "full" and pm_dec > Decimal("0"):
                item["momChangePct"] = round(float((curr_dec - pm_dec) / pm_dec * Decimal("100")), 2)

        prev_year_key = f"{item['year'] - 1}-{item['month']:02d}"
        if prev_year_key in month_meta_by_ym:
            py_dec, py_cov = month_meta_by_ym[prev_year_key]
            if py_cov == "full" and py_dec > Decimal("0"):
                item["yoyChangePct"] = round(float((curr_dec - py_dec) / py_dec * Decimal("100")), 2)

        if item["momChangePct"] is not None or item["yoyChangePct"] is not None:
            item["comparisonBasis"] = "calendar_boundary_only_source_unverified"

    complete_months = [m for m in monthly_series if m["calendarBoundaryCoverage"] == "full"]
    complete_month_keys = [m["monthKey"] for m in complete_months]

    if complete_months:
        complete_month_stats_status = "Available — Calendar Boundary Only"
        highest_m = max(complete_months, key=lambda m: (m["spend"], m["monthKey"]))
        lowest_m = min(complete_months, key=lambda m: (m["spend"], m["monthKey"]))
        highest_complete_month: dict[str, Any] | None = {
            "monthKey": highest_m["monthKey"],
            "label": highest_m["label"],
            "spend": highest_m["spend"],
            "invoices": highest_m["invoices"],
        }
        lowest_complete_month: dict[str, Any] | None = {
            "monthKey": lowest_m["monthKey"],
            "label": lowest_m["label"],
            "spend": lowest_m["spend"],
            "invoices": lowest_m["invoices"],
        }
        cm_spends = [m["spend"] for m in complete_months]
        avg_complete_month_spend: float | None = round(statistics.mean(cm_spends), 2)
        std_complete_month_spend: float | None = round(statistics.stdev(cm_spends), 2) if len(cm_spends) > 1 else 0.0
        cv_complete_month_spend: float | None = (
            round(std_complete_month_spend / avg_complete_month_spend * 100, 2)
            if avg_complete_month_spend and avg_complete_month_spend > 0
            else 0.0
        )
    else:
        complete_month_stats_status = "Unavailable"
        highest_complete_month = None
        lowest_complete_month = None
        avg_complete_month_spend = None
        std_complete_month_spend = None
        cv_complete_month_spend = None

    # Dynamic YTD vs SPLY with Calendar Coverage Validation
    current_year = max_dt.year
    prior_year = current_year - 1
    sply_cutoff = shift_year_safe(max_dt, -1)
    sply_calendar_start = datetime(prior_year, 1, 1)
    ytd_calendar_start = datetime(current_year, 1, 1)

    ytd_rows = [r for r in rows if r["year"] == current_year]
    sply_rows = [r for r in rows if r["year"] == prior_year and r["dt"] <= sply_cutoff]
    ytd_spend_dec = sum((r["amount_dec"] for r in ytd_rows), Decimal("0.00"))
    sply_spend_dec = sum((r["amount_dec"] for r in sply_rows), Decimal("0.00"))
    ytd_spend = round_money(ytd_spend_dec)
    sply_spend = round_money(sply_spend_dec)

    if not ytd_rows or sply_spend_dec <= Decimal("0"):
        ytd_comparison_status = "Unavailable"
        ytd_yoy_pct = None
    elif min_dt > sply_calendar_start:
        ytd_comparison_status = "Partial Comparison"
        ytd_yoy_pct = None
    else:
        ytd_comparison_status = "Available — Calendar Range Covered, Source Unverified"
        ytd_yoy_pct = round(
            float((ytd_spend_dec - sply_spend_dec) / sply_spend_dec * Decimal("100")), 2
        )

    ytd_vs_sply_meta = {
        "comparisonStatus": ytd_comparison_status,
        "comparisonBasis": "calendar_boundary_only_source_unverified",
        "sourceDataCoverage": "unverified",
        "ytdWindow": {"start": ytd_calendar_start.strftime("%Y-%m-%d"), "end": max_date_str},
        "splyWindow": {"start": sply_calendar_start.strftime("%Y-%m-%d"), "end": sply_cutoff.strftime("%Y-%m-%d")},
        "limitations": (
            "Compares observed invoices within matching calendar windows; source ingestion completeness is unverified. "
            "Pct change is suppressed (null) if prior-year start boundary is truncated."
        ),
    }

    # MAT (Trailing 12 Months) with Calendar Range Coverage Status
    mat_window_start = sply_cutoff + timedelta(days=1)
    mat_rows = [r for r in rows if sply_cutoff < r["dt"] <= max_dt]
    if not mat_rows:
        mat_status = "Unavailable"
        mat_spend: float | None = None
    elif min_dt <= mat_window_start:
        mat_status = "Available — Calendar Range Covered, Source Unverified"
        mat_spend = round_money(sum((r["amount_dec"] for r in mat_rows), Decimal("0.00")))
    else:
        mat_status = "Partial"
        mat_spend = round_money(sum((r["amount_dec"] for r in mat_rows), Decimal("0.00")))

    mat_meta = {
        "status": mat_status,
        "sourceDataCoverage": "unverified",
        "windowStart": mat_window_start.strftime("%Y-%m-%d"),
        "windowEnd": max_date_str,
        "limitations": "Measures trailing 12-month calendar window coverage only; source ingestion completeness is unverified.",
    }

    # Historical Run-Rate Estimate — NEVER claims "Valid" without verified source coverage
    last_month = monthly_series[-1]
    prev_complete = complete_months[-1] if complete_months else None
    covers_from_start = last_month["minDayObserved"] == 1
    is_last_partial_month = last_month["calendarBoundaryCoverage"] in ("partial_end", "partial_both")

    if is_last_partial_month and covers_from_start and last_month["elapsedDays"] > 0:
        run_rate_status = "Estimate Available — Source Coverage Unverified"
        last_spend_dec = month_meta_by_ym[last_month["monthKey"]][0]
        estimated_full_month: float | None = round_money(
            (last_spend_dec / Decimal(last_month["elapsedDays"])) * Decimal(last_month["calendarDays"])
        )
        run_rate_vs_prev_pct = (
            round((last_month["dailyRunRate"] - prev_complete["dailyRunRate"]) / prev_complete["dailyRunRate"] * 100, 2)
            if prev_complete and prev_complete["dailyRunRate"] > 0
            else None
        )
    else:
        run_rate_status = "Unavailable"
        estimated_full_month = None
        run_rate_vs_prev_pct = None

    run_rate_estimate = {
        "title": f"{MONTH_NAMES[last_month['month'] - 1]} Historical Run-Rate Estimate (Cutoff: {max_date_str})",
        "status": run_rate_status,
        "monthKey": last_month["monthKey"],
        "actualSpend": last_month["spend"],
        "actualInvoices": last_month["invoices"],
        "minDayObserved": last_month["minDayObserved"],
        "daysElapsed": last_month["elapsedDays"],
        "fullMonthCalendarDays": last_month["calendarDays"],
        "coversFromMonthStart": covers_from_start,
        "sourceDataCoverage": "unverified",
        "avgDailySpend": last_month["dailyRunRate"] if estimated_full_month is not None else None,
        "prevCompleteMonthDailySpend": prev_complete["dailyRunRate"] if prev_complete else None,
        "runRateVsPrevCompleteMonthPct": run_rate_vs_prev_pct,
        "estimatedFullMonthSpend": estimated_full_month,
        "cutoffDate": max_date_str,
        "isActual": False,
        "projectionAssumption": (
            f"Arithmetic run-rate assuming the {last_month['elapsedDays']}-day average "
            f"(${last_month['dailyRunRate']:,.2f}/day; transaction observed on day 1) "
            f"continues unchanged through day {last_month['calendarDays']}. "
            "Source completeness is unverified; NOT a statistical forecast model."
            if estimated_full_month is not None
            else f"Run-rate estimate unavailable (first observed day={last_month['minDayObserved']}, boundary={last_month['calendarBoundaryCoverage']})."
        ),
    }

    # Dynamic YoY 12-month comparison
    yoy_monthly: list[dict[str, Any]] = []
    for m_num in range(1, 13):
        k_prev = f"{prior_year}-{m_num:02d}"
        k_curr = f"{current_year}-{m_num:02d}"
        s_prev = round_money(month_meta_by_ym[k_prev][0]) if k_prev in month_meta_by_ym else None
        s_curr = round_money(month_meta_by_ym[k_curr][0]) if k_curr in month_meta_by_ym else None
        cov_curr = month_meta_by_ym[k_curr][1] if k_curr in month_meta_by_ym else "none"
        est_curr = (
            estimated_full_month
            if (k_curr == last_month["monthKey"] and estimated_full_month is not None)
            else None
        )
        yoy_monthly.append(
            {
                "month": MONTH_NAMES[m_num - 1],
                "priorYear": prior_year,
                "currentYear": current_year,
                "priorYearSpend": s_prev,
                "currentYearSpend": s_curr,
                "currentYearRunRateEstimate": est_curr,
                "calendarBoundaryCoverageCurrentYear": cov_curr,
            }
        )

    # Quarterly coverage derived from calendar date range relative to [min_dt, max_dt]
    quarterly_series = []
    for qk in sorted(quarterly_buckets.keys()):
        grp = quarterly_buckets[qk]
        q_year = int(qk[:4])
        q_num = int(qk[-1])
        q_start, q_end = quarter_bounds(q_year, q_num)
        q_start_partial = min_dt > q_start
        q_end_partial = max_dt < q_end
        if q_start_partial and q_end_partial:
            q_cov = "partial_both"
        elif q_start_partial:
            q_cov = "partial_start"
        elif q_end_partial:
            q_cov = "partial_end"
        else:
            q_cov = "full"

        q_spend_dec = sum((r["amount_dec"] for r in grp), Decimal("0.00"))
        quarterly_series.append(
            {
                "quarter": qk,
                "invoices": len(grp),
                "spend": round_money(q_spend_dec),
                "avgInvoice": round_money(q_spend_dec / Decimal(len(grp))),
                "qty": sum(r["qty"] for r in grp),
                "activeMonthsInQuarter": len({r["ym"] for r in grp}),
                "calendarBoundaryCoverage": q_cov,
                "sourceDataCoverage": "unverified",
            }
        )

    # ---- Daily Spending & Unusual Spending Days (Active Transaction Days Only) ----
    daily_buckets: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for r in rows:
        daily_buckets[r["date"]].append(r)

    daily_rows: list[dict[str, Any]] = []
    for d_str in sorted(daily_buckets.keys()):
        grp = daily_buckets[d_str]
        d_spend_dec = sum((r["amount_dec"] for r in grp), Decimal("0.00"))
        daily_rows.append(
            {
                "date": d_str,
                "invoices": len(grp),
                "spend": round_money(d_spend_dec),
                "qty": sum(r["qty"] for r in grp),
            }
        )

    daily_spends = [d["spend"] for d in daily_rows]
    daily_mean = round(statistics.mean(daily_spends), 2)
    daily_median = round(statistics.median(daily_spends), 2)
    daily_std = round(statistics.stdev(daily_spends), 2) if len(daily_spends) > 1 else 0.0
    daily_p95 = round(quantile(sorted(daily_spends), 0.95), 2)

    unusual_days: list[dict[str, Any]] = []
    days_above_p95 = 0
    days_above_z2 = 0
    for d in daily_rows:
        z = round((d["spend"] - daily_mean) / daily_std, 2) if daily_std > 0 else 0.0
        flagged_by = []
        if d["spend"] > daily_p95:
            flagged_by.append("P95")
            days_above_p95 += 1
        if z > 2.0:
            flagged_by.append("Z>2")
            days_above_z2 += 1
        if flagged_by:
            grp = daily_buckets[d["date"]]
            v_contrib: defaultdict[str, Decimal] = defaultdict(lambda: Decimal("0.00"))
            p_contrib: defaultdict[int, Decimal] = defaultdict(lambda: Decimal("0.00"))
            for r in grp:
                v_contrib[r["vendor"]] += r["amount_dec"]
                p_contrib[r["product_id"]] += r["amount_dec"]
            unusual_days.append(
                {
                    "date": d["date"],
                    "spend": d["spend"],
                    "invoices": d["invoices"],
                    "historicalActiveDayMean": daily_mean,
                    "p95Threshold": daily_p95,
                    "zScore": z,
                    "flaggedBy": flagged_by,
                    "topVendors": [
                        {"vendor": v, "spend": round_money(s)}
                        for v, s in sorted(v_contrib.items(), key=lambda kv: (-kv[1], kv[0]))[:3]
                    ],
                    "topProducts": [
                        {"productId": p, "spend": round_money(s)}
                        for p, s in sorted(p_contrib.items(), key=lambda kv: (-kv[1], kv[0]))[:3]
                    ],
                }
            )
    unusual_days.sort(key=lambda x: (-x["spend"], x["date"]))
    peak_day = max(daily_rows, key=lambda d: (d["spend"], d["date"]))

    # ---- Sector (Derived) & Vendor Analytics + Dynamic HHI (0-10,000 scale) ----
    sector_buckets: dict[str, list[dict[str, Any]]] = defaultdict(list)
    vendor_buckets: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for r in rows:
        sector_buckets[r["sector"]].append(r)
        vendor_buckets[r["vendor"]].append(r)

    sector_totals_dec: dict[str, Decimal] = {}
    sectors_list: list[dict[str, Any]] = []
    for sec, grp in sorted(
        sector_buckets.items(),
        key=lambda kv: (-sum((x["amount_dec"] for x in kv[1]), Decimal("0.00")), kv[0]),
    ):
        s_spend_dec = sum((x["amount_dec"] for x in grp), Decimal("0.00"))
        sector_totals_dec[sec] = s_spend_dec
        sectors_list.append(
            {
                "sector": sec,
                "vendors": len({x["vendor"] for x in grp}),
                "invoices": len(grp),
                "spend": round_money(s_spend_dec),
                "qty": sum(x["qty"] for x in grp),
                "avgInvoice": round_money(s_spend_dec / Decimal(len(grp))),
                "sharePct": round(float(s_spend_dec / total_spend_dec * Decimal("100")), 2),
            }
        )

    vendors_list: list[dict[str, Any]] = []
    for v, grp in sorted(
        vendor_buckets.items(),
        key=lambda kv: (-sum((x["amount_dec"] for x in kv[1]), Decimal("0.00")), kv[0]),
    ):
        v_spend_dec = sum((x["amount_dec"] for x in grp), Decimal("0.00"))
        v_spend = round_money(v_spend_dec)
        v_amts = [x["amount"] for x in grp]
        v_qty = sum(x["qty"] for x in grp)
        sec = grp[0]["sector"]

        v_monthly_map: defaultdict[str, Decimal] = defaultdict(lambda: Decimal("0.00"))
        for x in grp:
            v_monthly_map[x["ym"]] += x["amount_dec"]
        complete_month_series = [float(v_monthly_map.get(mk, Decimal("0.00"))) for mk in complete_month_keys]
        active_complete_months = sum(1 for val in complete_month_series if val > 0)
        if len(complete_month_series) > 1 and statistics.mean(complete_month_series) > 0:
            v_m_cv_all = round(
                statistics.stdev(complete_month_series) / statistics.mean(complete_month_series) * 100,
                2,
            )
        else:
            v_m_cv_all = 0.0

        v_active_days = len({x["date"] for x in grp})
        v_daily_burn = round_money(v_spend_dec / Decimal(v_active_days)) if v_active_days > 0 else 0.0

        vendors_list.append(
            {
                "vendor": v,
                "sector": sec,
                "invoices": len(grp),
                "spend": v_spend,
                "qty": v_qty,
                "avgInvoice": round_money(v_spend_dec / Decimal(len(grp))),
                "medianInvoice": round(statistics.median(v_amts), 2),
                "weightedUnitPrice": round_money(v_spend_dec / Decimal(v_qty)) if v_qty > 0 else 0.0,
                "shareTotalPct": round(float(v_spend_dec / total_spend_dec * Decimal("100")), 2),
                "shareSectorPct": (
                    round(float(v_spend_dec / sector_totals_dec[sec] * Decimal("100")), 2)
                    if sector_totals_dec[sec] > Decimal("0")
                    else 0.0
                ),
                "activeCompleteMonths": active_complete_months,
                "monthlyVolatilityCVAllCompleteMonths": v_m_cv_all,
                "activeDays": v_active_days,
                "dailyBurnRate": v_daily_burn,
            }
        )
    for idx, v in enumerate(vendors_list):
        v["rank"] = idx + 1

    hhi_vendor = round(sum((v["spend"] / total_spend * 100.0) ** 2 for v in vendors_list), 1)
    hhi_sector = round(sum((s["spend"] / total_spend * 100.0) ** 2 for s in sectors_list), 1)
    hhi_meta = interpret_hhi(hhi_vendor)
    top5_vendor_share = round(sum(v["shareTotalPct"] for v in vendors_list[:5]), 2)
    top10_vendor_share = round(sum(v["shareTotalPct"] for v in vendors_list[:10]), 2)

    cum_share = 0.0
    pareto_80_vendors = 0
    for v in vendors_list:
        cum_share += v["shareTotalPct"]
        pareto_80_vendors += 1
        if cum_share >= 80.0:
            break

    # ---- Product Analytics & Unit Price Anomaly Investigation ----
    product_buckets: dict[int, list[dict[str, Any]]] = defaultdict(list)
    vp_buckets: dict[tuple[str, int], list[dict[str, Any]]] = defaultdict(list)
    for r in rows:
        product_buckets[r["product_id"]].append(r)
        vp_buckets[(r["vendor"], r["product_id"])].append(r)

    products_list: list[dict[str, Any]] = []
    within_product_outliers: list[dict[str, Any]] = []

    for pid, grp in sorted(
        product_buckets.items(),
        key=lambda kv: (-sum((x["amount_dec"] for x in kv[1]), Decimal("0.00")), kv[0]),
    ):
        p_spend_dec = sum((x["amount_dec"] for x in grp), Decimal("0.00"))
        p_spend = round_money(p_spend_dec)
        p_qty = sum(x["qty"] for x in grp)
        p_w_up = round_money(p_spend_dec / Decimal(p_qty)) if p_qty > 0 else 0.0
        p_ups = [x["unit_price"] for x in grp]
        p_unw_up = round(statistics.mean(p_ups), 2) if p_ups else 0.0
        p_up_cv = round(statistics.stdev(p_ups) / p_unw_up * 100, 2) if len(p_ups) > 1 and p_unw_up > 0 else 0.0
        _, _, p_up_thresh = iqr_upper_bound(p_ups)

        p_out_cnt = 0
        for x in grp:
            if x["unit_price"] > p_up_thresh:
                p_out_cnt += 1
                within_product_outliers.append(
                    {
                        "invoiceNumber": x["invoice_number"],
                        "date": x["date"],
                        "productId": pid,
                        "vendor": x["vendor"],
                        "amount": x["amount"],
                        "qty": x["qty"],
                        "unitPrice": round(x["unit_price"], 2),
                        "productWeightedUnitPrice": p_w_up,
                        "productIqrUpper": round(p_up_thresh, 2),
                        "ratioToWeighted": round(x["unit_price"] / p_w_up, 2) if p_w_up > 0 else 0.0,
                    }
                )

        products_list.append(
            {
                "productId": pid,
                "invoices": len(grp),
                "spend": p_spend,
                "qty": p_qty,
                "sharePct": round(float(p_spend_dec / total_spend_dec * Decimal("100")), 2),
                "weightedUnitPrice": p_w_up,
                "unweightedAvgUnitPrice": p_unw_up,
                "unitPriceCV": p_up_cv,
                "withinProductOutliers": p_out_cnt,
            }
        )

    within_product_outliers.sort(key=lambda x: (-x["ratioToWeighted"], x["invoiceNumber"]))

    within_vp_outliers: list[dict[str, Any]] = []
    for (v_name, pid) in sorted(vp_buckets.keys()):
        grp = vp_buckets[(v_name, pid)]
        if len(grp) < 4:
            continue
        vp_ups = [x["unit_price"] for x in grp]
        vp_spend_dec = sum((x["amount_dec"] for x in grp), Decimal("0.00"))
        vp_w_up = round_money(vp_spend_dec / Decimal(sum(x["qty"] for x in grp)))
        _, _, vp_thresh = iqr_upper_bound(vp_ups)
        for x in grp:
            if x["unit_price"] > vp_thresh:
                within_vp_outliers.append(
                    {
                        "invoiceNumber": x["invoice_number"],
                        "date": x["date"],
                        "vendor": v_name,
                        "productId": pid,
                        "amount": x["amount"],
                        "qty": x["qty"],
                        "unitPrice": round(x["unit_price"], 2),
                        "vendorProductWeightedUnitPrice": vp_w_up,
                        "vendorProductIqrUpper": round(vp_thresh, 2),
                        "ratioToWeighted": round(x["unit_price"] / vp_w_up, 2) if vp_w_up > 0 else 0.0,
                    }
                )
    within_vp_outliers.sort(key=lambda x: (-x["ratioToWeighted"], x["invoiceNumber"]))

    _, _, amt_iqr_upper = iqr_upper_bound(amounts)
    amt_iqr_outliers = sum(1 for a in amounts if a > amt_iqr_upper)

    _, _, global_up_upper = iqr_upper_bound(unit_prices)
    global_up_flagged = [r for r in rows if r["unit_price"] > global_up_upper]
    global_up_by_qty = Counter(r["qty"] for r in global_up_flagged)

    # ---- Histograms & Value Segments (on amount, $0-$100+) ----
    amount_bins = [
        (i * 10, (i + 1) * 10, "$90+" if i == 9 else f"${i * 10}–<${(i + 1) * 10}")
        for i in range(10)
    ]
    amount_hist = []
    for lo, hi, label in amount_bins:
        eff_hi = float("inf") if hi == 100 else hi
        b_rows = [r for r in rows if lo <= r["amount"] < eff_hi]
        amount_hist.append(
            {
                "bucket": label,
                "min": lo,
                "max": None if hi == 100 else hi,
                "count": len(b_rows),
                "spend": round_money(sum((r["amount_dec"] for r in b_rows), Decimal("0.00"))),
            }
        )

    qty_counter = Counter(qtys)
    qty_hist = [{"qty": q, "count": qty_counter[q]} for q in sorted(qty_counter.keys())]

    value_segments = [
        {
            "segment": "Small (< $25)",
            "count": sum(1 for r in rows if r["amount"] < 25),
            "spend": round_money(sum((r["amount_dec"] for r in rows if r["amount"] < 25), Decimal("0.00"))),
        },
        {
            "segment": "Medium ($25 - $74.99)",
            "count": sum(1 for r in rows if 25 <= r["amount"] < 75),
            "spend": round_money(sum((r["amount_dec"] for r in rows if 25 <= r["amount"] < 75), Decimal("0.00"))),
        },
        {
            "segment": "High ($75+)",
            "count": sum(1 for r in rows if r["amount"] >= 75),
            "spend": round_money(sum((r["amount_dec"] for r in rows if r["amount"] >= 75), Decimal("0.00"))),
        },
    ]

    # ---- Policy Compliance (Separated: Three-Way Match vs Approval Routing) ----
    ledger_three_way_eligible = sum(1 for a in amounts_dec if a > THREE_WAY_MATCH_THRESHOLD_USD)
    ledger_brackets = Counter(classify_approval_bracket(a) for a in amounts_dec)

    # ---- Finance Email Intelligence (Full Token Capture + Strict Format Validation) ----
    dev_emails_path = explicit.get("devEmails") or find_file(
        input_dir, ["dev_emails*.json", "300_7*.md"], required=False, deterministic=deterministic
    )
    email_intel: dict[str, Any] = {
        "isExecutedSpend": False,
        "extractionMethod": "validated_single_amount_regex_only",
        "disclaimer": (
            "Financial amounts extracted from emails represent validated single-amount communications "
            "only and are NOT added to executed Total Invoice Spend. Multi-amount emails are flagged "
            "as Ambiguous Amount; malformed currency tokens are flagged as Invalid Amount Format."
        ),
        "totalFinanceEmails": 0,
        "singleAmountEmailCount": 0,
        "ambiguousAmountEmailCount": 0,
        "invalidAmountFormatEmailCount": 0,
        "noAmountEmailCount": 0,
        "reportedFinancialAmountUsd": 0.0,
        "avgReportedAmountUsd": 0.0,
        "potentialThreeWayMatchEligibleCount": 0,
        "priorityBreakdown": {"high": 0, "medium": 0, "low": 0},
        "withAttachmentCount": 0,
        "attachmentPct": 0.0,
        "byApprovalBracket": [],
    }
    email_bracket_counts: Counter[str] = Counter()
    email_bracket_usd: defaultdict[str, Decimal] = defaultdict(lambda: Decimal("0.00"))

    if dev_emails_path:
        input_manifest["devEmails"] = build_input_manifest_entry(dev_emails_path, "dev_emails_v1")
        print(f"[Finance Emails] Reading {dev_emails_path.name}")
        raw_emails = load_email_records(dev_emails_path)
        fin_emails = [e for e in raw_emails if str(e.get("category", "")).lower() == "finance"]
        email_intel["totalFinanceEmails"] = len(fin_emails)
        reported_amts: list[Decimal] = []
        for e in fin_emails:
            prio = str(e.get("priority", "low")).lower()
            if prio in email_intel["priorityBreakdown"]:
                email_intel["priorityBreakdown"][prio] += 1
            if e.get("has_attachment"):
                email_intel["withAttachmentCount"] += 1
            body = str(e.get("body", ""))
            raw_tokens = [tok.rstrip(".,") for tok in RAW_USD_TOKEN_RE.findall(body)]
            if len(raw_tokens) == 0:
                email_intel["noAmountEmailCount"] += 1
                continue
            invalid_tokens = [tok for tok in raw_tokens if not VALID_USD_AMOUNT_RE.match(tok)]
            if invalid_tokens:
                email_intel["invalidAmountFormatEmailCount"] += 1
                continue
            if len(raw_tokens) > 1:
                email_intel["ambiguousAmountEmailCount"] += 1
                continue

            amt_dec = Decimal(raw_tokens[0].replace(",", ""))
            email_intel["singleAmountEmailCount"] += 1
            reported_amts.append(amt_dec)
            b_label = classify_approval_bracket(amt_dec)
            email_bracket_counts[b_label] += 1
            email_bracket_usd[b_label] += amt_dec

        email_sum_dec = sum(reported_amts, Decimal("0.00"))
        email_intel["reportedFinancialAmountUsd"] = round_money(email_sum_dec)
        email_intel["avgReportedAmountUsd"] = (
            round_money(email_sum_dec / Decimal(len(reported_amts))) if reported_amts else 0.0
        )
        email_intel["potentialThreeWayMatchEligibleCount"] = sum(
            1 for a in reported_amts if a > THREE_WAY_MATCH_THRESHOLD_USD
        )
        email_intel["attachmentPct"] = round(
            email_intel["withAttachmentCount"] / max(len(fin_emails), 1) * 100, 1
        )

    approval_routing_summary = []
    for label, _, _, approver, sla_days in APPROVAL_BRACKETS:
        approval_routing_summary.append(
            {
                "bracket": label,
                "approver": approver,
                "policySlaBusinessDays": sla_days,
                "ledgerInvoiceCount": ledger_brackets[label],
                "financeEmailCount": email_bracket_counts[label],
                "financeEmailReportedUsd": round_money(email_bracket_usd[label]),
            }
        )
    email_intel["byApprovalBracket"] = approval_routing_summary

    # ---- Isolated OCR Benchmarks (Canonical filename & schema validation) ----
    pdf_zip = explicit.get("ocrDigitalPdfZip") or find_file(
        input_dir, ["invoices_pdfs_and_labels*.zip"], required=False, deterministic=deterministic
    )
    img_zip = explicit.get("ocrScannedImageZip") or find_file(
        input_dir, ["invoices_batch2_50*.zip"], required=False, deterministic=deterministic
    )
    pdf_gt_count, pdf_gt_status, pdf_gt_file = (
        count_ocr_label_documents(pdf_zip, ("invoice_labels.json",))
        if pdf_zip
        else (0, "file_not_found", None)
    )
    img_gt_count, img_gt_status, img_gt_file = (
        count_ocr_label_documents(img_zip, ("invoice_labels_51_100.json",))
        if img_zip
        else (0, "file_not_found", None)
    )
    input_manifest["ocrDigitalPdfZip"] = build_input_manifest_entry(pdf_zip, "ocr_labels_pdf_v1")
    input_manifest["ocrScannedImageZip"] = build_input_manifest_entry(img_zip, "ocr_labels_img_v1")

    # ---- Finance Policy Governance (FAIL-CLOSED STATIC CEILING: L1-L2 ONLY; L3+ withheld) ----
    kb_zip = explicit.get("knowledgeDocsZip") or find_file(
        input_dir, ["knowledge_docs_T6*.zip"], required=False, deterministic=deterministic
    )
    kb_inspection_status = "unavailable"
    fin_policies_l1_l2: list[dict[str, Any]] = []
    excluded_above_ceiling_count = 0
    unclassified_or_invalid_policy_count = 0
    non_governance_doctype_excluded_count = 0

    if kb_zip and kb_zip.exists():
        input_manifest["knowledgeDocsZip"] = build_input_manifest_entry(kb_zip, "knowledge_docs_md_v1")
        kb_inspection_status = "inspected"
        with zipfile.ZipFile(kb_zip) as z:
            for name in zip_members(z, ".md"):
                txt = z.read(name).decode("utf-8-sig")
                meta, title = parse_frontmatter(txt)
                if meta.get("department_id", "").strip().lower() != "finance":
                    continue
                fname = Path(name).name
                raw_lvl = meta.get("classification_level", "").strip()
                if not raw_lvl:
                    unclassified_or_invalid_policy_count += 1
                    continue
                try:
                    level = int(raw_lvl)
                except ValueError:
                    unclassified_or_invalid_policy_count += 1
                    continue
                if level not in (1, 2, 3, 4):
                    unclassified_or_invalid_policy_count += 1
                    continue
                if level > STATIC_PUBLIC_MAX_CLASSIFICATION_LEVEL:
                    # Strictly combined count only (L3+L4) — ZERO filenames/titles/metadata leaked
                    excluded_above_ceiling_count += 1
                    continue
                doc_type = meta.get("document_type", "").strip().lower()
                if doc_type not in ALLOWED_GOVERNANCE_DOC_TYPES:
                    non_governance_doctype_excluded_count += 1
                    continue
                fin_policies_l1_l2.append(
                    {
                        "fileName": fname,
                        "title": title,
                        "classificationLevel": level,
                        "documentType": doc_type,
                        "effectiveDate": meta.get("effective_date", ""),
                    }
                )
    fin_policies_l1_l2.sort(key=lambda p: p["fileName"])
    inspected_fin_l1_l2_names = {p["fileName"] for p in fin_policies_l1_l2}

    # ---- Interactive Filter Cube (year, quarter, month, sector, vendor) ----
    cube_map: dict[tuple[int, str, str, str, str], dict[str, Any]] = defaultdict(
        lambda: {"invoices": 0, "spend_dec": Decimal("0.00"), "qty": 0}
    )
    for r in rows:
        c = cube_map[(r["year"], r["quarter"], r["ym"], r["sector"], r["vendor"])]
        c["invoices"] += 1
        c["spend_dec"] += r["amount_dec"]
        c["qty"] += r["qty"]

    cube_rows = [
        {
            "year": y,
            "quarter": q,
            "month": m,
            "sector": s,
            "vendor": v,
            "invoices": rec["invoices"],
            "spend": round_money(rec["spend_dec"]),
            "qty": rec["qty"],
        }
        for (y, q, m, s, v), rec in sorted(cube_map.items())
    ]

    snapshot: dict[str, Any] = {
        "schemaVersion": "1.4.1",
        "department": "finance",
        "generatedAt": (
            "1970-01-01T00:00:00+00:00" if deterministic else datetime.now(timezone.utc).isoformat()
        ),
        "buildMetadata": {
            "deterministicMode": deterministic,
            "staticPublicAssetClassificationCeiling": STATIC_PUBLIC_MAX_CLASSIFICATION_LEVEL,
            "amountPrecisionPolicy": "max_2_decimal_places_decimal_round_half_up",
            "inputManifest": input_manifest,
            "boundaryDefinition": (
                "calendarBoundaryCoverage='full' indicates the month/quarter falls within observed "
                "dataset date boundaries; it does NOT verify source ingestion completeness."
            ),
        },
        "dataQuality": {
            "validDeduplicatedInvoices": total_invoices,
            "rejectedRows": sum(rejection_reasons.values()),
            "rejectionReasons": dict(sorted(rejection_reasons.items())),
            "exactDuplicateRowsExcluded": exact_duplicates_excluded,
            "conflictingDuplicateGroupCount": len(conflicting_duplicate_groups),
            "conflictingDuplicateRowsExcluded": conflicting_duplicate_rows_excluded,
            "conflictingDuplicateSample": conflicting_duplicate_groups[:10],
            "unmappedVendorCount": len(unmapped_vendors),
            "unmappedVendors": dict(sorted(unmapped_vendors.items())),
            "kbInspectionStatus": kb_inspection_status,
            "excludedAboveCeilingPolicyCount": excluded_above_ceiling_count,
            "unclassifiedOrInvalidPolicyCount": unclassified_or_invalid_policy_count,
            "nonGovernanceDocTypeExcludedCount": non_governance_doctype_excluded_count,
            "calendarDaysInRange": calendar_days,
            "activeInvoiceDays": active_invoice_days,
            "zeroInvoiceDays": calendar_days - active_invoice_days,
            "dateRange": {"start": min_date_str, "end": max_date_str},
        },
        "overview": {
            "totalInvoiceSpend": total_spend,
            "totalInvoices": total_invoices,
            "avgInvoiceAmount": avg_invoice,
            "medianInvoiceAmount": median_invoice,
            "stdInvoiceAmount": std_invoice,
            "minInvoice": {
                "invoiceNumber": min_row["invoice_number"],
                "vendor": min_row["vendor"],
                "date": min_row["date"],
                "amount": min_row["amount"],
                "qty": min_row["qty"],
            },
            "maxInvoice": {
                "invoiceNumber": max_row["invoice_number"],
                "vendor": max_row["vendor"],
                "date": max_row["date"],
                "amount": max_row["amount"],
                "qty": max_row["qty"],
            },
            "totalQuantity": total_qty,
            "avgQtyPerInvoice": round(total_qty / total_invoices, 2),
            "weightedAvgUnitPrice": weighted_unit_price,
            "medianUnitPrice": median_unit_price,
            "uniqueVendors": len(vendor_buckets),
            "uniqueProducts": len(product_buckets),
            "ytdYear": current_year,
            "ytdSpend": ytd_spend,
            "ytdInvoices": len(ytd_rows),
            "splyYear": prior_year,
            "splySpend": sply_spend,
            "splyInvoices": len(sply_rows),
            "ytdVsSplyPct": ytd_yoy_pct,
            "ytdVsSplyMeta": ytd_vs_sply_meta,
            "matSpend": mat_spend,
            "matInvoices": len(mat_rows),
            "matMeta": mat_meta,
            "completeMonthStatsStatus": complete_month_stats_status,
            "avgCompleteMonthSpend": avg_complete_month_spend,
            "completeMonthSpendStd": std_complete_month_spend,
            "completeMonthSpendCV": cv_complete_month_spend,
            "highestCompleteMonth": highest_complete_month,
            "lowestCompleteMonth": lowest_complete_month,
        },
        "timeIntelligence": {
            "comparisonBasis": "calendar_boundary_only_source_unverified",
            "monthlySeries": monthly_series,
            "quarterlySeries": quarterly_series,
            "yoyMonthly": yoy_monthly,
            "historicalRunRateEstimate": run_rate_estimate,
            "dailyStats": {
                "basis": "active_transaction_days_only",
                "activeTransactionDaysCount": len(daily_rows),
                "calendarDaysInRange": calendar_days,
                "note": "Mean, median, std, P95, and Z-Score are computed over Active Transaction Days only (not all calendar days).",
                "mean": daily_mean,
                "median": daily_median,
                "std": daily_std,
                "p95Threshold": daily_p95,
                "peakDay": peak_day,
                "daysAboveP95": days_above_p95,
                "daysAboveZ2": days_above_z2,
                "totalUnusualDays": len(unusual_days),
            },
            "unusualSpendingDays": unusual_days,
            "daily": daily_rows,
        },
        "vendorsAndSectors": {
            "sectorMappingSource": "derived_static_vendor_sector_map",
            "sectorMappingVersion": SECTOR_MAPPING_VERSION,
            "sectorMappingDisclaimer": (
                "Derived static vendor-to-sector mapping (not an original invoices.csv column or ERP vendor master classification)."
            ),
            "concentration": {
                "hhiVendor": hhi_vendor,
                "hhiTier": hhi_meta["tier"],
                "hhiScale": "0-10000",
                "hhiFormula": "SUM((100 * s_i)^2)",
                "hhiSector": hhi_sector,
                "top5VendorSharePct": top5_vendor_share,
                "top10VendorSharePct": top10_vendor_share,
                "pareto80VendorCount": pareto_80_vendors,
                "interpretation": hhi_meta["interpretation"],
            },
            "sectors": sectors_list,
            "vendors": vendors_list,
            "top5BySpend": vendors_list[:5],
            "top5ByVolume": sorted(vendors_list, key=lambda v: (-v["invoices"], v["vendor"]))[:5],
        },
        "productsAndPricing": {
            "top20BySpend": products_list[:20],
            "top20ByQuantity": sorted(products_list, key=lambda p: (-p["qty"], p["productId"]))[:20],
            "unitPriceInvestigation": {
                "globalAmountIqrUpper": round(amt_iqr_upper, 2),
                "globalAmountOutlierCount": amt_iqr_outliers,
                "globalUnitPriceIqrUpper": round(global_up_upper, 2),
                "globalUnitPriceFlaggedCount": len(global_up_flagged),
                "globalFlaggedByQty": {str(k): v for k, v in sorted(global_up_by_qty.items())},
                "withinProductOutlierCount": len(within_product_outliers),
                "topWithinProductCases": within_product_outliers[:20],
                "withinVendorProductOutlierCount": len(within_vp_outliers),
                "topWithinVendorProductCases": within_vp_outliers[:20],
                "scientificNote": (
                    "Global IQR flags on (amount / qty) occur exclusively on small quantities (qty=1 or 2). "
                    "Treat as investigation candidates within product_id and (vendor, product_id) groups, "
                    "not confirmed pricing errors."
                ),
            },
        },
        "distributions": {
            "amountHistogram": amount_hist,
            "qtyHistogram": qty_hist,
            "valueSegments": value_segments,
        },
        "policyCompliance": {
            "threeWayMatching": {
                "rule": f"amount > ${THREE_WAY_MATCH_THRESHOLD_USD:,.2f}",
                "ledgerEligibleCount": ledger_three_way_eligible,
                "ledgerEligiblePct": round(ledger_three_way_eligible / total_invoices * 100, 2),
                "financeEmailPotentialEligibleCount": email_intel["potentialThreeWayMatchEligibleCount"],
                "note": (
                    "Measures policy eligibility only. Cannot verify matching compliance "
                    "without Purchase Orders (PO) and Goods Receipt Notes (GRN)."
                ),
            },
            "approvalRouting": approval_routing_summary,
            "kbInspectionStatus": kb_inspection_status,
            "staticPublicClassificationCeiling": STATIC_PUBLIC_MAX_CLASSIFICATION_LEVEL,
            "publicFinancePoliciesL1ToL2": fin_policies_l1_l2,
            "excludedAboveCeilingPolicyCount": excluded_above_ceiling_count,
            "unclassifiedOrInvalidPolicyCount": unclassified_or_invalid_policy_count,
            "nonGovernanceDocTypeExcludedCount": non_governance_doctype_excluded_count,
            "classificationSecurityNote": (
                "Fail-Closed static snapshot policy: only L1-L2 Finance governance docs are exported in public/data JSON. "
                "Documents above the static publication ceiling (L3/L4) and unclassified/invalid/non-governance docs "
                "(including filenames, titles, and metadata) are strictly excluded; serving restricted docs requires a "
                "server-side RBAC-protected backend endpoint."
            ),
        },
        "financeEmailIntelligence": email_intel,
        "ocrBenchmarksIsolated": {
            "digitalPdfMatchedCount": pdf_gt_count,
            "digitalPdfLabelFile": pdf_gt_file,
            "digitalPdfValidationStatus": pdf_gt_status,
            "scannedImageIsolatedCount": img_gt_count,
            "scannedImageLabelFile": img_gt_file,
            "scannedImageValidationStatus": img_gt_status,
            "note": "Scanned batch2 images (2012-2021) are strictly excluded from company financial totals.",
        },
        "whatIfBaselines": {
            "totalSpend": total_spend,
            "totalQty": total_qty,
            "weightedUnitPrice": weighted_unit_price,
            "topVendorSpend": vendors_list[0]["spend"],
            "topVendorName": vendors_list[0]["vendor"],
            "top5ProductsSpend": round_money(
                sum((Decimal(str(p["spend"])) for p in products_list[:5]), Decimal("0.00"))
            ),
        },
        "cube": cube_rows,
        "insightCatalog": build_insight_catalog(inspected_fin_l1_l2_names),
    }

    output_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = output_path.with_suffix(output_path.suffix + ".tmp")
    tmp_path.write_text(
        json.dumps(snapshot, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )
    os.replace(tmp_path, output_path)
    size_kb = output_path.stat().st_size / 1024
    mat_display = f"${mat_spend:,.2f}" if mat_spend is not None else "N/A"

    print(f"\nSUCCESS -> {output_path} ({size_kb:.1f} KB)")
    print(f"  Input Manifest Files: { {k: (v['fileName'] if v else None) for k, v in input_manifest.items()} }")
    print(f"  Spend (SUM amount): ${total_spend:,.2f} | Invoices: {total_invoices:,} | Avg: ${avg_invoice:.2f} | Median: ${median_invoice:.2f}")
    print(f"  Weighted Unit Price: ${weighted_unit_price:.2f} | YTD({current_year}) vs SPLY({prior_year}): {ytd_yoy_pct}% | MAT: {mat_display}")
    print(f"  Run-Rate Estimate: status='{run_rate_status}' | est={estimated_full_month}")
    print(f"  HHI (0-10,000): {hhi_vendor} ({hhi_meta['tier']}) | Top 5 Vendors: {top5_vendor_share:.2f}% | Pareto 80%: {pareto_80_vendors} vendors")
    print(f"  Unusual Spending Days (Active Days): {len(unusual_days)} (P95>{daily_p95:.2f}: {days_above_p95}, Z>2: {days_above_z2})")
    print(f"  Policy (Fail-Closed L1-L2): status={kb_inspection_status}, includedL1L2={len(fin_policies_l1_l2)}, excludedAboveCeiling={excluded_above_ceiling_count}, unclassified={unclassified_or_invalid_policy_count}")
    print(f"  Finance Emails: reported=${email_intel['reportedFinancialAmountUsd']:,.2f} | single={email_intel['singleAmountEmailCount']}, ambiguous={email_intel['ambiguousAmountEmailCount']}, invalidFmt={email_intel['invalidAmountFormatEmailCount']}")
    print(f"  Data Quality: rejected={sum(rejection_reasons.values())}, exactDup={exact_duplicates_excluded}, conflictGroups={len(conflicting_duplicate_groups)}")
    return snapshot


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Build standalone Agentica Finance Analytics JSON snapshot (Section 01, v1.4.1)."
    )
    parser.add_argument(
        "--input",
        type=Path,
        default=Path.home() / "Downloads",
        help="Folder containing Phase 1 Finance datasets (default: user Downloads).",
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=Path(__file__).resolve().parents[1]
        / "public"
        / "data"
        / "finance-analytics.json",
        help="Destination JSON path (default: frontend/public/data/finance-analytics.json).",
    )
    parser.add_argument(
        "--deterministic",
        action="store_true",
        help="Use fixed generatedAt and alphabetical file selection for byte-identical builds.",
    )
    parser.add_argument("--invoices-csv", type=Path, default=None, help="Explicit path to invoices.csv.")
    parser.add_argument("--dev-emails", type=Path, default=None, help="Explicit path to dev_emails JSON/MD.")
    parser.add_argument("--ocr-pdf-zip", type=Path, default=None, help="Explicit path to digital PDF labels zip.")
    parser.add_argument("--ocr-img-zip", type=Path, default=None, help="Explicit path to scanned image labels zip.")
    parser.add_argument("--knowledge-zip", type=Path, default=None, help="Explicit path to knowledge_docs_T6 zip.")
    args = parser.parse_args()
    build_finance_snapshot(
        args.input,
        args.output,
        deterministic=args.deterministic,
        explicit_files={
            "invoicesCsv": args.invoices_csv,
            "devEmails": args.dev_emails,
            "ocrDigitalPdfZip": args.ocr_pdf_zip,
            "ocrScannedImageZip": args.ocr_img_zip,
            "knowledgeDocsZip": args.knowledge_zip,
        },
    )


if __name__ == "__main__":
    main()