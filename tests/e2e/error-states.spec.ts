import { expect, test, type Page } from "@playwright/test";
import { createHmac } from "node:crypto";
import { openAdminAuthFixture } from "../fixtures/admin-auth";
import { accountIt } from "../../lib/strings/account-it";
let fixture: Awaited<ReturnType<typeof openAdminAuthFixture>>;
test.beforeAll(async () => { fixture = await openAdminAuthFixture(); });
test.afterAll(async () => { await fixture?.close(); });
async function bounds(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  for (const button of await page.getByRole("button").all()) {
    if (!await button.isVisible()) continue;
    const box = (await button.boundingBox())!; expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  }
}
test("error-states: signup quota/outage feedback is Italian, focused and retryable", async ({ page }, info) => {
  await page.goto("/registrati");
  await page.getByLabel("Indirizzo email").fill("synthetic@example.invalid");
  await page.getByLabel("Password", { exact: true }).fill("una-password-lunga");
  await page.getByLabel("Conferma password").fill("una-password-lunga");
  for (const [status, message] of [[429, accountIt.limited], [503, accountIt.unavailable]] as const) {
    await page.route("**/api/auth/signup", route => route.fulfill({ status, headers: { "Retry-After": "30" }, json: { error: "PRIVATE_PROVIDER_DETAIL" } }), { times: 1 });
    await page.getByRole("button", { name: "Registrati", exact: true }).click();
    const alert = page.getByRole("main").getByRole("alert");
    await expect(alert).toHaveText(message); await expect(alert).toBeFocused();
    await expect(page.getByLabel("Indirizzo email")).toHaveValue("synthetic@example.invalid");
    await bounds(page); await page.screenshot({ path: info.outputPath(`signup-${status}.png`), fullPage: true });
    await page.keyboard.press("Tab"); await expect(page.getByRole("button", { name: "Registrati", exact: true })).toBeFocused();
    expect(await page.getByRole("button", { name: "Registrati", exact: true }).evaluate(e => getComputedStyle(e).outlineStyle)).toBe("solid");
  }
});
test("error-states: start/grading failures retain answers and a real retry still grades", async ({ page }, info) => {
  await page.goto("/catalogo/articoli/1");
  await page.route("**/api/attempts/start", r => r.fulfill({ status: 429, json: { error: "Hai effettuato troppe richieste. Riprova tra poco." }, headers: { "Retry-After": "30" } }), { times: 1 });
  await page.getByRole("button", { name: "Inizia il test", exact: true }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("troppe richieste");
  await bounds(page); await page.screenshot({ path: info.outputPath("start-429.png"), fullPage: true });
  await page.getByRole("button", { name: "Inizia il test", exact: true }).click();
  for (let i = 1; i <= 2; i++) {
    await page.getByLabel(`La tua risposta alla domanda ${i}`, { exact: true }).fill("risposta sintetica");
    if (i === 1) await page.getByRole("button", { name: "Successiva", exact: true }).click();
  }
  await page.getByRole("button", { name: "Vai al riepilogo" }).click();
  for (const status of [429, 503]) {
    await page.route("**/api/attempts/submit", r => r.fulfill({ status, json: { error: status === 429 ? "Hai effettuato troppe richieste. Riprova tra poco." : "Il servizio è temporaneamente non disponibile. Riprova tra poco." } }), { times: 1 });
    await page.getByRole("button", { name: "Conferma e invia il test", exact: true }).click();
    await expect(page.getByRole("main").getByRole("alert")).toContainText(/riprova/i);
    await expect(page.getByRole("heading", { name: "Correzioni", exact: true })).toHaveCount(0);
    await bounds(page); await page.screenshot({ path: info.outputPath(`grading-${status}.png`), fullPage: true });
  }
  await page.getByRole("button", { name: "Conferma e invia il test", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Correzioni", exact: true })).toBeVisible();
});
test("error-states: actual database user quota returns 429 without privilege or audit changes", async ({ page }) => {
  const admin = await fixture.identity();
  const origin = "http://127.0.0.1:3100";
  expect((await page.request.post("/api/auth/login", { headers: { origin }, data: { email: admin.email, password: admin.password } })).status()).toBe(200);
  const bucket = createHmac("sha256", Buffer.from(process.env.ATTEMPT_SIGNING_SECRET!, "hex")).update(`iip-abuse-v1\0admin:user\0${admin.id}`).digest("hex");
  const before = (await fixture.db.query("select count(*)::int n from public.account_approval_events where actor_id=$1", [admin.id])).rows[0].n;
  try {
    await fixture.db.query("insert into private.abuse_counters values($1,3600,floor(extract(epoch from now())/3600)*3600,300,now()+interval '1 day')", [bucket]);
    const response = await page.request.post(`/api/admin/students/${admin.id}`, { headers: { origin }, data: { role: "student", score: 100 } });
    expect(response.status()).toBe(429); expect(Number(response.headers()["retry-after"])).toBeGreaterThan(0);
    expect(await response.text()).not.toContain(bucket);
    expect((await fixture.db.query("select role from public.profiles where id=$1", [admin.id])).rows[0].role).toBe("admin");
    expect((await fixture.db.query("select count(*)::int n from public.account_approval_events where actor_id=$1", [admin.id])).rows[0].n).toBe(before);
  } finally { await fixture.db.query("delete from private.abuse_counters where bucket=$1", [bucket]); }
});
