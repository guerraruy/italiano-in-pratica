import { expect, test, type Page } from "@playwright/test";
import { openConjugationFixture } from "../fixtures/conjugation-database";
import { mixedConjugationQuiz } from "../fixtures/impersonal";
import type { PublicAttempt } from "@/lib/attempts/public-attempt";
import { CONJUGATION_PERSONS } from "@/lib/quiz/metadata";
let fixture: Awaited<ReturnType<typeof openConjugationFixture>>;
test.beforeAll(async () => { fixture = await openConjugationFixture(undefined, mixedConjugationQuiz(["andare", "essere", "avere", "fare", "dare", "dire"])); });
test.afterAll(async () => { if (fixture) await fixture.close(); });
async function begin(page: Page) {
  const response = page.waitForResponse("**/api/attempts/start"); await page.getByRole("button", { name: "Inizia il test" }).click();
  const r = await response; expect(r.status()).toBe(201); const a: PublicAttempt = await r.json();
  expect(JSON.stringify(a)).not.toMatch(/acceptedAnswers|explanation|correctOptionId|risposta sintetica/);
  expect(new Set(a.questions.map(q => q.id)).size).toBe(a.questions.length);
  for (const q of a.questions) {
    const pair = a.questions.filter(item => item.metadata!.verb === q.metadata!.verb && item.metadata!.tense === q.metadata!.tense);
    if (q.metadata!.person) expect(pair.map(item => item.metadata!.person).sort()).toEqual([...CONJUGATION_PERSONS].sort());
    else expect(pair).toHaveLength(1);
  }
  await expect(page.getByText(`Domanda 1 di ${a.questions.length}`, { exact: true })).toBeVisible(); return a;
}
async function finish(page: Page, a: PublicAttempt) {
  for (const q of a.questions) { await page.getByRole("textbox").fill(q.metadata!.person ? "risposta sintetica" : "risposta sintetica impersonale"); await page.getByRole("textbox").press("Enter"); }
  await page.getByRole("button", { name: "Conferma e invia il test" }).click();
  await expect(page.getByText(`${a.questions.length} risposte corrette su ${a.questions.length}`, { exact: true })).toBeVisible();
  await expect(page.getByText("100%", { exact: true })).toBeVisible();
}
test("short personal test: exact twelve, accessible size group, corrections and fresh size-preserving retry", async ({ page }, info) => {
  await page.goto(`/catalogo/${fixture.data.quiz.slug}/1`);
  const sizes = page.getByRole("group", { name: "Numero di domande" }); await expect(sizes).toBeVisible();
  await expect(sizes.getByRole("radio", { name: /^24 domande/ })).toBeChecked();
  await page.getByLabel("Tempo verbale", { exact: true }).click();
  await page.getByRole("checkbox", { name: "gerundio", exact: true }).uncheck(); await page.getByRole("checkbox", { name: "participio passato", exact: true }).uncheck();
  const short = sizes.getByRole("radio", { name: /^12 domande/ }); await short.focus(); await page.keyboard.press("Space");
  await expect(short).toBeChecked(); await expect(short).toHaveCSS("outline-width", "3px");
  await expect(page.getByText("12 domande previste", { exact: true })).toHaveAttribute("role", "status");
  for (const label of await sizes.locator("label").all()) { const b = (await label.boundingBox())!; expect(b.height).toBeGreaterThanOrEqual(44); expect(b.x).toBeGreaterThanOrEqual(0); expect(b.x+b.width).toBeLessThanOrEqual(page.viewportSize()!.width); }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath("attempt-sizes.png"), fullPage: true });
  const a = await begin(page); expect(a.questions).toHaveLength(12); expect(a.questions.every(q => q.metadata!.person)).toBe(true);
  await finish(page, a);
  await expect(page.getByText(/Spiegazione sintetica protetta/).first()).toBeVisible();
  const next = page.waitForResponse("**/api/attempts/start"); await page.getByRole("button", { name: "Riprova", exact: true }).click();
  const retry: PublicAttempt = await (await next).json(); expect(retry.questions).toHaveLength(12); expect(retry.attemptSize).toBe(12);
  expect(retry.filters).toEqual(a.filters); expect(retry.attemptId).not.toBe(a.attemptId); expect(retry.questions.map(q => q.id)).not.toEqual(a.questions.map(q => q.id));
});
test("normal and mixed exact sizes, draft verb cancellation, small pool, disabled descriptions and all semantics", async ({ page }) => {
  test.setTimeout(90000);
  await page.goto(`/catalogo/${fixture.data.quiz.slug}/1`);
  await page.getByRole("button", { name: "Verbo", exact: true }).click();
  const dialog = page.getByRole("dialog"); await dialog.getByRole("button", { name: "Deseleziona tutti", exact: true }).click();
  await dialog.getByRole("button", { name: "Annulla", exact: true }).click();
  await expect(page.getByText("24 domande previste", { exact: true })).toBeVisible();
  const normal = await begin(page); expect(normal.questions).toHaveLength(24); await finish(page, normal);
  await page.goto(`/catalogo/${fixture.data.quiz.slug}/1`);
  await page.getByRole("radio", { name: /^48 domande/ }).check();
  const long = await begin(page); expect(long.questions).toHaveLength(48); await finish(page, long);
  await page.goto(`/catalogo/${fixture.data.quiz.slug}/1`);
  await page.getByRole("button", { name: "Verbo", exact: true }).click();
  await dialog.getByRole("button", { name: "Deseleziona tutti", exact: true }).click();
  for (const verb of ["andare", "essere", "avere"]) await dialog.getByRole("checkbox", { name: verb, exact: true }).check();
  await dialog.getByRole("button", { name: "Conferma selezione (3)" }).click();
  // Three verbs × (one personal + two impersonal) = 24. Exact 24 requires both.

  await page.getByLabel("Tempo verbale", { exact: true }).click();
  await page.getByRole("checkbox", { name: "futuro semplice", exact: true }).uncheck(); await page.getByRole("checkbox", { name: "congiuntivo presente", exact: true }).uncheck();
  const mixed = await begin(page); expect(mixed.questions).toHaveLength(24); expect(mixed.questions.some(q => !q.metadata!.person)).toBe(true); expect(mixed.questions.some(q => q.metadata!.person)).toBe(true);
  await finish(page, mixed);
  await page.goto(`/catalogo/${fixture.data.quiz.slug}/1`);
  await page.getByRole("radio", { name: "Tutte le domande disponibili" }).check();
  await expect(page.getByText("120 domande previste", { exact: true })).toBeVisible();
  const all = await begin(page); expect(all.questions).toHaveLength(120);
  page.once("dialog", d => d.accept()); await page.goto(`/catalogo/${fixture.data.quiz.slug}/1`);
  await page.getByRole("button", { name: "Verbo", exact: true }).click();
  await dialog.getByRole("button", { name: "Deseleziona tutti", exact: true }).click(); await dialog.getByRole("checkbox", { name: "andare", exact: true }).check();
  await dialog.getByRole("button", { name: "Conferma selezione (1)" }).click();
  await page.getByLabel("Tempo verbale", { exact: true }).click();
  const tenses = page.locator("fieldset").filter({ has: page.locator("legend", { hasText: /^Tempo verbale$/ }) }).last();
  await tenses.getByRole("button", { name: "Deseleziona tutti", exact: true }).click(); await page.getByRole("checkbox", { name: "presente", exact: true }).check();
  for (const count of [12,24,48]) { const radio = page.getByRole("radio", { name: new RegExp(`^${count} domande`) }); await expect(radio).toBeDisabled(); await expect(radio).toHaveAccessibleDescription(/Non disponibile con i filtri selezionati/); }
  await expect(page.getByRole("radio", { name: "Tutte le domande disponibili" })).toBeChecked();
  await expect(page.getByText("6 domande previste", { exact: true })).toBeVisible();
  const small = await begin(page); expect(small.questions).toHaveLength(6); await finish(page, small);
});
