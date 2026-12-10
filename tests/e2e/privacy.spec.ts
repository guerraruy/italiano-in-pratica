import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { openHistoryFixture } from "../fixtures/history";
import { privacyIt as t } from "../../lib/strings/privacy-it";
let fixture: Awaited<ReturnType<typeof openHistoryFixture>>;
test.beforeAll(async () => { fixture = await openHistoryFixture(); });
test.afterAll(async () => { await fixture?.close(); });
async function signIn(page: Page, user: { email: string; password: string }) {
  await page.goto("/account/accedi"); await page.getByLabel("Indirizzo email").fill(user.email);
  await page.getByLabel("Password", { exact: true }).fill(user.password); await page.getByRole("button", { name: "Accedi", exact: true }).click();
  await expect(page).toHaveURL("/account");
}
async function bounds(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  for (const element of await page.getByRole("main").locator("a,button,input").all()) {
    if (!await element.isVisible()) continue;
    const box = (await element.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44); expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x+box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  }
}
test("privacy: public notice, approved contact/retention, links and no false completion", async ({ page }, info) => {
  await page.goto("/privacy");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(t.title);
  await expect(page.getByRole("main").getByRole("link", { name: t.email })).toHaveAttribute("href", `mailto:${t.email}`);
  await expect(page.getByRole("main")).toContainText("Ruy Guerra");
  const approvalRecord = readFileSync("PRIVACY_REVIEW.md", "utf8");
  const approvedNotice = approvalRecord.split("#### Informativa sulla privacy\n\n")[1].split("\n\n**Fonti per l’approvazione.**")[0];
  const sections = page.getByRole("main").locator("article section");
  const approvedSections = approvedNotice.split("\n\n");
  await expect(sections).toHaveCount(approvedSections.length);
  for (const [index, section] of approvedSections.entries()) {
    const [, title, ...paragraph] = section.split("**");
    await expect(sections.nth(index).getByRole("heading", { level: 2 })).toHaveText(title);
    await expect(sections.nth(index).locator("p")).toHaveText(paragraph.join("").replaceAll("*", "").trim());
  }
  expect(await page.getByRole("main").textContent()).not.toMatch(/GDPR.certificat|Partita IVA|DPO|sede legale/);
  await bounds(page); await page.screenshot({ path: info.outputPath("privacy.png"), fullPage: true });
  await page.goto("/registrati"); await expect(page.getByRole("main").getByRole("link", { name: t.title })).toHaveAttribute("href", "/privacy");
  await expect(page.getByRole("contentinfo").getByRole("link", { name: t.title })).toHaveAttribute("href", "/privacy");
  await page.goto("/account/eliminato"); await expect(page.getByRole("heading", { level: 1 })).toHaveText("Verifica dell’eliminazione");
  await page.goto("/account/elimina"); await expect(page.getByRole("main").getByRole("alert")).toContainText("account studente");
  await expect(page.getByLabel(t.password)).toHaveCount(0);
});
test("privacy: every student status erases only its own account and returns to public practice", async ({ page, context }, info) => {
  test.setTimeout(120000);
  for (const status of ["pending", "approved", "rejected", "suspended"]) {
    await context.clearCookies();
    const user = await fixture.identity("student", status), saved = await fixture.saved(user.id);
    await signIn(page, user);
    await page.getByRole("main").getByRole("link", { name: t.erase, exact: true }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(t.erase);
    await expect(page.getByText(t.warning)).toBeVisible();
    await bounds(page);
    expect(await page.getByLabel(t.password).evaluate(e => getComputedStyle(e).fontSize)).toBe("16px");
    await page.getByRole("button", { name: t.submit }).click();
    await expect(page.getByRole("main").getByRole("alert")).toBeFocused();
    await expect(page.getByRole("main").getByRole("alert")).toHaveText(t.invalid);
    await page.getByLabel(t.password).fill(user.password); await page.getByLabel(t.confirmation).fill("ELIMINA");
    await page.getByRole("button", { name: t.submit }).focus(); await page.keyboard.press("Tab"); await page.keyboard.press("Shift+Tab");
    expect(await page.getByRole("button", { name: t.submit }).evaluate(e => getComputedStyle(e).outlineStyle)).toBe("solid");
    if (status === "approved") await page.screenshot({ path: info.outputPath("erasure.png"), fullPage: true });
    await page.getByRole("button", { name: t.submit }).click();
    await expect(page).toHaveURL("/account/eliminato");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(t.completed);
    await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
    await expect(page.getByRole("main").getByRole("status")).toHaveText(t.completedDetail);
    expect((await fixture.db.query("select id from auth.users where id=$1", [user.id])).rowCount).toBe(0);
    expect((await fixture.db.query("select attempt_id from public.attempt_answers where attempt_id=$1", [saved])).rowCount).toBe(0);
    await bounds(page);
    await page.goto("/account/attivita"); await expect(page).toHaveURL("/account/accedi");
    await page.goto("/account/eliminato"); await page.getByRole("link", { name: "Continua a esercitarti", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Scegli un esercizio" })).toBeVisible();
  }
});
test("privacy: interrupted confirmation recovers after reload without repeating password", async ({ page }) => {
  const user = await fixture.identity("student"); await signIn(page, user); await page.goto("/account/elimina");
  let interrupted = false;
  await page.route("**/api/account/erase", async route => {
    if (route.request().postDataJSON()?.action === "complete" && !interrupted) { interrupted = true; await route.abort(); }
    else await route.continue();
  });
  await page.getByLabel(t.password).fill(user.password); await page.getByLabel(t.confirmation).fill("ELIMINA");
  await page.getByRole("button", { name: t.submit }).click();
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(t.unavailable);
  expect((await fixture.db.query("select user_id from private.account_erasure_requests where user_id=$1", [user.id])).rowCount).toBe(1);
  await page.reload(); await expect(page.getByLabel(t.password)).toHaveCount(0);
  await page.getByLabel(t.confirmation).fill("ELIMINA"); await page.getByRole("button", { name: t.resume }).click();
  await expect(page).toHaveURL("/account/eliminato"); await expect(page.getByRole("heading", { level: 1 })).toHaveText(t.completed);
});
test("privacy: administrator has no self-service action and cannot prepare erasure", async ({ page }) => {
  const admin = await fixture.identity(); await signIn(page, admin);
  await expect(page.getByRole("link", { name: t.erase, exact: true })).toHaveCount(0);
  await page.goto("/account/elimina"); await expect(page.getByLabel(t.password)).toHaveCount(0);
  expect((await page.request.post("/api/account/erase", { headers: { origin: "http://127.0.0.1:3100" }, data: { action: "prepare", password: admin.password, confirmation: "ELIMINA" } })).status()).toBe(403);
  expect((await fixture.db.query("select id from auth.users where id=$1", [admin.id])).rowCount).toBe(1);
});
test("privacy: a lost receipt restores fresh authentication and safely reuses the pending request", async ({ page, context }) => {
  const user = await fixture.identity("student"); await signIn(page, user); await page.goto("/account/elimina");
  let removed = false;
  await page.route("**/api/account/erase", async route => {
    if (route.request().postDataJSON()?.action === "complete" && !removed) {
      removed = true;
      await route.abort();
    } else await route.continue();
  });
  await page.getByLabel(t.password).fill(user.password); await page.getByLabel(t.confirmation).fill("ELIMINA");
  await page.getByRole("button", { name: t.submit }).click();
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(t.unavailable);
  // Clear the real cookie jar before a new request, rather than trying to
  // override the browser's forbidden Cookie header on an intercepted request.
  await context.clearCookies({ name: /^(?:__Host-)?iip-erasure$/ });
  await page.getByLabel(t.confirmation).fill("ELIMINA");
  await page.getByRole("button", { name: t.resume }).click();
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(t.expired);
  await expect(page.getByLabel(t.password)).toBeVisible();
  const pending = (await fixture.db.query("select id from private.account_erasure_requests where user_id=$1", [user.id])).rows;
  expect(pending).toHaveLength(1);
  await page.getByLabel(t.password).fill(user.password); await page.getByLabel(t.confirmation).fill("ELIMINA");
  await page.getByRole("button", { name: t.submit }).click();
  await expect(page).toHaveURL("/account/eliminato"); await expect(page.getByRole("heading", { level: 1 })).toHaveText(t.completed);
  expect((await fixture.db.query("select id from private.account_erasure_requests where id=$1", [pending[0].id])).rowCount).toBe(0);
});
