"""A term typed as "1. ..." must not print as "1. 1. ..." on the bill (#1320)."""
import pytest

from src.services.pdf_templates.builders import terms_lines
from tests.services.test_pdf_paper import invoice_html


@pytest.mark.parametrize(
    "saved, shown",
    [
        ("1. 1. Goods once sold", "1. Goods once sold"),
        ("3. 10. Disputes subject to Pune jurisdiction.", "3. Disputes subject to Pune jurisdiction."),
        ("2. (1) Pay in 7 days", "2. Pay in 7 days"),
        ("2. 1) Pay in 7 days", "2. Pay in 7 days"),
        ("2. iv) Pay in 7 days", "2. Pay in 7 days"),
        ("2. (i) Pay in 7 days", "2. Pay in 7 days"),
        ("1. \u0967. \u0935\u0938\u094d\u0924\u0941", "1. \u0935\u0938\u094d\u0924\u0941"),
        ("1. - No returns", "1. No returns"),
        ("1. \u2022 No returns", "1. No returns"),
        ("4. 1.5 kg free sample", "4. 1.5 kg free sample"),
        ("1. -5% off", "1. -5% off"),
        ("1. 2024. Goods", "1. 2024. Goods"),
        ("1. 18% p.a. interest", "1. 18% p.a. interest"),
        ("1. 1.", "1. 1."),
    ],
)
def test_one_typed_marker_is_dropped_and_the_serial_kept(saved, shown):
    assert terms_lines(saved) == [shown]


def test_blank_lines_and_marker_only_terms_are_skipped():
    assert terms_lines("1. a\n\n2. 1. \n3. b") == ["1. a", "3. b"]
    assert terms_lines(None) == []


def test_only_one_marker_is_removed():
    assert terms_lines("1. 1. 2. x") == ["1. 2. x"]


def test_the_bill_prints_one_number(monkeypatch):
    import tests.services.test_pdf_paper as t

    original = t.make_invoice

    def with_terms(*a, **k):
        invoice = original(*a, **k)
        invoice.company_terms_text = "1. 1. Goods once sold will not be taken back.\n2. 1.5 kg free sample"
        return invoice

    monkeypatch.setattr(t, "make_invoice", with_terms)
    for paper in ("a4", "a5", "thermal80", "thermal58"):
        html = invoice_html(paper, count=2)
        html = "\n".join(html) if isinstance(html, list) else html
        assert "1. Goods once sold will not be taken back." in html
        assert "1. 1. Goods" not in html
        assert "2. 1.5 kg free sample" in html


def test_delivery_challan_terms_stay_exactly_as_typed(monkeypatch):
    # The challan terms box is free text where the owner types their own numbers (#1320
    # puts challans out of scope), so a leading "i)" or "20." must not be stripped.
    import tests.services.test_pdf_paper as t

    typed = "1. i) Return empty cylinders\n15. 20. units short are billed"
    original = t.make_challan

    def with_terms(*a, **k):
        challan = original(*a, **k)
        challan.terms_text = typed
        return challan

    monkeypatch.setattr(t, "make_challan", with_terms)
    for paper in ("a4", "a5", "thermal80", "thermal58"):
        html = t.challan_html(paper)
        html = "\n".join(html) if isinstance(html, list) else html
        assert "1. i) Return empty cylinders" in html, paper
        assert "15. 20. units short are billed" in html, paper
