from datetime import datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, Field


PaymentMethod = Literal["cash", "pix", "debit", "credit"]
PaymentStatus = Literal["pending", "paid", "cancelled"]


class PaymentCreate(BaseModel):
    student_id: int = Field(gt=0)
    plan_id: int | None = Field(default=None, gt=0)
    amount: Decimal = Field(gt=0)
    method: PaymentMethod
    status: PaymentStatus = "paid"


class PaymentRead(BaseModel):
    id: int
    student_id: int
    plan_id: int | None
    amount: Decimal
    method: str
    status: str
    paid_at: datetime | None

    class Config:
        from_attributes = True
