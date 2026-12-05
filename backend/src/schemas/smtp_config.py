from datetime import datetime
from typing import Annotated, Literal
from pydantic import BaseModel, EmailStr, Field, StringConstraints


# Check trimmed metadata against the database limits; passwords stay untouched.
_SmtpName = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)
]
_SmtpText = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=255)
]


class SmtpConfigCreate(BaseModel):
    name: _SmtpName
    host: _SmtpText
    port: int = Field(ge=1, le=65535)
    username: _SmtpText
    password: str = Field(min_length=1)
    from_email: EmailStr = Field(max_length=255)
    from_name: _SmtpText
    use_starttls: bool = True


class SmtpConfigUpdate(BaseModel):
    name: _SmtpName | None = None
    host: _SmtpText | None = None
    port: int | None = Field(default=None, ge=1, le=65535)
    username: _SmtpText | None = None
    password: str | None = None
    from_email: EmailStr | None = Field(default=None, max_length=255)
    from_name: _SmtpText | None = None
    use_starttls: bool | None = None


class SmtpConfigTest(BaseModel):
    id: int
    to: EmailStr


class SmtpConfigTestTemplate(BaseModel):
    id: int
    to: EmailStr
    template_name: Literal["invoice_email", "payment_reminder", "ledger_statement"]


class SmtpConfigResponse(BaseModel):
    id: int
    name: str
    host: str
    port: int
    username: str
    from_email: str
    from_name: str
    use_starttls: bool
    created_at: datetime
    updated_at: datetime
    is_active: bool

    class Config:
        from_attributes = True
