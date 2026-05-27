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


def http_json(method: str, url: str, payload: dict[str, Any] | None = None, token: str | None = None):
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"

    request = urllib.request.Request(url=url, method=method, data=data, headers=headers)
    try:
        with urllib.request.urlopen(request) as response:
            raw = response.read().decode("utf-8") if response.length is None or response.length > 0 else ""
            body = json.loads(raw) if raw else None
            return response.status, body
    except urllib.error.HTTPError as error:
        raw = error.read().decode("utf-8")
        try:
            body = json.loads(raw) if raw else None
        except json.JSONDecodeError:
            body = {"detail": raw}
        return error.code, body


def assert_status(label: str, expected: int, status: int, body: Any):
    if status != expected:
        raise AssertionError(f"[{label}] expected {expected}, got {status}. body={body}")
    print(f"[ok] {label}: {status}")


def login(base_url: str, email: str, password: str, mfa_code: str | None = None):
    payload = {"email": email, "password": password}
    if mfa_code:
        payload["mfa_code"] = mfa_code
    return http_json("POST", f"{base_url}/auth/login", payload)


def resolve_owner_token(base_url: str, owner_email: str, owner_password: str, mfa_secret: str | None):
    status, body = login(base_url, owner_email, owner_password)
    if status == 200:
        print("[ok] owner login without MFA challenge")
        return body["access_token"]

    detail = str((body or {}).get("detail", ""))
    if status in {401, 503} and "MFA" in detail.upper():
        if not mfa_secret:
            raise AssertionError("Owner login requires MFA. Provide --mfa-secret for smoke test.")
        mfa_code = generate_totp(mfa_secret)
        status, body = login(base_url, owner_email, owner_password, mfa_code=mfa_code)
        assert_status("owner login with MFA", 200, status, body)
        return body["access_token"]

    raise AssertionError(f"Owner login failed unexpectedly: status={status}, body={body}")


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


def run(base_url: str, owner_email: str, owner_password: str, mfa_secret: str | None):
    suffix = int(time.time())
    owner_token = resolve_owner_token(base_url, owner_email, owner_password, mfa_secret)

    status, body = http_json("GET", f"{base_url}/health")
    assert_status("health", 200, status, body)

    status, body = http_json("GET", f"{base_url}/plans")
    assert_status("plans without token", 401, status, body)

    coach_user_email = f"coach.{suffix}@factoryapp.com"
    coach_user_password = "Coach#2026!"
    status, body = http_json(
        "POST",
        f"{base_url}/auth/register",
        {"name": f"Coach User {suffix}", "email": coach_user_email, "password": coach_user_password, "role": "coach"},
        owner_token,
    )
    assert_status("register coach user", 201, status, body)

    status, body = login(base_url, coach_user_email, coach_user_password)
    assert_status("coach login", 200, status, body)
    coach_token = body["access_token"]

    status, body = http_json("GET", f"{base_url}/students", token=coach_token)
    assert_status("coach can list students", 200, status, body)
    status, body = http_json("GET", f"{base_url}/payments", token=coach_token)
    assert_status("coach blocked on payments", 403, status, body)

    plan_name = f"Plano Integracao {suffix}"
    status, body = http_json(
        "POST",
        f"{base_url}/plans",
        {"name": plan_name, "price": 199.9, "duration_days": 30},
        owner_token,
    )
    assert_status("create plan", 201, status, body)
    plan_id = body["id"]

    status, body = http_json(
        "PATCH",
        f"{base_url}/plans/{plan_id}",
        {"price": 209.9},
        owner_token,
    )
    assert_status("update plan", 200, status, body)

    student_name = f"Aluno Integracao {suffix}"
    status, body = http_json(
        "POST",
        f"{base_url}/students",
        {"name": student_name, "email": f"aluno.{suffix}@factoryapp.com", "phone": "11999999999", "plan_id": plan_id},
        coach_token,
    )
    assert_status("create student", 201, status, body)
    student_id = body["id"]

    status, body = http_json(
        "PATCH",
        f"{base_url}/students/{student_id}",
        {"phone": "11888888888"},
        coach_token,
    )
    assert_status("update student", 200, status, body)

    status, body = http_json(
        "POST",
        f"{base_url}/coaches",
        {"name": f"Coach Integracao {suffix}", "email": f"coach.entity.{suffix}@factoryapp.com", "specialization": "Forca"},
        owner_token,
    )
    assert_status("create coach entity", 201, status, body)
    coach_id = body["id"]

    workout_name = f"Treino Integracao {suffix}"
    status, body = http_json(
        "POST",
        f"{base_url}/workouts",
        {"name": workout_name, "student_id": student_id, "coach_id": coach_id, "notes": "Inicial"},
        coach_token,
    )
    assert_status("create workout", 201, status, body)
    workout_id = body["id"]

    status, body = http_json(
        "PATCH",
        f"{base_url}/workouts/{workout_id}",
        {"notes": "Atualizado"},
        coach_token,
    )
    assert_status("update workout", 200, status, body)

    status, body = http_json(
        "POST",
        f"{base_url}/attendance/check-in",
        {"student_id": student_id},
        coach_token,
    )
    assert_status("attendance check-in", 201, status, body)

    status, body = http_json(
        "POST",
        f"{base_url}/payments",
        {"student_id": student_id, "plan_id": plan_id, "amount": 209.9, "method": "pix", "status": "paid"},
        owner_token,
    )
    assert_status("create payment", 201, status, body)
    payment_id = body["id"]

    status, body = http_json("PATCH", f"{base_url}/payments/{payment_id}/cancel", token=owner_token)
    assert_status("cancel payment", 200, status, body)

    status, body = http_json("GET", f"{base_url}/plans/search?q=Integracao&page=1&page_size=5", token=owner_token)
    assert_status("plans search", 200, status, body)
    status, body = http_json("GET", f"{base_url}/students/search?q=Integracao&page=1&page_size=5", token=coach_token)
    assert_status("students search", 200, status, body)
    status, body = http_json("GET", f"{base_url}/coaches/search?q=Integracao&page=1&page_size=5", token=coach_token)
    assert_status("coaches search", 200, status, body)
    status, body = http_json("GET", f"{base_url}/workouts/search?q=Integracao&page=1&page_size=5", token=coach_token)
    assert_status("workouts search", 200, status, body)
    status, body = http_json("GET", f"{base_url}/attendance/search?student_id={student_id}&page=1&page_size=5", token=coach_token)
    assert_status("attendance search", 200, status, body)
    status, body = http_json("GET", f"{base_url}/payments/search?q=cancelled&page=1&page_size=5", token=owner_token)
    assert_status("payments search", 200, status, body)

    print("Smoke test completed.")


def main():
    parser = argparse.ArgumentParser(description="Academy App Factory backend integration smoke test")
    parser.add_argument("--base-url", default="http://127.0.0.1:8012")
    parser.add_argument("--owner-email", default="admin@powergym.com")
    parser.add_argument("--owner-password", default="Admin#2026!")
    parser.add_argument("--mfa-secret", default="")
    args = parser.parse_args()
    run(
        args.base_url.rstrip("/"),
        args.owner_email,
        args.owner_password,
        args.mfa_secret.strip() or None,
    )


if __name__ == "__main__":
    main()
