import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { openAdminAuthFixture } from "../fixtures/admin-auth";
import { pronounQuiz, expandedPool } from "../fixtures/import-schema";
import type { PublicAttempt } from "../../lib/attempts/public-attempt";
let fixture: Awaited<ReturnType<typeof openAdminAuthFixture>>;
let admin: Awaited<ReturnType<typeof fixture.identity>>;
const slugs: string[] = [];
test.beforeAll(async () => { fixture = await openAdminAuthFixture(); admin = await fixture.identity(); });
test.afterAll(async () => {
  if (!fixture) return;
  try {
    await fixture.db.query("begin"); await fixture.db.query("set local session_replication_role='replica'");
    await fixture.db.query("delete from edition_lifecycle_metadata where edition_id in(select e.id from quiz_editions e join quizzes q on q.id=e.quiz_id where q.slug=any($1))", [slugs]);
    for (const table of ["revision_answer_keys", "revision_questions"]) await fixture.db.query(`delete from ${table} where revision_id in(select r.id from edition_revisions r join quiz_editions e on e.id=r.edition_id join quizzes q on q.id=e.quiz_id where q.slug=any($1))`,[slugs]);
    await fixture.db.query("delete from edition_revisions where edition_id in(select e.id from quiz_editions e join quizzes q on q.id=e.quiz_id where q.slug=any($1))",[slugs]);
    await fixture.db.query("delete from quiz_editions where quiz_id in(select id from quizzes where slug=any($1))",[slugs]); await fixture.db.query("delete from quizzes where slug=any($1)",[slugs]); await fixture.db.query("commit");
  } finally { await fixture.close(); }
});
async function login(page: Page) {
  await page.goto("/admin"); await page.getByLabel("Indirizzo email").fill(admin.email); await page.getByLabel("Password",{exact:true}).fill(admin.password); await page.getByRole("button",{name:"Accedi",exact:true}).click(); await expect(page).toHaveURL("/admin");
}
test("flexible groups: edit policy, publish 24 questions, grade every question and retry with Italian controls", async ({ page, browser }, info) => {
  test.setTimeout(90000);
  await login(page);
  const data = expandedPool(pronounQuiz(), 3);
  data.quiz.slug = `flexible-browser-${randomUUID()}`; slugs.push(data.quiz.slug);
  data.edition.title = "Completare la frase";
  data.questions = data.questions.filter(q => q.metadata?.category === "direct-unstressed");
  data.filters[0].values = ["direct-unstressed"];
  await page.goto("/admin/importa");
  await expect(page.getByRole("option", { name: "Nuovo gruppo indipendente" })).toBeAttached();
  await page.getByLabel("Operazione", { exact: true }).selectOption("new-edition");
  await page.getByLabel("Contenuto JSON").fill(JSON.stringify(data));
  await page.getByRole("button", { name: "Valida e salva bozza" }).click();
  await expect(page).toHaveURL(/\/admin\/bozze\/[a-f0-9-]+$/);
  await page.getByRole("link", { name: "Modifica bozza" }).click();
  const selection = page.getByLabel("Selezione delle domande");
  await expect(selection).toHaveValue("one-per-slot");
  await selection.selectOption("all-questions");
  const box = (await selection.boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(44); expect(box.width).toBeGreaterThanOrEqual(44);
  await selection.focus(); await page.keyboard.press("Tab"); await page.keyboard.press("Shift+Tab");
  await expect(selection).toBeFocused();
  expect(await selection.evaluate(e => getComputedStyle(e).outlineStyle)).toBe("solid");
  expect(await selection.evaluate(e => getComputedStyle(e).fontSize)).toBe("16px");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath("group-selection.png") });
  await page.getByRole("button", { name: "Salva bozza e apri anteprima" }).click();
  await expect(page).toHaveURL(/\/admin\/bozze\/[a-f0-9-]+$/);
  await page.getByRole("checkbox", { name: "Confermo la pubblicazione di questa bozza" }).check();
  await page.getByRole("button", { name: "Pubblica questa bozza" }).click();
  await expect(page).toHaveURL("/admin?pubblicato=1");
  await expect(page.getByRole("main").getByRole("status")).toContainText("Gruppo pubblicato");
  const source = (await fixture.db.query("select e.id,e.active_revision_id from quiz_editions e join quizzes q on q.id=e.quiz_id where q.slug=$1 and e.number=1", [data.quiz.slug])).rows[0];
  await page.goto(`/admin/versioni/${source.id}/gestione`);
  await page.getByRole("checkbox", { name: "Confermo la creazione di un gruppo indipendente" }).check();
  await page.getByRole("button", { name: "Copia in un nuovo gruppo" }).click();
  await expect(page).toHaveURL(/\/admin\/bozze\/[a-f0-9-]+$/);
  await expect(page.getByText("Selezione delle domande: Tutte le domande, in ordine casuale", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Modifica bozza" }).click();
  await expect(page.getByLabel("Selezione delle domande")).toHaveValue("all-questions");
  await page.getByRole("button", { name: "Salva bozza e apri anteprima" }).click();
  await expect(page).toHaveURL(/\/admin\/bozze\/[a-f0-9-]+$/);
  await page.getByRole("checkbox", { name: "Confermo la pubblicazione di questa bozza" }).check();
  await page.getByRole("button", { name: "Pubblica questa bozza" }).click();
  await expect(page).toHaveURL("/admin?pubblicato=1");
  expect((await fixture.db.query("select active_revision_id from quiz_editions where id=$1", [source.id])).rows[0].active_revision_id).toBe(source.active_revision_id);
  const guest = await browser.newContext({ viewport: page.viewportSize()!, locale: "it-IT" });
  const study = await guest.newPage();
  try {
    await study.goto(`http://127.0.0.1:3100/catalogo/${data.quiz.slug}/2`);
    await expect(study.getByText("Il test contiene 24 domande.", { exact: true })).toBeVisible();
    await expect(study.getByRole("link", { name: "Torna ai gruppi della categoria" })).toBeVisible();
    const html = await study.content(); expect(html).not.toMatch(/acceptedAnswers|correctOptionId|explanation/);
    const started = study.waitForResponse("**/api/attempts/start");
    await study.getByRole("button", { name: "Inizia il test" }).click();
    const attempt: PublicAttempt = await (await started).json();
    expect(attempt.questions).toHaveLength(24);
    expect(new Set(attempt.questions.map(q => q.id))).toEqual(new Set(data.questions.map(q => q.id)));
    expect(JSON.stringify(attempt)).not.toMatch(/acceptedAnswers|correctOptionId|explanation/);
    for (let i = 0; i < attempt.questions.length; i++) {
      const q = data.questions.find(q => q.id === attempt.questions[i].id)!;
      if (q.type !== "text-input") throw new Error("Expected text fixture");
      await study.getByLabel("La tua risposta", { exact: true }).fill(q.acceptedAnswers[0]);
      if (i < 23) await study.getByRole("button", { name: "Successiva" }).click();
    }
    await study.getByRole("button", { name: "Rivedi le risposte" }).click();
    await study.getByRole("button", { name: "Conferma e invia il test" }).click();
    await expect(study.getByText("24 risposte corrette su 24", { exact: true })).toBeVisible();
    const retry = study.waitForResponse("**/api/attempts/start"); await study.getByRole("button", { name: "Riprova" }).click();
    const fresh: PublicAttempt = await (await retry).json();
    expect(fresh.attemptId).not.toBe(attempt.attemptId);
    expect(fresh.questions.map(q => q.id)).not.toEqual(attempt.questions.map(q => q.id));
    expect(new Set(fresh.questions.map(q => q.id))).toEqual(new Set(attempt.questions.map(q => q.id)));
    expect(await study.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  } finally { await guest.close(); }
});
