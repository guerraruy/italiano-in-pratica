import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { openAdminAuthFixture } from "../fixtures/admin-auth";
import { subtopicQuiz, legacySubtopicQuiz } from "../fixtures/subtopics";
import type { PublicAttempt } from "@/lib/attempts/public-attempt";
let fixture: Awaited<ReturnType<typeof openAdminAuthFixture>>;
const slugs: string[] = [];
test.beforeAll(async () => { fixture = await openAdminAuthFixture(); });
test.afterAll(async () => {
  if (!fixture) return;
  try {
    await fixture.db.query("begin"); await fixture.db.query("set local session_replication_role='replica'");
    const groups = (await fixture.db.query("select e.id from quiz_editions e join quizzes q on q.id=e.quiz_id where q.slug=any($1)", [slugs])).rows.map(r => r.id);
    for (const table of ["revision_answer_keys", "revision_questions"]) await fixture.db.query(`delete from ${table} where revision_id in(select id from edition_revisions where edition_id=any($1::uuid[]))`, [groups]);
    await fixture.db.query("delete from edition_revisions where edition_id=any($1::uuid[])", [groups]); await fixture.db.query("delete from quiz_editions where id=any($1::uuid[])", [groups]); await fixture.db.query("delete from quizzes where slug=any($1)", [slugs]);
    await fixture.db.query("commit");
  } finally { await fixture.close(); }
});
test("subtopics: responsive search, all/none, keyboard/cancel, published union, corrections and retry", async ({ page }, info) => {
  const data = subtopicQuiz(true, 23); data.quiz.slug = `subtopic-browser-${randomUUID()}`; slugs.push(data.quiz.slug);
  data.filters = [{ key: "subtopic", label: "Sottoargomenti", values: Array.from({ length: 22 }, (_, i) => `tema-${i}`), labels: Array.from({ length: 22 }, (_, i) => ({ value: `tema-${i}`, label: `Tema ${String(i).padStart(2, "0")}` })) }];
  data.questions = data.questions.map((q, i) => ({ ...q, metadata: { category: "preposizioni", ...(i === 22 ? {} : { subtopic: `tema-${i}` }) } }));
  const quiz = randomUUID(), group = randomUUID(), revision = randomUUID();
  await fixture.db.query("begin");
  try {
    await fixture.db.query("insert into quizzes(id,slug,title,primary_category) values($1,$2,$3,'grammar:preposizioni')", [quiz, data.quiz.slug, data.quiz.title]);
    await fixture.db.query("insert into quiz_editions(id,quiz_id,number) values($1,$2,1)", [group, quiz]);
    await fixture.db.query("insert into edition_revisions(id,edition_id,number,title,settings,filters) values($1,$2,1,$3,$4,$5)", [revision, group, data.edition.title, data.edition.settings, JSON.stringify(data.filters)]);
    for (const [index, q] of data.questions.entries()) {
      await fixture.db.query("insert into revision_questions(revision_id,question_id,position,type,prompt,metadata,options) values($1,$2,$3,$4,$5,$6,$7)", [revision, q.id, index, q.type, q.prompt, q.metadata, q.type === "multiple-choice" ? JSON.stringify(q.options) : null]);
      await fixture.db.query("insert into revision_answer_keys(revision_id,question_id,type,correct_option_id,accepted_answers,explanation) values($1,$2,$3,$4,$5,$6)", [revision, q.id, q.type, q.type === "multiple-choice" ? q.correctOptionId : null, q.type === "text-input" ? q.acceptedAnswers : null, q.explanation]);
    }
    await fixture.db.query("update edition_revisions set status='published',published_at=now() where id=$1", [revision]); await fixture.db.query("update quiz_editions set visibility='published',active_revision_id=$1 where id=$2", [revision, group]); await fixture.db.query("commit");
  } catch (e) { await fixture.db.query("rollback"); throw e; }
  await page.goto(`/catalogo/${data.quiz.slug}/1`);
  const trigger = page.getByRole("button", { name: "Sottoargomenti", exact: true });
  await expect(trigger).toContainText("23 sottoargomenti selezionati su 23");
  await expect(page.getByText("Il test contiene 23 domande.", { exact: true })).toBeVisible();
  expect(await page.content()).not.toMatch(/acceptedAnswers|correctOptionId|Il pronome diretto maschile singolare è/);
  await trigger.focus(); await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Seleziona i sottoargomenti" }); const search = dialog.getByRole("searchbox");
  await expect(search).toBeFocused(); await expect(search).toHaveCSS("font-size", "16px");
  await expect(dialog.getByRole("checkbox", { name: "Senza sottoargomento", exact: true })).toBeChecked();
  await dialog.getByRole("button", { name: "Deseleziona tutti", exact: true }).click();
  await search.fill("tema 00"); await dialog.getByRole("checkbox", { name: "Tema 00", exact: true }).check();
  await search.fill("tema 01"); await dialog.getByRole("checkbox", { name: "Tema 01", exact: true }).check();
  await search.fill("impossibile"); await expect(dialog.getByText(/Nessun sottoargomento trovato/)).toBeVisible();
  await dialog.getByRole("button", { name: "Seleziona tutti", exact: true }).click(); await expect(dialog.getByRole("button", { name: "Conferma selezione (23)" })).toBeVisible();
  await dialog.getByRole("button", { name: "Annulla", exact: true }).click(); await expect(trigger).toBeFocused();
  await trigger.click(); await dialog.getByRole("button", { name: "Deseleziona tutti", exact: true }).click(); await page.keyboard.press("Escape"); await expect(trigger).toBeFocused();
  await trigger.click();
  const close = dialog.getByRole("button", { name: "Chiudi senza confermare" }); await close.focus(); await page.keyboard.press("Shift+Tab"); await expect(dialog.getByRole("button", { name: "Conferma selezione (23)" })).toBeFocused(); await page.keyboard.press("Tab"); await expect(close).toBeFocused();
  for (const element of await dialog.locator("button:visible,label:has(input):visible").all()) { const box = (await element.boundingBox())!; expect(box.height).toBeGreaterThanOrEqual(44); expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width); }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath("subtopics-selector.png") });
  await dialog.getByRole("button", { name: "Deseleziona tutti", exact: true }).click(); await dialog.getByRole("button", { name: "Conferma selezione (0)" }).click();
  await expect(page.getByRole("button", { name: "Inizia il test" })).toBeDisabled(); await expect(page.locator("main").getByRole("alert")).toContainText("Seleziona almeno un sottoargomento");
  await trigger.click(); await search.fill("Tema 00"); await dialog.getByRole("checkbox", { name: "Tema 00", exact: true }).check(); await search.fill("Tema 01"); await dialog.getByRole("checkbox", { name: "Tema 01", exact: true }).check(); await search.clear();
  await expect(dialog.getByRole("checkbox", { name: "Tema 00", exact: true })).toBeChecked(); await dialog.getByRole("button", { name: "Conferma selezione (2)" }).click();
  await expect(page.getByText("Il test contiene 2 domande.", { exact: true })).toBeVisible();
  const start = page.waitForResponse("**/api/attempts/start"); await page.getByRole("button", { name: "Inizia il test" }).click(); const attempt: PublicAttempt = await (await start).json();
  expect(attempt.filters.subtopic).toEqual(["tema-0", "tema-1"]); expect(attempt.questions).toHaveLength(2); expect(attempt.questions.every(q => ["tema-0", "tema-1"].includes(q.metadata?.subtopic ?? ""))).toBe(true); expect(JSON.stringify(attempt)).not.toMatch(/acceptedAnswers|correctOptionId|explanation/);
  for (const [index, question] of attempt.questions.entries()) {
    const original = data.questions.find(q => q.id === question.id)!;
    if (original.type === "text-input") await page.getByRole("textbox").fill(original.acceptedAnswers[0]);
    else await page.locator(`input[type=radio][value="${original.correctOptionId}"]`).check();
    if (index < attempt.questions.length - 1) await page.getByRole("button", { name: "Successiva", exact: true }).click();
  }
  await page.getByRole("button", { name: "Correggi il test" }).click(); await expect(page.getByText("2 / 2 corrette", { exact: true })).toBeVisible(); await expect(page.getByText("100%", { exact: true })).toBeVisible();
  const again = page.waitForResponse("**/api/attempts/start"); await page.getByRole("button", { name: "Riprova", exact: true }).click(); const retry: PublicAttempt = await (await again).json(); expect(retry.filters).toEqual(attempt.filters); expect(retry.attemptId).not.toBe(attempt.attemptId); expect(retry.questions.map(q => q.id)).not.toEqual(attempt.questions.map(q => q.id));
});

test("subtopics import: explicit conversion, normalized preview and draft-only save", async ({ page }, info) => {
  const admin = await fixture.identity(); const data = legacySubtopicQuiz(); data.quiz.slug = `subtopic-import-browser-${randomUUID()}`; slugs.push(data.quiz.slug);
  await page.goto("/accedi"); await page.getByLabel("Indirizzo email").fill(admin.email); await page.getByLabel("Password", { exact: true }).fill(admin.password); await page.getByRole("button", { name: "Accedi", exact: true }).click();
  await page.getByRole("link", { name: "Importa JSON", exact: true }).click(); await page.getByRole("link", { name: "Opzioni avanzate" }).click(); await page.getByLabel("Operazione", { exact: true }).selectOption("new-edition");
  await page.getByLabel("Converti categorie precedenti in sottoargomenti", { exact: true }).check(); await page.getByLabel("Categoria di destinazione", { exact: true }).fill("preposizioni"); await page.getByLabel("Contenuto JSON").fill(JSON.stringify(data));
  await page.getByRole("button", { name: "Anteprima dell’importazione", exact: true }).click(); await expect(page.locator("main").getByRole("alert")).toContainText("Conferma esplicitamente");
  await page.getByLabel("Confermo che tutte le categorie originali sono sottoargomenti della categoria di destinazione", { exact: true }).check(); await page.getByRole("button", { name: "Anteprima dell’importazione", exact: true }).click();
  const preview = page.getByRole("region", { name: "Anteprima dell’importazione", exact: true }); await expect(preview).toContainText("4 domande · 2 sottoargomenti"); await expect(preview).toContainText("Preposizioni di luogo: 2 domande"); await expect(preview).toContainText('"category":"preposizioni"');
  await expect(preview.getByRole("heading", { name: data.questions[0].prompt, exact: true })).toBeVisible();
  await expect(preview.getByText("Risposte corrette: lo", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true); await page.screenshot({ path: info.outputPath("subtopics-import-preview.png"), fullPage: true });
  await page.getByRole("button", { name: "Valida e salva bozza", exact: true }).click(); await expect(page).toHaveURL(/\/admin\/bozze\//); await expect(page.getByRole("region", { name: "Sottoargomenti", exact: true })).toContainText("Preposizioni di tempo: 2 domande");
  const id = page.url().split("/").at(-1)!; expect((await fixture.db.query("select status from edition_revisions where id=$1", [id])).rows[0].status).toBe("draft");
});
