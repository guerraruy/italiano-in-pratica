import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { openAdminAuthFixture } from "../fixtures/admin-auth";
import { basicQuiz } from "../fixtures/import-schema";
let fixture: Awaited<ReturnType<typeof openAdminAuthFixture>>;
let admin: Awaited<ReturnType<typeof fixture.identity>>;
const slugs: string[] = [];
test.beforeAll(async () => { fixture = await openAdminAuthFixture(); admin = await fixture.identity(); });
test.afterAll(async () => {
  if (!fixture) return;
  try {
    await fixture.db.query("delete from edition_revisions where edited_by=$1 and status='draft'", [admin.id]);
    await fixture.db.query("delete from quiz_editions where quiz_id in(select id from quizzes where slug=any($1))", [slugs]);
    await fixture.db.query("delete from quizzes where slug=any($1)", [slugs]);
  } finally { await fixture.close(); }
});
async function bounds(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  for (const control of await page.locator('main input, main textarea, main select, main button, main a').all()) {
    const box = await control.boundingBox(); expect(box!.x).toBeGreaterThanOrEqual(0); expect(box!.x + box!.width).toBeLessThanOrEqual(page.viewportSize()!.width); expect(box!.height).toBeGreaterThanOrEqual(44);
  }
}
test("editor: both formats, all fields, invalid/stale saves and responsive protected preview", async ({ page, context, browser }, testInfo) => {
  await page.goto("/admin");
  await page.getByLabel("Indirizzo email").fill(admin.email); await page.getByLabel("Password", { exact: true }).fill(admin.password);
  await page.getByRole("button", { name: "Accedi", exact: true }).click(); await expect(page).toHaveURL("/admin");
  const data = basicQuiz(); data.quiz.slug = `editor-${randomUUID()}`; slugs.push(data.quiz.slug);
  const imported = await page.request.post("/api/admin/import", { headers: { origin: "http://127.0.0.1:3100", "content-type": "application/json", "x-import-action": "new-edition", "x-import-source": "paste" }, data });
  expect(imported.status()).toBe(201); const { id } = await imported.json();
  await page.goto(`/admin/bozze/${id}`); await page.getByRole("link", { name: "Modifica bozza" }).click();
  const stale = await context.newPage(); await stale.goto(`/admin/bozze/${id}/modifica`);
  await page.getByLabel("Testo della domanda").focus();
  await page.keyboard.press("Tab"); await expect(page.getByLabel("Testo dell’opzione a")).toBeFocused();
  expect(await page.getByLabel("Testo dell’opzione a").evaluate((e) => getComputedStyle(e).outlineStyle)).toBe("solid");
  await page.getByLabel("Testo della domanda").fill("Nuovo testo <script>inerti</script>");
  await page.getByLabel("Testo dell’opzione a").fill("prima scelta");
  await page.getByRole("button", { name: "Aggiungi opzione" }).click();
  await page.getByLabel(/Testo dell’opzione o-/).fill("terza scelta");
  await page.getByLabel("Risposta corretta").selectOption("b");
  await page.getByRole("button", { name: "Rimuovi opzione b", exact: true }).click();
  await page.getByRole("button", { name: "Salva bozza e apri anteprima" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("questions[0].correctOptionId");
  await expect(page.getByRole("main").getByRole("alert")).toBeFocused();
  await expect(page.getByLabel("Risposta corretta")).toHaveAttribute("aria-invalid", "true");
  await page.getByLabel("Risposta corretta").selectOption("a");
  await page.getByLabel("Spiegazione").fill("Spiegazione modificata.");
  await page.getByLabel("Categoria", { exact: true }).fill("articoli");
  await bounds(page);
  await page.screenshot({ path: testInfo.outputPath("editor-choice.png"), fullPage: true });
  await page.getByLabel("Domanda", { exact: true }).selectOption("1");
  await page.getByLabel("Risposte accettate (una per riga)").fill("");
  await page.getByRole("button", { name: "Salva bozza e apri anteprima" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("questions[1].acceptedAnswers");
  await page.getByLabel("Risposte accettate (una per riga)").fill("un\nuno");
  await page.getByLabel("Spiegazione").fill("Seconda spiegazione.");
  await page.getByRole("button", { name: "Aggiungi filtro" }).click();
  await page.getByLabel("Etichetta").fill("Articoli disponibili"); await page.getByLabel("Valori (uno per riga)").fill("articoli");
  await page.getByRole("button", { name: "Aggiungi domanda a risposta scritta" }).click();
  await page.getByLabel("Testo della domanda").fill("Domanda aggiunta"); await page.getByLabel("Risposte accettate (una per riga)").fill("una");
  await page.getByRole("button", { name: "Aggiungi domanda a scelta multipla" }).click(); await page.getByRole("button", { name: "Rimuovi domanda", exact: true }).click();
  await bounds(page);
  expect(await page.getByLabel("Testo della domanda").evaluate((e) => getComputedStyle(e).fontSize)).toBe("16px");
  await page.screenshot({ path: testInfo.outputPath("editor.png"), fullPage: true });
  await page.getByRole("button", { name: "Salva bozza e apri anteprima" }).click();
  await expect(page).toHaveURL(`/admin/bozze/${id}`); await expect(page.getByRole("main")).toContainText("Spiegazione modificata.");
  await expect(page.getByRole("main")).toContainText("Domanda aggiunta"); expect(await page.locator("main script").count()).toBe(0);
  const saved = (await (await page.request.get(`/api/admin/drafts/${id}`)).json()).data;
  expect(saved.questions[0].id).toBe(data.questions[0].id); expect(saved.questions[0].correctOptionId).toBe("a"); expect(saved.questions[0].options[0].text).toBe("prima scelta"); expect(saved.questions[1].acceptedAnswers).toEqual(["un", "uno"]);
  await stale.getByLabel("Testo della domanda").fill("Modifica obsoleta");
  await stale.getByRole("button", { name: "Salva bozza e apri anteprima" }).click(); await expect(stale.getByRole("main").getByRole("alert")).toContainText("La bozza è stata modificata");
  await expect(stale.getByLabel("Testo della domanda")).toHaveValue("Modifica obsoleta");
  await stale.close();
  const guest = await browser.newContext();
  const denied = await guest.request.put(`http://127.0.0.1:3100/api/admin/drafts/${id}`, { data: {} }); expect(denied.status()).toBe(401);
  const guestPage = await guest.newPage(); await guestPage.goto(`http://127.0.0.1:3100/admin/bozze/${id}/modifica`); await expect(guestPage).toHaveURL(/\/accedi$/); expect(await guestPage.content()).not.toContain("Spiegazione modificata."); await guest.close();
});
