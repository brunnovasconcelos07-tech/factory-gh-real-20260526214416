from threading import Lock
from time import time

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import func, select

from app.config import settings
from app.dependencies import DbSession
from app.http_errors import conflict
from app.modules.auth.dependencies import CurrentUser, get_optional_user
from app.modules.auth.models import User
from app.modules.auth.schemas import LoginRequest, TokenResponse, UserCreate, UserRead
from app.modules.auth.security import create_access_token, hash_password, verify_password, verify_privileged_totp

router = APIRouter(prefix="/auth", tags=["auth"])


class LoginGuard:
    def __init__(self):
        self._state: dict[str, dict[str, float | list[float]]] = {}
        self._lock = Lock()

    def is_locked(self, key: str) -> bool:
        now = time()
        with self._lock:
            entry = self._state.get(key)
            if not entry:
                return False
            locked_until = float(entry.get("locked_until", 0))
            if locked_until <= now:
                entry["locked_until"] = 0
                return False
            return True

    def register_failure(self, key: str) -> None:
        now = time()
        window_start = now - settings.login_window_seconds
        with self._lock:
            entry = self._state.setdefault(key, {"fails": [], "locked_until": 0})
            fails = [timestamp for timestamp in entry["fails"] if timestamp >= window_start]
            fails.append(now)
            entry["fails"] = fails
            if len(fails) >= settings.login_max_attempts:
                entry["locked_until"] = now + settings.login_lockout_seconds
                entry["fails"] = []

    def register_success(self, key: str) -> None:
        with self._lock:
            if key in self._state:
                self._state.pop(key, None)


login_guard = LoginGuard()


@router.post("/register", response_model=UserRead, status_code=201)
def register(payload: UserCreate, db: DbSession, current_user: User | None = Depends(get_optional_user)):
    has_users = bool(db.scalar(select(func.count(User.id))))
    if has_users:
        if current_user is None or current_user.role not in {"owner", "admin"}:
            raise HTTPException(status_code=403, detail="Only owner/admin can create users")
        if settings.require_mfa_for_privileged and not bool(getattr(current_user, "_token_mfa", False)):
            raise HTTPException(status_code=401, detail="MFA required for privileged role")

    existing = db.scalar(select(User).where(User.email == payload.email))
    if existing:
        conflict("Email already registered")

    user = User(
        name=payload.name,
        email=str(payload.email),
        password_hash=hash_password(payload.password),
        role=payload.role,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


@router.post("/login", response_model=TokenResponse)
def login(payload: LoginRequest, request: Request, db: DbSession):
    client_ip = _resolve_client_ip(request)
    guard_key = f"{payload.email.lower()}@{client_ip}"
    if login_guard.is_locked(guard_key):
        raise HTTPException(status_code=429, detail="Too many login attempts. Try again later.")

    user = db.scalar(select(User).where(User.email == payload.email, User.is_active.is_(True)))
    if not user or not verify_password(payload.password, user.password_hash):
        login_guard.register_failure(guard_key)
        raise HTTPException(status_code=401, detail="Invalid credentials")

    privileged_role = user.role in {"owner", "admin"}
    mfa_verified = False
    if settings.require_mfa_for_privileged and privileged_role:
        secret = settings.privileged_mfa_totp_secret.strip()
        if not secret:
            raise HTTPException(status_code=503, detail="Privileged MFA is required but not configured")
        if not payload.mfa_code:
            login_guard.register_failure(guard_key)
            raise HTTPException(status_code=401, detail="MFA code required")
        if not verify_privileged_totp(
            payload.mfa_code,
            secret=secret,
            step_seconds=settings.mfa_totp_step_seconds,
            window=settings.mfa_totp_window,
        ):
            login_guard.register_failure(guard_key)
            raise HTTPException(status_code=401, detail="Invalid MFA code")
        mfa_verified = True

    login_guard.register_success(guard_key)
    return TokenResponse(access_token=create_access_token(str(user.id), user.role, mfa_verified=mfa_verified), user=user)


@router.get("/me", response_model=UserRead)
def me(current_user: CurrentUser):
    return current_user


def _resolve_client_ip(request: Request) -> str:
    if settings.trust_proxy_headers:
        xff = request.headers.get("x-forwarded-for")
        if xff:
            return xff.split(",")[0].strip()
    return request.client.host if request.client else "127.0.0.1"
