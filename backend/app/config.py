from functools import cached_property

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", case_sensitive=False, extra="ignore")

    app_name: str = "Factory GH Real Test"
    app_env: str = "development"

    database_url: str = "postgresql+psycopg://postgres:postgres@localhost:5432/factory_gh_real_test"

    jwt_secret: str = "change-me"
    jwt_algorithm: str = "HS256"
    jwt_expires_in: str = "8h"
    jwt_issuer: str = "factory-gh-real-20260526214416-backend"
    jwt_audience: str = "factory-gh-real-20260526214416-clients"

    trusted_hosts: str = "127.0.0.1,localhost"
    cors_allowed_origins: str = "http://127.0.0.1:5173,http://localhost:5173,http://127.0.0.1:5174,http://localhost:5174"
    trust_proxy_headers: bool = False
    ip_allowlist: str = ""
    ip_denylist: str = ""
    factory_manifest_enabled: bool = False
    enable_docs_in_production: bool = False

    rate_limit_enabled: bool = True
    rate_limit_requests: int = 120
    rate_limit_window_seconds: int = 60
    rate_limit_exempt_paths: str = "/health"

    login_max_attempts: int = 5
    login_window_seconds: int = 300
    login_lockout_seconds: int = 900

    require_mfa_for_privileged: bool = True
    privileged_mfa_totp_secret: str = ""
    mfa_totp_step_seconds: int = 30
    mfa_totp_window: int = 1

    @field_validator("app_env")
    @classmethod
    def validate_app_env(cls, value: str) -> str:
        normalized = value.strip().lower()
        if normalized not in {"development", "staging", "production"}:
            raise ValueError("app_env must be development, staging or production")
        return normalized

    @cached_property
    def is_production(self) -> bool:
        return self.app_env == "production"

    @cached_property
    def trusted_hosts_list(self) -> list[str]:
        return _split_csv(self.trusted_hosts, fallback=["127.0.0.1", "localhost"])

    @cached_property
    def cors_allowed_origins_list(self) -> list[str]:
        return _split_csv(self.cors_allowed_origins, fallback=["http://127.0.0.1:5173"])

    @cached_property
    def ip_allowlist_entries(self) -> list[str]:
        return _split_csv(self.ip_allowlist)

    @cached_property
    def ip_denylist_entries(self) -> list[str]:
        return _split_csv(self.ip_denylist)

    @cached_property
    def rate_limit_exempt_paths_list(self) -> list[str]:
        return _split_csv(self.rate_limit_exempt_paths, fallback=["/health"])


def _split_csv(raw: str, fallback: list[str] | None = None) -> list[str]:
    values = [item.strip() for item in raw.split(",") if item.strip()]
    return values if values else (fallback or [])


settings = Settings()
