from __future__ import annotations

import argparse
import json
import re
import sys
import zipfile
from pathlib import Path
from typing import Any

# ==============================================================================
# Agentica Cross-Module Phase 1 Governance & Publication Ceiling Verifier v1.1.0
# Enforces unified staticPublicAssetClassificationCeiling = 2 (L1-L2 ONLY) across:
#   - finance-analytics.json
#   - email-analytics.json
#   - hr-analytics.json
# Checks:
#   1. buildMetadata.inputManifest present (SHA-256 provenance)
#   2. buildMetadata.staticPublicAssetClassificationCeiling == 2
#   3. Zero objects with classificationLevel > 2
#   4. Zero restricted (L3/L4/unclassified) filenames, stems, or titles anywhere
#   5. Zero stale "L1-L3" governance scope strings anywhere
#   6. Side-channel check: FORBID separate excludedLevel3PolicyCount /
#      excludedLevel4PolicyCount keys; REQUIRE unified excludedAboveCeilingPolicyCount
#   7. Post-serialization heuristic PII Guard on hr-analytics.json
# ==============================================================================

PUBLICATION_CEILING = 2
EXPECTED_SNAPSHOTS = {
    "finance": "finance-analytics.json",
    "email": "email-analytics.json",
    "hr": "hr-analytics.json",
}
FORBIDDEN_SIDE_CHANNEL_KEYS = {
    "excludedLevel3PolicyCount",
    "excludedLevel4PolicyCount",
    "excludedPoliciesLog",
}

PII_PATTERNS = {
    "email": re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b"),
    "intl_phone": re.compile(r"\+\d{1,3}[\s.-]?\(?\d{2,4}\)?[\s.-]?\d{3,4}[\s.-]?\d{3,4}\b"),
    "linkedin": re.compile(r"linkedin\.com/in/", re.I),
    "cv_pdf": re.compile(
        r"\b(?:dense_|undergrad_|enhancv_|cv_)\d+[^\s\x22\x27]*\.pdf\b|\b\d{6,}\.pdf\b",
        re.I,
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
        s = line.strip()
        if s.startswith("# "):
            title = s[2:].strip()
            break
    return meta, title


def load_restricted_kb_docs(kb_zip: Path) -> list[dict[str, Any]]:
    """Dynamically extract every KB doc above PUBLICATION_CEILING or with missing/invalid classification."""
    restricted: list[dict[str, Any]] = []
    with zipfile.ZipFile(kb_zip) as z:
        members = sorted(
            n for n in z.namelist()
            if n.lower().endswith(".md")
            and not n.startswith("__MACOSX")
            and not Path(n).name.startswith("._")
        )
        for name in members:
            txt = z.read(name).decode("utf-8-sig")
            meta, title = parse_frontmatter(txt)
            fname = Path(name).name
            stem = Path(name).stem
            raw_lvl = meta.get("classification_level", "").strip()
            try:
                lvl = int(raw_lvl)
            except ValueError:
                lvl = None
            if lvl is None or lvl not in (1, 2, 3, 4) or lvl > PUBLICATION_CEILING:
                restricted.append(
                    {
                        "fileName": fname,
                        "stem": stem,
                        "title": title,
                        "classificationLevel": lvl,
                        "departmentId": meta.get("department_id", ""),
                    }
                )
    return restricted


def walk_keys_and_levels(obj: Any, path: str = "$") -> tuple[list[tuple[str, Any]], list[tuple[str, str]], list[str]]:
    """Returns (level_violations, forbidden_key_hits, unified_counter_paths)."""
    lvl_violations: list[tuple[str, Any]] = []
    forbidden_hits: list[tuple[str, str]] = []
    unified_paths: list[str] = []

    if isinstance(obj, dict):
        for k, v in obj.items():
            cur = f"{path}.{k}"
            if k == "classificationLevel" and isinstance(v, (int, float)) and not isinstance(v, bool):
                if v > PUBLICATION_CEILING:
                    lvl_violations.append((cur, v))
            if k in FORBIDDEN_SIDE_CHANNEL_KEYS:
                forbidden_hits.append((cur, k))
            if k == "excludedAboveCeilingPolicyCount" and isinstance(v, int) and not isinstance(v, bool):
                unified_paths.append(cur)
            sub_l, sub_f, sub_u = walk_keys_and_levels(v, cur)
            lvl_violations.extend(sub_l)
            forbidden_hits.extend(sub_f)
            unified_paths.extend(sub_u)
    elif isinstance(obj, list):
        for idx, item in enumerate(obj):
            sub_l, sub_f, sub_u = walk_keys_and_levels(item, f"{path}[{idx}]")
            lvl_violations.extend(sub_l)
            forbidden_hits.extend(sub_f)
            unified_paths.extend(sub_u)

    return lvl_violations, forbidden_hits, unified_paths


def find_string_occurrences(obj: Any, needle: str, path: str = "$") -> list[str]:
    hits: list[str] = []
    if not needle:
        return hits
    nl = needle.lower()
    if isinstance(obj, dict):
        for k, v in obj.items():
            hits.extend(find_string_occurrences(v, needle, f"{path}.{k}"))
    elif isinstance(obj, list):
        for idx, item in enumerate(obj):
            hits.extend(find_string_occurrences(item, needle, f"{path}[{idx}]"))
    elif isinstance(obj, str):
        if nl in obj.lower():
            hits.append(path)
    return hits


def verify_all(data_dir: Path, kb_zip: Path | None) -> int:
    failures: list[str] = []
    restricted_docs: list[dict[str, Any]] = []

    if kb_zip and kb_zip.exists():
        restricted_docs = load_restricted_kb_docs(kb_zip)
        print(f"[KB Audit] Loaded {len(restricted_docs)} restricted/above-ceiling docs from {kb_zip.name} (ceiling=L{PUBLICATION_CEILING})")
    else:
        print("[KB Audit] WARNING: knowledge_docs_T6 zip not provided; running structural & known-pattern checks only.")
        restricted_docs = [
            {"fileName": "finance_03_procurement_vendors.md", "stem": "finance_03_procurement_vendors", "title": "Vendor Onboarding & Procurement Controls", "classificationLevel": 3},
            {"fileName": "finance_04", "stem": "finance_04", "title": "", "classificationLevel": 4},
            {"fileName": "hr_03_performance_promotion.md", "stem": "hr_03_performance_promotion", "title": "Performance Appraisal & Promotion Guidelines", "classificationLevel": 3},
            {"fileName": "hr_04", "stem": "hr_04", "title": "", "classificationLevel": 4},
        ]

    for dept, fname in EXPECTED_SNAPSHOTS.items():
        path = data_dir / fname
        print(f"\n=== Auditing {dept.upper()} ({fname}) ===")
        if not path.exists():
            failures.append(f"[{dept}] Missing snapshot file: {path}")
            print(f"  [FAIL] File not found: {path}")
            continue

        raw_text = path.read_text(encoding="utf-8")
        data = json.loads(raw_text)

        # 1. Check buildMetadata.inputManifest SHA-256 presence
        bm = data.get("buildMetadata") or {}
        if not isinstance(bm.get("inputManifest"), dict) or not bm["inputManifest"]:
            failures.append(f"[{dept}] Missing buildMetadata.inputManifest")
            print("  [FAIL] Missing buildMetadata.inputManifest")

        # 2. Check explicit publication ceiling declaration
        ceiling = bm.get("staticPublicAssetClassificationCeiling")
        if ceiling != PUBLICATION_CEILING:
            failures.append(f"[{dept}] buildMetadata.staticPublicAssetClassificationCeiling={ceiling!r} (expected {PUBLICATION_CEILING})")
            print(f"  [FAIL] staticPublicAssetClassificationCeiling={ceiling!r} (expected {PUBLICATION_CEILING})")

        # 3 & 6. Walk classification levels, forbidden side-channel keys, and unified counter
        lvl_violations, forbidden_hits, unified_paths = walk_keys_and_levels(data)
        for p, v in lvl_violations:
            failures.append(f"[{dept}] classificationLevel={v} > {PUBLICATION_CEILING} at {p}")
            print(f"  [FAIL] Exposed L{v} object at {p}")
        for p, k in forbidden_hits:
            failures.append(f"[{dept}] Forbidden side-channel key '{k}' found at {p}")
            print(f"  [FAIL] Forbidden side-channel key '{k}' found at {p}")
        if not unified_paths:
            failures.append(f"[{dept}] Missing unified integer counter 'excludedAboveCeilingPolicyCount'")
            print("  [FAIL] Missing unified integer counter 'excludedAboveCeilingPolicyCount'")

        # 4. Check NO restricted filenames, stems, or titles appear ANYWHERE in JSON
        for doc in restricted_docs:
            for field_name in ("fileName", "stem", "title"):
                needle = doc.get(field_name) or ""
                if len(needle) < 6:
                    continue
                hits = find_string_occurrences(data, needle)
                for h in hits:
                    failures.append(f"[{dept}] Restricted L{doc['classificationLevel']} {field_name} leaked at {h}")
                    print(f"  [FAIL] Restricted L{doc['classificationLevel']} {field_name} leaked at {h}")

        # 5. Check NO stale 'L1-L3' publication scope strings remain in static public snapshots
        l1l3_hits = find_string_occurrences(data, "L1-L3")
        for h in l1l3_hits:
            failures.append(f"[{dept}] Stale 'L1-L3' governance scope reference at {h}")
            print(f"  [FAIL] Stale 'L1-L3' governance scope reference at {h}")

        # 7. Check PII Guard on HR snapshot
        if dept == "hr":
            for pname, preg in PII_PATTERNS.items():
                if preg.search(raw_text):
                    failures.append(f"[hr] PII Guard pattern '{pname}' matched in snapshot")
                    print(f"  [FAIL] PII Guard pattern '{pname}' matched")

        dept_fail_cnt = sum(1 for f in failures if f.startswith(f"[{dept}]"))
        if dept_fail_cnt == 0:
            print(
                f"  [PASS] {fname} complies with unified L1-L{PUBLICATION_CEILING} static governance policy "
                f"(unified counter paths: {len(unified_paths)})."
            )

    print("\n" + "=" * 68)
    if failures:
        print(f"CROSS-MODULE GOVERNANCE AUDIT: FAILED ({len(failures)} violation(s))")
        return 1
    print("CROSS-MODULE GOVERNANCE AUDIT: ALL 3 MODULES PASSED")
    return 0


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Cross-module governance and publication-ceiling audit for Agentica Phase 1 snapshots (v1.1.0)."
    )
    parser.add_argument(
        "--data-dir",
        type=Path,
        default=Path(__file__).resolve().parents[1] / "public" / "data",
        help="Directory containing finance-analytics.json, email-analytics.json, hr-analytics.json.",
    )
    parser.add_argument(
        "--kb-zip",
        type=Path,
        default=None,
        help="Path to knowledge_docs_T6 zip for dynamic restricted-doc extraction.",
    )
    args = parser.parse_args()
    sys.exit(verify_all(args.data_dir, args.kb_zip))


if __name__ == "__main__":
    main()
