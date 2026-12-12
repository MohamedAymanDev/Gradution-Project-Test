"""SQLite storage. Small on purpose: Phase 1 runs on one machine."""

from __future__ import annotations

import json
import sqlite3
import uuid
from datetime import datetime, timezone
from typing import Any

from backend.app.config import settings
from backend.app.security import hash_password

SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    full_name TEXT NOT NULL,
    role TEXT NOT NULL,
    department TEXT NOT NULL,
    clearance_level INTEGER NOT NULL,
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS documents (
    id TEXT PRIMARY KEY,
    filename TEXT NOT NULL,
    doc_type TEXT NOT NULL,
    department TEXT NOT NULL,
    classification_level INTEGER NOT NULL,
    confidence_score REAL NOT NULL DEFAULT 0,
    structured_data TEXT NOT NULL DEFAULT '{}',
    extracted_text TEXT NOT NULL DEFAULT '',
    uploaded_by TEXT NOT NULL,
    created_at TEXT NOT NULL,
    domain TEXT NOT NULL DEFAULT '',
    chunk_count INTEGER NOT NULL DEFAULT 0,
    indexed INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS events (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    department TEXT NOT NULL,
    subject TEXT NOT NULL DEFAULT '',
    amount REAL,
    status TEXT NOT NULL,
    payload TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    sender TEXT NOT NULL DEFAULT '',
    summary TEXT NOT NULL DEFAULT '',
    routed_to TEXT NOT NULL DEFAULT '',
    confidence REAL NOT NULL DEFAULT 0,
    classification_level INTEGER NOT NULL DEFAULT 1,
    contract_id TEXT,
    candidate_id TEXT
);
CREATE TABLE IF NOT EXISTS contracts (
    id TEXT PRIMARY KEY,
    reference TEXT UNIQUE NOT NULL,
    client TEXT NOT NULL,
    department TEXT NOT NULL,
    owner_name TEXT NOT NULL,
    owner_email TEXT NOT NULL,
    value REAL,
    currency TEXT NOT NULL DEFAULT 'USD',
    starts_on TEXT,
    ends_on TEXT,
    status TEXT NOT NULL DEFAULT 'active',
    summary TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS requisitions (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    department TEXT NOT NULL,
    required_skills TEXT NOT NULL DEFAULT '[]',
    min_years REAL NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'open',
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS candidates (
    id TEXT PRIMARY KEY,
    name TEXT,
    email TEXT,
    phone TEXT,
    skills TEXT NOT NULL DEFAULT '[]',
    requisition_id TEXT,
    match_score REAL NOT NULL DEFAULT 0,
    qualified INTEGER NOT NULL DEFAULT 0,
    missing_skills TEXT NOT NULL DEFAULT '[]',
    source_file TEXT NOT NULL DEFAULT '',
    email_event_id TEXT,
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS query_log (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    question TEXT NOT NULL,
    status TEXT NOT NULL,
    confidence REAL NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);
"""

SEED_USERS = [
    # email, password, name, role, department, clearance
    # Week 1: internal users only. The visitor role is phase 2 (external visitors).
    ("admin@agentica.com", "Admin123!", "Mohamed Sobhy", "admin", "executive", 4),
    ("finance@agentica.com", "Finance123!", "Finance Employee", "employee", "finance", 2),
    ("hr@agentica.com", "Hr12345!", "HR Employee", "employee", "hr", 2),
]


# Master data the email flows route against. Real Phase-1 deployments fill these
# from the company's own systems; the seed exists so the flows can be shown and
# tested end to end.
SEED_CONTRACTS = [
    # reference, client, department, owner_name, owner_email, value, currency,
    # starts_on, ends_on, summary
    ("CT-2026-114", "Nile Logistics LLC", "finance", "Hala Mansour",
     "hala.mansour@agentica.com", 240000.0, "USD", "2026-01-15", "2027-01-14",
     "Freight and last-mile delivery for the Cairo and Alexandria warehouses. "
     "Deliveries within four business days; late penalty two percent per day, "
     "capped at fifteen percent."),
    ("CT-2026-089", "Delta Office Supplies", "company", "Omar Fathy",
     "omar.fathy@agentica.com", 48000.0, "USD", "2026-02-01", "2027-01-31",
     "Office supplies and consumables, monthly invoicing, net 30 payment terms."),
    ("CT-2026-203", "Cairo Cloud Services", "company", "Sara Adel",
     "sara.adel@agentica.com", 96000.0, "USD", "2026-03-01", "2027-02-28",
     "Managed cloud hosting, 99.9 percent uptime, monthly reporting."),
]

SEED_REQUISITIONS = [
    # title, department, required skills, min years
    ("Junior Backend Engineer", "hr", ["Python", "FastAPI", "SQL", "Docker", "REST"], 1.0),
    ("Data Analyst", "hr", ["SQL", "Pandas", "Excel", "Power BI", "Statistics"], 0.0),
]


def now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def connect() -> sqlite3.Connection:
    settings.ensure_dirs()
    conn = sqlite3.connect(settings.db_path, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


# Columns added after the first release. CREATE TABLE IF NOT EXISTS leaves an
# existing database untouched, so a database created before the ingestion
# pipeline existed would miss them and every upload would fail.
DOCUMENT_COLUMNS = (
    ("domain", "TEXT NOT NULL DEFAULT ''"),
    ("chunk_count", "INTEGER NOT NULL DEFAULT 0"),
    ("indexed", "INTEGER NOT NULL DEFAULT 0"),
)

# Columns the email flows added to the event timeline (his plan calls it
# "email as an event source": one row per email, with what it was, who owns it
# and what the system did with it).
EVENT_COLUMNS = (
    ("sender", "TEXT NOT NULL DEFAULT ''"),
    ("summary", "TEXT NOT NULL DEFAULT ''"),
    ("routed_to", "TEXT NOT NULL DEFAULT ''"),
    ("confidence", "REAL NOT NULL DEFAULT 0"),
    ("classification_level", "INTEGER NOT NULL DEFAULT 1"),
    ("contract_id", "TEXT"),
    ("candidate_id", "TEXT"),
)


def _migrate(conn: sqlite3.Connection) -> None:
    for table, columns in (("documents", DOCUMENT_COLUMNS), ("events", EVENT_COLUMNS)):
        existing = {row[1] for row in conn.execute(f"PRAGMA table_info({table})")}
        for name, definition in columns:
            if name not in existing:
                conn.execute(f"ALTER TABLE {table} ADD COLUMN {name} {definition}")


def init_db(seed: bool = True) -> None:
    with connect() as conn:
        conn.executescript(SCHEMA)
        _migrate(conn)
        if seed:
            for reference, client, department, owner_name, owner_email, value, currency, \
                    starts_on, ends_on, summary in SEED_CONTRACTS:
                conn.execute(
                    "INSERT OR IGNORE INTO contracts (id, reference, client, department, "
                    " owner_name, owner_email, value, currency, starts_on, ends_on, status, "
                    " summary, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
                    (str(uuid.uuid4()), reference, client, department, owner_name, owner_email,
                     value, currency, starts_on, ends_on, "active", summary, now()),
                )
            for title, department, skills, min_years in SEED_REQUISITIONS:
                conn.execute(
                    "INSERT OR IGNORE INTO requisitions (id, title, department, required_skills, "
                    " min_years, status, created_at) VALUES (?,?,?,?,?,?,?)",
                    (str(uuid.uuid4()), title, department, json.dumps(skills), min_years,
                     "open", now()),
                )
            for email, password, name, role, department, clearance in SEED_USERS:
                conn.execute(
                    "INSERT OR IGNORE INTO users "
                    "(id, email, password_hash, full_name, role, department, "
                    " clearance_level, created_at) VALUES (?,?,?,?,?,?,?,?)",
                    (str(uuid.uuid4()), email, hash_password(password), name, role,
                     department, clearance, now()),
                )


def get_user_by_email(email: str) -> dict[str, Any] | None:
    with connect() as conn:
        row = conn.execute("SELECT * FROM users WHERE email = ?", (email.lower(),)).fetchone()
    return dict(row) if row else None


def get_user(user_id: str) -> dict[str, Any] | None:
    with connect() as conn:
        row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
    return dict(row) if row else None
