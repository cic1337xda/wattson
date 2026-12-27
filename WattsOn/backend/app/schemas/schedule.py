from typing import Literal
from pydantic import BaseModel, Field


class CreateScheduleRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=120)
    target_type: Literal["channel", "room", "all"]
    target_index: int | None = Field(default=None, ge=0, le=5)
    action: Literal["ON", "OFF"]
    time_myt: str = Field(..., pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    days_of_week: list[int] = Field(default=[0, 1, 2, 3, 4, 5, 6], min_length=1, max_length=7)


class ToggleScheduleRequest(BaseModel):
    enabled: bool
