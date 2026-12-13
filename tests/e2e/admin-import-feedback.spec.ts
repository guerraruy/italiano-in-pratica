import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { openTransportFixture } from "../fixtures/question-storage-admin-transport";
import { basicQuiz, conjugationQuiz } from "../fixtures/import-schema";
import type { QuizImportV1 } from "@/lib/validation/import-schema";

const origin = "http://127.0.0.1:3100";
const readyText = "Copertura verificata. La bozza è pronta per la pubblicazione.";

async function selectFile(page: Page, name: string, document: QuizImportV1) {
  const picker = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Scegli file JSON" }).click();
  await (await picker).setFiles({ name, mimeType: "application/json", buffer: Buffer.from(JSON.stringify(document)) });
}

test("checks the selected destination before writes and scopes the file feedback", async ({ page, request }) => {
  test.setTimeout(120_000);
  const fixture = await openTransportFixture();
  const articles = basicQuiz();
  articles.quiz = { slug: `feedback-articles-${randomUUID()}`, title: "Articoli di prova" };
  articles.edition.title = "Articoli di prova";
  const article = articles.questions[1];
  articles.questions = Array.from({ length: 100 }, (_, index) => ({ ...article, id: `articolo-${index}` }));
  const draftArticles = structuredClone(articles);
  draftArticles.quiz = { slug: `feedback-draft-${randomUUID()}`, title: "Articoli in bozza" };
  draftArticles.edition.title = "Articoli in bozza";
  draftArticles.questions = draftArticles.questions.slice(0, 2);
  const conjugation = conjugationQuiz();
  conjugation.quiz = { slug: `feedback-conjugation-${randomUUID()}`, title: "Coniugazioni di prova" };
  conjugation.edition.title = "Coniugazioni di prova";
  const imperfect = ["andavo", "andavi", "andava", "andavamo", "andavate"];
  const extension: QuizImportV1 = { ...conjugation,
    filters: conjugation.filters.map(filter => filter.key === "tense" ? { ...filter, values: ["imperfetto"] } : filter),
    questions: conjugation.questions.slice(0, 5).map((question, index) => ({
      id: `imperfetto-${index}`, type: "text-input", prompt: `Scrivi l’imperfetto: ${question.metadata?.person}.`,
      metadata: { ...question.metadata, tense: "imperfetto" }, acceptedAnswers: [imperfect[index]],
    })),
  };

  const api = async (path: string, data: unknown, headers: Record<string, string>, status: number) => {
    const response = await page.request.post(path, { headers: { origin, ...headers }, data });
    expect(response.status(), path).toBe(status);
    return response.json();
  };
  async function seed(document: QuizImportV1, publish: boolean) {
    const imported = await api("/api/admin/import", JSON.stringify(document), {
      "content-type": "application/json", "x-import-action": "new-edition", "x-import-source": "file",
    }, 201);
    const row = (await fixture.db.query(`select r.id, r.edition_id as "groupId", e.quiz_id as "familyId"
      from public.edition_revisions r join public.quiz_editions e on e.id=r.edition_id where r.id=$1`, [imported.id])).rows[0];
    fixture.trackFamily(row.familyId);
    const context = await api("/api/admin/scalable", { revisionId: row.id }, { "x-admin-operation": "context" }, 200);
    const intent = { revisionId: row.id, generation: context.generation, activeRevisionId: null };
    let state: string | undefined;
    for (let step = 0; step < 12 && state !== "complete"; step++) {
      state = (await api("/api/admin/scalable", intent, { "x-admin-operation": "certify" }, 200)).status;
      expect(state).not.toBe("failed");
    }
    expect(state).toBe("complete");
    if (publish) await api(`/api/admin/drafts/${row.id}/publish`, { generation: context.generation, activeRevisionId: null }, {}, 200);
    return { id: row.id as string, groupId: row.groupId as string };
  }
  const snapshot = async (id: string) => (await fixture.db.query(`select e.active_revision_id,
    array(select r.id from public.edition_revisions r where r.edition_id=e.id and r.status='draft' order by r.id) as drafts,
    (select count(*)::int from private.revision_question_memberships where edition_id=e.id) as memberships
    from public.quiz_editions e where e.id=$1`, [id])).rows[0];

  try {
    await fixture.gate(true);
    await api("/api/auth/login", { email: fixture.actor.email, password: fixture.actor.password }, {}, 200);
    const published = await seed(articles, true);
    const working = await seed(draftArticles, false);
    const compatible = await seed(conjugation, true);
    expect((await request.post("/api/admin/scalable", { headers: { origin, "x-admin-operation": "upload-check" },
      data: { groupId: published.groupId, raw: JSON.stringify(extension) } })).status()).toBe(401);

    const writes: string[] = [];
    page.on("request", req => {
      const op = req.headers()["x-admin-operation"];
      if (["adopt", "begin", "copy", "confirm"].includes(op)) writes.push(op);
    });
    const selected = page.getByLabel("Gruppo di destinazione");
    const overview = page.getByRole("region", { name: "Situazione del gruppo" });
    const alert = page.getByRole("main").getByRole("alert");
    await page.goto(`/admin/importa?gruppo=${published.groupId}`);
    await expect(selected).toHaveValue(published.groupId);
    await expect(overview).toContainText("Pubblicazione attiva: revisione 1 · 100 domande");
    await expect(page.getByText(readyText)).toHaveCount(0);
    await page.setViewportSize({ width: 360, height: 800 });
    await selectFile(page, "estensione-5-domande.json", extension);
    await expect(alert).toHaveText("Il file contiene domande di coniugazione, ma il gruppo selezionato è «Articoli di prova». Seleziona un gruppo di coniugazione.");
    await expect(alert).toBeFocused();
    await expect(page.getByText(readyText)).toHaveCount(0);
    await expect(page.getByText(/Importazione completata/)).toHaveCount(0);
    await expect(selected).toHaveValue(published.groupId);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(await snapshot(published.groupId)).toEqual({ active_revision_id: published.id, drafts: [], memberships: 100 });
    expect(writes).toEqual([]);

    await page.getByText("Incolla JSON", { exact: true }).click();
    await expect(page.getByLabel("Contenuto JSON")).toHaveValue(JSON.stringify(extension));
    const accountMenu = page.getByRole("banner").getByRole("button", { name: "Menu", exact: true });
    if (await accountMenu.isVisible()) await accountMenu.click();
    const adminLink = page.getByRole("link", { name: "Amministrazione" });
    page.once("dialog", dialog => dialog.dismiss());
    await adminLink.click();
    await expect(selected).toHaveValue(published.groupId);
    await expect(page.getByLabel("Contenuto JSON")).toHaveValue(JSON.stringify(extension));

    await page.evaluate(() => { document.documentElement.dataset.importFeedbackSession = "same-document"; });
    if (await accountMenu.isVisible() && !await adminLink.isVisible()) await accountMenu.click();
    page.once("dialog", dialog => dialog.accept());
    await adminLink.click();
    const groupLink = (name: string, action: string) => page.getByRole("article").filter({ has: page.getByRole("heading", { name, exact: true }) })
      .getByRole("link", { name: action, exact: true });
    await groupLink("Articoli in bozza", "Continua la bozza").click();
    await expect(page).toHaveURL(`/admin/importa?gruppo=${working.groupId}`);
    await expect(page.locator("html")).toHaveAttribute("data-import-feedback-session", "same-document");
    await expect(selected).toHaveValue(working.groupId);
    await expect(overview).toContainText("2 domande salvate");
    await selectFile(page, "estensione-5-domande.json", extension);
    await expect(alert).toContainText("il gruppo selezionato è «Articoli in bozza»");
    await expect(page.getByText(readyText)).toHaveCount(0);
    expect(await snapshot(working.groupId)).toEqual({ active_revision_id: null, drafts: [working.id], memberships: 2 });
    expect(writes).toEqual([]);

    if (await accountMenu.isVisible() && !await adminLink.isVisible()) await accountMenu.click();
    page.once("dialog", dialog => dialog.accept());
    await adminLink.click();
    await groupLink("Coniugazioni di prova", "Aggiungi domande").click();
    await expect(page).toHaveURL(`/admin/importa?gruppo=${compatible.groupId}`);
    await expect(page.locator("html")).toHaveAttribute("data-import-feedback-session", "same-document");
    await expect(selected).toHaveValue(compatible.groupId);
    await selectFile(page, "estensione-5-domande.json", extension);
    await expect(page.getByText("Importazione completata: 5 domande aggiunte. Totale nella bozza: 11.")).toBeVisible();
    await expect(page.getByText("andare · imperfetto: aggiungi una domanda per loro.")).toBeVisible();
    await expect(overview).toContainText("Pubblicazione attiva: revisione 1 · 6 domande");
    await expect(page.getByRole("button", { name: "Pubblica", exact: true })).toHaveCount(0);
    expect(await snapshot(compatible.groupId)).toMatchObject({ active_revision_id: compatible.id, memberships: 17 });

    let releaseCheck!: () => void;
    const holdCheck = new Promise<void>(resolve => { releaseCheck = resolve; });
    await page.route("**/api/admin/scalable", async route => {
      if (route.request().headers()["x-admin-operation"] === "upload-check") await holdCheck;
      await route.continue();
    });
    try {
      await selectFile(page, "articoli.json", articles);
      await expect(page.getByText("Importazione in corso…")).toBeVisible();
      await expect(page.getByText(/Importazione completata|Pubblicazione bloccata/)).toHaveCount(0);
    } finally { releaseCheck(); }
    await expect(alert).toContainText("incompatibile con il gruppo selezionato «Coniugazioni di prova»");
    await expect(page.getByText(/Importazione completata|Pubblicazione bloccata/)).toHaveCount(0);
    expect(await snapshot(compatible.groupId)).toMatchObject({ active_revision_id: compatible.id, memberships: 17 });
  } finally { await fixture.close(); }
});
