import { expect, test, type APIRequestContext } from "@playwright/test";
import { createHmac } from "node:crypto";

const apiBaseUrl = process.env.E2E_API_URL ?? "http://127.0.0.1:8012";
const adminEmail = process.env.E2E_ADMIN_EMAIL ?? "admin@powergym.com";
const adminPassword = process.env.E2E_ADMIN_PASSWORD ?? "Admin#2026!";
const adminMfaSecret = process.env.E2E_MFA_SECRET?.trim() || "";
const runId = Date.now().toString();
const createdPlanName = `Plano E2E ${runId}`;
const editedPlanName = `${createdPlanName} Editado`;

test.beforeAll(async ({ request }) => {
  const token = await loginApi(request);

  for (let index = 0; index < 11; index += 1) {
    const response = await request.post(`${apiBaseUrl}/plans`, {
      headers: { Authorization: `Bearer ${token}` },
      data: {
        name: `Plano Seed E2E ${runId}-${index}`,
        price: 49.9 + index,
        duration_days: 30 + (index % 3) * 15
      }
    });
    expect(response.ok()).toBeTruthy();
  }
});

test("login, criar/editar plano, busca e paginacao", async ({ page }) => {
  await page.goto("/");
  await page.getByPlaceholder("Email").fill(adminEmail);
  await page.getByPlaceholder("Senha").fill(adminPassword);
  if (adminMfaSecret) {
    await page.getByPlaceholder("Codigo MFA (opcional)").fill(generateTotp(adminMfaSecret));
  }
  await page.getByRole("button", { name: "Entrar" }).click();

  await expect(page.getByRole("heading", { name: "Painel administrativo" })).toBeVisible();

  await page.getByPlaceholder("Nome do plano").fill(createdPlanName);
  await page.getByPlaceholder("Preco").fill("199.90");
  await page.getByPlaceholder("Dias").fill("45");
  await page.getByRole("button", { name: "Criar" }).first().click();

  const createdRow = page.locator("tbody tr", { hasText: createdPlanName }).first();
  await expect(createdRow).toBeVisible();

  await createdRow.getByRole("button", { name: "Editar" }).click();
  await page.getByPlaceholder("Nome do plano").fill(editedPlanName);
  await page.getByRole("button", { name: "Salvar" }).first().click();

  const editedRow = page.locator("tbody tr", { hasText: editedPlanName }).first();
  await expect(editedRow).toBeVisible();

  await page.getByPlaceholder("Buscar por nome...").fill(editedPlanName);
  await page.getByRole("button", { name: "Buscar" }).click();
  await expect(page.locator("tbody tr", { hasText: editedPlanName }).first()).toBeVisible();

  await page.getByRole("button", { name: "Limpar" }).click();
  const nextButton = page.getByRole("button", { name: "Proxima" });
  await expect(nextButton).toBeEnabled();
  await nextButton.click();
  await expect(page.getByText(/Pagina 2 de/i)).toBeVisible();
});

async function loginApi(request: APIRequestContext): Promise<string> {
  const firstAttempt = await request.post(`${apiBaseUrl}/auth/login`, {
    data: { email: adminEmail, password: adminPassword }
  });

  if (firstAttempt.ok()) {
    const payload = (await firstAttempt.json()) as { access_token: string };
    return payload.access_token;
  }

  const errorPayload = (await firstAttempt.json().catch(() => ({}))) as { detail?: string };
  const requiresMfa = typeof errorPayload.detail === "string" && errorPayload.detail.toUpperCase().includes("MFA");
  if (!requiresMfa) {
    throw new Error(`Auth login failed: ${firstAttempt.status()} ${JSON.stringify(errorPayload)}`);
  }
  if (!adminMfaSecret) {
    throw new Error("E2E_MFA_SECRET is required because owner login demanded MFA.");
  }

  const secondAttempt = await request.post(`${apiBaseUrl}/auth/login`, {
    data: { email: adminEmail, password: adminPassword, mfa_code: generateTotp(adminMfaSecret) }
  });
  const secondPayload = (await secondAttempt.json().catch(() => ({}))) as { access_token?: string; detail?: string };
  if (!secondAttempt.ok() || !secondPayload.access_token) {
    throw new Error(`Auth login with MFA failed: ${secondAttempt.status()} ${JSON.stringify(secondPayload)}`);
  }
  return secondPayload.access_token;
}

function generateTotp(secret: string): string {
  const stepSeconds = Number(process.env.E2E_MFA_STEP_SECONDS ?? "30");
  const counter = Math.floor(Date.now() / 1000 / stepSeconds);
  return hotp(secret, counter, 6);
}

function hotp(secret: string, counter: number, digits: number): string {
  const key = decodeBase32(secret);
  const buffer = Buffer.alloc(8);
  buffer.writeBigUInt64BE(BigInt(counter), 0);
  const hmac = createHmac("sha1", key).update(buffer).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary = ((hmac[offset] & 0x7f) << 24) | ((hmac[offset + 1] & 0xff) << 16) | ((hmac[offset + 2] & 0xff) << 8) | (hmac[offset + 3] & 0xff);
  const otp = binary % 10 ** digits;
  return otp.toString().padStart(digits, "0");
}

function decodeBase32(input: string): Buffer {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const normalized = input.replace(/=+$/g, "").toUpperCase();
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];

  for (const char of normalized) {
    const index = alphabet.indexOf(char);
    if (index < 0) continue;
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }

  return Buffer.from(bytes);
}
