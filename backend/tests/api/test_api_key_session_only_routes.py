"""Deployment-wide and account routes need a signed-in session; `si_` keys stay in their company.

An `si_` API key belongs to one company. It keeps working on that company's
routes, but users, SMTP, the marketplace sync-all, creating or selecting
companies, managing API keys and the account settings of its creator are for a
signed-in session only -- in single tenant as well as shared hosting.

In shared hosting the key's creator is also a platform operator here, so a 403
can only come from the key itself, never from a missing platform role.
"""

from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest

from app_main import app
from src.api.deps import get_current_user
from src.core.config import settings
from src.core.security import pwd_context
from src.models.api_key import ApiKey
from src.models.company import CompanyProfile
from src.models.global_settings import GlobalSettings
from src.models.smtp_config import SMTPConfig
from src.models.user import User, UserRole

OWNER_EMAIL = "owner@example.com"
# A throwaway password for this test's own account, hashed at the test cost.
OWNER_PASSWORD = "Fixture-Owner-2026!"


@pytest.fixture
def real_auth():
    """Drop the conftest get_current_user override so the Authorization header decides."""
    previous = app.dependency_overrides.pop(get_current_user, None)
    try:
        yield
    finally:
        if previous is not None:
            app.dependency_overrides[get_current_user] = previous


def _company_payload(name: str) -> dict:
    return {
        "name": name,
        "address": "",
        "gst": "27ABCDE1234F1Z0",
        "phone_number": "",
        "currency_code": "INR",
        "email": "",
        "website": "",
        "bank_name": "",
        "branch_name": "",
        "account_name": "",
        "account_number": "",
        "ifsc_code": "",
    }


def _ledger_payload(name: str) -> dict:
    return {
        "name": name,
        "address": "1 Market Road",
        "gst": "",
        "opening_balance": None,
        "phone_number": "9876543210",
        "email": "",
        "website": "",
        "bank_name": "",
        "branch_name": "",
        "account_name": "",
        "account_number": "",
        "ifsc_code": "",
    }


def _ok(response, status: int = 200):
    assert response.status_code == status, response.text
    return response.json()


@pytest.fixture(params=["single_tenant", "shared_hosting"])
def deployment(request, client, db_session, monkeypatch, real_auth):
    """An admin with two companies, a ledger and an API key in the first, and one SMTP config."""
    monkeypatch.setattr(settings, "DEPLOYMENT_MODE", request.param)
    monkeypatch.setattr(settings, "PLATFORM_ADMIN_EMAILS", OWNER_EMAIL)
    monkeypatch.setattr(settings, "MAX_COMPANIES_PER_USER", 5)
    db_session.add(GlobalSettings(id=1, max_companies=5))
    owner = User(
        email=OWNER_EMAIL,
        full_name="Owner",
        hashed_password=pwd_context.hash(OWNER_PASSWORD),
        role=UserRole.admin,
        email_verified_at=datetime.now(timezone.utc),
    )
    db_session.add(owner)
    smtp = SMTPConfig(
        name="Office mail",
        host="smtp.invalid",
        port=587,
        username="mailer",
        password="fixture-smtp-secret",
        from_email="billing@example.com",
        from_name="Billing",
        use_starttls=True,
        is_active=True,
    )
    db_session.add(smtp)
    db_session.commit()

    tokens = _ok(client.post("/api/auth/login", json={"email": OWNER_EMAIL, "password": OWNER_PASSWORD}))
    session = {"Authorization": f"Bearer {tokens['access_token']}"}

    company_a = _ok(client.post("/api/company/companies", json=_company_payload("Alpha"), headers=session))["id"]
    company_b = _ok(client.post("/api/company/companies", json=_company_payload("Beta"), headers=session))["id"]
    in_a = {**session, "X-Company-Id": str(company_a)}
    ledger = _ok(client.post("/api/ledgers/", json=_ledger_payload("Alpha Customer"), headers=in_a))["id"]
    api_key = _ok(client.post("/api/api-keys/", json={
        "name": "Integration",
        "expires_at": (datetime.now(timezone.utc) + timedelta(days=30)).isoformat(),
    }, headers=in_a), 201)

    db_session.expire_all()
    owner = db_session.query(User).filter(User.email == OWNER_EMAIL).one()
    return SimpleNamespace(
        mode=request.param,
        session=session,
        key={"Authorization": f"Bearer {api_key['raw_key']}"},
        key_id=api_key["id"],
        owner_id=owner.id,
        owner_selection=owner.active_company_id,
        company_a=company_a,
        company_b=company_b,
        ledger=ledger,
        smtp_id=smtp.id,
    )


def _session_only_calls(d) -> list[tuple[str, str, dict | None]]:
    return [
        # Users
        ("GET", "/api/users/", None),
        ("POST", "/api/users/", {
            "email": "new.person@example.com", "full_name": "New Person",
            "password": "Fixture-Person-2026!", "role": "admin",
        }),
        # SMTP settings
        ("GET", "/api/smtp-configs/", None),
        ("POST", "/api/smtp-configs/", {
            "name": "Other mail", "host": "smtp2.invalid", "port": 587, "username": "other",
            "password": "fixture-smtp-secret", "from_email": "other@example.com", "from_name": "Other",
        }),
        ("PUT", f"/api/smtp-configs/{d.smtp_id}", {"name": "Renamed"}),
        ("POST", f"/api/smtp-configs/{d.smtp_id}/activate", None),
        ("POST", "/api/smtp-configs/test", {"id": d.smtp_id, "to": "someone@example.com"}),
        ("POST", "/api/smtp-configs/test-template", {
            "id": d.smtp_id, "to": "someone@example.com", "template_name": "invoice_email",
        }),
        ("DELETE", f"/api/smtp-configs/{d.smtp_id}", None),
        # Marketplace sync across every company
        ("POST", "/api/marketplace/sync-all", None),
        # Companies
        ("POST", "/api/company/companies", _company_payload("Via Key")),
        ("POST", f"/api/company/select/{d.company_b}", None),
        ("POST", f"/api/company/select/{d.company_a}", None),
        # API keys
        ("GET", "/api/api-keys/", None),
        ("POST", "/api/api-keys/", {
            "name": "Second key",
            "expires_at": (datetime.now(timezone.utc) + timedelta(days=30)).isoformat(),
        }),
        ("DELETE", f"/api/api-keys/{d.key_id}", None),
        # The creator's own account
        ("POST", "/api/auth/change-password", {
            "current_password": OWNER_PASSWORD, "new_password": "Fixture-Changed-2026!",
        }),
        ("PUT", "/api/auth/me/first-invoice-tour", {"status": "skipped"}),
        ("GET", "/api/oauth/grants", None),
    ]


def _call_ids():
    stub = SimpleNamespace(smtp_id="{smtp_id}", company_a="{own}", company_b="{other}", key_id="{key_id}")
    return [f"{m} {p}" for m, p, _ in _session_only_calls(stub)]


@pytest.mark.parametrize("call_index", range(len(_call_ids())), ids=_call_ids())
def test_api_key_is_refused_on_session_only_route(client, deployment, call_index):
    method, path, body = _session_only_calls(deployment)[call_index]
    kwargs = {"json": body} if body is not None else {}
    response = client.request(method, path, headers=deployment.key, **kwargs)
    assert response.status_code == 403, f"{deployment.mode} {method} {path}: {response.status_code} {response.text}"


def test_refused_api_key_calls_change_nothing(client, db_session, deployment):
    for method, path, body in _session_only_calls(deployment):
        kwargs = {"json": body} if body is not None else {}
        client.request(method, path, headers=deployment.key, **kwargs)

    db_session.expire_all()
    assert db_session.query(User).count() == 1
    assert db_session.query(CompanyProfile).count() == 2
    assert [k.id for k in db_session.query(ApiKey).all()] == [deployment.key_id]
    smtp = db_session.query(SMTPConfig).one()
    assert (smtp.id, smtp.name) == (deployment.smtp_id, "Office mail")
    owner = db_session.query(User).filter(User.id == deployment.owner_id).one()
    assert owner.active_company_id == deployment.owner_selection
    assert pwd_context.verify(OWNER_PASSWORD, owner.hashed_password)


@pytest.mark.parametrize("method, path", [
    ("GET", "/api/backups/"),
    ("GET", "/api/backups/schedule"),
    ("POST", "/api/backups/create"),
])
def test_backups_refuse_an_api_key(client, deployment, method, path):
    # The backup routes accept only a session token, so a key is not even a login there.
    response = client.request(method, path, headers=deployment.key)
    assert response.status_code == 401, response.text


def test_a_signed_in_session_still_reaches_the_admin_routes(client, deployment):
    s = deployment.session
    assert OWNER_EMAIL in {u["email"] for u in _ok(client.get("/api/users/", headers=s))}
    assert [c["id"] for c in _ok(client.get("/api/smtp-configs/", headers=s))] == [deployment.smtp_id]
    assert len(_ok(client.get("/api/api-keys/", headers={**s, "X-Company-Id": str(deployment.company_a)}))) == 1
    assert _ok(client.post(f"/api/company/select/{deployment.company_b}", headers=s))["active_company_id"] == deployment.company_b
    listed = _ok(client.get("/api/company/companies", headers=s))
    assert {c["id"] for c in listed} == {deployment.company_a, deployment.company_b}
    me = _ok(client.get("/api/auth/me", headers=s))
    assert me["can_manage_platform"] is True


def test_api_key_still_works_in_its_own_company(client, deployment):
    k = deployment.key
    ledgers = _ok(client.get("/api/ledgers/", headers=k))
    assert deployment.ledger in {row["id"] for row in ledgers["items"]}
    _ok(client.post("/api/ledgers/", json=_ledger_payload("Made With Key"), headers=k))
    assert _ok(client.get("/api/company/", headers=k))["id"] == deployment.company_a
    assert _ok(client.get("/api/api-keys/verify", headers=k)) == {"valid": True, "company_id": deployment.company_a}


def test_api_key_lists_only_its_own_company(client, deployment):
    # Single tenant lists every company to a session; a key sees its own only.
    listed = _ok(client.get("/api/company/companies", headers=deployment.key))
    assert [(c["id"], c["is_active"]) for c in listed] == [(deployment.company_a, True)]

    named_b = _ok(client.get(
        "/api/company/companies", headers={**deployment.key, "X-Company-Id": str(deployment.company_b)},
    ))
    assert [(c["id"], c["is_active"]) for c in named_b] == [(deployment.company_a, True)]


def test_api_key_cannot_reach_another_company(client, deployment):
    other = {**deployment.key, "X-Company-Id": str(deployment.company_b)}
    assert client.get("/api/ledgers/", headers=other).status_code == 403
    assert client.get("/api/company/", headers=other).status_code == 403


def test_whoami_for_an_api_key_reports_its_company_and_no_platform_access(client, deployment):
    me = _ok(client.get("/api/auth/me", headers=deployment.key))
    assert me["email"] == OWNER_EMAIL
    assert me["active_company_id"] == deployment.company_a
    assert me["company_role"] == "admin"
    assert me["can_manage_platform"] is False
