from pydantic import BaseModel, Field


class PairDeviceRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=120)
    mac_address: str = Field(..., min_length=11, max_length=32)


class SwitchCommandRequest(BaseModel):
    state: bool


class OverloadConfigRequest(BaseModel):
    overload_enabled: bool
    overload_limit_va: float = Field(..., ge=100.0, le=5000.0)


class RoomLockRequest(BaseModel):
    locked: bool
    reason: str = Field(default="Excessive energy consumption penalty", max_length=200)


class AdminRoleRequest(BaseModel):
    is_admin: bool


class AddAdminRequest(BaseModel):
    email: str = Field(..., min_length=5, max_length=255)
    full_name: str = Field(default="WattsOn Admin", min_length=2, max_length=120)
    password: str | None = Field(default=None, max_length=128)
