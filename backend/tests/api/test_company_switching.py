from datetime import date

from fastapi import Depends
from sqlalchemy.orm import Session

from app_main import app
from src.api.deps import get_current_user
from src.db.session import get_db
from src.models.user import User, UserRole
from src.models.buyer import Buyer
from src.models.global_settings import GlobalSettings
import pytest


def _company_payload(name: str, gst: str = "27ABCDE1234F1Z0"):
    return {
        "name": name,
        "address": "",
        "gst": gst,
        "phone_number": "",
        "currency_code": "USD",
        "email": "",
        "website": "",
        "bank_name": "",
        "branch_name": "",
        "account_name": "",
        "account_number": "",
        "ifsc_code": "",
    }


def _ledger_payload(name: str, gst: str):
    return {
        "name": name,
        "address": "123 Scope Street",
        "gst": gst,
        "opening_balance": None,
        "phone_number": "+91 9999999999",
        "email": "ledger@example.com",
        "website": "",
        "bank_name": "",
        "branch_name": "",
        "account_name": "",
        "account_number": "",
        "ifsc_code": "",
    }


def _financial_year_payload(label: str, start_date: str, end_date: str):
    return {
        "label": label,
        "start_date": start_date,
        "end_date": end_date,
    }


def _ensure_admin_user(db: Session) -> User:
    user = db.query(User).filter(User.email == "test@example.com").first()
    if user:
        user.role = UserRole.admin
        db.commit()
        db.refresh(user)
        return user

    user = User(
        email="test@example.com",
        full_name="Test Admin",
        hashed_password="test-hash",
        role=UserRole.admin,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def _override_persistent_current_user(db: Session = Depends(get_db)) -> User:
    return _ensure_admin_user(db)


def _headers(company_id: int) -> dict[str, str]:
    return {"X-Company-Id": str(company_id)}


def _create_company(client, name: str, gst: str = "27ABCDE1234F1Z0") -> int:
    response = client.post("/api/company/companies", json=_company_payload(name, gst))
    assert response.status_code == 200, response.text
    return response.json()["id"]


def _with_persistent_user_override():
    old_override = app.dependency_overrides.get(get_current_user)
    app.dependency_overrides[get_current_user] = _override_persistent_current_user
    return old_override


def _restore_user_override(old_override):
    if old_override is None:
        app.dependency_overrides.pop(get_current_user, None)
        return
    app.dependency_overrides[get_current_user] = old_override


def test_company_create_list_and_select(client):
    old_override = _with_persistent_user_override()
    try:
        company_a_id = _create_company(client, "Company A")
        company_b_id = _create_company(client, "Company B")

        listed = client.get("/api/company/companies")
        assert listed.status_code == 200, listed.text
        items = listed.json()
        active_before = [item for item in items if item["is_active"]]
        assert len(active_before) == 1
        assert active_before[0]["id"] == company_a_id

        selected = client.post(f"/api/company/select/{company_b_id}")
        assert selected.status_code == 200, selected.text
        assert selected.json()["active_company_id"] == company_b_id

        listed_after = client.get("/api/company/companies")
        assert listed_after.status_code == 200, listed_after.text
        active_after = [item for item in listed_after.json() if item["is_active"]]
        assert len(active_after) == 1
        assert active_after[0]["id"] == company_b_id
    finally:
        _restore_user_override(old_override)


@pytest.mark.parametrize("today,start_year", [(date(2026, 3, 31), 2025), (date(2026, 4, 1), 2026)])
def test_second_single_tenant_company_starts_with_a_year_and_numbered_invoice(
    client, db_session, monkeypatch, today, start_year,
):
    from src.api.routes import company as company_routes
    from src.core.config import settings
    from src.models.invoice import Invoice

    monkeypatch.setattr(company_routes, "india_today", lambda: today)
    monkeypatch.setattr(settings, "DEPLOYMENT_MODE", "single_tenant")
    old_override = _with_persistent_user_override()
    try:
        _create_company(client, "First company")
        company_id = _create_company(client, "Second company")
        headers = _headers(company_id)
        response = client.get("/api/financial-years/", headers=headers)
        assert response.status_code == 200, response.text
        year, = response.json()
        assert year["is_active"]
        assert year["start_date"] == f"{start_year}-04-01"
        assert year["end_date"] == f"{start_year + 1}-03-31"

        product = client.post("/api/products/", headers=headers, json={
            "sku": "NEW-CO", "name": "Service", "price": 10, "maintain_inventory": False,
        })
        buyer = client.post("/api/ledgers/", headers=headers, json={
            "name": "New buyer", "address": "Test address", "phone_number": "1234567890",
        })
        assert product.status_code == buyer.status_code == 200
        invoice = client.post("/api/invoices/", headers=headers, json={
            "ledger_id": buyer.json()["id"], "invoice_date": today.isoformat(),
            "items": [{"product_id": product.json()["id"], "quantity": 1, "unit_price": 10, "gst_rate": 0}],
        })
        assert invoice.status_code == 200, invoice.text
        assert invoice.json()["invoice_number"] == f"INV-{start_year}-001"
        assert db_session.get(Invoice, invoice.json()["id"]).financial_year_id == year["id"]
        feed = client.get("/api/invoices/", headers=headers)
        assert feed.status_code == 200, feed.text
        assert [item["id"] for item in feed.json()["items"]] == [invoice.json()["id"]]
    finally:
        _restore_user_override(old_override)


@pytest.fixture(autouse=True)
def _set_default_test_company_cap(db_session: Session):
    settings_row = db_session.query(GlobalSettings).filter(GlobalSettings.id == 1).first()
    if not settings_row:
        settings_row = GlobalSettings(id=1, max_companies=10)
        db_session.add(settings_row)
    else:
        settings_row.max_companies = 10
    db_session.commit()


def test_company_creation_is_blocked_when_global_cap_reached(client, db_session: Session):
    old_override = _with_persistent_user_override()
    try:
        settings_row = db_session.query(GlobalSettings).filter(GlobalSettings.id == 1).first()
        settings_row.max_companies = 1
        db_session.commit()

        first_create = client.post("/api/company/companies", json=_company_payload("Cap One"))
        assert first_create.status_code == 200, first_create.text

        blocked_create = client.post("/api/company/companies", json=_company_payload("Cap Two"))
        assert blocked_create.status_code == 403
        assert "Company creation limit reached" in blocked_create.text
    finally:
        _restore_user_override(old_override)


def test_company_creation_capability_endpoint_reports_current_state(client, db_session: Session):
    old_override = _with_persistent_user_override()
    try:
        settings_row = db_session.query(GlobalSettings).filter(GlobalSettings.id == 1).first()
        settings_row.max_companies = 2
        db_session.commit()

        first_create = client.post("/api/company/companies", json=_company_payload("Cap State A"))
        assert first_create.status_code == 200, first_create.text

        capability = client.get("/api/company/companies/capability")
        assert capability.status_code == 200, capability.text
        assert capability.json() == {
            "max_companies": 2,
            "current_companies": 1,
            "can_create_company": True,
        }

        second_create = client.post("/api/company/companies", json=_company_payload("Cap State B"))
        assert second_create.status_code == 200, second_create.text

        capability_after = client.get("/api/company/companies/capability")
        assert capability_after.status_code == 200, capability_after.text
        assert capability_after.json() == {
            "max_companies": 2,
            "current_companies": 2,
            "can_create_company": False,
        }
    finally:
        _restore_user_override(old_override)


def test_company_creation_capability_defaults_to_one_without_settings_row(client, db_session: Session):
    old_override = _with_persistent_user_override()
    try:
        settings_row = db_session.query(GlobalSettings).filter(GlobalSettings.id == 1).first()
        if settings_row:
            db_session.delete(settings_row)
            db_session.commit()

        initial_capability = client.get("/api/company/companies/capability")
        assert initial_capability.status_code == 200, initial_capability.text
        assert initial_capability.json() == {
            "max_companies": 1,
            "current_companies": 0,
            "can_create_company": True,
        }

        first_create = client.post("/api/company/companies", json=_company_payload("Fallback One"))
        assert first_create.status_code == 200, first_create.text

        capped_capability = client.get("/api/company/companies/capability")
        assert capped_capability.status_code == 200, capped_capability.text
        assert capped_capability.json() == {
            "max_companies": 1,
            "current_companies": 1,
            "can_create_company": False,
        }
    finally:
        _restore_user_override(old_override)


def test_company_header_scopes_ledger_queries(client):
    old_override = _with_persistent_user_override()
    try:
        company_a_id = _create_company(client, "Company Header A")
        company_b_id = _create_company(client, "Company Header B")

        create_a = client.post(
            "/api/ledgers/",
            json=_ledger_payload("Header Scoped Ledger", "29AAAAA1111A1ZS"),
            headers=_headers(company_a_id),
        )
        assert create_a.status_code == 200, create_a.text

        list_a = client.get("/api/ledgers/", headers=_headers(company_a_id))
        assert list_a.status_code == 200, list_a.text
        assert len(list_a.json()["items"]) == 1

        list_b = client.get("/api/ledgers/", headers=_headers(company_b_id))
        assert list_b.status_code == 200, list_b.text
        assert len(list_b.json()["items"]) == 0

        invalid_header = client.get("/api/ledgers/", headers={"X-Company-Id": "not-a-number"})
        assert invalid_header.status_code == 400
    finally:
        _restore_user_override(old_override)


def test_ledgers_are_scoped_by_company_header(client):
    old_override = _with_persistent_user_override()
    try:
        company_a_id = _create_company(client, "Ledger Scope A")
        company_b_id = _create_company(client, "Ledger Scope B")

        create_a = client.post(
            "/api/ledgers/",
            json=_ledger_payload("Ledger A", "27ABCDE1234F1Z0"),
            headers=_headers(company_a_id),
        )
        assert create_a.status_code == 200, create_a.text

        list_a = client.get("/api/ledgers/", headers=_headers(company_a_id))
        assert list_a.status_code == 200, list_a.text
        assert len(list_a.json()["items"]) == 1

        list_b = client.get("/api/ledgers/", headers=_headers(company_b_id))
        assert list_b.status_code == 200, list_b.text
        assert len(list_b.json()["items"]) == 0
    finally:
        _restore_user_override(old_override)


def test_ledger_same_gst_allowed_across_companies_and_blocked_within_company(client):
    old_override = _with_persistent_user_override()
    try:
        company_a_id = _create_company(client, "GST Scope A")
        company_b_id = _create_company(client, "GST Scope B")

        create_a = client.post(
            "/api/ledgers/",
            json=_ledger_payload("Ledger GST A", "27ABCDE1234F1Z0"),
            headers=_headers(company_a_id),
        )
        assert create_a.status_code == 200, create_a.text

        create_b = client.post(
            "/api/ledgers/",
            json=_ledger_payload("Ledger GST B", "27ABCDE1234F1Z0"),
            headers=_headers(company_b_id),
        )
        assert create_b.status_code == 200, create_b.text

        duplicate_same_company = client.post(
            "/api/ledgers/",
            json=_ledger_payload("Ledger GST Duplicate", "27ABCDE1234F1Z0"),
            headers=_headers(company_b_id),
        )
        assert duplicate_same_company.status_code == 400
    finally:
        _restore_user_override(old_override)


@pytest.mark.parametrize("legacy_gstin, corrected_gstin", [
    ("27ABCDE1234F1Z5", "27ABCDE1234F1Z0"),
    ("00ABCDE1234F1ZG", "01ABCDE1234F1ZE"),
])
def test_legacy_ledger_gstin_can_be_read_and_corrected_but_not_resubmitted(
    client, db_session, legacy_gstin, corrected_gstin
):
    old_override = _with_persistent_user_override()
    try:
        company_id = _create_company(client, "Legacy GST")
        headers = _headers(company_id)
        created = client.post("/api/ledgers/", json=_ledger_payload("Legacy Ledger", ""), headers=headers)
        assert created.status_code == 200, created.text
        ledger_id = created.json()["id"]

        # Represent a row accepted before state/check-digit validation existed.
        ledger = db_session.query(Buyer).filter(Buyer.id == ledger_id).one()
        ledger.gst = legacy_gstin
        db_session.commit()

        detail = client.get(f"/api/ledgers/{ledger_id}", headers=headers)
        assert detail.status_code == 200, detail.text
        assert detail.json()["gst"] == legacy_gstin
        listing = client.get("/api/ledgers/", headers=headers)
        assert listing.status_code == 200, listing.text
        assert listing.json()["items"][0]["gst"] == legacy_gstin

        rejected = client.put(
            f"/api/ledgers/{ledger_id}", json=_ledger_payload("Legacy Ledger", legacy_gstin), headers=headers,
        )
        assert rejected.status_code == 422, rejected.text
        db_session.refresh(ledger)
        assert ledger.gst == legacy_gstin

        corrected = client.put(
            f"/api/ledgers/{ledger_id}",
            json=_ledger_payload("Legacy Ledger", f" {corrected_gstin.lower()} "), headers=headers,
        )
        assert corrected.status_code == 200, corrected.text
        assert corrected.json()["gst"] == corrected_gstin
        db_session.refresh(ledger)
        assert ledger.gst == corrected_gstin
    finally:
        _restore_user_override(old_override)


def test_financial_year_same_label_allowed_across_companies(client):
    old_override = _with_persistent_user_override()
    try:
        company_a_id = _create_company(client, "FY Scope A")
        company_b_id = _create_company(client, "FY Scope B")
        seeded, = client.get("/api/financial-years/", headers=_headers(company_a_id)).json()
        next_year = date.fromisoformat(seeded["start_date"]).year + 1
        label = f"{next_year}-{str(next_year + 1)[-2:]}"
        payload = _financial_year_payload(label, f"{next_year}-04-01", f"{next_year + 1}-03-31")

        create_a = client.post(
            "/api/financial-years/",
            json=payload,
            headers=_headers(company_a_id),
        )
        assert create_a.status_code == 201, create_a.text

        create_b = client.post(
            "/api/financial-years/",
            json=payload,
            headers=_headers(company_b_id),
        )
        assert create_b.status_code == 201, create_b.text

        list_a = client.get("/api/financial-years/", headers=_headers(company_a_id))
        assert list_a.status_code == 200, list_a.text
        assert {fy["label"] for fy in list_a.json()} == {seeded["label"], label}

        list_b = client.get("/api/financial-years/", headers=_headers(company_b_id))
        assert list_b.status_code == 200, list_b.text
        assert {fy["label"] for fy in list_b.json()} == {seeded["label"], label}
    finally:
        _restore_user_override(old_override)




def test_new_company_starts_with_one_cash_account(client, db_session: Session):
    """A new company's receipts need an account to land in, or they show as Unallocated."""
    old_override = _with_persistent_user_override()
    try:
        company_id = _create_company(client, "Cash Seed Co")
        accounts = client.get("/api/company-accounts/", headers=_headers(company_id))
        assert accounts.status_code == 200, accounts.text
        assert [(a["display_name"], a["account_type"], a["display_on_invoice"]) for a in accounts.json()] == [
            ("Cash", "cash", False)
        ]

        # Seeding again (or for a company that set up accounts) adds nothing.
        from src.models.company import CompanyProfile
        from src.services.company_accounts import seed_default_cash_account

        company = db_session.query(CompanyProfile).filter(CompanyProfile.id == company_id).one()
        assert seed_default_cash_account(db_session, company) is None
        db_session.commit()
        again = client.get("/api/company-accounts/", headers=_headers(company_id))
        assert len(again.json()) == 1
    finally:
        _restore_user_override(old_override)


def test_company_profile_get_and_put_follow_the_company_header(client, db_session: Session):
    """#1306: GET read the stored company while PUT honoured X-Company-Id."""
    user = _ensure_admin_user(db_session)
    old_override = _with_persistent_user_override()
    try:
        company_a = _create_company(client, "Header A")
        company_b = _create_company(client, "Header B")
        # Another device left B as the stored company.
        assert client.post(f"/api/company/select/{company_b}").status_code == 200
        db_session.refresh(user)
        assert user.active_company_id == company_b

        got = client.get("/api/company/", headers=_headers(company_a))
        assert got.status_code == 200, got.text
        assert got.json()["id"] == company_a

        # Store B again, then PUT with A's header: it must write A.
        assert client.post(f"/api/company/select/{company_b}").status_code == 200
        payload = {**_company_payload("Header A"), "phone_number": "9000000001"}
        put = client.put("/api/company/", headers=_headers(company_a), json=payload)
        assert put.status_code == 200, put.text
        assert put.json()["id"] == company_a

        # B is untouched.
        b = client.get("/api/company/", headers=_headers(company_b)).json()
        assert b["id"] == company_b and b["name"] == "Header B" and b["phone_number"] != "9000000001"
    finally:
        _restore_user_override(old_override)


def test_company_profile_get_ignores_an_unknown_company_header(client, db_session: Session):
    _ensure_admin_user(db_session)
    old_override = _with_persistent_user_override()
    try:
        company_a = _create_company(client, "Stored A")
        assert client.post(f"/api/company/select/{company_a}").status_code == 200
        got = client.get("/api/company/", headers=_headers(company_a + 1000))
        assert got.status_code == 200, got.text
        assert got.json()["id"] == company_a
        assert got.json()["name"] == "Stored A"
    finally:
        _restore_user_override(old_override)


def test_company_list_marks_the_requested_company_active(client, db_session: Session):
    """#1306: the sidebar follows X-Company-Id, not the company another device stored."""
    user = _ensure_admin_user(db_session)
    old_override = _with_persistent_user_override()
    try:
        company_a = _create_company(client, "List A")
        company_b = _create_company(client, "List B")
        assert client.post(f"/api/company/select/{company_b}").status_code == 200

        listed = client.get("/api/company/companies", headers=_headers(company_a))
        assert listed.status_code == 200, listed.text
        active = {item["id"] for item in listed.json() if item["is_active"]}
        assert active == {company_a}

        # An unknown header id falls back to the stored company, and nothing is persisted.
        db_session.refresh(user)
        assert user.active_company_id == company_b
        fallback = client.get("/api/company/companies", headers=_headers(company_b + 1000))
        assert {item["id"] for item in fallback.json() if item["is_active"]} == {company_b}
        db_session.refresh(user)
        assert user.active_company_id == company_b
    finally:
        _restore_user_override(old_override)


def test_company_profile_get_with_unknown_header_and_no_stored_company_creates_no_row(client, db_session: Session):
    """A stale header must not conjure a company: the first existing one is read."""
    from src.models.company import CompanyProfile

    user = _ensure_admin_user(db_session)
    old_override = _with_persistent_user_override()
    try:
        company_a = _create_company(client, "Only A")
        user.active_company_id = None
        db_session.commit()
        before = db_session.query(CompanyProfile).count()

        got = client.get("/api/company/", headers=_headers(company_a + 1000))

        assert got.status_code == 200, got.text
        assert got.json()["id"] == company_a
        db_session.expire_all()
        assert db_session.query(CompanyProfile).count() == before
    finally:
        _restore_user_override(old_override)


def test_api_key_naming_another_existing_company_is_forbidden_on_profile_get(client, db_session: Session):
    from src.api.deps import API_KEY_COMPANY_ATTR

    user = _ensure_admin_user(db_session)
    old_override = _with_persistent_user_override()
    try:
        company_a = _create_company(client, "Key A")
        company_b = _create_company(client, "Key B")

        def _api_key_user(db: Session = Depends(get_db)) -> User:
            key_user = _ensure_admin_user(db)
            setattr(key_user, API_KEY_COMPANY_ATTR, company_a)
            return key_user

        app.dependency_overrides[get_current_user] = _api_key_user
        assert client.get("/api/company/", headers=_headers(company_b)).status_code == 403
        own = client.get("/api/company/", headers=_headers(company_a))
        assert own.status_code == 200 and own.json()["id"] == company_a
    finally:
        _restore_user_override(old_override)
