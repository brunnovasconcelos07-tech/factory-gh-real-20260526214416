from fastapi import APIRouter, Query
from sqlalchemy import or_, select

from app.dependencies import DbSession
from app.http_errors import not_found
from app.modules.auth.dependencies import StaffUser
from app.modules.plans.models import Plan
from app.modules.students.models import Student
from app.modules.students.schemas import StudentCreate, StudentRead, StudentUpdate
from app.pagination import paginate

router = APIRouter(prefix="/students", tags=["students"])


@router.get("", response_model=list[StudentRead])
def list_students(db: DbSession, _: StaffUser):
    return db.scalars(select(Student).order_by(Student.name)).all()


@router.get("/search")
def search_students(
    db: DbSession,
    _: StaffUser,
    q: str | None = Query(default=None, max_length=180),
    active_only: bool = True,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
):
    query = select(Student)
    if active_only:
        query = query.where(Student.is_active.is_(True))
    if q:
        term = f"%{q.strip()}%"
        query = query.where(or_(Student.name.ilike(term), Student.email.ilike(term), Student.phone.ilike(term)))
    query = query.order_by(Student.name)
    return paginate(db, query, page, page_size)


@router.post("", response_model=StudentRead, status_code=201)
def create_student(payload: StudentCreate, db: DbSession, _: StaffUser):
    if payload.plan_id and not db.get(Plan, payload.plan_id):
        not_found("Plan")
    student = Student(**payload.model_dump())
    db.add(student)
    db.commit()
    db.refresh(student)
    return student


@router.get("/{student_id}", response_model=StudentRead)
def get_student(student_id: int, db: DbSession, _: StaffUser):
    student = db.get(Student, student_id)
    if not student:
        not_found("Student")
    return student


@router.patch("/{student_id}", response_model=StudentRead)
def update_student(student_id: int, payload: StudentUpdate, db: DbSession, _: StaffUser):
    student = db.get(Student, student_id)
    if not student:
        not_found("Student")
    if payload.plan_id and not db.get(Plan, payload.plan_id):
        not_found("Plan")
    for key, value in payload.model_dump(exclude_unset=True).items():
        setattr(student, key, value)
    db.commit()
    db.refresh(student)
    return student


@router.delete("/{student_id}", response_model=StudentRead)
def delete_student(student_id: int, db: DbSession, _: StaffUser):
    student = db.get(Student, student_id)
    if not student:
        not_found("Student")
    student.is_active = False
    db.commit()
    db.refresh(student)
    return student
