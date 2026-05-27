import argparse
import base64
import hashlib
import hmac
import json
import struct
import time
import urllib.error
import urllib.request
from typing import Any


def http_json(method: str, url: str, payload: dict[str, Any] | None = None, token: str | None = None, headers: dict[str, str] | None = None):
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    request_headers = {"Content-Type": "application/json"}
    if token:
        request_headers["Authorization"] = f"Bearer {token}"
    if headers:
        request_headers.update(headers)

    request = urllib.request.Request(url=url, method=method, data=data, headers=request_headers)
    try:
        with urllib.request.urlopen(request) as response:
            raw = response.read().decode("utf-8") if response.length is None or response.length > 0 else ""
            if raw:
                try:
                    body = json.loads(raw)
                except json.JSONDecodeError:
                    body = {"raw": raw}
            else:
                body = None
            return response.status, body, dict(response.headers)
    except urllib.error.HTTPError as error:
        raw = error.read().decode("utf-8")
        try:
            body = json.loads(raw) if raw else None
        except json.JSONDecodeError:
            body = {"detail": raw}
        return error.code, body, dict(error.headers)


def assert_status(label: str, expected: int, status: int, body: Any):
    if status != expected:
        raise AssertionError(f"[{label}] expected {expected}, got {status}. body={body}")
    print(f"[ok] {label}: {status}")


def header_value(headers: dict[str, str], key: str) -> str | None:
    for current_key, value in headers.items():
        if current_key.lower() == key.lower():
            return value
    return None


def generate_totp(secret: str, digits: int = 6, step_seconds: int = 30) -> str:
    normalized = secret.replace(" ", "").strip().upper()
    key = base64.b32decode(normalized, casefold=True)
    counter = int(time.time() // step_seconds)
    message = struct.pack(">Q", counter)
    digest = hmac.new(key, message, hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    code_int = struct.unpack(">I", digest[offset : offset + 4])[0] & 0x7FFFFFFF
    code = code_int % (10**digits)
    return f"{code:0{digits}d}"


def run(
    base_url: str,
    owner_email: str,
    owner_password: str,
    mfa_secret: str,
    expected_login_max_attempts: int,
    rate_limit_probe_count: int,
):
    status, body, _ = http_json("GET", f"{base_url}/health")
    assert_status("health", 200, status, body)

    status, body, _ = http_json("GET", f"{base_url}/factory")
    assert_status("factory hidden", 404, status, body)

    status, body, _ = http_json("GET", f"{base_url}/docs")
    assert_status("docs hidden in prod", 404, status, body)

    status, body, headers = http_json(
        "OPTIONS",
        f"{base_url}/health",
        headers={
            "Origin": "http://127.0.0.1:5173",
            "Access-Control-Request-Method": "GET",
        },
    )
    assert_status("cors allowed origin preflight", 200, status, body)
    if header_value(headers, "Access-Control-Allow-Origin") != "http://127.0.0.1:5173":
        raise AssertionError("missing CORS allow origin for allowed host")
    print("[ok] cors allowed origin header")

    status, _, headers = http_json(
        "OPTIONS",
        f"{base_url}/health",
        headers={
            "Origin": "http://evil.local",
            "Access-Control-Request-Method": "GET",
        },
    )
    if status not in {200, 400}:
        raise AssertionError(f"unexpected status for disallowed CORS origin: {status}")
    if header_value(headers, "Access-Control-Allow-Origin") == "http://evil.local":
        raise AssertionError("disallowed origin was accepted by CORS")
    print("[ok] cors disallowed origin blocked")

    status, body, _ = http_json("POST", f"{base_url}/auth/login", {"email": owner_email, "password": owner_password})
    assert_status("owner login without mfa blocked", 401, status, body)

    mfa_code = generate_totp(mfa_secret)
    status, body, _ = http_json(
        "POST",
        f"{base_url}/auth/login",
        {"email": owner_email, "password": owner_password, "mfa_code": mfa_code},
    )
    assert_status("owner login with mfa", 200, status, body)
    owner_token = body["access_token"]

    for attempt in range(expected_login_max_attempts):
        status, body, _ = http_json("POST", f"{base_url}/auth/login", {"email": "blocked.user@factoryapp.com", "password": "Invalid#2026!"})
        assert_status(f"invalid login attempt {attempt + 1}", 401, status, body)

    status, body, _ = http_json("POST", f"{base_url}/auth/login", {"email": "blocked.user@factoryapp.com", "password": "Invalid#2026!"})
    assert_status("lockout after invalid attempts", 429, status, body)

    saw_rate_limit = False
    for _ in range(rate_limit_probe_count):
        status, _, _ = http_json("GET", f"{base_url}/plans")
        if status == 429:
            saw_rate_limit = True
            break
    if not saw_rate_limit:
        raise AssertionError("rate limit did not trigger during probe")
    print("[ok] rate limit trigger")

    status, body, _ = http_json("GET", f"{base_url}/payments", token=owner_token)
    assert_status("owner access with mfa token", 200, status, body)

    print("Security smoke test completed.")


def main():
    parser = argparse.ArgumentParser(description="Academy App Factory backend security smoke test")
    parser.add_argument("--base-url", default="http://127.0.0.1:8012")
    parser.add_argument("--owner-email", default="admin@powergym.com")
    parser.add_argument("--owner-password", default="Admin#2026!")
    parser.add_argument("--mfa-secret", required=True)
    parser.add_argument("--expected-login-max-attempts", type=int, default=5)
    parser.add_argument("--rate-limit-probe-count", type=int, default=300)
    args = parser.parse_args()

    run(
        base_url=args.base_url.rstrip("/"),
        owner_email=args.owner_email,
        owner_password=args.owner_password,
        mfa_secret=args.mfa_secret,
        expected_login_max_attempts=args.expected_login_max_attempts,
        rate_limit_probe_count=args.rate_limit_probe_count,
    )


if __name__ == "__main__":
    main()
