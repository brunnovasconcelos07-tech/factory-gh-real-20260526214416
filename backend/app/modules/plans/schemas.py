from decimal import Decimal

from pydantic import BaseModel, Field


class PlanCreate(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    price: Decimal = Field(gt=0)
    duration_days: int = Field(gt=0, default=30)


class PlanUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=120)
    price: Decimal | None = Field(default=None, gt=0)
    duration_days: int | None = Field(default=None, gt=0)
    is_active: bool | None = None


class PlanRead(BaseModel):
    id: int
    name: str
    price: Decimal
    duration_days: int
    is_active: bool

    class Config:
        from_attributes = True
