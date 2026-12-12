"""The invoice total must be the total, not a number near the word "total".

Regression test for a wrong amount that shipped with the week-1 DocAI module: on a
plain-text invoice the extractor returned 1.9 for a 15,960.00 total (and 30.0 once
the separator handling was fixed), because it searched a fixed window after the
first match of "total" - which also matches inside "Subtotal" - and took the last
number it saw, sometimes from the payment-terms line. The document's own
confidence stayed at 1.00, which is the dangerous part: a wrong amount that looks
certain.
"""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from docai.classifier import _parse_amount, extract_structured_data  # noqa: E402

INVOICE = """NILE OFFICE SUPPLIES CO.
12 El Tahrir Street, Dokki, Giza, Egypt
VAT No: 402-118-773

INVOICE

Invoice No: INV-2026-0142
Invoice Date: 14/11/2026
Vendor: Nile Office Supplies Co.

Description                      Qty    Unit Price      Amount
A4 paper box                      20        250.00     5,000.00
Toner cartridge HP 26A            10        780.00     7,800.00
Whiteboard marker pack            15         80.00     1,200.00

Subtotal                                                 14,000.00
VAT 14%                                                   1,960.00
Total Due                                                15,960.00 EGP

Payment terms: 30 days from invoice date.
"""


def test_total_is_read_from_the_total_line() -> None:
    fields = extract_structured_data(INVOICE, doc_type="invoice", filename="invoice.txt")
    assert fields["amount"] == 15960.0
    assert fields["total_amount"] == 15960.0
    assert fields["currency"] == "EGP"
    assert fields["invoice_number"] == "INV-2026-0142"


def test_total_on_the_following_line_still_works() -> None:
    text = "INVOICE\nInvoice No: INV-1\nTotal\n2,450.50 USD\nThank you"
    fields = extract_structured_data(text, doc_type="invoice", filename="invoice.txt")
    assert fields["amount"] == 2450.5


def test_separator_conventions() -> None:
    assert _parse_amount("15,960.00") == 15960.0
    assert _parse_amount("15.960,00") == 15960.0
    assert _parse_amount("1,960") == 1960.0
    assert _parse_amount("1,9") == 1.9
    assert _parse_amount("254.86") == 254.86
    assert _parse_amount("not a number") is None
