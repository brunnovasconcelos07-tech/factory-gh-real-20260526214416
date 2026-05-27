from typing import Annotated, Callable

from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.config import settings
from app.dependencies import DbSession
from app.modules.auth.models import User
from app.modules.auth.security import decode_access_token


auth_scheme = HTTPBearer(auto_error=False)


def _resolve_user(credentials: HTTPAuthorizationCredentials | None, db: Session) -> User | None:
    if credentials is None:
        return None
    payload = decode_access_token(credentials.credentials)
    subject = payload.get("sub")
    if subject is None:
        return None
    user = db.get(User, int(subject))
    if not user or not user.is_active:
        return None
    setattr(user, "_token_mfa", bool(payload.get("mfa")))
    return user


def get_optional_user(
    db: DbSession,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(auth_scheme)],
) -> User | None:
    try:
        return _resolve_user(credentials, db)
    except (ValueError, TypeError):
        return None


def get_current_user(
    db: DbSession,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(auth_scheme)],
) -> User:
    try:
        user = _resolve_user(credentials, db)
    except (ValueError, TypeError):
        user = None
    if user is None:
        raise HTTPException(status_code=401, detail="Authentication required")
    return user


CurrentUser = Annotated[User, Depends(get_current_user)]


def require_roles(*roles: str) -> Callable:
    def _dependency(current_user: CurrentUser) -> User:
        if current_user.role not in roles:
            raise HTTPException(status_code=403, detail="Insufficient permissions")
        if settings.require_mfa_for_privileged and current_user.role in {"owner", "admin"}:
            if not bool(getattr(current_user, "_token_mfa", False)):
                raise HTTPException(status_code=401, detail="MFA required for privileged role")
        return current_user

    return _dependency


OwnerOrAdminUser = Annotated[User, Depends(require_roles("owner", "admin"))]
StaffUser = Annotated[User, Depends(require_roles("owner", "admin", "coach"))]
