"""Issue #1425: set a product's stock to a number under the inventory row lock.

`POST /api/inventory/adjust` with `target_quantity` works the change out from the
locked row, so running the same set twice, or from two places at once, leaves the
stock at the number asked for. Sending `quantity` still adds to the stock.
"""

from decimal import Decimal

import pytest

from src.models.inventory import Inventory
from src.models.product import Product
from src.models.product_serial import STATUS_IN_STOCK, ProductSerial


def _product(client, sku, stock=10, **overrides):
    payload = {
        "sku": sku,
        "name": "Rice " + sku,
        "price": 50,
        "gst_rate": 0,
        "maintain_inventory": True,
        "initial_quantity": stock,
    }
    payload.update(overrides)
    response = client.post("/api/products/", json=payload)
    assert response.status_code == 200, response.text
    return response.json()["id"]


def _stock(db_session, product_id):
    db_session.expire_all()
    row = db_session.query(Inventory).filter(Inventory.product_id == product_id).one()
    return Decimal(str(row.quantity))


def _adjust(client, product_id, **body):
    return client.post("/api/inventory/adjust", json={"product_id": product_id, **body})


def test_target_sets_the_stock_to_that_number(client, db_session):
    product_id = _product(client, "TGT-SET", stock=10)

    response = _adjust(client, product_id, target_quantity=25, note="Counted")

    assert response.status_code == 200, response.text
    assert _stock(db_session, product_id) == Decimal("25")


def test_running_the_same_target_twice_leaves_the_stock_at_that_number(client, db_session):
    product_id = _product(client, "TGT-TWICE", stock=10)

    first = _adjust(client, product_id, target_quantity=25)
    second = _adjust(client, product_id, target_quantity=25)

    assert [first.status_code, second.status_code] == [200, 200], second.text
    assert _stock(db_session, product_id) == Decimal("25")


def test_target_reads_the_stock_at_the_time_of_the_write(client, db_session):
    # Another write lands between the client's read and its save: the target still wins.
    product_id = _product(client, "TGT-LATE", stock=10)
    assert _adjust(client, product_id, quantity=5).status_code == 200

    response = _adjust(client, product_id, target_quantity=25)

    assert response.status_code == 200, response.text
    assert _stock(db_session, product_id) == Decimal("25")


@pytest.mark.parametrize("target, expected", [(4, "4"), (0, "0")])
def test_target_below_the_stock_lowers_it(client, db_session, target, expected):
    product_id = _product(client, f"TGT-LOW{target}", stock=10)

    response = _adjust(client, product_id, target_quantity=target)

    assert response.status_code == 200, response.text
    assert _stock(db_session, product_id) == Decimal(expected)


def test_quantity_alone_still_adds_to_the_stock(client, db_session):
    product_id = _product(client, "TGT-ADD", stock=10)

    assert _adjust(client, product_id, quantity=15).status_code == 200
    assert _stock(db_session, product_id) == Decimal("25")
    assert _adjust(client, product_id, quantity=15).status_code == 200
    assert _stock(db_session, product_id) == Decimal("40")
    assert _adjust(client, product_id, quantity=-5).status_code == 200
    assert _stock(db_session, product_id) == Decimal("35")


@pytest.mark.parametrize("body", [{"quantity": 5, "target_quantity": 25}, {}])
def test_send_exactly_one_of_quantity_or_target(client, db_session, body):
    product_id = _product(client, f"TGT-ONE{len(body)}", stock=10)

    response = _adjust(client, product_id, **body)

    assert response.status_code == 422, response.text
    assert "Send exactly one of quantity or target_quantity" in response.text
    assert _stock(db_session, product_id) == Decimal("10")


def test_negative_target_is_refused(client, db_session):
    product_id = _product(client, "TGT-NEG", stock=10)

    response = _adjust(client, product_id, target_quantity=-1)

    assert response.status_code == 400, response.text
    assert response.json()["detail"] == "Inventory cannot be negative"
    assert _stock(db_session, product_id) == Decimal("10")


def test_fractional_target_on_a_whole_number_product_is_refused(client, db_session):
    product_id = _product(client, "TGT-FRAC", stock=10)

    response = _adjust(client, product_id, target_quantity=2.5)

    assert response.status_code == 400, response.text
    assert response.json()["detail"] == "Quantity must be a whole number for this product"
    assert _stock(db_session, product_id) == Decimal("10")


def test_fractional_target_on_a_decimal_product(client, db_session):
    product_id = _product(client, "TGT-DEC", stock=1.25, allow_decimal=True, unit="kg")

    response = _adjust(client, product_id, target_quantity=2.5)

    assert response.status_code == 200, response.text
    assert _stock(db_session, product_id) == Decimal("2.5")


def test_non_finite_target_is_refused(client, db_session):
    product_id = _product(client, "TGT-NAN", stock=10)

    response = client.post(
        "/api/inventory/adjust",
        content=f'{{"product_id": {product_id}, "target_quantity": NaN}}',
        headers={"Content-Type": "application/json"},
    )

    assert response.status_code == 422, response.text
    assert _stock(db_session, product_id) == Decimal("10")


def test_serial_tracked_product_refuses_a_target_and_keeps_its_serial_rules(client, db_session):
    product_id = _product(client, "TGT-SER", stock=0)
    db_session.query(Product).filter(Product.id == product_id).update({"track_serials": True})
    db_session.commit()
    assert _adjust(client, product_id, quantity=2, serial_numbers=["S1", "S2"]).status_code == 200

    response = _adjust(client, product_id, target_quantity=5)

    assert response.status_code == 400, response.text
    assert "serial-tracked" in response.json()["detail"]
    assert _stock(db_session, product_id) == Decimal("2")
    in_stock = db_session.query(ProductSerial).filter(
        ProductSerial.product_id == product_id, ProductSerial.status == STATUS_IN_STOCK,
    ).count()
    assert in_stock == 2

    # The signed change with its serial numbers still works as before.
    assert _adjust(client, product_id, quantity=1, serial_numbers=["S3"]).status_code == 200
    assert _stock(db_session, product_id) == Decimal("3")
    missing = _adjust(client, product_id, quantity=1)
    assert missing.status_code == 400
    assert "provide 1 serial number" in missing.json()["detail"]
