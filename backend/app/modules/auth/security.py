from datetime import UTC, datetime, timedelta
import base64
import hashlib
import hmac
import re
import secrets
import struct
import time

from jose import JWTError, jwt

from app.config import settings


HASH_ITERATIONS = 210_000
_DURATION_PATTERN = re.compile(r"^\s*(\d+)\s*([smhd])\s*$", re.IGNORECASE)
_BASE32_REGEX = re.compile(r"^[A-Z2-7]+=*$")


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, HASH_ITERATIONS)
    return f"pbkdf2_sha256${HASH_ITERATIONS}${base64.b64encode(salt).decode()}${base64.b64encode(digest).decode()}"


def verify_password(password: str, password_hash: str) -> bool:
    try:
        algorithm, iterations, salt, expected = password_hash.split("$", 3)
        if algorithm != "pbkdf2_sha256":
            return False
        digest = hashlib.pbkdf2_hmac(
            "sha256",
            password.encode("utf-8"),
            base64.b64decode(salt),
            int(iterations),
        )
        return secrets.compare_digest(base64.b64encode(digest).decode(), expected)
    except (ValueError, TypeError):
        return False


def create_access_token(subject: str, role: str, mfa_verified: bool = False) -> str:
    now = datetime.now(UTC)
    expires_at = now + _parse_duration(settings.jwt_expires_in)
    claims = {
        "sub": subject,
        "role": role,
        "mfa": bool(mfa_verified),
        "iss": settings.jwt_issuer,
        "aud": settings.jwt_audience,
        "iat": now,
        "nbf": now,
        "exp": expires_at,
    }
    return jwt.encode(claims, settings.jwt_secret, algorithm=settings.jwt_algorithm)


def decode_access_token(token: str) -> dict:
    try:
        return jwt.decode(
            token,
            settings.jwt_secret,
            algorithms=[settings.jwt_algorithm],
            issuer=settings.jwt_issuer,
            audience=settings.jwt_audience,
            options={
                "verify_exp": True,
                "verify_sub": True,
            },
        )
    except JWTError as error:
        raise ValueError("Invalid token") from error


def verify_privileged_totp(code: str, secret: str, step_seconds: int, window: int = 1) -> bool:
    normalized_code = code.strip()
    if not normalized_code.isdigit():
        return False
    digits = len(normalized_code)
    if digits < 6 or digits > 8:
        return False

    secret_value = secret.replace(" ", "").strip().upper()
    if not _BASE32_REGEX.fullmatch(secret_value):
        return False

    try:
        key = base64.b32decode(secret_value, casefold=True)
    except (ValueError, TypeError):
        return False

    interval = max(step_seconds, 30)
    counter = int(time.time() // interval)
    for offset in range(-max(window, 0), max(window, 0) + 1):
        candidate = _hotp(key, counter + offset, digits)
        if secrets.compare_digest(candidate, normalized_code):
            return True
    return False


def _hotp(key: bytes, counter: int, digits: int) -> str:
    message = struct.pack(">Q", counter)
    digest = hmac.new(key, message, hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    truncated = struct.unpack(">I", digest[offset : offset + 4])[0] & 0x7FFFFFFF
    code = truncated % (10**digits)
    return f"{code:0{digits}d}"


def _parse_duration(raw: str) -> timedelta:
    match = _DURATION_PATTERN.fullmatch(raw or "")
    if not match:
        return timedelta(hours=8)
    value = int(match.group(1))
    unit = match.group(2).lower()
    if unit == "s":
        return timedelta(seconds=value)
    if unit == "m":
        return timedelta(minutes=value)
    if unit == "h":
        return timedelta(hours=value)
    return timedelta(days=value)
