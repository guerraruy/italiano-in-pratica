import { expect, test, type Page } from "@playwright/test";
import { observeEmailCallback, openLearnerAuthFixture } from "../fixtures/learner-auth";
import { recoveryMail } from "../fixtures/recovery-mail";
// Recovery links are credentials: never retain request traces containing them.
test.use({ trace: "off" });
let f: Awaited<ReturnType<typeof openLearnerAuthFixture>>;
test.beforeAll(async () => { f = await openLearnerAuthFixture(); });
test.afterAll(async () => { await f?.close(); });
async function bounds(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  for (const control of await page.locator('main input,main button,main a').all()) {
    if (!await control.isVisible()) continue;
    const box = (await control.boundingBox())!; expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  }
  for (const input of await page.locator('main input').all()) expect(await input.evaluate(e => parseFloat(getComputedStyle(e).fontSize))).toBeGreaterThanOrEqual(16);
}
test("password-recovery: Italian delivery, reset, login and unchanged pending rules", async ({ page }) => {
  test.setTimeout(90000);
  const identity = await f.identity("student", "pending");
  for (const path of ["/accedi", "/account/accedi"]) {
    await page.goto(path); await expect(page.getByRole("link", { name: "Password dimenticata?" })).toBeVisible(); await bounds(page);
  }
  await page.getByRole("link", { name: "Password dimenticata?" }).click();
  await expect(page.getByRole("heading", { name: "Recupera la password" })).toBeVisible(); await bounds(page);
  await page.screenshot({ path: test.info().outputPath("request.png"), fullPage: true });
  await page.getByLabel("Indirizzo email").fill(identity.email);
  await page.getByRole("button", { name: "Invia le istruzioni" }).click();
  await expect(page.getByRole("main").getByRole("status")).toContainText("Se esiste un account");
  const link = await recoveryMail(identity.email);
  // Real mail opens from another site; an in-app goto misses redirect-chain cookie rules.
  const mailbox = "https://mail.example.invalid/recovery";
  await page.route(mailbox, route => route.fulfill({ contentType: "text/html", body:
    `<html lang="it"><a href="${link.replaceAll("&", "&amp;")}">Scegli una nuova password</a></html>` }));
  await page.goto(mailbox);
  const callbackRequests = observeEmailCallback(page, link);
  await page.getByRole("link", { name: "Scegli una nuova password" }).click();
  await expect(page).toHaveURL(/\/nuova-password$/);
  expect(callbackRequests()).toEqual([
    { method: "GET", cleanUrl: true, tokenInHeaders: false, tokenInBody: false },
    { method: "POST", cleanUrl: true, tokenInHeaders: false, tokenInBody: true },
  ]);
  await expect(page.getByLabel("Nuova password", { exact: true })).toBeVisible();
  const proof = (await page.context().cookies()).find(cookie => cookie.name === "__Host-iip-recovery");
  expect(proof?.sameSite).toBe("Lax");
  expect(proof?.httpOnly).toBe(true);
  expect(proof?.secure).toBe(true);
  await expect(page.getByRole("heading", { name: "Scegli una nuova password" })).toBeVisible(); await bounds(page);
  await page.screenshot({ path: test.info().outputPath("reset.png"), fullPage: true });
  const password = "Nuova-sintetica-" + Date.now();
  await page.getByLabel("Nuova password", { exact: true }).fill(password);
  await page.getByLabel("Conferma la nuova password").fill("non-coincide");
  await page.getByRole("button", { name: "Salva la nuova password" }).click();
  await expect(page.getByRole("main").getByRole("status")).toBeFocused();
  await page.getByLabel("Conferma la nuova password").fill(password);
  await page.getByRole("button", { name: "Salva la nuova password" }).click();
  await expect(page).toHaveURL(/\/account\/accedi\?password=aggiornata$/);
  await expect(page.getByRole("status")).toContainText("Password aggiornata");
  await page.getByLabel("Indirizzo email").fill(identity.email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Accedi", exact: true }).click();
  await expect(page).toHaveURL(/\/account$/);
  await expect(page.getByText("La tua richiesta è in attesa di approvazione.", { exact: false })).toBeVisible();
  const row = (await f.db.query("select role,approval_status from public.profiles where id=$1", [identity.id])).rows[0];
  expect(row).toEqual({ role: "student", approval_status: "pending" });
  await page.goto("/admin"); await expect(page.getByRole("main").getByRole("alert")).toContainText("permessi");
  await page.goto("/auth/recupera?token_hash=invalid&type=recovery");
  await expect(page.getByRole("main").getByRole("alert")).toContainText("collegamento non è valido");
});
