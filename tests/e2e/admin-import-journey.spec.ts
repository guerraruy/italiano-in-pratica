import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { openTransportFixture } from "../fixtures/question-storage-admin-transport";
import { basicQuiz, conjugationQuiz } from "../fixtures/import-schema";
import type { QuizImportV1 } from "@/lib/validation/import-schema";

const origin = "http://127.0.0.1:3100";
const readyText = "Copertura verificata. La bozza è pronta per la pubblicazione.";

function batch(quiz: QuizImportV1, prefix: string, count: number): QuizImportV1 {
  const question = quiz.questions[1];
  return { ...quiz, questions: Array.from({ length: count }, (_, index) => ({
    ...question, id: `${prefix}-${index}`, prompt: `Esercizio sintetico ${prefix} ${index}: completa la frase.`,
  })) };
}

async function selectFile(page: Page, name: string, content: QuizImportV1 | string) {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Scegli file JSON" }).click();
  await (await chooser).setFiles({
    name, mimeType: "application/json", buffer: Buffer.from(typeof content === "string" ? content : JSON.stringify(content)),
  });
}

test("file selection completes each draft import on the same page", async ({ page, request }) => {
  test.setTimeout(150_000);
  const fixture = await openTransportFixture();
  const quiz = basicQuiz();
  quiz.quiz.slug = `file-import-${randomUUID()}`;
  quiz.edition.title = "Articoli di prova";
  quiz.edition.settings.questionSelection = "all-questions";
  const incomplete = conjugationQuiz();
  incomplete.quiz.slug = `file-incomplete-${randomUUID()}`;
  incomplete.edition.title = "Copertura di prova";
  incomplete.questions = incomplete.questions.slice(0, 1);
  const getRevision = async (slug: string) => (await fixture.db.query(`select r.id, r.edition_id, e.quiz_id, e.active_revision_id
    from public.edition_revisions r join public.quiz_editions e on e.id=r.edition_id join public.quizzes q on q.id=e.quiz_id
    where q.slug=$1 order by r.number desc limit 1`, [slug])).rows[0];
  const count = async (id: string) => (await fixture.db.query("select count(*)::int as n from private.revision_question_memberships where revision_id=$1", [id])).rows[0].n;
  try {
    await fixture.gate(true);
    await page.goto("/accedi");
    await page.getByLabel("Indirizzo email").fill(fixture.actor.email);
    await page.getByLabel("Password", { exact: true }).fill(fixture.actor.password);
    await page.getByRole("button", { name: "Accedi", exact: true }).click();
    await expect(page).toHaveURL("/admin");
    await page.goto("/admin/importa");
    const chooser = page.getByRole("button", { name: "Scegli file JSON" });
    const alert = page.getByRole("main").getByRole("alert");
    const overview = page.getByRole("region", { name: "Situazione del gruppo" });
    for (const width of [360, 390, 768, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      expect(await chooser.evaluate(element => element.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
      expect(await page.getByLabel("Operazione").evaluate(element => parseFloat(getComputedStyle(element).fontSize))).toBeGreaterThanOrEqual(16);
    }
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.getByLabel("Operazione").focus();
    await page.keyboard.press("Tab"); await expect(chooser).toBeFocused();
    const a = batch(quiz, "a", 50), b = batch(quiz, "b", 50);
    // Lose the initial save acknowledgement after the real server commits.
    let newSaves = 0;
    await page.route("**/api/admin/import", async route => {
      if (route.request().headers()["x-import-preview"]) return route.continue();
      if (++newSaves > 1) {
        expect(route.request().headers()["x-import-recover"]).toBe("1");
        return route.continue();
      }
      expect((await route.fetch()).status()).toBe(201);
      await route.abort();
    });
    await page.evaluate(() => { document.documentElement.dataset.importSession = "same-document"; });
    await selectFile(page, "lotto-a.json", a);
    await expect(page.getByText("Importazione completata: 50 domande aggiunte. Totale nella bozza: 50.")).toBeVisible();
    await expect(page.getByText(readyText)).toBeVisible();
    await expect(chooser).toBeEnabled();
    expect(newSaves).toBe(2);
    await page.unroute("**/api/admin/import");
    const first = await getRevision(quiz.quiz.slug);
    expect(first.active_revision_id).toBeNull();
    await expect(page).toHaveURL(`/admin/importa?gruppo=${first.edition_id}`);
    await expect(page.locator("html")).toHaveAttribute("data-import-session", "same-document");
    await expect(page.getByLabel("Gruppo di destinazione")).toHaveValue(first.edition_id);

    const attempts: unknown[] = [];
    await page.route("**/api/admin/scalable", async route => {
      if (route.request().headers()["x-admin-operation"] !== "confirm") return route.continue();
      attempts.push(route.request().postDataJSON());
      if (attempts.length > 1) return route.continue();
      expect((await route.fetch()).status()).toBe(200);
      await route.abort();
    });
    await selectFile(page, "lotto-b.json", b);
    await expect(page.getByText("Importazione completata: 50 domande aggiunte. Totale nella bozza: 100.")).toBeVisible();
    await expect(page.getByText(readyText)).toBeVisible();
    await expect(chooser).toBeEnabled();
    expect(attempts).toHaveLength(2);
    expect(attempts[0]).toEqual(attempts[1]);
    await page.unroute("**/api/admin/scalable");
    await expect(page.locator("html")).toHaveAttribute("data-import-session", "same-document");
    expect((await getRevision(quiz.quiz.slug)).id).toBe(first.id);
    expect(await count(first.id)).toBe(100);

    await selectFile(page, "non-valido.json", "{");
    await expect(alert).toContainText("JSON non valido");
    await expect(alert).toBeFocused();
    await expect(page.getByText(/Importazione completata/)).toHaveCount(0);
    const duplicate = { ...b, questions: [b.questions[0], b.questions[0]] };
    await selectFile(page, "duplicato.json", duplicate);
    await expect(alert).toContainText("Identificatore della domanda duplicato");
    await selectFile(page, "lotto-b.json", b);
    await expect(alert).toContainText("Identificatore già presente");
    expect(await count(first.id)).toBe(100);

    page.once("dialog", dialog => dialog.accept());
    await page.goto(`/admin/versioni/${first.edition_id}/aggiungi`);
    await expect(page).toHaveURL(`/admin/importa?gruppo=${first.edition_id}`);
    await expect(overview).toContainText("100 domande salvate nella bozza");
    await expect(overview).toContainText("Ultimo lotto: 50 domande aggiunte");
    await page.reload();
    await expect(page.getByLabel("Gruppo di destinazione")).toHaveValue(first.edition_id);
    await expect(overview).toContainText("100 domande salvate nella bozza");
    await expect(page.getByRole("button", { name: "Pubblica", exact: true })).toHaveCount(0);
    await page.getByRole("link", { name: "Apri la bozza" }).click();
    await page.getByLabel("Confermo la pubblicazione della revisione verificata").check();
    await page.getByRole("button", { name: "Pubblica", exact: true }).click();
    await expect(overview).toContainText("Pubblicazione attiva: revisione 1");

    await page.goto(`/admin/versioni/${first.edition_id}/aggiungi`);
    await expect(overview).toContainText("Pubblicazione attiva: revisione 1 · 100 domande");
    await page.evaluate(() => { document.documentElement.dataset.importSession = "same-document"; });
    await selectFile(page, "estensione.json", batch(quiz, "c", 40));
    await expect(page.getByText("Importazione completata: 40 domande aggiunte. Totale nella bozza: 140.")).toBeVisible();
    await expect(page.getByText(readyText)).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("data-import-session", "same-document");
    await expect(overview).toContainText("Pubblicazione attiva: revisione 1 · 100 domande");
    const second = await getRevision(quiz.quiz.slug);
    expect(second.id).not.toBe(first.id);
    expect(second.active_revision_id).toBe(first.id);
    expect(await count(first.id)).toBe(100);
    expect(await count(second.id)).toBe(140);

    await page.goto("/admin/importa");
    await selectFile(page, "copertura-incompleta.json", incomplete);
    await expect(page.getByText("Importazione completata: 1 domanda aggiunta. Totale nella bozza: 1.")).toBeVisible();
    await expect(page.getByText(/Pubblicazione bloccata/)).toBeVisible();
    await expect(page.getByText("andare · passato prossimo: aggiungi una domanda per tu.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Pubblica", exact: true })).toHaveCount(0);
    expect((await getRevision(incomplete.quiz.slug)).active_revision_id).toBeNull();

    const student = await fixture.identity("student");
    expect((await request.post("/api/auth/learner-login", { headers: { origin }, data: { email: student.email, password: student.password } })).status()).toBe(200);
    for (const operation of ["import-destination", "import-group", "upload-check", "append-proof"]) {
      expect((await request.post("/api/admin/scalable", { headers: { origin, "x-admin-operation": operation }, data: {} })).status()).toBe(403);
    }
  } finally {
    for (const document of [quiz, incomplete]) {
      const revision = await getRevision(document.quiz.slug);
      if (revision) fixture.trackFamily(revision.quiz_id);
    }
    await fixture.close();
  }
});
