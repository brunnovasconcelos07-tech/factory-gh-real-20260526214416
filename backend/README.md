# Factory GH Real Test Backend

Backend FastAPI gerado pelo Academy App Factory.

## Rodar local

```bash
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
uvicorn app.main:app --reload
```

## Credenciais seed

```txt
email: admin@powergym.com
senha: Admin#2026!
```

## Segurança (fase 1-4)

- `trusted_hosts` habilitado
- CORS por allowlist
- rate limiting por IP e rota
- bloqueio/allowlist de IP por configuração
- headers de proteção HTTP
- lockout de login
- MFA TOTP obrigatório para `owner` e `admin` (configurável)
- docs OpenAPI desabilitadas por padrão em produção

## Smoke test de integracao

Com o backend no ar e seed executado:

```bash
python -m app.integration_smoke --base-url http://127.0.0.1:8012 --mfa-secret JBSWY3DPEHPK3PXP
```

## Smoke test de seguranca

```bash
python -m app.security_smoke --base-url http://127.0.0.1:8012 --mfa-secret JBSWY3DPEHPK3PXP
```
