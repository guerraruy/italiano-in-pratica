import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { openAdminAuthFixture } from "../fixtures/admin-auth";
import { basicQuiz, conjugationQuiz } from "../fixtures/import-schema";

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
  for (const item of await page.locator('main a, main button, main select, main textarea, main input').all()) {
    const box = await item.boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0); expect(box!.x + box!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    // Native radio hit areas are their full-size shared-renderer labels.
    if (await item.getAttribute("type") !== "radio") expect(box!.height).toBeGreaterThanOrEqual(44);
  }
}
test("import-preview: paste errors, explicit collisions, protected shared preview and file warnings", async ({ page, browser }, testInfo) => {
  expect((await page.request.get("/api/admin/drafts/40000000-0000-4000-8000-000000000003")).status()).toBe(401);
  await page.goto("/admin/importa"); await expect(page).toHaveURL("/accedi");
  await page.getByLabel("Indirizzo email").fill(admin.email); await page.getByLabel("Password", { exact: true }).fill(admin.password);
  await page.getByRole("button", { name: "Accedi", exact: true }).click();
  await page.getByRole("link", { name: "Importa JSON", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Importa JSON");
  await page.getByRole("link", { name: "Opzioni avanzate" }).click();
  await page.getByLabel("Operazione", { exact: true }).selectOption("new-edition");
  await page.getByLabel("Contenuto JSON").fill('{');
  await page.getByRole("button", { name: "Anteprima dell’importazione" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("JSON non valido");
  const data = basicQuiz(); data.quiz.slug = `browser-${randomUUID()}`; slugs.push(data.quiz.slug);
  data.questions[0].prompt = '<script>window.importExecuted=true</script>';
  data.questions[1].explanation = "Spiegazione privata solo per l’amministratore.";
  const invalid = structuredClone(data);
  if (invalid.questions[0].type === "multiple-choice") invalid.questions[0].correctOptionId = "missing";
  await page.getByLabel("Contenuto JSON").fill(JSON.stringify(invalid));
  await page.getByRole("button", { name: "Anteprima dell’importazione" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("questions[0].correctOptionId");
  await bounds(page);
  expect(await page.getByLabel("Contenuto JSON").evaluate((e) => getComputedStyle(e).fontSize)).toBe("16px");
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: testInfo.outputPath("import-errors.png"), fullPage: true });
  await page.getByLabel("Contenuto JSON").fill(JSON.stringify(data));
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Anteprima dell’importazione" })).toBeFocused();
  expect(await page.getByRole("button", { name: "Anteprima dell’importazione" }).evaluate((e) => getComputedStyle(e).outlineStyle)).toBe("solid");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Valida e salva bozza" }).click();
  await expect(page).toHaveURL(/\/admin\/bozze\/[a-f0-9-]+$/);
  const id = page.url().split("/").pop()!;
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Anteprima della bozza");
  await expect(page.getByRole("status")).toContainText("Bozza salvata");
  await expect(page.getByRole("main")).toContainText(data.questions[0].prompt);
  await expect(page.getByRole("main")).toContainText("Spiegazione privata solo per l’amministratore.");
  expect(await page.evaluate(() => (window as Window & { importExecuted?: boolean }).importExecuted)).toBeUndefined();
  expect(await page.locator("main script").count()).toBe(0);
  await page.getByRole("radio").first().check();
  await expect(page.getByRole("radio").first()).toBeChecked();
  await page.getByRole("textbox").fill("risposta di anteprima");
  await bounds(page);
  await expect(page.getByRole("button", { name: "Pubblica questa bozza" })).toBeDisabled();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: testInfo.outputPath("draft-preview.png"), fullPage: true });
  const preview = await page.request.get(`/api/admin/drafts/${id}`);
  expect(preview.status()).toBe(200); expect(preview.headers()["cache-control"]).toContain("private, no-store");
  const guest = await browser.newContext();
  expect((await guest.request.get(`http://127.0.0.1:3100/api/admin/drafts/${id}`)).status()).toBe(401);
  const guestPage = await guest.newPage();
  await guestPage.goto(`http://127.0.0.1:3100/admin/bozze/${id}`); await expect(guestPage).toHaveURL(/\/accedi$/);
  expect(await guestPage.content()).not.toContain("Spiegazione privata solo per l’amministratore.");
  await guest.close();
  await page.getByRole("link", { name: "Importa JSON", exact: true }).click();
  await page.getByRole("link", { name: "Opzioni avanzate" }).click();
  await page.getByLabel("Operazione", { exact: true }).selectOption("new-edition");
  await page.getByLabel("Contenuto JSON").fill(JSON.stringify(data));
  await page.getByRole("button", { name: "Anteprima dell’importazione" }).click();
  await page.getByRole("button", { name: "Valida e salva bozza" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Questo gruppo esiste già");
  await page.getByLabel("Operazione", { exact: true }).selectOption("draft-revision");
  await page.getByRole("button", { name: "Anteprima dell’importazione" }).click();
  await page.getByLabel("Confermo la sostituzione di tutte le domande nella nuova bozza.").check();
  await page.getByRole("button", { name: "Valida e salva bozza" }).click();
  await expect(page).toHaveURL(/\/admin\/bozze\/[a-f0-9-]+$/);
  expect(page.url()).not.toContain(id);
  await expect(page.getByRole("main")).toContainText("Bozza 2");
  await page.getByRole("link", { name: "Importa JSON", exact: true }).click();
  await page.getByRole("link", { name: "Opzioni avanzate" }).click();
  await page.getByLabel("Operazione", { exact: true }).selectOption("new-edition");
  await page.getByLabel("Origine del JSON").selectOption("file");
  const partial = conjugationQuiz(); partial.quiz.slug = `browser-${randomUUID()}`; slugs.push(partial.quiz.slug); partial.questions.pop();
  await page.getByLabel("File JSON", { exact: true }).setInputFiles({ name: "bozza.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(partial)) });
  await bounds(page);
  await page.getByRole("button", { name: "Anteprima dell’importazione" }).click();
  await page.getByRole("button", { name: "Valida e salva bozza" }).click();
  await expect(page).toHaveURL(/\/admin\/bozze\/[a-f0-9-]+$/);
  await expect(page.getByRole("region", { name: /Avvisi/ })).toContainText("loro");
  await expect(page.getByRole("main")).toContainText("Carica file JSON");
  await bounds(page);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: testInfo.outputPath("partial-preview.png"), fullPage: true });
});
