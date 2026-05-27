from datetime import UTC, datetime
from decimal import Decimal

from sqlalchemy import select

from app.database import SessionLocal
from app.modules.auth.models import User
from app.modules.auth.security import hash_password
from app.modules.attendance.models import Attendance
from app.modules.coaches.models import Coach
from app.modules.payments.models import Payment
from app.modules.plans.models import Plan
from app.modules.students.models import Student
from app.modules.workouts.models import Workout


def run_seed():
    db = SessionLocal()
    try:
        if db.scalar(select(User).where(User.email == "admin@powergym.com")):
            return

        user = User(
            name="Admin",
            email="admin@powergym.com",
            password_hash=hash_password("Admin#2026!"),
            role="owner",
        )
        plan = Plan(name="Mensal Premium", price=Decimal("149.90"), duration_days=30)
        coach = Coach(name="Coach Teste", email="coach@powergym.com", specialization="Hipertrofia")

        db.add_all([user, plan, coach])
        db.flush()

        student = Student(name="Aluno Teste", email="aluno@powergym.com", phone="11999999999", plan_id=plan.id)
        db.add(student)
        db.flush()

        workout = Workout(name="Treino A", student_id=student.id, coach_id=coach.id, notes="Base inicial")
        attendance = Attendance(student_id=student.id)
        payment = Payment(
            student_id=student.id,
            plan_id=plan.id,
            amount=Decimal("149.90"),
            method="pix",
            status="paid",
            paid_at=datetime.now(UTC),
        )

        db.add_all([workout, attendance, payment])
        db.commit()
    finally:
        db.close()


if __name__ == "__main__":
    run_seed()
