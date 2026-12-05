"""Settings → Company → Invoice design (#1307): the saved choice, its checks, the
sample-bill preview, and that every invoice PDF follows the saved design."""

from __future__ import annotations

import pytest
from test_tenant_isolation import (  # noqa: F401 -- fixtures and helpers
    _create_company,
    _create_invoice,
    _create_ledger,
    _create_product,
    _user,
    act_as,
    shared_hosting,
)

from app_main import app
from src.api.deps import get_current_user
from src.models.invoice import Invoice
from src.models.user import User, UserRole
from src.services.pdf_templates import invoice_design as design_module
from src.services.pdf_templates.invoice_design import DEFAULT_INVOICE_DESIGN
from tests.api.tds_helpers import create_invoice, create_ledger

COMPANY = {
    "name": "Sharma Mobiles",
    "address": "Shop 12, Karol Bagh Market",
    "gst": "07ABCDE1234F1Z2",
    "phone_number": "",
    "currency_code": "INR",
    "email": "",
    "website": "",
}
DESIGN = {"invoice_design": "modern", "invoice_accent": "maroon", "invoice_logo_position": "centre"}


@pytest.fixture
def company(client):
    response = client.put("/api/company/", json=COMPANY)
    assert response.status_code == 200, response.text
    return response.json()


def _pdf_text(content: bytes) -> str:
    from io import BytesIO

    import pypdf

    return "\n".join(page.extract_text() for page in pypdf.PdfReader(BytesIO(content)).pages)


def test_a_company_that_never_picked_a_design_gets_todays_layout(client, company):
    assert DEFAULT_INVOICE_DESIGN == "standard"  # D1 (#1307) is open: today's layout stays the default.
    assert (company["invoice_design"], company["invoice_accent"], company["invoice_logo_position"]) == (
        "standard", "blue", "left",
    )


def test_the_default_design_is_one_constant(client, company, monkeypatch):
    # Switching D1 to Modern is this one constant: a company that never picked
    # a design follows it.
    monkeypatch.setattr(design_module, "DEFAULT_INVOICE_DESIGN", "modern")
    assert design_module.design_for(None).name == "modern"


def test_saving_a_design_returns_and_keeps_it(client, company):
    response = client.put("/api/company/invoice-design", json=DESIGN)
    assert response.status_code == 200, response.text
    assert {k: response.json()[k] for k in DESIGN} == DESIGN
    assert {k: client.get("/api/company/").json()[k] for k in DESIGN} == DESIGN


def test_the_company_form_save_never_resets_the_design(client, company):
    client.put("/api/company/invoice-design", json=DESIGN)
    # The company form sends its whole form back, which has no design fields.
    response = client.put("/api/company/", json={**COMPANY, "name": "Sharma Mobiles & Co"})
    assert response.status_code == 200, response.text
    assert {k: response.json()[k] for k in DESIGN} == DESIGN


@pytest.mark.parametrize(
    "bad",
    [
        {"invoice_design": "minimal"},
        {"invoice_accent": "pink"},
        {"invoice_accent": "#ff0000"},
        {"invoice_logo_position": "right"},
        {"invoice_design": None},
    ],
)
def test_unknown_values_are_refused(client, company, bad):
    response = client.put("/api/company/invoice-design", json={**DESIGN, **bad})
    assert response.status_code == 422


def test_all_three_values_are_needed(client, company):
    response = client.put("/api/company/invoice-design", json={"invoice_design": "classic"})
    assert response.status_code == 422


def test_staff_cannot_change_the_design(client, company, monkeypatch):
    monkeypatch.setitem(
        app.dependency_overrides, get_current_user, lambda: User(id=1, email="staff@example.com", role=UserRole.staff)
    )
    assert client.put("/api/company/invoice-design", json=DESIGN).status_code == 403


def test_the_preview_is_a_sample_bill_and_creates_nothing(client, company, db_session):
    before = db_session.query(Invoice).count()
    response = client.get(
        "/api/company/invoice-design/preview",
        params={"invoice_design": "classic", "invoice_accent": "green", "invoice_logo_position": "left"},
    )
    assert response.status_code == 200, response.text
    assert response.headers["content-type"] == "application/pdf"
    assert response.content.startswith(b"%PDF")
    text = _pdf_text(response.content)
    assert "SAMPLE-001" in text
    assert "Sample Customer" in text
    # In the company's own state (07), with the dummy PAN, so CGST + SGST.
    assert "07ABCDE1234F1Z5" in text
    assert "CGST" in text and "IGST" not in text
    assert "Original for recipient" in text  # Classic's Rule 48 label
    assert db_session.query(Invoice).count() == before
    # Previewing changes nothing saved.
    assert client.get("/api/company/").json()["invoice_design"] == "standard"


def test_the_preview_refuses_unknown_values(client, company):
    response = client.get("/api/company/invoice-design/preview", params={"invoice_design": "minimal"})
    assert response.status_code == 422


def test_the_preview_falls_back_to_the_saved_design(client, company):
    client.put("/api/company/invoice-design", json=DESIGN)
    response = client.get("/api/company/invoice-design/preview")
    assert response.status_code == 200
    text = _pdf_text(response.content)
    assert "HSN/SAC-wise tax summary".upper() in text.upper()
    assert "SAMPLE-001" in text


def test_the_downloaded_invoice_follows_the_saved_design(client, company):
    invoice = create_invoice(client, create_ledger(client, "Buyer", gst="07AAACM1234A1ZA"), 1000, "2026-05-10")
    url = f"/api/invoices/{invoice['id']}/pdf"

    standard = _pdf_text(client.get(url).content)
    assert "Total tax" in standard  # today's footer
    assert "Authorised Signatory" not in standard

    client.put("/api/company/invoice-design", json=DESIGN)
    modern = _pdf_text(client.get(url).content)
    assert "Authorised Signatory" in modern
    assert "ORIGINAL FOR RECIPIENT" in modern.upper()

    client.put("/api/company/invoice-design", json={**DESIGN, "invoice_design": "classic"})
    classic = client.get(url, params={"copies": 3})
    text = _pdf_text(classic.content)
    for label in ("Original for recipient", "Duplicate for transporter", "Triplicate for supplier"):
        assert label in text
    # Each copy is numbered on its own: "Page 1 of 1" three times, not "Page 2 of 3".
    assert text.count(f"{invoice['invoice_number']} · Page 1 of 1") == 3
    assert "of 3" not in text

    # A5 keeps today's layout whatever the design.
    a5 = _pdf_text(client.get(url, params={"paper": "a5"}).content)
    assert "Authorised Signatory" not in a5


# ---------------------------------------------------------------------------
# Highlight styles and the bill's font (#1307 PR 2)
# ---------------------------------------------------------------------------

STYLES = {
    "serials": {"bold": True, "colour": "red"},
    "description": {"italic": True, "underline": True, "colour": "blue", "size": "same"},
    "item_name": {"bold": False},
    "font": "serif",
}
NOTHING = {
    "serials": {"bold": None, "italic": None, "colour": None},
    "description": {"bold": None, "italic": None, "underline": None, "colour": None, "size": None},
    "item_name": {"bold": None, "italic": None, "colour": None},
    "font": None,
}


def _with_nulls(styles: dict) -> dict:
    return {
        part: ({**NOTHING[part], **styles.get(part, {})} if part != "font" else styles.get("font"))
        for part in NOTHING
    }


def test_a_company_that_never_chose_styles_gets_nothing_chosen(client, company):
    assert company["invoice_text_styles"] == NOTHING


def test_saving_styles_returns_and_keeps_them(client, company, db_session):
    response = client.put("/api/company/invoice-design", json={**DESIGN, "invoice_text_styles": STYLES})
    assert response.status_code == 200, response.text
    assert response.json()["invoice_text_styles"] == _with_nulls(STYLES)
    assert client.get("/api/company/").json()["invoice_text_styles"] == _with_nulls(STYLES)

    from src.models.company import CompanyProfile

    # Only the chosen values are stored.
    assert db_session.query(CompanyProfile).one().invoice_text_styles == STYLES


def test_leaving_styles_out_keeps_them_and_null_clears_them(client, company, db_session):
    client.put("/api/company/invoice-design", json={**DESIGN, "invoice_text_styles": STYLES})
    # An older page that only knows the three design fields keeps the styles.
    response = client.put("/api/company/invoice-design", json={**DESIGN, "invoice_design": "classic"})
    assert response.json()["invoice_text_styles"] == _with_nulls(STYLES)
    # The company form never touches them either.
    assert client.put("/api/company/", json=COMPANY).json()["invoice_text_styles"] == _with_nulls(STYLES)

    from src.models.company import CompanyProfile

    for cleared in (None, {}, NOTHING):
        client.put("/api/company/invoice-design", json={**DESIGN, "invoice_text_styles": STYLES})
        response = client.put("/api/company/invoice-design", json={**DESIGN, "invoice_text_styles": cleared})
        assert response.json()["invoice_text_styles"] == NOTHING
        db_session.expire_all()
        assert db_session.query(CompanyProfile).one().invoice_text_styles is None


@pytest.mark.parametrize(
    "bad",
    [
        {"serials": {"colour": "grey"}},  # grey and blue are description colours only
        {"item_name": {"colour": "blue"}},
        {"serials": {"colour": "#ff0000"}},
        {"description": {"colour": "yellow"}},
        {"serials": {"underline": True}},  # underline and size are description only
        {"item_name": {"size": "same"}},
        {"description": {"size": "huge"}},
        {"description": {"bold": "yes"}},
        {"description": {"bold": 1}},
        {"font": "Comic Sans"},
        {"total_due": {"bold": True}},
        {"serials": "bold"},
    ],
)
def test_unknown_styles_are_refused(client, company, bad):
    response = client.put("/api/company/invoice-design", json={**DESIGN, "invoice_text_styles": bad})
    assert response.status_code == 422
    assert client.get("/api/company/").json()["invoice_text_styles"] == NOTHING


def test_staff_cannot_change_the_styles(client, company, monkeypatch):
    monkeypatch.setitem(
        app.dependency_overrides, get_current_user, lambda: User(id=1, email="staff@example.com", role=UserRole.staff)
    )
    response = client.put("/api/company/invoice-design", json={**DESIGN, "invoice_text_styles": STYLES})
    assert response.status_code == 403


def _pdf_fonts(content: bytes) -> set[str]:
    from io import BytesIO

    import pypdf

    fonts = set()
    for page in pypdf.PdfReader(BytesIO(content)).pages:
        for font in (page["/Resources"].get("/Font") or {}).values():
            fonts.add(str(font.get_object()["/BaseFont"]).split("+")[-1])
    return fonts


def _serif_available() -> bool:
    import shutil
    import subprocess

    if not shutil.which("fc-match"):
        return False
    return "Noto Serif" in subprocess.run(["fc-match", "--format=%{family}", "Noto Serif"],
                                          capture_output=True, text=True).stdout


def test_the_preview_uses_unsaved_styles_and_saves_nothing(client, company):
    import json

    if not _serif_available():
        pytest.skip("install fonts-noto-core to check the serif PDF font")
    response = client.get(
        "/api/company/invoice-design/preview",
        params={"invoice_design": "modern", "invoice_text_styles": json.dumps({"font": "serif"})},
    )
    assert response.status_code == 200, response.text
    assert "Noto-Serif" in _pdf_fonts(response.content)
    assert client.get("/api/company/").json()["invoice_text_styles"] == NOTHING

    # Left out, the preview uses the saved styles: none here, so the design's own sans-serif.
    plain = client.get("/api/company/invoice-design/preview", params={"invoice_design": "modern"})
    assert not any(f.startswith("Noto-Serif") for f in _pdf_fonts(plain.content))


@pytest.mark.parametrize("bad", ["not json", '{"font": "Comic Sans"}', '{"serials": {"colour": "grey"}}', "[1]"])
def test_the_preview_refuses_unknown_styles(client, company, bad):
    response = client.get("/api/company/invoice-design/preview", params={"invoice_text_styles": bad})
    assert response.status_code == 422


def test_the_downloaded_invoice_follows_the_saved_styles_in_modern_and_classic_only(client, company):
    if not _serif_available():
        pytest.skip("install fonts-noto-core to check the serif PDF font")
    invoice = create_invoice(client, create_ledger(client, "Buyer", gst="07AAACM1234A1ZA"), 1000, "2026-05-10")
    url = f"/api/invoices/{invoice['id']}/pdf"
    styles = {"invoice_text_styles": {"font": "serif", "item_name": {"colour": "red"}}}

    for design in ("modern", "classic"):
        client.put("/api/company/invoice-design", json={**DESIGN, "invoice_design": design, **styles})
        assert "Noto-Serif" in _pdf_fonts(client.get(url).content), design

    # Standard (today's layout) and A5 ignore the styles.
    client.put("/api/company/invoice-design", json={**DESIGN, "invoice_design": "standard", **styles})
    assert not any(f.startswith("Noto-Serif") for f in _pdf_fonts(client.get(url).content))
    client.put("/api/company/invoice-design", json={**DESIGN, "invoice_design": "modern", **styles})
    assert not any(f.startswith("Noto-Serif") for f in _pdf_fonts(client.get(url, params={"paper": "a5"}).content))


def test_styles_saved_on_one_company_do_not_show_in_another(client, db_session, shared_hosting, act_as):  # noqa: F811
    if not _serif_available():
        pytest.skip("install fonts-noto-core to check the serif PDF font")
    act_as(_user(db_session, "owner@example.test", role=UserRole.admin))
    company_a = _create_company(client, "Dev test Alpha (delete)")
    ledger_a = _create_ledger(client, "Alpha Customer")
    invoice_a = _create_invoice(client, ledger_a, _create_product(client, "ALPHA-1"))
    company_b = _create_company(client, "Dev test Beta (delete)")
    ledger_b = _create_ledger(client, "Beta Customer")
    invoice_b = _create_invoice(client, ledger_b, _create_product(client, "BETA-1"))
    in_a, in_b = {"X-Company-Id": str(company_a)}, {"X-Company-Id": str(company_b)}

    saved = client.put(
        "/api/company/invoice-design",
        headers=in_a,
        json={**DESIGN, "invoice_text_styles": {"font": "serif", "serials": {"bold": True, "colour": "red"}}},
    )
    assert saved.status_code == 200, saved.text

    # A has them; B still has nothing chosen.
    assert client.get("/api/company/", headers=in_a).json()["invoice_text_styles"]["font"] == "serif"
    assert client.get("/api/company/", headers=in_b).json()["invoice_text_styles"] == NOTHING

    # B's preview and downloaded bill stay in the design's own sans-serif; A's use the serif.
    design = {"invoice_design": "modern"}
    assert not any(f.startswith("Noto-Serif") for f in _pdf_fonts(
        client.get("/api/company/invoice-design/preview", headers=in_b, params=design).content))
    assert "Noto-Serif" in _pdf_fonts(client.get(
        "/api/company/invoice-design/preview", headers=in_a, params={"invoice_design": "modern"}).content)
    client.put("/api/company/invoice-design", headers=in_b, json=DESIGN)
    assert not any(f.startswith("Noto-Serif") for f in _pdf_fonts(
        client.get(f"/api/invoices/{invoice_b['id']}/pdf", headers=in_b).content))
    assert "Noto-Serif" in _pdf_fonts(client.get(f"/api/invoices/{invoice_a['id']}/pdf", headers=in_a).content)
    assert client.get("/api/company/", headers=in_b).json()["invoice_text_styles"] == NOTHING
