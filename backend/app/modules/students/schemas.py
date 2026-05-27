from pydantic import BaseModel, EmailStr, Field


class StudentCreate(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    email: EmailStr | None = None
    phone: str | None = Field(default=None, max_length=40)
    plan_id: int | None = None


class StudentUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=120)
    email: EmailStr | None = None
    phone: str | None = Field(default=None, max_length=40)
    plan_id: int | None = None
    is_active: bool | None = None


class StudentRead(BaseModel):
    id: int
    name: str
    email: EmailStr | None
    phone: str | None
    plan_id: int | None
    is_active: bool

    class Config:
        from_attributes = True
