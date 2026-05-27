from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from starlette.middleware.trustedhost import TrustedHostMiddleware

from app.config import settings
from app.modules.registry import register_module_routers
from app.security_middleware import SecurityMiddleware


docs_enabled = not settings.is_production or settings.enable_docs_in_production
app = FastAPI(
    title=settings.app_name,
    docs_url="/docs" if docs_enabled else None,
    redoc_url="/redoc" if docs_enabled else None,
    openapi_url="/openapi.json" if docs_enabled else None,
)

app.add_middleware(TrustedHostMiddleware, allowed_hosts=settings.trusted_hosts_list)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_allowed_origins_list,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-Requested-With"],
)
app.add_middleware(SecurityMiddleware)

register_module_routers(app)


@app.get("/health")
def health():
    return {"ok": True, "service": settings.app_name}


@app.get("/factory")
def factory_manifest():
    if not settings.factory_manifest_enabled:
        raise HTTPException(status_code=404, detail="Not found")
    return {
        "app_name": "Factory GH Real Test",
        "slug": "factory-gh-real-20260526214416",
        "modules": "auth, plans, students, payments",
        "permissions": "auth.login, auth.manage, plans.read, plans.write, students.read, students.write, payments.read, payments.write",
    }
