import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { openAdminAuthFixture } from "../fixtures/admin-auth";
import articles from "../fixtures/database/articles-1.json";
import pronouns from "../fixtures/database/pronouns-1.json";
import conjugations from "../fixtures/database/edition-1.json";
import type { PublicAttempt } from "@/lib/attempts/public-attempt";

let fixture: Awaited<ReturnType<typeof openAdminAuthFixture>>;
const groups = [
  { data: articles, category: "grammar%3Aarticoli" },
  { data: pronouns, category: "pronouns" },
  { data: conjugations, category: "conjugation" },
].map((group) => ({ ...group, slug: `abandon-browser-${randomUUID()}` }));
test.beforeAll(async () => {
  fixture = await openAdminAuthFixture();
  await fixture.db.query("begin");
  try {
    for (const { data, category, slug } of groups) {
      const quiz = randomUUID(), edition = randomUUID(), revision = randomUUID();
      await fixture.db.query("insert into quizzes(id,slug,title,primary_category) values($1,$2,$3,$4)", [quiz, slug, `Abbandono — ${data.quiz.title}`, decodeURIComponent(category)]);
      await fixture.db.query("insert into quiz_editions(id,quiz_id,number) values($1,$2,1)", [edition, quiz]);
      await fixture.db.query("insert into edition_revisions(id,edition_id,number,title,settings) values($1,$2,1,$3,$4)", [revision, edition, `Esercizi di abbandono ${slug}`, data.edition.settings]);
      for (const [position, question] of data.questions.entries()) {
        const q = question as { id: string; type: string; prompt: string; metadata: object; options?: object[]; correctOptionId?: string; acceptedAnswers?: string[]; explanation?: string };
        await fixture.db.query("insert into revision_questions(revision_id,question_id,position,type,prompt,metadata,options) values($1,$2,$3,$4,$5,$6,$7)", [revision, q.id, position, q.type, q.prompt, q.metadata, q.options ? JSON.stringify(q.options) : null]);
        await fixture.db.query("insert into revision_answer_keys(revision_id,question_id,type,correct_option_id,accepted_answers,explanation) values($1,$2,$3,$4,$5,$6)", [revision, q.id, q.type, q.correctOptionId ?? null, q.acceptedAnswers ?? null, q.explanation ?? null]);
      }
      await fixture.db.query("update edition_revisions set status='published',published_at=now() where id=$1", [revision]);
      await fixture.db.query("update quiz_editions set visibility='published',active_revision_id=$1 where id=$2", [revision, edition]);
    }
    await fixture.db.query("commit");
  } catch (error) { await fixture.db.query("rollback"); throw error; }
});
test.afterAll(async () => {
  if (!fixture) return;
  const slugs = groups.map(({ slug }) => slug);
  try {
    await fixture.db.query("begin");
    await fixture.db.query("set local session_replication_role='replica'");
    for (const table of ["revision_answer_keys", "revision_questions"]) await fixture.db.query(`delete from ${table} where revision_id in(select r.id from edition_revisions r join quiz_editions e on e.id=r.edition_id join quizzes q on q.id=e.quiz_id where q.slug=any($1))`, [slugs]);
    await fixture.db.query("delete from edition_revisions where edition_id in(select e.id from quiz_editions e join quizzes q on q.id=e.quiz_id where q.slug=any($1))", [slugs]);
    await fixture.db.query("delete from quiz_editions where quiz_id in(select id from quizzes where slug=any($1))", [slugs]);
    await fixture.db.query("delete from quizzes where slug=any($1)", [slugs]);
    await fixture.db.query("commit");
  } finally { await fixture.close(); }
});

for (const { slug, category, data } of groups) {
  test(`abandon: ${data.quiz.slug} confirmation, preserved answers, focus, responsive return and fresh start`, async ({ page }, info) => {
    const submissions: string[] = [];
    page.on("request", (request) => { if (request.url().endsWith("/api/attempts/submit")) submissions.push(request.url()); });
    await page.goto(`/catalogo/${slug}/1`);
    const destination = `/catalogo/categorie/${category}`;
    await expect(page.getByRole("link", { name: "Torna ai gruppi della categoria" })).toHaveAttribute("href", destination);
    const started = page.waitForResponse("**/api/attempts/start");
    await page.getByRole("button", { name: "Inizia il test" }).click();
    const original: PublicAttempt = await (await started).json();
    await expect(page.getByRole("link", { name: "Torna ai gruppi della categoria" })).toHaveCount(0);
    const answer = async () => {
      if (await page.getByRole("radio").count()) await page.getByRole("radio").first().check();
      else await page.getByLabel(/^La tua risposta alla domanda \d+$/).fill("la mia risposta");
    };
    await answer();
    await page.getByRole("button", { name: "Successiva" }).click();
    await answer();
    const trigger = page.getByRole("button", { name: "Abbandona il test", exact: true });
    await trigger.click();
    const dialog = page.getByRole("dialog", { name: "Vuoi abbandonare il test?" });
    const cancel = dialog.getByRole("button", { name: "Continua il test" });
    const confirm = dialog.getByRole("button", { name: "Abbandona e torna ai gruppi" });
    await expect(dialog).toHaveAccessibleDescription("Le risposte inserite andranno perse. Il test non verrà valutato.");
    await expect(cancel).toBeFocused();
    await page.keyboard.press("Shift+Tab"); await expect(confirm).toBeFocused();
    await page.keyboard.press("Tab"); await expect(cancel).toBeFocused();
    await page.keyboard.press("Tab"); await expect(confirm).toBeFocused();
    await page.keyboard.press("Tab"); await expect(cancel).toBeFocused();
    for (const button of [trigger, cancel, confirm]) {
      const box = (await button.boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(44); expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    if (info.project.name.includes("reduced-motion")) expect(await cancel.evaluate((el) => getComputedStyle(el).transitionDuration)).toBe("0s");
    await page.screenshot({ path: info.outputPath(`${slug}-abandon.png`), fullPage: true });
    await page.keyboard.press("Escape");
    await expect(dialog).not.toBeVisible(); await expect(trigger).toBeFocused();
    await expect(page.getByRole("heading", { name: `Domanda 2 di ${original.questions.length}` })).toBeVisible();
    const checkAnswer = async () => {
      if (await page.getByRole("radio").count()) await expect(page.getByRole("radio").first()).toBeChecked();
      else await expect(page.getByLabel(/^La tua risposta alla domanda \d+$/)).toHaveValue("la mia risposta");
    };
    await checkAnswer();
    await trigger.click(); await cancel.click(); await expect(trigger).toBeFocused(); await checkAnswer();
    await page.getByRole("button", { name: "Precedente" }).click(); await checkAnswer();
    for (let i = 0; i < original.questions.length - 1; i++) await page.getByRole("button", { name: "Successiva" }).click();
    await trigger.click(); await cancel.click();
    await expect(page.getByRole("heading", { name: `Domanda ${original.questions.length} di ${original.questions.length}` })).toBeVisible();
    await expect(page.getByRole("progressbar")).toHaveAttribute("value", "2");
    await trigger.click(); await confirm.click();
    await expect(page).toHaveURL(new RegExp(`${destination}$`));
    expect(submissions).toEqual([]);
    await expect(page.getByRole("heading", { name: "Risultato del test" })).toHaveCount(0);
    // Returning to the group uses the normal start, with no abandoned envelope or answers.
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`/catalogo/${slug}/1$`));
    await expect(page.getByRole("button", { name: "Inizia il test" })).toBeVisible();
    const nextStart = page.waitForResponse("**/api/attempts/start");
    await page.getByRole("button", { name: "Inizia il test" }).click();
    const freshResponse = await nextStart;
    const fresh: PublicAttempt = await freshResponse.json();
    expect(freshResponse.request().postDataJSON()).not.toHaveProperty("previousEnvelope");
    expect(fresh.attemptId).not.toBe(original.attemptId);
    await expect(page.getByRole("progressbar")).toHaveAttribute("value", "0");
    if (await page.getByRole("radio").count()) await expect(page.locator("input:checked")).toHaveCount(0);
    else await expect(page.getByLabel(/^La tua risposta alla domanda \d+$/)).toHaveValue("");
    expect(submissions).toEqual([]);
    // Real grading and retry still work after returning and creating a fresh attempt.
    for (const [index, question] of fresh.questions.entries()) {
      const key = data.questions.find((item) => item.id === question.id)! as { correctOptionId?: string; acceptedAnswers?: string[] };
      if (question.type === "multiple-choice") await page.locator(`input[type=radio][value="${key.correctOptionId}"]`).check();
      else await page.getByLabel(/^La tua risposta alla domanda \d+$/).fill(key.acceptedAnswers![0]);
      if (index < fresh.questions.length - 1) await page.getByRole("button", { name: "Successiva" }).click();
    }
    const graded = page.waitForResponse("**/api/attempts/submit");
    await page.getByRole("button", { name: "Correggi il test" }).click();
    expect((await graded).status()).toBe(200);
    await expect(page.getByRole("heading", { name: "Risultato del test" })).toBeFocused();
    await expect(page.getByText("100%", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Abbandona il test", exact: true })).toHaveCount(0);
    const retryResponse = page.waitForResponse("**/api/attempts/start");
    await page.getByRole("button", { name: "Riprova", exact: true }).click();
    const retried = await retryResponse;
    expect(retried.request().postDataJSON().previousEnvelope).toBe(fresh.envelope);
    expect((await retried.json()).attemptId).not.toBe(fresh.attemptId);
    await expect(page.getByRole("progressbar")).toHaveAttribute("value", "0");
    expect(submissions).toHaveLength(1);
  });
}
