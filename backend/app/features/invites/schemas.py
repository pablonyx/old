from datetime import datetime
from typing import Optional

from pydantic import BaseModel, EmailStr

from backend.app.features.users.schemas import Role


class InviteBase(BaseModel):
    email: EmailStr
    role: Role = Role.member


class InviteCreate(InviteBase):
    organization_id: int


class InviteAccept(BaseModel):
    token: str


class InviteRead(InviteBase):
    id: int
    organization_id: int
    token: str
    expires_at: datetime
    accepted_at: Optional[datetime] = None
    created_at: datetime

    class Config:
        from_attributes = True
