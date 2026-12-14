import { expect, test, type Page } from "@playwright/test";
import { openAdminAuthFixture } from "../fixtures/admin-auth";
import { accountIt } from "../../lib/strings/account-it";
let fixture: Awaited<ReturnType<typeof openAdminAuthFixture>>;
let admin: Awaited<ReturnType<typeof fixture.identity>>;
test.beforeAll(async () => { fixture = await openAdminAuthFixture(); admin = await fixture.identity(); });
test.afterAll(async () => {
  if (fixture) { await fixture.db.query("delete from public.account_approval_events where actor_id=$1", [admin.id]); await fixture.close(); }
});
async function login(page: Page, identity: { email: string; password: string }, isAdmin = true) {
  await page.goto(isAdmin ? "/accedi" : "/account/accedi");
  await page.getByLabel("Indirizzo email").fill(identity.email);
  await page.getByLabel("Password", { exact: true }).fill(identity.password);
  await page.getByRole("button", { name: "Accedi", exact: true }).click();
  await expect(page).toHaveURL(isAdmin ? "/admin" : "/account");
}
async function bounds(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  for (const c of await page.locator("main button,main select,main a").all()) {
    if (!await c.isVisible()) continue;
    const box = (await c.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44); expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  }
}
async function findStudent(page: Page, email: string) {
  const row = page.getByRole("article", { name: email, exact: true });
  // Other browser suites can register pending users concurrently. Traverse the
  // bounded queue rather than assuming this fixture happens to be on page one.
  for (let n = 0; n < 20; n++) {
    if (await row.count()) return row;
    const next = page.getByRole("button", { name: "Pagina successiva" });
    if (!await next.count()) break;
    const loaded = page.waitForResponse(r => r.url().includes("/api/admin/students?") && r.request().method() === "GET");
    await next.click(); await loaded; await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
  }
  await expect(row).toBeVisible(); return row;
}
async function filter(page: Page, value: string) {
  const loaded = page.waitForResponse(r => r.url().includes("/api/admin/students?") && r.request().method() === "GET");
  await page.getByLabel("Stato degli studenti").selectOption(value); await loaded;
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
}
async function confirm(page: Page) {
  const response = page.waitForResponse(r => /\/api\/admin\/students\/[\da-f-]+$/.test(r.url()) && r.request().method() === "POST");
  await page.getByRole("dialog").getByRole("button", { name: "Conferma", exact: true }).click();
  expect((await response).status()).toBe(200);
  await expect(page.getByRole("main").getByRole("status")).toHaveText("Stato dello studente aggiornato.");
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
  await expect(page.getByRole("main").getByRole("status")).toBeFocused();
}
test("account-approval: verified queue, confirmations, active session suspension and reactivation", async ({ page, browser }, info) => {
  test.setTimeout(90000);
  const student = await fixture.identity("student", "pending");
  const unverified = await fixture.identity("student", "pending", false);
  const learnerContext = await browser.newContext({ locale: "it-IT" }); const learner = await learnerContext.newPage();
  try {
    await login(learner, student, false);
    await expect(learner.getByText(accountIt.status.pending)).toBeVisible();
    await login(page, admin);
    await page.getByRole("navigation", { name: "Amministrazione" }).getByRole("link", { name: "Studenti" }).click();
    await expect(page.getByRole("region", { name: "Gestione studenti" })).toBeVisible();
    await expect(page.getByLabel("Stato degli studenti")).toHaveValue("pending");
    const unverifiedRow = await findStudent(page, unverified.email);
    await expect(unverifiedRow).toContainText("Email non verificata");
    await expect(unverifiedRow.getByRole("button", { name: "Approva", exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "Aggiorna la lista" }).click();
    await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
    // Reset pagination before finding a potentially earlier UUID.
    const first = page.getByRole("button", { name: "Torna alla prima pagina" }); if (await first.count()) { await first.click(); await expect(page.locator('[aria-busy="true"]')).toHaveCount(0); }
    const row = await findStudent(page, student.email);
    await expect(row).toContainText("Email verificata");
    await bounds(page);
    expect(await page.getByLabel("Stato degli studenti").evaluate(e => getComputedStyle(e).fontSize)).toBe("16px");
    const approve = row.getByRole("button", { name: "Approva", exact: true });
    await approve.focus(); await page.keyboard.press("Tab"); await page.keyboard.press("Shift+Tab");
    expect(await approve.evaluate(e => getComputedStyle(e).outlineStyle)).toBe("solid");
    await approve.click(); const dialog = page.getByRole("dialog", { name: "Approva lo studente?" });
    await expect(dialog).toContainText("il salvataggio dei nuovi risultati e la cronologia personale");
    await expect(dialog).not.toContainText("non vengono ancora salvati");
    await expect(dialog.getByRole("button", { name: "Annulla" })).toBeFocused();
    await page.keyboard.press("Shift+Tab"); await expect(dialog.getByRole("button", { name: "Conferma" })).toBeFocused();
    await page.keyboard.press("Tab"); await expect(dialog.getByRole("button", { name: "Annulla" })).toBeFocused();
    await page.keyboard.press("Escape"); await expect(approve).toBeFocused();
    await approve.click(); await bounds(page);
    await page.screenshot({ path: info.outputPath("approval-confirmation.png"), fullPage: true });
    await confirm(page);
    await learner.reload(); await expect(learner.getByText(accountIt.status.approved)).toBeVisible();
    await filter(page, "approved"); const approved = await findStudent(page, student.email);
    await approved.getByRole("button", { name: "Sospendi", exact: true }).click();
    await expect(page.getByRole("dialog")).toContainText("anche con una sessione già aperta");
    await confirm(page);
    await learner.reload(); await expect(learner.getByText(accountIt.status.suspended)).toBeVisible();
    expect((await learner.request.get("/api/admin/students")).status()).toBe(403);
    // The existing session can still start, finish, grade and retry public practice.
    await learner.goto("/catalogo/articoli/1");
    await learner.getByRole("button", { name: "Inizia il test", exact: true }).click();
    await learner.getByLabel("La tua risposta alla domanda 1", { exact: true }).fill("uno");
    await learner.getByRole("button", { name: "Successiva", exact: true }).click();
    await learner.getByLabel("La tua risposta alla domanda 2", { exact: true }).fill("uno");
    await learner.getByRole("button", { name: "Correggi il test" }).click();
    await expect(learner.getByRole("heading", { name: "Correzioni", exact: true })).toBeVisible();
    await learner.getByRole("button", { name: "Riprova", exact: true }).click();
    await expect(learner.getByLabel("La tua risposta alla domanda 1", { exact: true })).toHaveValue("");
    await filter(page, "suspended"); const suspended = await findStudent(page, student.email);
    await suspended.getByRole("button", { name: "Riattiva", exact: true }).click(); await confirm(page);
    await learner.goto("/account"); await expect(learner.getByText(accountIt.status.approved)).toBeVisible();
    await bounds(page); await page.screenshot({ path: info.outputPath("students-and-audit.png"), fullPage: true });
    const audit = (await fixture.db.query("select * from public.account_approval_events where applicant_id=$1 order by created_at", [student.id])).rows;
    expect(audit.map(e => [e.previous_status, e.new_status])).toEqual([["pending", "approved"], ["approved", "suspended"], ["suspended", "approved"]]);
    expect(audit.every(e => e.actor_id === admin.id)).toBe(true);
  } finally { await learnerContext.close(); }
});
test("account-approval: rejection cancellation, stale conflict, errors and unauthorized page privacy", async ({ page }, info) => {
  test.setTimeout(60000);
  expect((await page.request.get("/api/admin/students")).status()).toBe(401);
  await page.goto("/admin/studenti"); await expect(page).toHaveURL("/accedi");
  const student = await fixture.identity("student", "pending");
  await login(page, admin); await page.goto("/admin/studenti"); const row = await findStudent(page, student.email);
  const reject = row.getByRole("button", { name: "Rifiuta", exact: true });
  await reject.click(); await page.getByRole("dialog").getByRole("button", { name: "Annulla" }).click();
  await expect(reject).toBeFocused();
  expect((await fixture.db.query("select approval_status from public.profiles where id=$1", [student.id])).rows[0].approval_status).toBe("pending");
  await reject.click(); await confirm(page);
  await filter(page, "rejected"); const rejected = await findStudent(page, student.email);
  await expect(rejected).toContainText("Rifiutato"); await expect(rejected.getByRole("button")).toHaveCount(0);
  await bounds(page); await page.screenshot({ path: info.outputPath("rejected-students.png"), fullPage: true });
  await page.route("**/api/admin/students?*", route => route.fulfill({ status: 503, json: { error: "PRIVATE_PROVIDER_DETAIL" } }));
  await page.getByRole("button", { name: "Aggiorna la lista" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toHaveText("Impossibile caricare gli studenti. Riprova più tardi.");
  await expect(page.getByRole("main").getByRole("alert")).toBeFocused(); await page.unroute("**/api/admin/students?*");
  await page.goto("/admin/studenti");
  const stale = await fixture.identity("student", "pending"); await page.reload(); const staleRow = await findStudent(page, stale.email);
  await staleRow.getByRole("button", { name: "Rifiuta", exact: true }).click();
  await fixture.db.query("update public.profiles set approval_status='rejected',updated_at=clock_timestamp() where id=$1", [stale.id]);
  await page.getByRole("dialog").getByRole("button", { name: "Conferma" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Lo stato è cambiato");
  expect((await fixture.db.query("select id from public.account_approval_events where applicant_id=$1", [stale.id])).rows).toEqual([]);
  const accountMenu = page.getByRole("banner").getByRole("button", { name: "Menu", exact: true });
  if (await accountMenu.isVisible()) await accountMenu.click();
  await page.getByRole("navigation").getByRole("link", { name: "Amministrazione", exact: true }).click();
  await page.getByRole("button", { name: "Altro", exact: true }).click();
  await page.getByRole("button", { name: "Esci", exact: true }).click();
  await login(page, student, false); await expect(page.getByText(accountIt.status.rejected)).toBeVisible();
  expect((await page.request.get("/api/admin/students")).status()).toBe(403);
  const denied = await page.goto("/admin/studenti");
  await expect(page.getByRole("main").getByRole("alert")).toHaveText("Non hai i permessi per questa operazione.");
  expect(await denied!.text()).not.toContain(admin.email);
  await expect(page.getByLabel("Stato degli studenti")).toHaveCount(0);
  for (const path of ["/admin", "/admin/categorie", "/admin/studenti"]) {
    const response = await page.goto(path);
    await expect(page.getByRole("main").getByRole("alert")).toContainText("Non hai i permessi");
    await expect(page.getByRole("navigation", { name: "Amministrazione", exact: true })).toHaveCount(0);
    expect(await response!.text()).not.toContain(admin.email);
  }
  const publicResponse = await page.request.get("/");
  expect(await publicResponse.text()).not.toContain(student.email);
});
