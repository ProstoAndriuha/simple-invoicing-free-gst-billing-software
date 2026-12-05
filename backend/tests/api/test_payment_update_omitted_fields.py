"""Partial payment edits retain omitted account and descriptive fields (#1362)."""

import pytest
from quotation_helpers import create_ledger, ok, seed_company


@pytest.fixture
def saved_payment(client):
    seed_company(client)
    ledger = create_ledger(client)
    account = ok(client.post("/api/company-accounts/", json={
        "account_type": "bank", "display_name": "Test bank", "opening_balance": 0,
    }))

    def create(voucher_type):
        return ok(client.post("/api/payments/", json={
            "ledger_id": ledger["id"], "voucher_type": voucher_type, "amount": 500,
            "account_id": account["id"], "mode": "upi", "reference": "UTR9", "notes": "advance",
        }))

    return create


def update(client, payment, **changes):
    return client.put(f"/api/payments/{payment['id']}", json={
        "voucher_type": payment["voucher_type"], "amount": payment["amount"], **changes,
    })


def assert_fields_unchanged(actual, original, excluding=()):
    for field in ("account_id", "mode", "reference", "notes", "date", "payment_number"):
        if field not in excluding:
            assert actual[field] == original[field], field


@pytest.mark.parametrize("voucher_type", ["receipt", "payment"])
def test_omitted_fields_survive_update_and_reload(client, saved_payment, voucher_type):
    payment = saved_payment(voucher_type)
    changed = ok(update(client, payment, amount=600))
    assert changed["amount"] == 600
    assert_fields_unchanged(changed, payment)
    reloaded = ok(client.get(f"/api/payments/{payment['id']}"))
    assert_fields_unchanged(reloaded, payment)
    assert reloaded["account_display_name"] == "Test bank"


@pytest.mark.parametrize("voucher_type", ["receipt", "payment"])
def test_editing_one_note_keeps_other_omitted_fields(client, saved_payment, voucher_type):
    payment = saved_payment(voucher_type)
    changed = ok(update(client, payment, notes="  revised note  "))
    assert changed["notes"] == "revised note"
    assert_fields_unchanged(changed, payment, excluding=("notes",))


@pytest.mark.parametrize("voucher_type", ["receipt", "payment"])
@pytest.mark.parametrize("field", ["account_id", "mode", "reference", "notes"])
def test_explicit_null_still_clears_only_the_selected_field(client, saved_payment, voucher_type, field):
    payment = saved_payment(voucher_type)
    changed = ok(update(client, payment, **{field: None}))
    assert changed[field] is None
    assert_fields_unchanged(changed, payment, excluding=(field,))
    if field == "account_id":
        assert changed["account_display_name"] is None


@pytest.mark.parametrize("voucher_type", ["receipt", "payment"])
@pytest.mark.parametrize("field", ["mode", "reference", "notes"])
def test_explicit_blank_still_clears_only_the_selected_field(client, saved_payment, voucher_type, field):
    payment = saved_payment(voucher_type)
    changed = ok(update(client, payment, **{field: ""}))
    assert changed[field] is None
    assert_fields_unchanged(changed, payment, excluding=(field,))


@pytest.mark.parametrize("voucher_type", ["receipt", "payment"])
def test_explicit_new_account_and_strings_keep_existing_normalization(client, saved_payment, voucher_type):
    payment = saved_payment(voucher_type)
    account = ok(client.post("/api/company-accounts/", json={
        "account_type": "cash", "display_name": "Other test account", "opening_balance": 0,
    }))
    changed = ok(update(client, payment, account_id=account["id"], mode="  cash  ",
                        reference="  NEW-REF  ", notes="  changed  "))
    assert changed["account_id"] == account["id"]
    assert changed["account_display_name"] == "Other test account"
    assert changed["mode"] == "cash"
    assert changed["reference"] == "NEW-REF"
    assert changed["notes"] == "changed"
