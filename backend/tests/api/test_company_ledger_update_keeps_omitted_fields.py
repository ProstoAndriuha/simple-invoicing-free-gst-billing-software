"""PUT /api/company/ and PUT /api/ledgers/{id} keep a field the request leaves out (#1348).

The Settings -> Company form does not send the bank or additional-info fields, and
an API client or AI assistant often sends only what it changes. A missing field
keeps its stored value; an explicit null or "" still clears it.
"""
from datetime import datetime

import pytest

from tests.api.test_company_switching import (
    _ensure_admin_user,
    _headers,
    _restore_user_override,
    _with_persistent_user_override,
)

BANK = {
    "bank_name": "State Bank",
    "branch_name": "Fort",
    "account_name": "Shop Account",
    "account_number": "1234567890",
    "ifsc_code": "SBIN0000001",
}
INFO = "FSSAI 12345678901234"


@pytest.fixture
def company_headers(client, db_session):
    user = _ensure_admin_user(db_session)
    user.email_verified_at = datetime(2026, 11, 23)
    db_session.commit()
    old_override = _with_persistent_user_override()
    try:
        created = client.post("/api/company/companies", json={"name": "Keep shop", "gst": "27ABCDE1234F1Z0"})
        assert created.status_code == 200, created.text
        headers = _headers(created.json()["id"])
        saved = client.put(
            "/api/company/",
            headers=headers,
            json={"name": "Keep shop", "gst": "27ABCDE1234F1Z0", "additional_company_info": INFO, **BANK},
        )
        assert saved.status_code == 200, saved.text
        yield headers
    finally:
        _restore_user_override(old_override)


def _settings_form_payload(**extra):
    """What buildPayload() in CompanyPage.tsx sends: no bank or additional-info fields."""
    payload = {
        "name": "Keep shop",
        "address": "12 MG Road",
        "gst": "27ABCDE1234F1Z0",
        "pan": "",
        "tan": "",
        "enable_purchase_tds": False,
        "phone_number": "9999999999",
        "currency_code": "INR",
        "email": "shop@example.com",
        "website": "",
        "show_sku_on_pdf": False,
        "default_pdf_paper": "a4",
        "eway_enabled": True,
        "eway_local_threshold": 50000,
        "eway_interstate_threshold": 50000,
        "eway_always_show_button": True,
        "show_pay_qr_on_invoice": False,
        "show_upi_pay_button": False,
        "enable_tcs": False,
    }
    payload.update(extra)
    return payload


def _stored_company(client, headers):
    response = client.get("/api/company/", headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def test_settings_form_save_keeps_additional_info_and_bank_details(client, company_headers):
    updated = client.put("/api/company/", headers=company_headers, json=_settings_form_payload(phone_number="8888888888"))

    assert updated.status_code == 200, updated.text
    assert updated.json()["phone_number"] == "8888888888"
    assert updated.json()["additional_company_info"] == INFO
    for field, value in BANK.items():
        assert updated.json()[field] == value
    stored = _stored_company(client, company_headers)
    assert stored["phone_number"] == "8888888888"
    assert stored["additional_company_info"] == INFO
    for field, value in BANK.items():
        assert stored[field] == value


def test_company_update_with_only_a_name_and_phone_keeps_every_other_field(client, company_headers):
    updated = client.put("/api/company/", headers=company_headers, json={"name": "Keep shop", "phone_number": "7777777777"})

    assert updated.status_code == 200, updated.text
    stored = _stored_company(client, company_headers)
    assert stored["phone_number"] == "7777777777"
    assert stored["gst"] == "27ABCDE1234F1Z0"
    assert stored["pan"] == "ABCDE1234F"
    assert stored["additional_company_info"] == INFO
    for field, value in BANK.items():
        assert stored[field] == value


def test_company_update_clears_a_field_sent_as_null_or_blank(client, company_headers):
    updated = client.put(
        "/api/company/",
        headers=company_headers,
        json=_settings_form_payload(additional_company_info=None, bank_name="", branch_name=None, account_name="", account_number=None),
    )

    assert updated.status_code == 200, updated.text
    stored = _stored_company(client, company_headers)
    assert stored["additional_company_info"] is None
    for field in ("bank_name", "branch_name", "account_name", "account_number"):
        assert stored[field] in (None, "")
    # ifsc_code was left out, so it stays.
    assert stored["ifsc_code"] == BANK["ifsc_code"]

    cleared = client.put("/api/company/", headers=company_headers, json=_settings_form_payload(ifsc_code="", additional_company_info=""))
    assert cleared.status_code == 200, cleared.text
    stored = _stored_company(client, company_headers)
    assert stored["ifsc_code"] in (None, "")
    assert stored["additional_company_info"] in (None, "")


def test_company_update_changes_a_field_that_is_sent_and_keeps_the_rest(client, company_headers):
    updated = client.put(
        "/api/company/",
        headers=company_headers,
        json=_settings_form_payload(bank_name="HDFC Bank", additional_company_info="New line"),
    )

    assert updated.status_code == 200, updated.text
    stored = _stored_company(client, company_headers)
    assert stored["bank_name"] == "HDFC Bank"
    assert stored["additional_company_info"] == "New line"
    assert stored["account_number"] == BANK["account_number"]


def test_company_update_without_pan_or_gst_keeps_the_saved_pan(client, company_headers):
    client.put("/api/company/", headers=company_headers, json=_settings_form_payload(pan="ZZZZZ9999Z"))
    assert _stored_company(client, company_headers)["pan"] == "ZZZZZ9999Z"

    updated = client.put("/api/company/", headers=company_headers, json={"name": "Keep shop", "phone_number": "6666666666"})

    assert updated.status_code == 200, updated.text
    assert _stored_company(client, company_headers)["pan"] == "ZZZZZ9999Z"


def test_company_update_with_a_gstin_and_no_pan_derives_the_pan(client, company_headers):
    updated = client.put("/api/company/", headers=company_headers, json={"name": "Keep shop", "gst": "29AAAAA1111A1ZS"})

    assert updated.status_code == 200, updated.text
    assert _stored_company(client, company_headers)["pan"] == "AAAAA1111A"


def test_company_update_respects_an_explicit_pan(client, company_headers):
    updated = client.put(
        "/api/company/", headers=company_headers, json={"name": "Keep shop", "gst": "27ABCDE1234F1Z0", "pan": "ZZZZZ9999Z"}
    )

    assert updated.status_code == 200, updated.text
    assert _stored_company(client, company_headers)["pan"] == "ZZZZZ9999Z"


# ---------------------------------------------------------------------------
# Ledgers
# ---------------------------------------------------------------------------

LEDGER_FIELDS = {
    "gst": "27ABCDE1234F1Z0",
    "pan": "ABCDE1234F",
    "party_type": "company",
    "email": "buyer@example.com",
    "website": "https://buyer.example.com",
    **BANK,
}


def _create_ledger(client, **extra):
    body = {"name": "Keep Co", "address": "Mumbai", "phone_number": "9999999999", **LEDGER_FIELDS, **extra}
    response = client.post("/api/ledgers/", json=body)
    assert response.status_code == 200, response.text
    return response.json()["id"]


def _stored_ledger(client, ledger_id):
    response = client.get(f"/api/ledgers/{ledger_id}")
    assert response.status_code == 200, response.text
    return response.json()


def _assert_kept(stored):
    for field, value in LEDGER_FIELDS.items():
        assert stored[field] == value, field


def test_ledger_update_with_only_a_name_and_phone_keeps_every_other_field(client):
    ledger_id = _create_ledger(client)

    updated = client.put(f"/api/ledgers/{ledger_id}", json={"name": "Keep Co", "phone_number": "8888888888"})

    assert updated.status_code == 200, updated.text
    assert updated.json()["phone_number"] == "8888888888"
    _assert_kept(updated.json())
    stored = _stored_ledger(client, ledger_id)
    assert stored["phone_number"] == "8888888888"
    assert stored["address"] == "Mumbai"
    _assert_kept(stored)


def test_ledger_update_changes_the_fields_it_sends_and_keeps_the_rest(client):
    ledger_id = _create_ledger(client)

    updated = client.put(f"/api/ledgers/{ledger_id}", json={"name": "Keep Co", "email": "new@example.com", "bank_name": "HDFC Bank"})

    assert updated.status_code == 200, updated.text
    stored = _stored_ledger(client, ledger_id)
    assert stored["email"] == "new@example.com"
    assert stored["bank_name"] == "HDFC Bank"
    assert stored["gst"] == LEDGER_FIELDS["gst"]
    assert stored["pan"] == LEDGER_FIELDS["pan"]
    assert stored["account_number"] == BANK["account_number"]


@pytest.mark.parametrize("cleared", [None, ""])
def test_ledger_update_clears_a_field_sent_as_null_or_blank(client, cleared):
    ledger_id = _create_ledger(client)

    updated = client.put(
        f"/api/ledgers/{ledger_id}",
        json={"name": "Keep Co", "gst": cleared, "pan": cleared, "email": cleared, "website": cleared, "bank_name": cleared, "ifsc_code": cleared},
    )

    assert updated.status_code == 200, updated.text
    stored = _stored_ledger(client, ledger_id)
    assert stored["gst"] == ""
    for field in ("pan", "email", "website", "bank_name", "ifsc_code"):
        assert stored[field] in (None, ""), field
    # Left out, so kept.
    assert stored["branch_name"] == BANK["branch_name"]
    assert stored["account_number"] == BANK["account_number"]
    assert stored["party_type"] == "company"


def test_ledger_update_without_pan_or_gst_keeps_an_explicit_pan_that_differs_from_the_gstin(client):
    ledger_id = _create_ledger(client, pan="ZZZZZ9999Z")

    updated = client.put(f"/api/ledgers/{ledger_id}", json={"name": "Keep Co", "phone_number": "5555555555"})

    assert updated.status_code == 200, updated.text
    stored = _stored_ledger(client, ledger_id)
    assert stored["pan"] == "ZZZZZ9999Z"
    assert stored["gst"] == LEDGER_FIELDS["gst"]


def test_ledger_update_with_a_new_gstin_and_no_pan_derives_the_pan(client):
    ledger_id = _create_ledger(client)

    updated = client.put(f"/api/ledgers/{ledger_id}", json={"name": "Keep Co", "gst": "29AAAAA1111A1ZS"})

    assert updated.status_code == 200, updated.text
    stored = _stored_ledger(client, ledger_id)
    assert stored["gst"] == "29AAAAA1111A1ZS"
    assert stored["pan"] == "AAAAA1111A"


def test_ledger_update_respects_an_explicit_pan_next_to_a_gstin(client):
    ledger_id = _create_ledger(client)

    updated = client.put(f"/api/ledgers/{ledger_id}", json={"name": "Keep Co", "gst": "27ABCDE1234F1Z0", "pan": "ZZZZZ9999Z"})

    assert updated.status_code == 200, updated.text
    assert _stored_ledger(client, ledger_id)["pan"] == "ZZZZZ9999Z"
