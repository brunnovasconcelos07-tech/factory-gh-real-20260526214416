from collections import defaultdict, deque
from ipaddress import ip_address, ip_network
from threading import Lock
from time import time

from fastapi import Request
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import JSONResponse

from app.config import settings


class SlidingWindowRateLimiter:
    def __init__(self, limit: int, window_seconds: int):
        self.limit = max(1, limit)
        self.window_seconds = max(1, window_seconds)
        self._buckets: dict[str, deque[float]] = defaultdict(deque)
        self._lock = Lock()

    def allow(self, key: str) -> bool:
        now = time()
        window_start = now - self.window_seconds
        with self._lock:
            bucket = self._buckets[key]
            while bucket and bucket[0] <= window_start:
                bucket.popleft()
            if len(bucket) >= self.limit:
                return False
            bucket.append(now)
            return True


class SecurityMiddleware(BaseHTTPMiddleware):
    def __init__(self, app):
        super().__init__(app)
        self.exempt_paths = set(settings.rate_limit_exempt_paths_list)
        self.allowlist = _compile_networks(settings.ip_allowlist_entries)
        self.denylist = _compile_networks(settings.ip_denylist_entries)
        self.rate_limiter = (
            SlidingWindowRateLimiter(settings.rate_limit_requests, settings.rate_limit_window_seconds)
            if settings.rate_limit_enabled
            else None
        )

    async def dispatch(self, request: Request, call_next):
        client_ip = _resolve_client_ip(request)

        if _matches_networks(client_ip, self.denylist):
            return JSONResponse(status_code=403, content={"detail": "IP blocked"})

        if self.allowlist and not _matches_networks(client_ip, self.allowlist):
            return JSONResponse(status_code=403, content={"detail": "IP not allowed"})

        if self.rate_limiter and request.url.path not in self.exempt_paths:
            bucket_key = f"{client_ip}:{request.url.path}"
            if not self.rate_limiter.allow(bucket_key):
                return JSONResponse(status_code=429, content={"detail": "Too many requests"})

        response = await call_next(request)
        _apply_security_headers(response)
        return response


def _resolve_client_ip(request: Request) -> str:
    if settings.trust_proxy_headers:
        xff = request.headers.get("x-forwarded-for")
        if xff:
            return xff.split(",")[0].strip()
    return request.client.host if request.client else "127.0.0.1"


def _compile_networks(raw_entries: list[str]) -> list:
    compiled = []
    for entry in raw_entries:
        value = entry.strip()
        if not value:
            continue
        try:
            if "/" in value:
                compiled.append(ip_network(value, strict=False))
            else:
                suffix = "128" if ":" in value else "32"
                compiled.append(ip_network(f"{value}/{suffix}", strict=False))
        except ValueError:
            continue
    return compiled


def _matches_networks(ip_text: str, networks: list) -> bool:
    if not networks:
        return False
    try:
        target = ip_address(ip_text)
    except ValueError:
        return False
    return any(target in network for network in networks)


def _apply_security_headers(response) -> None:
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "same-origin"
    response.headers["Permissions-Policy"] = "geolocation=(), microphone=(), camera=()"
    response.headers["Cache-Control"] = "no-store"
    response.headers["Cross-Origin-Resource-Policy"] = "same-site"
    response.headers["Content-Security-Policy"] = "default-src 'none'; frame-ancestors 'none'"
