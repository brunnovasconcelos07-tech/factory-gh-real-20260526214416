from fastapi import APIRouter, Query
from sqlalchemy import or_, select
from datetime import UTC, datetime

from app.dependencies import DbSession
from app.http_errors import not_found
from app.modules.auth.dependencies import OwnerOrAdminUser
from app.modules.payments.models import Payment
from app.modules.payments.schemas import PaymentCreate, PaymentRead
from app.modules.plans.models import Plan
from app.modules.students.models import Student
from app.pagination import paginate

router = APIRouter(prefix="/payments", tags=["payments"])


@router.get("", response_model=list[PaymentRead])
def list_payments(db: DbSession, _: OwnerOrAdminUser):
    return db.scalars(select(Payment).order_by(Payment.created_at.desc())).all()


@router.get("/search")
def search_payments(
    db: DbSession,
    _: OwnerOrAdminUser,
    q: str | None = Query(default=None, max_length=80),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
):
    query = select(Payment)
    if q:
        term = f"%{q.strip()}%"
        query = query.where(or_(Payment.method.ilike(term), Payment.status.ilike(term)))
    query = query.order_by(Payment.created_at.desc())
    return paginate(db, query, page, page_size)


@router.post("", response_model=PaymentRead, status_code=201)
def create_payment(payload: PaymentCreate, db: DbSession, _: OwnerOrAdminUser):
    if not db.get(Student, payload.student_id):
        not_found("Student")
    if payload.plan_id and not db.get(Plan, payload.plan_id):
        not_found("Plan")
    payment = Payment(**payload.model_dump(), paid_at=datetime.now(UTC) if payload.status == "paid" else None)
    db.add(payment)
    db.commit()
    db.refresh(payment)
    return payment


@router.get("/{payment_id}", response_model=PaymentRead)
def get_payment(payment_id: int, db: DbSession, _: OwnerOrAdminUser):
    payment = db.get(Payment, payment_id)
    if not payment:
        not_found("Payment")
    return payment


@router.patch("/{payment_id}/cancel", response_model=PaymentRead)
def cancel_payment(payment_id: int, db: DbSession, _: OwnerOrAdminUser):
    payment = db.get(Payment, payment_id)
    if not payment:
        not_found("Payment")
    payment.status = "cancelled"
    payment.paid_at = None
    db.commit()
    db.refresh(payment)
    return payment
