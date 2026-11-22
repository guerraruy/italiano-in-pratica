import { expect, test } from "@playwright/test";
import { studyTables } from "../../lib/study/conjugations";
import { studyQuestions, studyVerbs, studyTenses } from "../fixtures/conjugation-study";

// UI-only fixture: no database, educational content, attempts or history are mutated.
test("multi-verb study modal, global correction, safe selection changes and retry", async ({ page }, info) => {
  const forbidden: string[] = [];
  page.on("request", request => { if (/\/api\/(attempts|admin|history)/u.test(request.url())) forbidden.push(request.url()); });
  await page.route("**/api/studio/coniugazioni**", async route => {
    const params = new URL(route.request().url()).searchParams;
    const verb = params.get("verb"); const requested = params.getAll("tense");
    const source = studyQuestions(verb ? [verb] : [], requested);
    await route.fulfill({ json: { verbs: verb ? [] : studyVerbs, verb, tenses: verb ? studyTenses : [], tables: studyTables(source.questions, requested, source.keys) } });
  });
  await page.goto("/studia/coniugazioni");
  const dialog = page.getByRole("dialog"); const search = dialog.getByLabel("Cerca un verbo");
  await expect(dialog).toBeVisible(); await expect(search).toBeFocused();
  await expect(dialog.getByRole("button", { name: "Inizia lo studio" })).toBeDisabled();
  await dialog.getByRole("button", { name: "Annulla" }).focus(); await page.keyboard.press("Tab");
  await expect(dialog.getByRole("button", { name: "Chiudi selezione" })).toBeFocused();
  expect(await dialog.getByRole("button", { name: "Chiudi selezione" }).evaluate(element => getComputedStyle(element).outlineStyle)).not.toBe("none");
  await page.keyboard.press("Shift+Tab"); await expect(dialog.getByRole("button", { name: "Annulla" })).toBeFocused();
  await search.fill("ANDA"); await dialog.getByRole("checkbox", { name: "andare", exact: true }).check();
  await search.fill("appla"); await dialog.getByRole("button", { name: "Seleziona risultati filtrati", exact: true }).click();
  await search.clear();
  await expect(dialog.getByRole("checkbox", { name: "andare", exact: true })).toBeChecked();
  await expect(dialog.getByRole("checkbox", { name: "applaudire", exact: true })).toBeChecked();
  for (const tense of ["presente", "passato prossimo", "gerundio", "participio passato", "imperativo"]) await dialog.getByRole("checkbox", { name: tense, exact: true }).check();
  await expect(dialog.getByRole("status").filter({ hasText: "2 verbi · 5 tempi · 44 forme" })).toBeVisible();
  expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  const modalBounds = (await dialog.boundingBox())!;
  expect(modalBounds.x).toBeGreaterThanOrEqual(0); expect(modalBounds.y).toBeGreaterThanOrEqual(0);
  expect(modalBounds.x + modalBounds.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  expect(modalBounds.y + modalBounds.height).toBeLessThanOrEqual(page.viewportSize()!.height);
  for (const name of ["Annulla", "Inizia lo studio", "Chiudi selezione"]) {
    const bounds = (await dialog.getByRole("button", { name, exact: true }).boundingBox())!;
    expect(bounds.height).toBeGreaterThanOrEqual(44); expect(bounds.width).toBeGreaterThanOrEqual(44);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(page.viewportSize()!.height);
  }
  await page.screenshot({ path: info.outputPath("study-selection.png") });
  await dialog.getByRole("button", { name: "Inizia lo studio" }).click();
  await expect(dialog).not.toBeVisible();
  const fields = page.locator("[data-study-input]"); await expect(fields).toHaveCount(44);
  const first = fields.first(); await expect(first).toBeFocused();
  const verbs = page.locator("form[data-study-area] > section > h2"); await expect(verbs).toHaveText(["ANDARE", "APPLAUDIRE"]);
  for (const input of await fields.all()) {
    await expect(input).toHaveCSS("font-size", "16px");
    const bounds = (await input.boundingBox())!; expect(bounds.height).toBeGreaterThanOrEqual(44); expect(bounds.width).toBeGreaterThanOrEqual(100);
    expect(await input.getAttribute("aria-label")).toMatch(/andare|applaudire/);
  }
  await page.getByLabel("andare · presente · io", { exact: true }).fill(" VADO ");
  await page.getByLabel("andare · presente · tu", { exact: true }).fill("errore");
  await page.getByLabel("andare · passato prossimo · io", { exact: true }).fill(" SONO  ANDATA ");
  await page.getByLabel("applaudire · presente · io", { exact: true }).fill("applaudisco");
  await first.focus();
  for (const input of await fields.all()) { await expect(input).toBeFocused(); await page.keyboard.press("Enter"); }
  const verify = page.getByRole("button", { name: "Verifica e mostra le risposte" }); await expect(verify).toBeFocused();
  await page.getByRole("button", { name: "Modifica selezione" }).click();
  await expect(dialog.getByRole("checkbox", { name: "andare", exact: true })).toBeChecked();
  await dialog.getByRole("button", { name: "Rimuovi applaudire" }).click();
  await expect(dialog.getByRole("button", { name: "Inizia lo studio" })).toBeDisabled();
  await page.keyboard.press("Escape"); await expect(dialog).not.toBeVisible();
  await expect(page.getByRole("button", { name: "Modifica selezione" })).toBeFocused();
  await expect(page.getByLabel("andare · presente · io", { exact: true })).toHaveValue(" VADO ");
  await verify.click(); await expect(fields).toHaveCount(0);
  const summary = page.getByRole("status").filter({ hasText: "Totale: 44" });
  await expect(summary).toBeVisible();
  for (const label of ["Corrette: 3", "Errate: 1", "Vuote: 40"]) await expect(summary).toContainText(label);
  await expect(page.getByText("(errore)", { exact: true })).toHaveClass("text-red-800");
  await expect(page.getByText("sono andato/a", { exact: true })).toHaveClass("text-green-800");
  await expect(page.getByRole("button", { name: "Riprova", exact: true })).toHaveCount(1);
  await page.screenshot({ path: info.outputPath("study-results.png"), fullPage: true });
  await page.getByRole("button", { name: "Riprova", exact: true }).click(); await expect(fields).toHaveCount(44); await expect(first).toBeFocused();
  for (const input of await fields.all()) await expect(input).toHaveValue("");
  await page.getByRole("button", { name: "Modifica selezione" }).click();
  await dialog.getByRole("button", { name: "Inizia lo studio" }).click(); await expect(fields).toHaveCount(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(forbidden).toEqual([]);
});

// Retain the existing real-service projection/persistence regression separately
// from UI-only QA. Run through the isolated test-local harness, never everyday LOCAL.
test("published study HTTP projection remains narrow and read-only", async ({ request }) => {
  const { openStudyFixture } = await import("../fixtures/conjugation-study-database");
  const fixture = await openStudyFixture();
  try {
    const counts = async () => (await fixture.db.query("select (select count(*)::int from attempts) as attempts,(select count(*)::int from attempt_answers) as answers")).rows[0];
    const before = await counts();
    const catalog = await request.get("/api/studio/coniugazioni");
    expect(catalog.ok()).toBe(true); expect((await catalog.json()).verbs).toHaveLength(81);
    const selected = await request.get("/api/studio/coniugazioni?verb=andare&tense=presente&tense=passato+prossimo&tense=gerundio&tense=participio+passato&tense=imperativo");
    expect(selected.ok()).toBe(true); expect(selected.headers()["cache-control"]).toContain("no-store");
    const body = await selected.json();
    expect(body.tables.map((table: { slots: unknown[] }) => table.slots.length)).toEqual([6, 6, 1, 1, 4, 4]);
    expect(JSON.stringify(body)).not.toMatch(/STUDY_(PRIVATE|DRAFT|SUPERSEDED)|questionId|question_id|prompt|explanation|revisionId|correctOption|userId|attemptId/);
    expect(JSON.stringify(body)).not.toContain("applaudisco");
    const forged = await request.get("/api/studio/coniugazioni?verb=andare&tense=presente&revisionId=forged");
    expect(forged.status()).toBe(400); expect(JSON.stringify(await forged.json())).not.toMatch(/STUDY_/);
    expect(await counts()).toEqual(before);
  } finally { await fixture.close(); }
});
