from fastapi import APIRouter, Query
from sqlalchemy import select

from app.dependencies import DbSession
from app.http_errors import not_found
from app.modules.auth.dependencies import CurrentUser, OwnerOrAdminUser
from app.modules.plans.models import Plan
from app.modules.plans.schemas import PlanCreate, PlanRead, PlanUpdate
from app.pagination import paginate

router = APIRouter(prefix="/plans", tags=["plans"])


@router.get("", response_model=list[PlanRead])
def list_plans(db: DbSession, _: CurrentUser):
    return db.scalars(select(Plan).order_by(Plan.name)).all()


@router.get("/search")
def search_plans(
    db: DbSession,
    _: CurrentUser,
    q: str | None = Query(default=None, max_length=120),
    active_only: bool = True,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
):
    query = select(Plan)
    if active_only:
        query = query.where(Plan.is_active.is_(True))
    if q:
        query = query.where(Plan.name.ilike(f"%{q.strip()}%"))
    query = query.order_by(Plan.name)
    return paginate(db, query, page, page_size)


@router.post("", response_model=PlanRead, status_code=201)
def create_plan(payload: PlanCreate, db: DbSession, _: OwnerOrAdminUser):
    plan = Plan(**payload.model_dump())
    db.add(plan)
    db.commit()
    db.refresh(plan)
    return plan


@router.get("/{plan_id}", response_model=PlanRead)
def get_plan(plan_id: int, db: DbSession, _: CurrentUser):
    plan = db.get(Plan, plan_id)
    if not plan:
        not_found("Plan")
    return plan


@router.patch("/{plan_id}", response_model=PlanRead)
def update_plan(plan_id: int, payload: PlanUpdate, db: DbSession, _: OwnerOrAdminUser):
    plan = db.get(Plan, plan_id)
    if not plan:
        not_found("Plan")
    for key, value in payload.model_dump(exclude_unset=True).items():
        setattr(plan, key, value)
    db.commit()
    db.refresh(plan)
    return plan


@router.delete("/{plan_id}", response_model=PlanRead)
def delete_plan(plan_id: int, db: DbSession, _: OwnerOrAdminUser):
    plan = db.get(Plan, plan_id)
    if not plan:
        not_found("Plan")
    plan.is_active = False
    db.commit()
    db.refresh(plan)
    return plan
