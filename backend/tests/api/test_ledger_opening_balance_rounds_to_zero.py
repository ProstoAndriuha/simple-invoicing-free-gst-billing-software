"""An opening balance that rounds to zero is no opening balance (#1366).

`POST /api/ledgers/` with `opening_balance: 0.004` used to save a ₹0.00 opening
balance voucher that showed in the Day Book as two dashes and blocked deleting
the ledger ("Cannot delete ledger linked to payments"). The web form already
blocks the value; the API now judges "zero" after rounding to the two decimals
the Numeric(10, 2) column keeps, the same way #1329 did for payment amounts.
"""


def _ledger_response(client, name, opening_balance):
    return client.post("/api/ledgers/", json={
        "name": name,
        "opening_balance": opening_balance,
    })


def test_create_with_a_value_that_rounds_to_zero_saves_no_voucher(client):
    created = _ledger_response(client, "Rounded away", 0.004)
    assert created.status_code == 200, created.text
    ledger = created.json()
    assert client.get(f"/api/ledgers/{ledger['id']}").json()["opening_balance"] is None
    # No ₹0.00 opening balance voucher, so plain delete works again.
    assert client.delete(f"/api/ledgers/{ledger['id']}").status_code == 200


def test_update_to_a_value_that_rounds_to_zero_removes_the_voucher(client):
    created = _ledger_response(client, "Has a real one", 100)
    assert created.status_code == 200, created.text
    ledger_id = created.json()["id"]
    # The real voucher blocks plain delete, so it is really there.
    assert client.delete(f"/api/ledgers/{ledger_id}").status_code == 400
    updated = client.put(f"/api/ledgers/{ledger_id}", json={"name": "Has a real one", "opening_balance": -0.004})
    assert updated.status_code == 200, updated.text
    assert client.get(f"/api/ledgers/{ledger_id}").json()["opening_balance"] is None
    assert client.delete(f"/api/ledgers/{ledger_id}").status_code == 200


def test_half_a_paisa_still_counts(client):
    # 0.005 rounds to 0.01, so it is a real (if tiny) opening balance.
    created = _ledger_response(client, "Half a paisa", 0.005)
    assert created.status_code == 200, created.text
    ledger = created.json()
    assert client.get(f"/api/ledgers/{ledger['id']}").json()["opening_balance"] == 0.01
