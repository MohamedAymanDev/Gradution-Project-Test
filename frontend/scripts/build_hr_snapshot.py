from __future__ import annotations

import argparse
import hashlib
import itertools
import json
import os
import re
import statistics
import zipfile
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

# ==============================================================================
# Agentica HR Analytics Builder (Standalone Department Module — Section 03)
# Version: 1.1.2 (Phase 1 Unified Static Public Snapshot Release)
# ==============================================================================
# Locked Analytical & Security Definitions:
#   - Strict Data Separation:
#       * Resume Ground Truth Corpus (master_ground_truth.json): CV parsing reference
#         records (NOT live employees, NOT HRIS, NOT ATS).
#       * HR Email Dev Queue (dev_emails_final.json / 300_7.md): synthetic development
#         emails (NOT live HR operations, NO timestamps).
#   - Static Public Snapshot Security (Fail-Closed L1-L2 ONLY):
#       * Because files under frontend/public/data/ are served as static Vite assets,
#         ONLY classification_level 1 and 2 HR governance docs are exported in detail.
#       * Level 3 (e.g., hr_03), Level 4 (e.g., hr_04), missing/invalid classification
#         levels, and non-governance docs are strictly excluded (counts only; ZERO
#         filenames, titles, or metadata leaked anywhere in the snapshot).
#       * Full L1-L3 access requires a server-side RBAC-protected backend endpoint.
#   - Allowlist + Heuristic PII Guard (Not an Absolute Guarantee):
#       * Export strictly aggregated metrics and allowlisted categorical fields; never
#         export name, email, phone, linkedin, file_name, or free-text bodies.
#       * Post-serialization heuristic regex guard checks emails, explicit international
#         phone patterns, LinkedIn profile URLs, and CV PDF filenames.
#       * Reported as piiGuardStatus="passed_allowlist_and_heuristic_checks" with
#         explicit limitations (never claimed as an absolute zero-PII proof).
#   - 3-Stage Skill Normalization Pipeline (HR-S02):
#       1) Raw skill extraction
#       2) Conservative balanced-parenthesis repair (rejoin only balanced sequences;
#          preserve compound tokens without speculative splitting)
#       3) Within-CV deduplication -> COUNT(DISTINCT cv)
#   - HR-02 Rubric Readiness (HR-A01):
#       * Complete Rubric Records: requires skills, experience durations AND companies,
#         non-whitespace experience descriptions, education institutions, certifications.
#       * Weighted Field Readiness (40/30/20/10): weights experience using duration
#         completeness; company completeness is tracked as an independent metric.
# ==============================================================================

ALLOWED_GOVERNANCE_DOC_TYPES = {"policy", "procedure", "handbook"}
STATIC_PUBLIC_MAX_CLASSIFICATION_LEVEL = 2  # L1-L2 only in static public/data JSON
VALID_PRIORITIES = {"high", "medium", "low"}
INTERNAL_DOMAINS = {"company-internal.com"}
TEMPLATE_1_TO_6_RE = re.compile(r"^template_[1-6]$")

# Post-serialization heuristic PII Guard patterns (constrained to avoid false positives)
PII_EMAIL_RE = re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")
PII_INTL_PHONE_RE = re.compile(r"\+\d{1,3}[\s.-]?\(?\d{2,4}\)?[\s.-]?\d{3,4}[\s.-]?\d{3,4}\b")
PII_LINKEDIN_RE = re.compile(r"linkedin\.com/in/", re.I)
PII_CV_PDF_RE = re.compile(
    r"\b(?:dense_|undergrad_|enhancv_|cv_)\d+[^\s\x22\x27]*\.pdf\b|\b\d{6,}\.pdf\b",
    re.I,
)


def file_manifest_entry(path: Path, schema_version: str) -> dict[str, Any]:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return {
        "fileName": path.name,
        "sizeBytes": path.stat().st_size,
        "sha256": h.hexdigest(),
        "inputSchemaVersion": schema_version,
    }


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


def load_json_array_content_aware(path: Path) -> tuple[list[Any], str]:
    """Content-based JSON array loader (does NOT rely on file extension alone)."""
    raw_text = path.read_text(encoding="utf-8-sig").strip()
    if raw_text.startswith("["):
        parsed = json.loads(raw_text)
        fmt = "raw_json_array"
    else:
        fenced = re.search(r"```(?:json)?\s*(\[.*\])\s*```", raw_text, re.S)
        if fenced:
            parsed = json.loads(fenced.group(1))
            fmt = "markdown_fenced_json_array"
        else:
            parsed = json.loads(raw_text)
            fmt = "json_generic"

    if not isinstance(parsed, list):
        raise ValueError(f"Expected a JSON array in {path.name}, got {type(parsed).__name__}")
    return parsed, fmt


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


def has_non_empty_description(desc: Any) -> bool:
    """Strictly verify description contains non-whitespace text (rejects '', '   ', ['  '])."""
    if isinstance(desc, str):
        return bool(desc.strip())
    if isinstance(desc, list):
        return any(isinstance(item, str) and bool(item.strip()) for item in desc)
    return False


def classify_layout_family(layout_type: str) -> str:
    lt = layout_type.strip().lower()
    if lt == "dense_tech_2page":
        return "dense_tech_2page"
    if lt == "enhancv_2col":
        return "enhancv_2col"
    if lt == "undergrad_2page":
        return "undergrad_2page"
    if TEMPLATE_1_TO_6_RE.fullmatch(lt):
        return "template_1_to_6"
    if lt.startswith("real_kaggle_"):
        return "real_kaggle"
    return "unclassified_layout"


def classify_cohort_origin(layout_family: str) -> str:
    """Cohort attribution strictly from layout family / data source, never location substring."""
    if layout_family in ("undergrad_2page", "dense_tech_2page"):
        return "Egypt Synthetic Cohort"
    if layout_family in ("template_1_to_6", "enhancv_2col"):
        return "International Synthetic Cohort"
    if layout_family == "real_kaggle":
        return "Real Kaggle Cohort (Location Unavailable)"
    return "Other / Unclassified Cohort"


def skill_count_bucket(n: int) -> str:
    if n <= 10:
        return "1-10"
    if n <= 30:
        return "11-30"
    if n <= 50:
        return "31-50"
    return "51+"


def repair_skill_parentheses_conservative(
    skills: list[str],
) -> tuple[list[str], list[tuple[tuple[str, ...], str]], list[str]]:
    """
    Conservative parenthesis repair (Stage 2 of HR-S02):
    Rejoins contiguous tokens ONLY when '(' > ')' and running balance cleanly reaches 0.
    Never guesses or merges unbalanced tails; records every repair and any unrepaired token.
    """
    repaired_list: list[str] = []
    repairs_performed: list[tuple[tuple[str, ...], str]] = []
    unrepaired_tokens: list[str] = []

    i = 0
    n = len(skills)
    while i < n:
        tok = skills[i]
        open_c = tok.count("(")
        close_c = tok.count(")")
        if open_c > close_c:
            buf = [tok]
            bal = open_c - close_c
            j = i + 1
            while j < n and bal > 0:
                nxt = skills[j]
                buf.append(nxt)
                bal += nxt.count("(") - nxt.count(")")
                j += 1
            if bal == 0:
                joined = ", ".join(buf)
                repaired_list.append(joined)
                repairs_performed.append((tuple(buf), joined))
                i = j
            else:
                repaired_list.append(tok)
                unrepaired_tokens.append(tok)
                i += 1
        elif close_c > open_c:
            repaired_list.append(tok)
            unrepaired_tokens.append(tok)
            i += 1
        else:
            repaired_list.append(tok)
            i += 1

    return repaired_list, repairs_performed, unrepaired_tokens


def run_heuristic_pii_guard(serialized_json: str) -> None:
    """Post-serialization heuristic check for explicit PII patterns on allowlisted output."""
    if PII_EMAIL_RE.search(serialized_json):
        raise RuntimeError("PII GUARD VIOLATION: Email address detected in output JSON!")
    if PII_INTL_PHONE_RE.search(serialized_json):
        raise RuntimeError("PII GUARD VIOLATION: International phone pattern detected in output JSON!")
    if PII_LINKEDIN_RE.search(serialized_json):
        raise RuntimeError("PII GUARD VIOLATION: LinkedIn profile URL detected in output JSON!")
    if PII_CV_PDF_RE.search(serialized_json):
        raise RuntimeError("PII GUARD VIOLATION: Individual CV filename detected in output JSON!")


def build_dynamic_policy_coverage(
    kb_inspected: bool,
    public_l1_l2_docs: list[dict[str, Any]],
    total_cvs: int,
    hr_email_queue: dict[str, Any],
) -> dict[str, Any]:
    """
    Build HR policy-to-data coverage matrix strictly from actually inspected L1-L2 docs.
    Never hardcodes uninspected documents or leaks L3/L4 policy filenames/titles.
    """
    if not kb_inspected:
        return {
            "status": "Unavailable — KB Not Inspected",
            "entries": [],
            "note": "Knowledge base archive was not provided or inspected; no policy coverage claims can be produced.",
        }

    entries: list[dict[str, Any]] = []
    med_leave_cnt = hr_email_queue["devSetPolicyChecks"]["hr01MedicalLeaveAttachmentCheck"][
        "matchedMedicalLeaveEmails"
    ]
    rec_signals = hr_email_queue["devSetPolicyChecks"]["hr02RecruitmentWorkflowSignals"]
    rec_email_cnt = rec_signals["applicationEmailsDetected"] + rec_signals["offerApprovalEmailsDetected"]

    for doc in public_l1_l2_docs:
        fname_l = doc["fileName"].lower()
        if "leave" in fname_l or fname_l.startswith("hr_01"):
            cov_desc = (
                f"Partial — Dev Emails Only ({med_leave_cnt} medical leave templates; "
                "0 HRIS leave balance records; duration/certificate validity unverified)"
            )
            p2_req = "Live HRIS employee roster & leave/attendance ledger"
        elif "recruitment" in fname_l or "onboarding" in fname_l or fname_l.startswith("hr_02"):
            cov_desc = (
                f"Partial — {total_cvs:,} CV Ground Truth Records + {rec_email_cnt} recruitment "
                "dev emails; 0 Job Descriptions & 0 SLA timestamps"
            )
            p2_req = "Structured Job Descriptions + live ATS stage timestamps"
        else:
            cov_desc = "Inspected L1-L2 Governance Document — Phase 1 Observable Data Mapping Pending"
            p2_req = "Domain operational tables in Phase 2"

        entries.append(
            {
                "policyRef": doc["fileName"],
                "title": doc["title"],
                "classificationLevel": doc["classificationLevel"],
                "documentType": doc["documentType"],
                "observableDataCoveragePhase1": cov_desc,
                "phase2Requirement": p2_req,
            }
        )

    return {
        "status": "Available — Inspected L1-L2 Policies Only",
        "entries": entries,
        "note": (
            "Built dynamically from inspected L1-L2 HR governance documents only. "
            "Level 3 and Level 4 documents are excluded from static public snapshots "
            "and require a server-side RBAC backend endpoint."
        ),
    }


def build_insight_catalog(kb_inspected: bool, inspected_l1_l2_filenames: set[str]) -> list[dict[str, Any]]:
    """Approved HR Insight Catalog (Section 03) with all 7 governance fields; zero L3/L4 leaks."""
    hr01_ref = "hr_01_leave_attendance.md (L1)" if "hr_01_leave_attendance.md" in inspected_l1_l2_filenames else "Unverified — KB Not Inspected"
    hr02_ref = "hr_02_recruitment_onboarding.md (L2)" if "hr_02_recruitment_onboarding.md" in inspected_l1_l2_filenames else "Unverified — KB Not Inspected"
    return [
        {
            "id": "HR-S01",
            "name": "Resume Ground Truth Corpus & Layout Families",
            "level": "Standard",
            "presentation_target": "Dashboard",
            "implementation_phase": "Phase 1",
            "data_readiness": "Ready",
            "definition_status": "Approved",
            "validation_status": "Pending Runtime Verification",
            "calculation_method": "COUNT(*) and share% per layout_family (strict ^template_[1-6]$) on validated CV ground-truth records",
            "limitations": "CV parsing reference dataset, NOT live corporate employee headcount or ATS pipeline.",
            "evidence_source": "JSON field: master_ground_truth.json[layout_type]",
        },
        {
            "id": "HR-S02",
            "name": "3-Stage Skill Extraction, Parenthesis Repair & Deduplication",
            "level": "Standard",
            "presentation_target": "Dashboard",
            "implementation_phase": "Phase 1",
            "data_readiness": "Ready",
            "definition_status": "Approved",
            "validation_status": "Pending Runtime Verification",
            "calculation_method": "Stage 1 Raw -> Stage 2 Conservative balanced-parenthesis rejoin -> Stage 3 Within-CV deduplication -> COUNT(DISTINCT cv)",
            "limitations": "Compound parenthetical skills (e.g., 'Python (Pandas, NumPy, ...)') remain atomic compound tokens after repair without speculative splitting.",
            "evidence_source": "JSON field: master_ground_truth.json[skills]",
        },
        {
            "id": "HR-S03",
            "name": "Skill Count & Profile Density by Layout Family",
            "level": "Standard",
            "presentation_target": "Both",
            "implementation_phase": "Phase 1",
            "data_readiness": "Ready",
            "definition_status": "Approved",
            "validation_status": "Pending Runtime Verification",
            "calculation_method": "MIN, MEDIAN, MAX of raw/cleaned skill counts, experience entries, education entries, and certifications per layout_family",
            "limitations": "Reflects synthetic template density differences across layout families.",
            "evidence_source": "JSON fields: master_ground_truth.json[layout_type, skills, experience, education, certifications]",
        },
        {
            "id": "HR-S04",
            "name": "Source-Driven Geographic & Cohort Attribution",
            "level": "Standard",
            "presentation_target": "AI",
            "implementation_phase": "Phase 1",
            "data_readiness": "Ready",
            "definition_status": "Approved",
            "validation_status": "Pending Runtime Verification",
            "calculation_method": "Cohort attribution strictly by layout_family/source (Egypt Synthetic vs International Synthetic vs Real Kaggle), with location availability counts",
            "limitations": "Attribution reflects dataset generator provenance, not verified residential locations.",
            "evidence_source": "JSON fields: master_ground_truth.json[layout_type, contact.location]",
        },
        {
            "id": "HR-S05",
            "name": "Education & Certification Distribution",
            "level": "Standard",
            "presentation_target": "Both",
            "implementation_phase": "Phase 1",
            "data_readiness": "Ready",
            "definition_status": "Approved",
            "validation_status": "Pending Runtime Verification",
            "calculation_method": "Normalized degree, institution, and certification frequency counts (verification URLs/IDs stripped)",
            "limitations": "real_kaggle records lack structured institution names and certifications.",
            "evidence_source": "JSON fields: master_ground_truth.json[education, certifications]",
        },
        {
            "id": "HR-S06",
            "name": "HR Email Dev Queue Volume & Intent Mix",
            "level": "Standard",
            "presentation_target": "Dashboard",
            "implementation_phase": "Phase 1",
            "data_readiness": "Ready",
            "definition_status": "Approved",
            "validation_status": "Pending Runtime Verification",
            "calculation_method": "COUNT per normalized subject intent on accepted Stage 2 category='hr' records",
            "limitations": "Development dataset (templated emails, no timestamps), NOT live HR operations.",
            "evidence_source": "JSON fields: dev_emails_final.json[category, subject]",
        },
        {
            "id": "HR-S07",
            "name": "HR Email Priority, Source & Attachment Profile",
            "level": "Standard",
            "presentation_target": "Both",
            "implementation_phase": "Phase 1",
            "data_readiness": "Ready",
            "definition_status": "Approved",
            "validation_status": "Pending Runtime Verification",
            "calculation_method": "Priority distribution, Internal vs External domain share, and has_attachment rate on category='hr'",
            "limitations": "Boolean attachment flag only; no timestamps or response times.",
            "evidence_source": "JSON fields: dev_emails_final.json[priority, sender_domain, has_attachment]",
        },
        {
            "id": "HR-S08",
            "name": "HR Data Quality & Allowlist PII Guard Audit",
            "level": "Standard",
            "presentation_target": "Dashboard",
            "implementation_phase": "Phase 1",
            "data_readiness": "Ready",
            "definition_status": "Approved",
            "validation_status": "Pending Runtime Verification",
            "calculation_method": "Schema validation (including non-dict experience/education entries), duplicate/collision counts, skill defect counts, and allowlist + heuristic PII guard",
            "limitations": "Heuristic regex screening reduces PII leakage risk on allowlisted fields but is not an absolute guarantee against arbitrary unstructured PII.",
            "evidence_source": "Validation passes over master_ground_truth.json, dev_emails_final.json, knowledge_docs_T6.zip",
        },
        {
            "id": "HR-A01",
            "name": "hr_02 CV Rubric Readiness (Complete Records vs. Weighted Readiness)",
            "level": "Advanced",
            "presentation_target": "Dashboard",
            "implementation_phase": "Phase 1",
            "data_readiness": "Ready" if kb_inspected else "Partial",
            "definition_status": "Approved",
            "validation_status": "Pending Runtime Verification",
            "calculation_method": "Three separated metrics: (1) Complete Rubric Records (requiring both duration & company), (2) Weighted Field Readiness (40/30/20/10 with duration-based experience weight), (3) Standalone Company Completeness",
            "limitations": "Measures field presence readiness only; does NOT compute Candidate-to-JD Match Scores (no Job Descriptions in Phase 1).",
            "evidence_source": f"Facts: master_ground_truth.json; Policy weights: {hr02_ref}",
        },
        {
            "id": "HR-A02",
            "name": "Synthetic vs. Real Kaggle Structural Gap",
            "level": "Advanced",
            "presentation_target": "Both",
            "implementation_phase": "Phase 1",
            "data_readiness": "Ready",
            "definition_status": "Approved",
            "validation_status": "Pending Runtime Verification",
            "calculation_method": "Compare missingness, skill-count spread, and rubric completeness between Synthetic and Real Kaggle cohorts",
            "limitations": "Real Kaggle sample size is small (2.44%).",
            "evidence_source": "JSON fields: master_ground_truth.json[layout_type, summary, contact, skills, experience, education, certifications]",
        },
        {
            "id": "HR-A03",
            "name": "Experience Structure & Template Cohort Analysis",
            "level": "Advanced",
            "presentation_target": "Both",
            "implementation_phase": "Phase 1",
            "data_readiness": "Ready",
            "definition_status": "Approved",
            "validation_status": "Pending Runtime Verification",
            "calculation_method": "Per-layout distribution of experience counts, recurring duration strings, and top titles without inferring human seniority",
            "limitations": "Duration ranges in synthetic cohorts are fixed by template generators.",
            "evidence_source": "JSON fields: master_ground_truth.json[layout_type, experience]",
        },
        {
            "id": "HR-A04",
            "name": "Skill Co-Occurrence Analysis (Cleaned & Deduplicated)",
            "level": "Advanced",
            "presentation_target": "AI",
            "implementation_phase": "Phase 1",
            "data_readiness": "Ready",
            "definition_status": "Approved",
            "validation_status": "Pending Runtime Verification",
            "calculation_method": "Top co-occurring skill pairs across deduplicated cleaned CV skill sets",
            "limitations": "Heavily influenced by fixed skill blocks in synthetic cohorts.",
            "evidence_source": "Statistical model over master_ground_truth.json[skills]",
        },
        {
            "id": "HR-A05",
            "name": "Medical Leave Dev-Set Attachment Presence Check",
            "level": "Advanced",
            "presentation_target": "Both",
            "implementation_phase": "Phase 1",
            "data_readiness": "Partial",
            "definition_status": "Approved",
            "validation_status": "Pending Runtime Verification",
            "calculation_method": "Check has_attachment=true on dev-set emails whose subject references medical/sick leave",
            "limitations": "Checks attachment presence in medical-leave development templates only. Does NOT verify leave duration, physician-certificate validity, or live policy compliance.",
            "evidence_source": f"Facts: dev_emails_final.json[subject, has_attachment]; Policy reference: {hr01_ref}",
        },
        {
            "id": "HR-A06",
            "name": "Recruitment Workflow Signal Detection (hr_02 — SLA Not Measurable)",
            "level": "Advanced",
            "presentation_target": "AI",
            "implementation_phase": "Phase 1",
            "data_readiness": "Partial",
            "definition_status": "Approved",
            "validation_status": "Pending Runtime Verification",
            "calculation_method": "Detect application attachment signals and final offer approval signals in Stage 2 HR dev emails",
            "limitations": "SLA (3/4/10/5 business days) = Not Measurable — No Timestamps in Phase 1.",
            "evidence_source": f"Facts: dev_emails_final.json[category='hr']; Policy reference: {hr02_ref}",
        },
        {
            "id": "HR-A07",
            "name": "Template Repetition & Identity Collision Audit",
            "level": "Advanced",
            "presentation_target": "AI",
            "implementation_phase": "Phase 1",
            "data_readiness": "Ready",
            "definition_status": "Approved",
            "validation_status": "Pending Runtime Verification",
            "calculation_method": "Unique summary/skill-set/experience template ratios per family + aggregate duplicate name/email collision counts",
            "limitations": "Transparency metric for synthetic generator repetition; no individual identities are exposed.",
            "evidence_source": "JSON fields: master_ground_truth.json[layout_type, summary, skills, experience, name, contact]",
        },
        {
            "id": "HR-V01",
            "name": "HR Policy-to-Data Coverage Matrix (Inspected L1-L2 Only, Fail-Closed)",
            "level": "Very Advanced",
            "presentation_target": "Both",
            "implementation_phase": "Phase 1",
            "data_readiness": "Ready" if kb_inspected else "Unavailable",
            "definition_status": "Approved",
            "validation_status": "Pending Runtime Verification",
            "calculation_method": "Dynamically map inspected L1-L2 HR governance docs to observable Phase 1 data; exclude L3/L4 from static public JSON",
            "limitations": "Measures observable data availability for inspected L1-L2 policies only; L3/L4 policies require server-side RBAC in Phase 2.",
            "evidence_source": "Cross-source: knowledge_docs_T6.zip (inspected L1-L2 only) + master_ground_truth.json + dev_emails_final.json",
        },
        {
            "id": "HR-V02",
            "name": "CV Parsing Accuracy Benchmark (Field-Level F1 / Exact Match)",
            "level": "Very Advanced",
            "presentation_target": "Both",
            "implementation_phase": "Phase 2",
            "data_readiness": "Blocked",
            "definition_status": "Approved",
            "validation_status": "Needs Validation",
            "calculation_method": "Compare CV parser predictions against master_ground_truth.json per layout_family",
            "limitations": "Blocked pending CV parser prediction artifacts from modeling team.",
            "evidence_source": "Deferred — pending CV parser predictions",
        },
        {
            "id": "HR-V03",
            "name": "hr_02 Objective Candidate-to-JD Weighted Scoring",
            "level": "Very Advanced",
            "presentation_target": "AI",
            "implementation_phase": "Phase 2",
            "data_readiness": "Blocked",
            "definition_status": "Approved",
            "validation_status": "Needs Validation",
            "calculation_method": "Compute 40/30/20/10 weighted match score against structured Job Descriptions",
            "limitations": "Blocked — no structured Job Descriptions exist in Phase 1.",
            "evidence_source": "Deferred — pending ATS Job Descriptions",
        },
        {
            "id": "HR-V04",
            "name": "Hiring Funnel, Conversion & SLA Tracking (3/4/10/5 Business Days)",
            "level": "Very Advanced",
            "presentation_target": "Dashboard",
            "implementation_phase": "Phase 2",
            "data_readiness": "Blocked",
            "definition_status": "Approved",
            "validation_status": "Needs Validation",
            "calculation_method": "Track Screening -> Technical -> Panel -> Pre-Onboarding conversion and business-day turnaround",
            "limitations": "Blocked — requires live ATS stage transition timestamps.",
            "evidence_source": "Deferred — pending live ATS integration",
        },
        {
            "id": "HR-V05",
            "name": "Workforce Headcount, Leave Balances & Attrition",
            "level": "Very Advanced",
            "presentation_target": "Dashboard",
            "implementation_phase": "Phase 2",
            "data_readiness": "Blocked",
            "definition_status": "Approved",
            "validation_status": "Needs Validation",
            "calculation_method": "Employee roster headcount, annual leave accrual/carryover, and turnover rate",
            "limitations": "Blocked — no HRIS employee roster or attendance/leave ledger exists in Phase 1.",
            "evidence_source": "Deferred — pending live HRIS integration",
        },
        {
            "id": "HR-V06",
            "name": "Performance Appraisal, Promotion Eligibility & PIP Analytics",
            "level": "Very Advanced",
            "presentation_target": "Both",
            "implementation_phase": "Phase 2",
            "data_readiness": "Blocked",
            "definition_status": "Approved",
            "validation_status": "Needs Validation",
            "calculation_method": "Appraisal rating distribution, promotion eligibility, and PIP tracking via RBAC-protected backend",
            "limitations": "Blocked — 0% observable performance/disciplinary data in Phase 1; requires HRIS tables and server-side RBAC backend.",
            "evidence_source": "Deferred — pending HRIS performance tables & server-side RBAC",
        },
    ]


def build_hr_snapshot(
    input_dir: Path,
    output_path: Path,
    deterministic: bool = False,
) -> dict[str, Any]:
    input_manifest: dict[str, Any] = {
        "resumeGroundTruthJson": None,
        "devEmails": None,
        "knowledgeDocsZip": None,
    }

    # ==========================================================================
    # 1. RESUME GROUND TRUTH CORPUS (master_ground_truth*.json)
    # ==========================================================================
    gt_path = find_file(
        input_dir, ["master_ground_truth*.json"], required=True, deterministic=deterministic
    )
    assert gt_path is not None
    input_manifest["resumeGroundTruthJson"] = file_manifest_entry(
        gt_path, "master_ground_truth_json_v1"
    )
    print(f"[HR Corpus] Reading {gt_path.name}")

    raw_gt_items, gt_detected_fmt = load_json_array_content_aware(gt_path)
    cv_rejection_reasons: Counter[str] = Counter()
    grouped_by_file: dict[str, list[dict[str, Any]]] = defaultdict(list)

    for item in raw_gt_items:
        if not isinstance(item, dict):
            cv_rejection_reasons["non_dict_record"] += 1
            continue
        fname = str(item.get("file_name") or "").strip()
        lt = str(item.get("layout_type") or "").strip()
        if not fname:
            cv_rejection_reasons["missing_file_name"] += 1
            continue
        if not lt:
            cv_rejection_reasons["missing_layout_type"] += 1
            continue
        if not isinstance(item.get("skills"), list):
            cv_rejection_reasons["invalid_skills_type"] += 1
            continue
        if not isinstance(item.get("experience"), list):
            cv_rejection_reasons["invalid_experience_type"] += 1
            continue
        if not isinstance(item.get("education"), list):
            cv_rejection_reasons["invalid_education_type"] += 1
            continue
        if item.get("certifications") is not None and not isinstance(item.get("certifications"), list):
            cv_rejection_reasons["invalid_certifications_type"] += 1
            continue
        if item.get("contact") is not None and not isinstance(item.get("contact"), dict):
            cv_rejection_reasons["invalid_contact_type"] += 1
            continue

        grouped_by_file[fname].append(item)

    # Two-pass duplicate resolution on file_name (never export file_name in public JSON)
    valid_cvs: list[dict[str, Any]] = []
    cv_exact_dups_excluded = 0
    cv_conflict_groups = 0
    cv_conflict_rows_excluded = 0

    for fname in sorted(grouped_by_file.keys()):
        grp = grouped_by_file[fname]
        sigs = {json.dumps(x, sort_keys=True, ensure_ascii=False) for x in grp}
        if len(sigs) > 1:
            cv_conflict_groups += 1
            cv_conflict_rows_excluded += len(grp)
            continue
        if len(grp) > 1:
            cv_exact_dups_excluded += len(grp) - 1
        valid_cvs.append(grp[0])

    if not valid_cvs:
        raise ValueError("No valid, conflict-free CV records found in master_ground_truth.")

    total_cvs = len(valid_cvs)

    # ---- Accumulators ----
    non_dict_exp_entries = 0
    non_dict_edu_entries = 0

    raw_skill_total_occurrences = 0
    raw_skill_counter: Counter[str] = Counter()
    dedup_before_repair_counter: Counter[str] = Counter()
    dedup_after_repair_counter: Counter[str] = Counter()

    cvs_with_within_cv_dup_skills = 0
    within_cv_dup_skill_names: Counter[str] = Counter()
    cvs_with_broken_parens = 0
    repaired_pattern_counts: Counter[tuple[tuple[str, ...], str]] = Counter()
    unrepaired_token_counts: Counter[str] = Counter()

    # Identity collision counters (kept strictly in local memory, never exported)
    name_counter: Counter[str] = Counter()
    email_counter: Counter[str] = Counter()
    phone_counter: Counter[str] = Counter()
    linkedin_counter: Counter[str] = Counter()
    empty_contact_counts: Counter[str] = Counter()

    family_records: dict[str, list[dict[str, Any]]] = defaultdict(list)
    cohort_counts: Counter[str] = Counter()
    cohort_loc_available: Counter[str] = Counter()
    cohort_loc_missing: Counter[str] = Counter()

    # HR-02 Rubric & standalone Company Completeness accumulators
    complete_rubric_count = 0
    company_complete_count = 0
    company_incomplete_by_family: Counter[str] = Counter()
    weighted_readiness_scores: list[float] = []
    rubric_field_presence: Counter[str] = Counter()
    rubric_incomplete_by_family: Counter[str] = Counter()
    rubric_complete_by_family: Counter[str] = Counter()
    rubric_weighted_by_family: dict[str, list[float]] = defaultdict(list)

    degree_counter: Counter[str] = Counter()
    institution_counter: Counter[str] = Counter()
    cert_counter: Counter[str] = Counter()
    pair_counter: Counter[tuple[str, str]] = Counter()
    cube_counter: Counter[tuple[str, str, bool, str]] = Counter()

    for cv in valid_cvs:
        lt = str(cv.get("layout_type") or "").strip()
        fam = classify_layout_family(lt)
        cohort = classify_cohort_origin(fam)
        cohort_counts[cohort] += 1

        nm = str(cv.get("name") or "").strip()
        if nm:
            name_counter[nm] += 1
        contact = cv.get("contact") or {}
        for ck, ctr in (
            ("email", email_counter),
            ("phone", phone_counter),
            ("linkedin", linkedin_counter),
        ):
            val = str(contact.get(ck) or "").strip()
            if not val:
                empty_contact_counts[ck] += 1
            else:
                ctr[val] += 1
        loc = str(contact.get("location") or "").strip()
        if loc:
            cohort_loc_available[cohort] += 1
        else:
            empty_contact_counts["location"] += 1
            cohort_loc_missing[cohort] += 1

        # 3-Stage Skill Pipeline (preserved strictly per locked design)
        raw_skills = [str(s).strip() for s in (cv.get("skills") or []) if str(s).strip()]
        raw_skill_total_occurrences += len(raw_skills)
        raw_skill_counter.update(raw_skills)

        raw_skill_freq = Counter(raw_skills)
        if len(raw_skill_freq) != len(raw_skills):
            cvs_with_within_cv_dup_skills += 1
            for sk_name, sk_cnt in raw_skill_freq.items():
                if sk_cnt > 1:
                    within_cv_dup_skill_names[sk_name] += 1
        dedup_before_repair_counter.update(raw_skill_freq.keys())

        repaired_skills, repairs, unrepaired = repair_skill_parentheses_conservative(raw_skills)
        if repairs or unrepaired:
            cvs_with_broken_parens += 1
        for orig_seq, joined_tok in repairs:
            repaired_pattern_counts[(orig_seq, joined_tok)] += 1
        for u_tok in unrepaired:
            unrepaired_token_counts[u_tok] += 1

        cleaned_unique_skills = sorted(set(repaired_skills))
        dedup_after_repair_counter.update(cleaned_unique_skills)

        for a, b in itertools.combinations(cleaned_unique_skills, 2):
            pair_counter[(a, b)] += 1

        # Count non-dict experience/education entries explicitly instead of silently ignoring
        raw_exps = cv.get("experience") or []
        exps: list[dict[str, Any]] = []
        for e in raw_exps:
            if isinstance(e, dict):
                exps.append(e)
            else:
                non_dict_exp_entries += 1

        raw_edus = cv.get("education") or []
        edus: list[dict[str, Any]] = []
        for e in raw_edus:
            if isinstance(e, dict):
                edus.append(e)
            else:
                non_dict_edu_entries += 1

        certs = [str(c).strip() for c in (cv.get("certifications") or []) if str(c).strip()]

        has_skills = len(cleaned_unique_skills) > 0
        has_exp = len(exps) > 0
        has_exp_dur = has_exp and all(bool(str(e.get("duration") or "").strip()) for e in exps)
        has_exp_comp = has_exp and all(bool(str(e.get("company") or "").strip()) for e in exps)
        has_exp_desc = has_exp and any(has_non_empty_description(e.get("description")) for e in exps)
        has_edu = len(edus) > 0
        has_edu_inst = has_edu and all(bool(str(e.get("institution") or "").strip()) for e in edus)
        has_certs = len(certs) > 0

        if has_skills:
            rubric_field_presence["skillsPresent"] += 1
        if has_exp:
            rubric_field_presence["experiencePresent"] += 1
        if has_exp_dur:
            rubric_field_presence["experienceAllDurationsPresent"] += 1
        if has_exp_comp:
            rubric_field_presence["experienceAllCompaniesPresent"] += 1
            company_complete_count += 1
        else:
            company_incomplete_by_family[fam] += 1
        if has_exp_desc:
            rubric_field_presence["experienceNonEmptyDescriptionsPresent"] += 1
        if has_edu:
            rubric_field_presence["educationPresent"] += 1
        if has_edu_inst:
            rubric_field_presence["educationAllInstitutionsPresent"] += 1
        if has_certs:
            rubric_field_presence["certificationsPresent"] += 1

        # Complete Rubric Records requires BOTH duration and company completeness
        is_complete_rubric = (
            has_skills and has_exp_dur and has_exp_comp and has_exp_desc and has_edu_inst and has_certs
        )
        if is_complete_rubric:
            complete_rubric_count += 1
            rubric_complete_by_family[fam] += 1
        else:
            rubric_incomplete_by_family[fam] += 1

        # Weighted Field Readiness (40/30/20/10): duration-based experience weight (locked in v1.1.0)
        w_skills = 40.0 if has_skills else 0.0
        w_exp = 30.0 if has_exp_dur else (15.0 if has_exp else 0.0)
        w_desc = 20.0 if has_exp_desc else 0.0
        w_edu_cert = (5.0 if has_edu_inst else (2.5 if has_edu else 0.0)) + (5.0 if has_certs else 0.0)
        w_total = w_skills + w_exp + w_desc + w_edu_cert
        weighted_readiness_scores.append(w_total)
        rubric_weighted_by_family[fam].append(w_total)

        for e in edus:
            deg = str(e.get("degree") or "").strip()
            inst = str(e.get("institution") or "").strip()
            if deg:
                degree_counter[deg] += 1
            if inst:
                institution_counter[inst] += 1
        for c in certs:
            c_norm = re.sub(r"\s*\([^)]*\)|\s*/\s*Certificate ID:.*", "", c).strip()
            if c_norm:
                cert_counter[c_norm] += 1

        family_records[fam].append(
            {
                "rawSkillCount": len(raw_skills),
                "cleanedSkillCount": len(cleaned_unique_skills),
                "expCount": len(exps),
                "eduCount": len(edus),
                "certCount": len(certs),
                "hasSummary": bool(str(cv.get("summary") or "").strip()),
                "summaryHash": hashlib.sha256(str(cv.get("summary") or "").strip().encode("utf-8")).hexdigest()[:12],
                "skillSetHash": hashlib.sha256(json.dumps(cleaned_unique_skills).encode("utf-8")).hexdigest()[:12],
                "expTemplateHash": hashlib.sha256(json.dumps(exps, sort_keys=True).encode("utf-8")).hexdigest()[:12],
                "titles": [str(e.get("title") or "").strip() for e in exps if str(e.get("title") or "").strip()],
                "durations": [str(e.get("duration") or "").strip() for e in exps if str(e.get("duration") or "").strip()],
            }
        )

        cube_counter[(fam, cohort, is_complete_rubric, skill_count_bucket(len(cleaned_unique_skills)))] += 1

    # ---- Layout Family Summaries ----
    layout_families_list: list[dict[str, Any]] = []
    template_audit_list: list[dict[str, Any]] = []
    experience_structure_list: list[dict[str, Any]] = []

    for fam in sorted(family_records.keys(), key=lambda k: (-len(family_records[k]), k)):
        grp = family_records[fam]
        n_f = len(grp)
        raw_sk = [x["rawSkillCount"] for x in grp]
        cln_sk = [x["cleanedSkillCount"] for x in grp]
        exp_c = [x["expCount"] for x in grp]
        cert_c = [x["certCount"] for x in grp]
        missing_sum = sum(1 for x in grp if not x["hasSummary"])

        layout_families_list.append(
            {
                "layoutFamily": fam,
                "cohortOrigin": classify_cohort_origin(fam),
                "cvCount": n_f,
                "sharePct": round(n_f / total_cvs * 100, 2),
                "rawSkillCount": {"min": min(raw_sk), "median": round(float(statistics.median(raw_sk)), 1), "max": max(raw_sk)},
                "cleanedUniqueSkillCount": {"min": min(cln_sk), "median": round(float(statistics.median(cln_sk)), 1), "max": max(cln_sk)},
                "experienceEntries": {"min": min(exp_c), "median": round(float(statistics.median(exp_c)), 1), "max": max(exp_c)},
                "certificationsCount": {"min": min(cert_c), "median": round(float(statistics.median(cert_c)), 1), "max": max(cert_c)},
                "missingSummaryCount": missing_sum,
                "completeRubricCount": rubric_complete_by_family[fam],
                "completeRubricPct": round(rubric_complete_by_family[fam] / n_f * 100, 2),
                "weightedFieldReadinessPct": round(statistics.mean(rubric_weighted_by_family[fam]), 2),
            }
        )

        u_sum = len({x["summaryHash"] for x in grp})
        u_sk = len({x["skillSetHash"] for x in grp})
        u_exp = len({x["expTemplateHash"] for x in grp})
        template_audit_list.append(
            {
                "layoutFamily": fam,
                "cvCount": n_f,
                "uniqueSummaryCount": u_sum,
                "summaryDiversityPct": round(u_sum / n_f * 100, 2),
                "uniqueSkillSetCount": u_sk,
                "skillSetDiversityPct": round(u_sk / n_f * 100, 2),
                "uniqueExperienceTemplateCount": u_exp,
                "experienceTemplateDiversityPct": round(u_exp / n_f * 100, 2),
            }
        )

        fam_titles = Counter(t for x in grp for t in x["titles"])
        fam_durs = Counter(d for x in grp for d in x["durations"])
        experience_structure_list.append(
            {
                "layoutFamily": fam,
                "cvCount": n_f,
                "experienceCountDistribution": {str(k): v for k, v in sorted(Counter(exp_c).items())},
                "topTitles": [{"title": t, "count": c} for t, c in sorted(fam_titles.items(), key=lambda kv: (-kv[1], kv[0]))[:5]],
                "topDurations": [{"duration": d, "count": c} for d, c in sorted(fam_durs.items(), key=lambda kv: (-kv[1], kv[0]))[:5]],
            }
        )

    synth_cnt = sum(len(family_records[f]) for f in family_records if f != "real_kaggle")
    real_cnt = len(family_records.get("real_kaggle", []))
    synth_complete = sum(rubric_complete_by_family[f] for f in family_records if f != "real_kaggle")
    real_complete = rubric_complete_by_family.get("real_kaggle", 0)
    synth_weighted = [s for f, lst in rubric_weighted_by_family.items() if f != "real_kaggle" for s in lst]
    real_weighted = rubric_weighted_by_family.get("real_kaggle", [])

    # ==========================================================================
    # 2. HR EMAIL DEV QUEUE (dev_emails*.json / 300_7*.md)
    # ==========================================================================
    dev_path = find_file(
        input_dir, ["dev_emails*.json", "300_7*.md"], required=False, deterministic=deterministic
    )
    hr_email_queue: dict[str, Any] = {
        "status": "Unavailable",
        "isLiveHrOperations": False,
        "hasTimestamps": False,
        "totalHrEmails": 0,
        "priorityBreakdown": {"high": 0, "medium": 0, "low": 0},
        "senderOriginBreakdown": {"internal": 0, "external": 0},
        "withAttachmentCount": 0,
        "attachmentRatePct": 0.0,
        "intentMix": [],
        "devSetPolicyChecks": {
            "hr01MedicalLeaveAttachmentCheck": {
                "label": "Medical Leave Dev-Set Attachment Presence Check",
                "isLiveComplianceMetric": False,
                "matchedMedicalLeaveEmails": 0,
                "withAttachmentCount": 0,
                "attachmentPresencePct": None,
                "disclaimer": (
                    "Checks attachment presence in medical-leave development templates only. "
                    "It does not verify leave duration, physician-certificate validity, or live policy compliance."
                ),
            },
            "hr02RecruitmentWorkflowSignals": {
                "label": "Recruitment Workflow Signal Detection",
                "isLiveOperationalMetric": False,
                "slaStatus": "Not Measurable — No Timestamps",
                "applicationEmailsDetected": 0,
                "applicationEmailsWithAttachment": 0,
                "offerApprovalEmailsDetected": 0,
                "offerApprovalHighPriorityCount": 0,
                "disclaimer": (
                    "Detects workflow signals in templated dev emails only; cannot measure "
                    "3/4/10/5 business-day SLAs without timestamps."
                ),
            },
        },
    }
    email_rejection_reasons: Counter[str] = Counter()
    email_raw_read = 0
    email_valid_all = 0
    email_detected_fmt = "unavailable"

    if dev_path:
        input_manifest["devEmails"] = file_manifest_entry(dev_path, "dev_emails_v1")
        print(f"[HR Emails] Reading {dev_path.name}")
        raw_emails, email_detected_fmt = load_json_array_content_aware(dev_path)
        email_raw_read = len(raw_emails)

        seen_eids: set[str] = set()
        hr_emails: list[dict[str, Any]] = []
        for item in raw_emails:
            if not isinstance(item, dict):
                email_rejection_reasons["non_dict_item"] += 1
                continue
            eid = str(item.get("email_id") or "").strip()
            cat = str(item.get("category") or "").strip().lower()
            dept = str(item.get("department") or "").strip().lower()
            prio = str(item.get("priority") or "").strip().lower()
            dom = str(item.get("sender_domain") or "").strip().lower()
            att = item.get("has_attachment")
            if not eid or not cat or not dept or not dom:
                email_rejection_reasons["missing_required_field"] += 1
                continue
            if cat != dept:
                email_rejection_reasons["category_department_mismatch_fail_closed"] += 1
                continue
            if prio not in VALID_PRIORITIES:
                email_rejection_reasons["invalid_priority_fail_closed"] += 1
                continue
            if not isinstance(att, bool):
                email_rejection_reasons["invalid_has_attachment_type"] += 1
                continue
            if eid in seen_eids:
                email_rejection_reasons["duplicate_email_id"] += 1
                continue
            seen_eids.add(eid)
            email_valid_all += 1
            if cat == "hr":
                hr_emails.append(item)

        n_hr = len(hr_emails)
        hr_email_queue["status"] = "Available — Development Dataset Only"
        hr_email_queue["totalHrEmails"] = n_hr

        intent_buckets: dict[str, list[dict[str, Any]]] = defaultdict(list)
        med_leave_total = 0
        med_leave_att = 0
        app_total = 0
        app_att = 0
        offer_total = 0
        offer_high = 0

        for e in hr_emails:
            prio = str(e["priority"]).lower()
            hr_email_queue["priorityBreakdown"][prio] += 1
            dom = str(e["sender_domain"]).lower()
            if dom in INTERNAL_DOMAINS:
                hr_email_queue["senderOriginBreakdown"]["internal"] += 1
            else:
                hr_email_queue["senderOriginBreakdown"]["external"] += 1
            if e["has_attachment"]:
                hr_email_queue["withAttachmentCount"] += 1

            subj = str(e.get("subject") or "").strip()
            norm_subj = re.sub(r"#\d+", "#XXXX", subj)
            intent_buckets[norm_subj].append(e)

            subj_l = subj.lower()
            if "medical leave" in subj_l or "sick leave" in subj_l:
                med_leave_total += 1
                if e["has_attachment"]:
                    med_leave_att += 1
            if "application for" in subj_l:
                app_total += 1
                if e["has_attachment"]:
                    app_att += 1
            if "final offer approval" in subj_l:
                offer_total += 1
                if prio == "high":
                    offer_high += 1

        hr_email_queue["attachmentRatePct"] = round(
            hr_email_queue["withAttachmentCount"] / max(n_hr, 1) * 100, 2
        )
        hr_email_queue["intentMix"] = [
            {
                "normalizedIntent": intent,
                "count": len(grp),
                "sharePct": round(len(grp) / max(n_hr, 1) * 100, 2),
                "highPriorityCount": sum(1 for x in grp if str(x["priority"]).lower() == "high"),
                "attachmentCount": sum(1 for x in grp if x["has_attachment"]),
                "internalCount": sum(1 for x in grp if str(x["sender_domain"]).lower() in INTERNAL_DOMAINS),
            }
            for intent, grp in sorted(intent_buckets.items(), key=lambda kv: (-len(kv[1]), kv[0]))
        ]

        chk1 = hr_email_queue["devSetPolicyChecks"]["hr01MedicalLeaveAttachmentCheck"]
        chk1["matchedMedicalLeaveEmails"] = med_leave_total
        chk1["withAttachmentCount"] = med_leave_att
        chk1["attachmentPresencePct"] = round(med_leave_att / med_leave_total * 100, 1) if med_leave_total > 0 else None

        chk2 = hr_email_queue["devSetPolicyChecks"]["hr02RecruitmentWorkflowSignals"]
        chk2["applicationEmailsDetected"] = app_total
        chk2["applicationEmailsWithAttachment"] = app_att
        chk2["offerApprovalEmailsDetected"] = offer_total
        chk2["offerApprovalHighPriorityCount"] = offer_high

    # ==========================================================================
    # 3. FAIL-CLOSED HR GOVERNANCE DOCS (STATIC PUBLIC SNAPSHOT: L1-L2 ONLY!)
    # ==========================================================================
    kb_zip = find_file(
        input_dir, ["knowledge_docs_T6*.zip"], required=False, deterministic=deterministic
    )
    kb_inspection_status = "kb_unavailable"
    hr_public_l1_l2_docs: list[dict[str, Any]] = []
    kb_excluded_above_ceiling = 0
    kb_unclassified = 0
    kb_non_governance = 0

    if kb_zip:
        input_manifest["knowledgeDocsZip"] = file_manifest_entry(kb_zip, "knowledge_docs_md_v1")
        print(f"[HR Policies] Inspecting {kb_zip.name} (Fail-Closed Static Policy: L1-L2 ONLY)")
        kb_inspection_status = "inspected"
        with zipfile.ZipFile(kb_zip) as z:
            for name in zip_members(z, ".md"):
                txt = z.read(name).decode("utf-8-sig")
                meta, title = parse_frontmatter(txt)
                if meta.get("department_id", "").strip().lower() != "hr":
                    continue
                raw_lvl = meta.get("classification_level", "").strip()
                try:
                    lvl = int(raw_lvl)
                except ValueError:
                    kb_unclassified += 1
                    continue
                if lvl not in (1, 2, 3, 4):
                    kb_unclassified += 1
                    continue
                if lvl > STATIC_PUBLIC_MAX_CLASSIFICATION_LEVEL:
                    # Strictly combined count only (L3+L4) — prevents separate level side-channel
                    kb_excluded_above_ceiling += 1
                    continue
                doc_type = meta.get("document_type", "").strip().lower()
                if doc_type not in ALLOWED_GOVERNANCE_DOC_TYPES:
                    kb_non_governance += 1
                    continue
                hr_public_l1_l2_docs.append(
                    {
                        "fileName": Path(name).name,
                        "title": title,
                        "classificationLevel": lvl,
                        "documentType": doc_type,
                        "effectiveDate": meta.get("effective_date", ""),
                    }
                )
        hr_public_l1_l2_docs.sort(key=lambda x: x["fileName"])

    kb_inspected_flag = kb_inspection_status == "inspected"
    inspected_l1_l2_names = {d["fileName"] for d in hr_public_l1_l2_docs}
    policy_coverage_obj = build_dynamic_policy_coverage(
        kb_inspected=kb_inspected_flag,
        public_l1_l2_docs=hr_public_l1_l2_docs,
        total_cvs=total_cvs,
        hr_email_queue=hr_email_queue,
    )

    # ---- Assemble Final Snapshot ----
    complete_rubric_pct = round(complete_rubric_count / total_cvs * 100, 2)
    company_complete_pct = round(company_complete_count / total_cvs * 100, 2)
    weighted_readiness_mean = round(statistics.mean(weighted_readiness_scores), 2)

    top_skills_before = [
        {"skill": s, "cvCount": c, "cvSharePct": round(c / total_cvs * 100, 2)}
        for s, c in sorted(dedup_before_repair_counter.items(), key=lambda kv: (-kv[1], kv[0]))[:20]
    ]
    top_skills_after = [
        {"skill": s, "cvCount": c, "cvSharePct": round(c / total_cvs * 100, 2)}
        for s, c in sorted(dedup_after_repair_counter.items(), key=lambda kv: (-kv[1], kv[0]))[:20]
    ]
    top_skill_entry = top_skills_after[0] if top_skills_after else {"skill": None, "cvCount": 0, "cvSharePct": 0.0}

    repaired_patterns_list = [
        {
            "originalFragmentCount": len(orig_seq),
            "originalSequence": list(orig_seq),
            "repairedToken": joined_tok,
            "occurrences": cnt,
        }
        for (orig_seq, joined_tok), cnt in sorted(repaired_pattern_counts.items(), key=lambda kv: (-kv[1], kv[0][1]))
    ]

    cube_rows = [
        {
            "layoutFamily": fam,
            "cohortOrigin": cohort,
            "isCompleteRubric": is_comp,
            "skillCountBucket": sk_b,
            "cvCount": cnt,
        }
        for (fam, cohort, is_comp, sk_b), cnt in sorted(cube_counter.items())
    ]

    snapshot: dict[str, Any] = {
        "schemaVersion": "1.1.2",
        "department": "hr",
        "generatedAt": (
            "1970-01-01T00:00:00+00:00" if deterministic else datetime.now(timezone.utc).isoformat()
        ),
        "buildMetadata": {
            "deterministicMode": deterministic,
            "staticPublicAssetClassificationCeiling": STATIC_PUBLIC_MAX_CLASSIFICATION_LEVEL,
            "piiGuardStatus": "passed_allowlist_and_heuristic_checks",
            "piiGuardScopeAndLimitations": (
                "Outputs are restricted to allowlisted aggregate/categorical fields (excluding name, email, "
                "phone, linkedin, file_name, summaries, and descriptions) and screened post-serialization "
                "with heuristic regexes (email, +-prefixed international phone, LinkedIn URL, CV PDF filename). "
                "This reduces leakage risk but is NOT an absolute mathematical proof against unexpected PII "
                "embedded inside categorical labels."
            ),
            "datasetSeparationRule": (
                "Resume Ground Truth Corpus (CV parsing reference) and HR Email Dev Queue "
                "are strictly separated; neither represents a live HRIS or ATS system."
            ),
            "inputManifest": input_manifest,
            "detectedInputFormats": {
                "resumeGroundTruth": gt_detected_fmt,
                "devEmails": email_detected_fmt,
            },
            "timestampsAvailableInPhase1": False,
            "hrisOrAtsLiveDataAvailableInPhase1": False,
        },
        "dataQuality": {
            "resumeCorpus": {
                "rawItemsRead": len(raw_gt_items),
                "validDeduplicatedCvs": total_cvs,
                "rejectedItems": sum(cv_rejection_reasons.values()),
                "rejectionReasons": dict(sorted(cv_rejection_reasons.items())),
                "nonDictExperienceEntriesExcluded": non_dict_exp_entries,
                "nonDictEducationEntriesExcluded": non_dict_edu_entries,
                "exactFileDuplicatesExcluded": cv_exact_dups_excluded,
                "conflictingFileDuplicateGroups": cv_conflict_groups,
                "conflictingFileDuplicateRowsExcluded": cv_conflict_rows_excluded,
                "identityCollisionsAggregateOnly": {
                    "duplicateNameExtraRows": sum(v - 1 for v in name_counter.values() if v > 1),
                    "duplicateNonEmptyEmailExtraRows": sum(v - 1 for v in email_counter.values() if v > 1),
                    "duplicateNonEmptyPhoneExtraRows": sum(v - 1 for v in phone_counter.values() if v > 1),
                    "emptyContactFields": dict(sorted(empty_contact_counts.items())),
                },
                "skillNormalizationAudit": {
                    "rawSkillTotalOccurrences": raw_skill_total_occurrences,
                    "distinctRawSkillStrings": len(raw_skill_counter),
                    "distinctCleanedSkillStrings": len(dedup_after_repair_counter),
                    "cvsWithWithinCvDuplicateSkills": cvs_with_within_cv_dup_skills,
                    "withinCvDuplicatedSkills": dict(sorted(within_cv_dup_skill_names.items())),
                    "cvsWithBrokenParenthesisTokens": cvs_with_broken_parens,
                    "repairedParenthesisPatterns": repaired_patterns_list,
                    "unrepairedUnbalancedTokenCount": sum(unrepaired_token_counts.values()),
                    "unrepairedUnbalancedTokens": dict(sorted(unrepaired_token_counts.items())),
                },
            },
            "hrEmailDevQueue": {
                "rawItemsRead": email_raw_read,
                "validAllDeptRecords": email_valid_all,
                "hrRecordsAccepted": hr_email_queue["totalHrEmails"],
                "rejectedItems": sum(email_rejection_reasons.values()),
                "rejectionReasons": dict(sorted(email_rejection_reasons.items())),
            },
            "knowledgeBase": {
                "kbInspectionStatus": kb_inspection_status,
                "staticPublicClassificationCeiling": STATIC_PUBLIC_MAX_CLASSIFICATION_LEVEL,
                "includedL1ToL2HrGovernanceDocs": len(hr_public_l1_l2_docs),
                "excludedAboveCeilingPolicyCount": kb_excluded_above_ceiling,
                "unclassifiedOrInvalidPolicyCount": kb_unclassified,
                "nonGovernanceDocTypeExcludedCount": kb_non_governance,
            },
        },
        "overview": {
            "totalResumeGroundTruthCvs": total_cvs,
            "layoutFamilyCount": len(layout_families_list),
            "completeRubricRecordsCount": complete_rubric_count,
            "completeRubricRecordsPct": complete_rubric_pct,
            "weightedFieldReadinessPct": weighted_readiness_mean,
            "companyCompletenessCount": company_complete_count,
            "companyCompletenessPct": company_complete_pct,
            "topCleanedDeduplicatedSkill": top_skill_entry,
            "hrEmailDevQueueCount": hr_email_queue["totalHrEmails"],
            "hrEmailHighPriorityCount": hr_email_queue["priorityBreakdown"]["high"],
            "hrEmailAttachmentRatePct": hr_email_queue["attachmentRatePct"],
            "piiGuardStatus": "passed_allowlist_and_heuristic_checks",
        },
        "resumeCorpus": {
            "isLiveEmployeeOrAtsData": False,
            "layoutFamilies": layout_families_list,
            "cohortAttribution": [
                {
                    "cohortOrigin": c_name,
                    "cvCount": cohort_counts[c_name],
                    "sharePct": round(cohort_counts[c_name] / total_cvs * 100, 2),
                    "locationAvailableCount": cohort_loc_available[c_name],
                    "locationMissingCount": cohort_loc_missing[c_name],
                }
                for c_name in sorted(cohort_counts.keys(), key=lambda k: (-cohort_counts[k], k))
            ],
            "syntheticVsRealGap": {
                "syntheticCvCount": synth_cnt,
                "syntheticSharePct": round(synth_cnt / total_cvs * 100, 2),
                "syntheticCompleteRubricPct": round(synth_complete / max(synth_cnt, 1) * 100, 2),
                "syntheticWeightedReadinessPct": round(statistics.mean(synth_weighted), 2) if synth_weighted else None,
                "realKaggleCvCount": real_cnt,
                "realKaggleSharePct": round(real_cnt / total_cvs * 100, 2),
                "realKaggleCompleteRubricPct": round(real_complete / max(real_cnt, 1) * 100, 2) if real_cnt else None,
                "realKaggleWeightedReadinessPct": round(statistics.mean(real_weighted), 2) if real_weighted else None,
            },
            "rubricReadinessHr02": {
                "policyReference": "hr_02_recruitment_onboarding.md" if "hr_02_recruitment_onboarding.md" in inspected_l1_l2_names else "Unavailable — Policy Not Inspected in L1-L2 KB",
                "weights": {
                    "coreSkillsPct": 40,
                    "relevantExperiencePct": 30,
                    "projectImpactDescriptionsPct": 20,
                    "educationAndCertificationsPct": 10,
                },
                "completeRubricRecords": {
                    "count": complete_rubric_count,
                    "pct": complete_rubric_pct,
                    "definition": (
                        "CVs with non-empty skills, all experience durations AND all experience companies, "
                        "at least one non-whitespace experience description, all education institutions, and certifications."
                    ),
                    "incompleteByLayoutFamily": dict(sorted(rubric_incomplete_by_family.items())),
                },
                "weightedFieldReadiness": {
                    "meanPct": weighted_readiness_mean,
                    "definition": (
                        "Weighted average applying hr_02 (40/30/20/10) weights to field-presence completeness. "
                        "Experience readiness is weighted using duration completeness (aligning with years-of-experience "
                        "requirements); company completeness is tracked separately and remains a mandatory requirement "
                        "for Complete Rubric Records."
                    ),
                },
                "companyCompleteness": {
                    "count": company_complete_count,
                    "pct": company_complete_pct,
                    "definition": "CVs where every experience entry contains a non-empty company name (tracked independently and required for Complete Rubric Records).",
                    "incompleteByLayoutFamily": dict(sorted(company_incomplete_by_family.items())),
                },
                "fieldPresenceCounts": dict(sorted(rubric_field_presence.items())),
                "note": "Measures field presence readiness only; NOT candidate-to-JD match scores.",
            },
            "skillsAnalytics": {
                "pipelineStages": [
                    "1. Raw skill extraction",
                    "2. Conservative balanced-parenthesis repair",
                    "3. Within-CV deduplication -> COUNT(DISTINCT cv)",
                ],
                "compoundTokenNote": (
                    "Balanced parenthetical skill groups rejoined in Stage 2 (e.g., 'Python (Pandas, NumPy, Matplotlib, Seaborn, Plotly)') "
                    "are counted as atomic compound tokens without speculative splitting; this changes standalone counts for inner tokens like NumPy/Matplotlib."
                ),
                "top20AfterParenRepairAndDedup": top_skills_after,
                "top20BeforeParenRepairDedupOnly": top_skills_before,
                "top20SkillCoOccurrences": [
                    {"skillA": a, "skillB": b, "coOccurrenceCvCount": cnt, "sharePct": round(cnt / total_cvs * 100, 2)}
                    for (a, b), cnt in sorted(pair_counter.items(), key=lambda kv: (-kv[1], kv[0][0], kv[0][1]))[:20]
                ],
            },
            "experienceStructureByCohort": experience_structure_list,
            "educationAndCertifications": {
                "top15Degrees": [
                    {"degree": d, "count": c}
                    for d, c in sorted(degree_counter.items(), key=lambda kv: (-kv[1], kv[0]))[:15]
                ],
                "top15Institutions": [
                    {"institution": inst, "count": c}
                    for inst, c in sorted(institution_counter.items(), key=lambda kv: (-kv[1], kv[0]))[:15]
                ],
                "top15NormalizedCertifications": [
                    {"certification": cert, "count": c}
                    for cert, c in sorted(cert_counter.items(), key=lambda kv: (-kv[1], kv[0]))[:15]
                ],
            },
            "templateDiversityAudit": template_audit_list,
        },
        "hrEmailDevQueue": hr_email_queue,
        "governanceAndPolicyCoverage": {
            "kbInspectionStatus": kb_inspection_status,
            "staticPublicClassificationCeiling": STATIC_PUBLIC_MAX_CLASSIFICATION_LEVEL,
            "publicHrPoliciesL1ToL2": hr_public_l1_l2_docs,
            "excludedAboveCeilingPolicyCount": kb_excluded_above_ceiling,
            "unclassifiedOrInvalidPolicyCount": kb_unclassified,
            "nonGovernanceDocTypeExcludedCount": kb_non_governance,
            "policyToDataCoverageMatrix": policy_coverage_obj,
            "classificationSecurityNote": (
                "Fail-Closed static snapshot policy: only L1-L2 HR governance docs are exported in public/data JSON. "
                "L3 and L4 policies (including filenames, titles, and metadata) are strictly withheld; "
                "serving L3+ metadata requires a server-side RBAC-protected backend endpoint."
            ),
        },
        "cube": cube_rows,
        "insightCatalog": build_insight_catalog(kb_inspected=kb_inspected_flag, inspected_l1_l2_filenames=inspected_l1_l2_names),
    }

    serialized = json.dumps(snapshot, ensure_ascii=False, separators=(",", ":"))
    run_heuristic_pii_guard(serialized)

    output_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = output_path.with_suffix(output_path.suffix + ".tmp")
    tmp_path.write_text(serialized, encoding="utf-8")
    os.replace(tmp_path, output_path)
    size_kb = output_path.stat().st_size / 1024

    print(f"\nSUCCESS -> {output_path} ({size_kb:.1f} KB) [PII Guard: passed_allowlist_and_heuristic_checks]")
    print(f"  Resume Corpus: {total_cvs:,} CVs across {len(layout_families_list)} layout families")
    print(f"  HR-02 Rubric: Complete={complete_rubric_count:,}/{total_cvs:,} ({complete_rubric_pct}%) | Weighted={weighted_readiness_mean}% | CompanyComplete={company_complete_count:,}/{total_cvs:,} ({company_complete_pct}%)")
    print(f"  Skills Pipeline: within-CV dups={cvs_with_within_cv_dup_skills} CVs | broken-paren={cvs_with_broken_parens} CVs | unrepaired={sum(unrepaired_token_counts.values())} | Top={top_skill_entry['skill']} ({top_skill_entry['cvCount']})")
    print(f"  HR Email Dev Queue: {hr_email_queue['totalHrEmails']} emails | High={hr_email_queue['priorityBreakdown']['high']} | Att={hr_email_queue['attachmentRatePct']}%")
    print(f"  Governance (Fail-Closed L1-L2): status={kb_inspection_status} | L1-L2={len(hr_public_l1_l2_docs)} | ExcludedAboveCeiling={kb_excluded_above_ceiling}")
    return snapshot


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Build standalone Agentica HR Analytics JSON snapshot (Section 03, v1.1.2)."
    )
    parser.add_argument(
        "--input",
        type=Path,
        default=Path.home() / "Downloads",
        help="Folder containing Phase 1 HR datasets (default: user Downloads).",
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=Path(__file__).resolve().parents[1]
        / "public"
        / "data"
        / "hr-analytics.json",
        help="Destination JSON path (default: frontend/public/data/hr-analytics.json).",
    )
    parser.add_argument(
        "--deterministic",
        action="store_true",
        help="Use fixed generatedAt and alphabetical file selection for byte-identical builds.",
    )
    args = parser.parse_args()
    build_hr_snapshot(args.input, args.output, deterministic=args.deterministic)


if __name__ == "__main__":
    main()
