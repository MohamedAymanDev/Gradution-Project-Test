import pytest

FINANCE = """---
tag: fixture
department_id: finance
classification_level: 1
document_type: policy
effective_date: 2026-01-15
---

# Travel Expenses

Travel expense reimbursement is capped at USD 500 per domestic trip.
"""

HR_L1 = """---
tag: fixture
department_id: hr
classification_level: 1
document_type: policy
---

# Leave

Full-time employees accrue 21 working days of paid annual leave per year.
"""

HR_L4 = """---
tag: fixture
department_id: hr
classification_level: 4
document_type: policy
---

# Executive Compensation

Executive compensation and bonus pools are confidential.
"""


@pytest.fixture
def kb_dir(tmp_path, monkeypatch):
    """A tiny knowledge base with a level-4 document for the access tests."""
    root = tmp_path / "knowledge_bases"
    (root / "finance").mkdir(parents=True)
    (root / "hr").mkdir(parents=True)
    (root / "finance" / "finance_02_travel_expenses.txt").write_text(FINANCE, encoding="utf-8")
    (root / "hr" / "hr_01_leave_attendance.txt").write_text(HR_L1, encoding="utf-8")
    (root / "hr" / "hr_04_executive_compensation.txt").write_text(HR_L4, encoding="utf-8")
    monkeypatch.setenv("AGENTICA_KB_DIR", str(root))
    return root
