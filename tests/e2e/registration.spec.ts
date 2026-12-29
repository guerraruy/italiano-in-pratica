import { expect, test, type Page } from "@playwright/test";
import { combineChunks, createChunks } from "@supabase/ssr";
import { observeEmailCallback, openLearnerAuthFixture } from "../fixtures/learner-auth";
import { accountIt } from "../../lib/strings/account-it";
let fixture: Awaited<ReturnType<typeof openLearnerAuthFixture>>;
test.use({ trace: "off" }); // Captured confirmation links and POST bodies are credentials.
test.beforeAll(async () => { fixture = await openLearnerAuthFixture(); });
test.afterAll(async () => { await fixture?.close(); });
async function bounds(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  for (const control of await page.locator("a:not(.skip-link),button,input").all()) {
    if (!await control.isVisible()) continue;
    const box = (await control.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44); expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  }
}
async function signIn(page: Page, identity: { email: string; password: string }) {
  await page.goto("/account/accedi");
  await page.getByLabel("Indirizzo email").fill(identity.email);
  await page.getByLabel("Password", { exact: true }).fill(identity.password);
  await page.getByRole("button", { name: "Accedi", exact: true }).click();
  await expect(page).toHaveURL("/account");
}
async function practice(page: Page) {
  await page.goto("/esercizi"); await expect(page.getByRole("heading", { name: "Scegli un esercizio" })).toBeVisible();
  await page.goto("/catalogo/ripasso-sintetico/1");
  const verbs = page.getByRole("group", { name: "Verbi", exact: true });
  await verbs.getByRole("checkbox", { name: "Tutti", exact: true }).uncheck();
  await verbs.getByRole("checkbox", { name: "andare", exact: true }).check();
  const tenses = page.getByRole("group", { name: "Tempi verbali", exact: true });
  await tenses.getByRole("checkbox", { name: "Tutti", exact: true }).uncheck();
  await tenses.getByRole("checkbox", { name: "presente", exact: true }).check();
  const start = page.waitForResponse("**/api/attempts/start");
  await page.getByRole("button", { name: "Inizia il test", exact: true }).click();
  const attempt = await (await start).json(); expect(attempt.questions).toHaveLength(6);
  expect(JSON.stringify(attempt)).not.toMatch(/acceptedAnswers|correctOptionId|explanation/);
  for (let index = 0; index < 6; index++) {
    await page.getByLabel(/^La tua risposta alla domanda \d+$/).fill("risposta sintetica");
    if (index < 5) await page.getByRole("button", { name: "Successiva", exact: true }).click();
  }
  await page.getByRole("button", { name: "Correggi il test" }).click();
  await expect(page.getByRole("heading", { name: "Correzioni", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Riprova", exact: true }).click();
  await expect(page.getByLabel("La tua risposta alla domanda 1", { exact: true })).toHaveValue("");
  await page.getByRole("button", { name: "Abbandona il test", exact: true }).click();
  await page.getByRole("button", { name: "Abbandona e torna ai gruppi" }).click();
  await expect(page).toHaveURL(/\/catalogo\/categorie\/conjugation$/);
}

test("registration: captured Italian verification, pending session, refresh, public practice and logout", async ({ page, context }, info) => {
  test.setTimeout(60000);
  const input = fixture.credentials();
  await page.goto("/registrati");
  await page.getByRole("button", { name: "Registrati", exact: true }).click();
  await expect(page.getByRole("main").getByRole("alert")).toBeFocused();
  await expect(page.getByText(accountIt.invalidEmail, { exact: true })).toBeVisible();
  await page.getByLabel("Indirizzo email").fill(input.email);
  await page.getByLabel("Password", { exact: true }).fill(input.password);
  await page.getByLabel("Conferma password").fill("non-coincide");
  await page.getByRole("button", { name: "Registrati", exact: true }).click();
  await expect(page.getByText(accountIt.mismatch)).toBeVisible();
  await page.getByLabel("Conferma password").fill(input.password);
  await bounds(page);
  expect(await page.getByLabel("Password", { exact: true }).evaluate(e => getComputedStyle(e).fontSize)).toBe("16px");
  await page.getByRole("button", { name: "Registrati", exact: true }).focus();
  await page.keyboard.press("Tab"); await page.keyboard.press("Shift+Tab");
  expect(await page.getByRole("button", { name: "Registrati", exact: true }).evaluate(e => getComputedStyle(e).outlineStyle)).toBe("solid");
  await page.screenshot({ path: info.outputPath("registration.png"), fullPage: true });
  await page.getByRole("button", { name: "Registrati", exact: true }).click();
  await expect(page).toHaveURL("/verifica-email");
  await expect(page.getByRole("status")).toContainText("Se la registrazione può essere completata");
  const mail = await fixture.confirmation(input.email);
  await page.goto("/account/accedi");
  await page.getByLabel("Indirizzo email").fill(input.email); await page.getByLabel("Password", { exact: true }).fill(input.password);
  await page.getByRole("button", { name: "Accedi", exact: true }).click();
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(accountIt.credentials);
  await practice(page); // unverified visitor retains every public action
  const callbackRequests = observeEmailCallback(page, mail.link);
  await page.goto(mail.link);
  await expect(page).toHaveURL("/account?verifica=ok");
  expect(callbackRequests()).toEqual([
    { method: "GET", cleanUrl: true, tokenInHeaders: false, tokenInBody: false },
    { method: "POST", cleanUrl: true, tokenInHeaders: false, tokenInBody: true },
  ]);
  await expect(page.getByText(accountIt.status.pending, { exact: true })).toBeVisible();
  const accountMenu = page.getByRole("banner").getByRole("button", { name: "Menu", exact: true });
  if (await accountMenu.isVisible()) await accountMenu.click();
  await expect(page.getByRole("navigation").getByRole("link", { name: "Il mio account" })).toBeVisible();
  if (await accountMenu.isVisible()) await page.keyboard.press("Escape");
  expect((await page.request.get("/api/admin/quizzes")).status()).toBe(403);
  await bounds(page); await page.screenshot({ path: info.outputPath("pending.png"), fullPage: true });
  const cookies = (await context.cookies()).filter(c => /^sb-.+-auth-token(?:\.\d+)?$/.test(c.name));
  expect(cookies.length).toBeGreaterThan(0);
  for (const cookie of cookies) { expect(cookie.httpOnly).toBe(true); expect(cookie.sameSite).toBe("Lax"); }
  const key = cookies[0].name.replace(/\.\d+$/, "");
  const encoded = await combineChunks(key, name => cookies.find(c => c.name === name)?.value);
  expect(encoded?.startsWith("base64-")).toBe(true);
  const session = JSON.parse(Buffer.from(encoded!.slice(7), "base64url").toString()); session.expires_at = 1;
  for (const cookie of cookies) await context.clearCookies({ name: cookie.name });
  await context.addCookies(createChunks(key, `base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}`).map(chunk => ({ ...cookies[0], ...chunk })));
  await page.goto("/account"); await expect(page.getByText(accountIt.status.pending)).toBeVisible();
  const updatedCookies = await context.cookies();
  const updated = await combineChunks(key, name => updatedCookies.find(c => c.name === name)?.value);
  expect(updated?.startsWith("base64-")).toBe(true);
  expect(JSON.parse(Buffer.from(updated!.slice(7), "base64url").toString()).expires_at).toBeGreaterThan(Date.now()/1000);
  await practice(page);
  await page.goto("/account"); await page.getByRole("button", { name: "Esci", exact: true }).click();
  await expect(page).toHaveURL("/account/accedi");
  await signIn(page, input); await page.reload(); await expect(page.getByText(accountIt.status.pending)).toBeVisible();
  await page.goto(mail.link); await expect(page).toHaveURL("/verifica-email?esito=errore");
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(accountIt.invalidLink);
});

test("registration: all trusted statuses retain public practice and deny administration", async ({ page }) => {
  test.setTimeout(90000);
  for (const status of ["approved", "rejected", "suspended"] as const) {
    const user = await fixture.identity("student", status);
    await signIn(page, user);
    await expect(page.getByText(accountIt.status[status], { exact: true })).toBeVisible();
    expect((await page.request.get("/api/admin/quizzes")).status()).toBe(403);
    await bounds(page);
    await practice(page);
    await page.goto("/account"); await page.getByRole("button", { name: "Esci", exact: true }).click();
    await expect(page).toHaveURL("/account/accedi");
  }
});

test("registration: unsafe callback and invalid tokens show safe Italian feedback", async ({ page }) => {
  for (const suffix of [`?token_hash=${"a".repeat(64)}&type=email`, `#token_hash=${"a".repeat(64)}&type=email&next=https://evil.example`, `#token_hash=${"b".repeat(64)}&type=email`]) {
    await page.goto(`/auth/conferma${suffix}`);
    await expect(page).toHaveURL("/verifica-email?esito=errore");
    await expect(page.getByRole("main").getByRole("alert")).toHaveText(accountIt.invalidLink);
    await expect(page.getByRole("link", { name: "Continua a esercitarti" })).toBeVisible();
  }
});
