import { expect, test, type Page } from "@playwright/test";
import { openAdminAuthFixture } from "../fixtures/admin-auth";

let f: Awaited<ReturnType<typeof openAdminAuthFixture>>;
test.beforeAll(async () => {
  if (process.env.SQS08C_HISTORY !== "1") throw Error("Use the reviewed S-QS-08C runner opt-in.");
  f = await openAdminAuthFixture();
  // The reviewed runner must complete setup once before build/browser execution.
  if (!(await f.db.query("select id from public.quizzes where slug='history-transition-browser'")).rowCount) {
    throw Error("Missing S-QS-08C fixture: run the focused disposable test runner.");
  }
});
test.afterAll(async () => { await f?.db.end(); }); // Runner removes synthetic identities and content.

async function login(page: Page, user: { email: string; password: string }) {
  expect((await page.request.post("/api/auth/learner-login", { headers: { origin: "http://127.0.0.1:3100" }, data: { email: user.email, password: user.password } })).status()).toBe(200);
}
test("native saved attempts survive a separate authenticated browser session with strict ownership", async ({ page, browser }, info) => {
  const user = await f.identity("student"), other = await f.identity("student");
  await login(page, user);
  const group = (await f.db.query("select e.id,e.active_revision_id from public.quiz_editions e join public.quizzes q on q.id=e.quiz_id where q.slug='history-transition-browser'")).rows[0];
  expect((await f.db.query("select count(*)::int n from public.revision_questions where revision_id=$1", [group.active_revision_id])).rows[0].n).toBe(0);
  await page.goto("/catalogo/history-transition-browser/1");
  expect(await page.content()).not.toContain("sono andata");
  const started = page.waitForResponse("**/api/attempts/start");
  await page.getByRole("button", { name: "Inizia il test", exact: true }).click();
  const attempt = await (await started).json(); expect(attempt.questions).toHaveLength(2);
  expect(JSON.stringify(attempt)).not.toMatch(/acceptedAnswers|correctOptionId|explanation|version_id|content_hash|sono andata/);
  for (const version of (await f.db.query("select version_id from private.revision_question_memberships where revision_id=$1", [attempt.revisionId])).rows) expect(JSON.stringify(attempt)).not.toContain(version.version_id);
  for (let i = 0; i < attempt.questions.length; i++) {
    const question = attempt.questions[i];
    if (question.type === "text-input") {
      const input = page.getByLabel(`La tua risposta alla domanda ${i + 1}`, { exact: true });
      await input.fill("  SONO  ANDATA  ");
      expect(await input.evaluate(e => parseFloat(getComputedStyle(e).fontSize))).toBeGreaterThanOrEqual(16);
    } else await page.getByRole("radio").nth(question.options.findIndex((o: { id: string }) => o.id === "a")).check();
    if (i + 1 < attempt.questions.length) await page.getByRole("button", { name: "Successiva", exact: true }).click();
  }
  const submitted = page.waitForResponse("**/api/attempts/submit");
  await page.getByRole("button", { name: "Correggi il test", exact: true }).click();
  expect(await (await submitted).json()).toMatchObject({ total: 2, correct: 2, persistence: "saved" });
  await expect(page.getByText("Risultato salvato.", { exact: true })).toBeVisible();
  const second = await browser.newContext({ viewport: page.viewportSize()!, locale: "it-IT", reducedMotion: info.project.use.reducedMotion });
  try {
    const b = await second.newPage(); await login(b, user);
    await b.goto("/account/attivita");
    const link = b.locator(`a[href='/account/attivita/${attempt.attemptId}']`);
    await expect(link).toBeVisible(); await link.focus();
    expect(await link.evaluate(e => getComputedStyle(e).outlineStyle)).toBe("solid");
    await link.click();
    await expect(b.getByRole("heading", { name: "Dettaglio del tentativo", exact: true })).toBeVisible();
    await expect(b.getByText("2 / 2 corrette", { exact: true })).toBeVisible();
    expect(await b.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(await b.locator("html").getAttribute("lang")).toBe("it");
    for (const control of await b.locator("main a, main button").all()) {
      if (!await control.isVisible()) continue;
      const box = (await control.boundingBox())!; expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(b.viewportSize()!.width);
    }
    await b.screenshot({ path: info.outputPath("native-history.png"), fullPage: true });
    await login(b, other); await b.goto(`/account/attivita/${attempt.attemptId}`);
    await expect(b.getByText("Tentativo non trovato.", { exact: true })).toBeVisible();
    expect(await b.content()).not.toContain("SONO  ANDATA");
  } finally { await second.close(); }
  const answers = (await f.db.query("select response from public.attempt_answers where attempt_id=$1 order by position", [attempt.attemptId])).rows;
  expect(answers.map(a => a.response)).toEqual(attempt.questions.map((q: { type: string }) => q.type === "text-input" ? "  SONO  ANDATA  " : "a"));
});
