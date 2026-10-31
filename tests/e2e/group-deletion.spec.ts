import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { openAdminAuthFixture } from "../fixtures/admin-auth";
import { basicQuiz } from "../fixtures/import-schema";
import type { PublicAttempt } from "../../lib/attempts/public-attempt";
let fixture: Awaited<ReturnType<typeof openAdminAuthFixture>>;
let admin: Awaited<ReturnType<typeof fixture.identity>>;
const slugs: string[] = [];
test.beforeAll(async () => { fixture = await openAdminAuthFixture(); admin = await fixture.identity(); });
test.afterAll(async () => {
  if (!fixture) return;
  try {
    const client = fixture.client(); await client.auth.signInWithPassword(admin);
    const groups = (await fixture.db.query("select e.id from quiz_editions e join quizzes q on q.id=e.quiz_id where q.slug=any($1)", [slugs])).rows;
    for (const { id } of groups) {
      const { data, error } = await client.rpc("preview_quiz_group_deletion", { group_id: id });
      if (error) throw Error("Synthetic preview cleanup failed");
      if ((await client.rpc("delete_quiz_group", { group_id: id, expected_fingerprint: data.fingerprint, confirmation: "ELIMINA" })).error) throw Error("Synthetic deletion cleanup failed");
    }
    await fixture.db.query("delete from quizzes where slug=any($1)", [slugs]);
  } finally { await fixture.close(); }
});
test("permanent group deletion: typed confirmation, keyboard dialog, stale preview, catalog/direct URLs and safe tokens", async ({ page, browser }, info) => {
  test.setTimeout(90000);
  await page.goto("/admin"); await page.getByLabel("Indirizzo email").fill(admin.email); await page.getByLabel("Password", { exact: true }).fill(admin.password);
  await page.getByRole("button", { name: "Accedi", exact: true }).click(); await expect(page).toHaveURL("/admin");
  const data = basicQuiz(); data.quiz.slug = `deletion-browser-${randomUUID()}`; slugs.push(data.quiz.slug);
  const ids: string[] = [];
  for (const number of [1, 2]) {
    data.edition.number = number;
    const imported = await page.request.post("/api/admin/import", { headers: { origin: "http://127.0.0.1:3100", "content-type": "application/json", "x-import-action": "new-edition", "x-import-source": "paste" }, data });
    expect(imported.status()).toBe(201); const { id } = await imported.json();
    await page.goto(`/admin/bozze/${id}`); await page.getByRole("checkbox").check(); await page.getByRole("button", { name: "Pubblica questa bozza" }).click(); await expect(page).toHaveURL("/admin?pubblicato=1");
    const edition = (await fixture.db.query("select edition_id from edition_revisions where id=$1", [id])).rows[0].edition_id; ids.push(edition);
    await page.goto(`/admin/versioni/${edition}/gestione`); await page.getByLabel("Nome pubblico", { exact: true }).fill("Stesso nome di gruppo"); await page.getByRole("button", { name: "Salva nome" }).click(); await expect(page).toHaveURL("/admin?nome=1");
  }
  const guest = await browser.newContext({ viewport: page.viewportSize()!, locale: "it-IT" });
  try {
    const study = await guest.newPage(); await study.goto(`http://127.0.0.1:3100/catalogo/${data.quiz.slug}/1`);
    const started = study.waitForResponse("**/api/attempts/start"); await study.getByRole("button", { name: "Inizia il test" }).click(); const attempt: PublicAttempt = await (await started).json();
    expect((await guest.request.get(`http://127.0.0.1:3100/api/admin/editions/${ids[0]}/deletion`)).status()).toBe(401);
    await page.goto(`/admin/versioni/${ids[0]}/gestione`);
    const opener = page.getByRole("button", { name: "Elimina definitivamente", exact: true }); await opener.focus(); await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog"), cancel = dialog.getByRole("button", { name: "Annulla" });
    await expect(dialog.getByText("Stesso nome di gruppo", { exact: true })).toBeVisible(); await expect(dialog.getByRole("heading", { name: "Elimina definitivamente" })).toBeFocused();
    expect(await dialog.textContent()).not.toMatch(/acceptedAnswers|correctOptionId|explanation|risposta privata/);
    expect(await dialog.textContent()).toContain(ids[0]);
    await page.screenshot({ path: info.outputPath("group-deletion-summary.png"), fullPage: false });
    await page.keyboard.press("Escape"); await expect(dialog).not.toBeVisible(); await expect(opener).toBeFocused();
    await opener.click(); const input = dialog.getByLabel("Per confermare, scrivi ELIMINA");
    const remove = dialog.getByRole("button", { name: "Elimina definitivamente" }); await expect(remove).toBeDisabled();
    await input.fill("elimina"); await expect(remove).toBeDisabled();
    await fixture.db.query("update quiz_editions set display_name='Nome modificato durante la conferma' where id=$1", [ids[0]]);
    await input.fill("ELIMINA"); await remove.click(); await expect(dialog.getByRole("alert")).toContainText("cambiati"); await expect(dialog.getByRole("alert")).toBeFocused(); await expect(remove).toBeDisabled();
    await cancel.click(); await opener.click(); await expect(dialog.getByText("Nome modificato durante la conferma")).toBeVisible();
    await input.fill("ELIMINA"); await input.focus(); await page.keyboard.press("Tab"); await expect(cancel).toBeFocused(); await page.keyboard.press("Tab"); await expect(remove).toBeFocused();
    expect(await remove.evaluate(el => getComputedStyle(el).outlineStyle)).toBe("solid");
    await page.keyboard.press("Tab"); await expect(input).toBeFocused(); await page.keyboard.press("Shift+Tab"); await expect(remove).toBeFocused();
    expect(await input.evaluate(el => getComputedStyle(el).fontSize)).toBe("16px");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    for (const control of await dialog.locator("button:visible,input:visible").all()) {
      const box = (await control.boundingBox())!; expect(box.height).toBeGreaterThanOrEqual(44); expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    }
    await page.screenshot({ path: info.outputPath("group-deletion-dialog.png"), fullPage: false });
    await remove.click(); await expect(page).toHaveURL("/admin?eliminato=1"); await expect(page.getByRole("status")).toContainText("Gruppo eliminato definitivamente");
    await expect(page.locator(`a[href="/admin/versioni/${ids[0]}/gestione"]`)).toHaveCount(0);
    await expect(page.locator(`a[href="/admin/versioni/${ids[1]}/gestione"]`)).toBeVisible();
    const direct = await guest.newPage(); await direct.goto(`http://127.0.0.1:3100/catalogo/${data.quiz.slug}/1`); await expect(direct.getByRole("heading", { name: "Pagina non trovata" })).toBeVisible();
    await direct.goto(`http://127.0.0.1:3100/catalogo/categorie/grammar%3Aarticoli`);
    await expect(direct.locator(`a[href="/catalogo/${data.quiz.slug}/1"]`)).toHaveCount(0); await expect(direct.locator(`a[href="/catalogo/${data.quiz.slug}/2"]`)).toBeVisible();
    await direct.goto(`http://127.0.0.1:3100/catalogo/${data.quiz.slug}/2`); await expect(direct.getByRole("button", { name: "Inizia il test" })).toBeEnabled();
    for (let index = 0; index < attempt.questions.length; index++) {
      if (attempt.questions[index].type === "multiple-choice") await study.getByRole("radio").first().check();
      else await study.getByRole("textbox").fill("risposta");
      if (index < attempt.questions.length - 1) await study.getByRole("button", { name: "Successiva" }).click();
    }
    await study.getByRole("button", { name: "Rivedi le risposte" }).click();
    await study.getByRole("button", { name: "Conferma e invia il test" }).click();
    await expect(study.getByRole("main").getByRole("alert")).toContainText("Il gruppo non è più disponibile");
    await expect(study.getByRole("heading", { name: "Correzioni" })).toHaveCount(0);
    const response = await guest.request.post("http://127.0.0.1:3100/api/attempts/submit", { headers: { origin: "http://127.0.0.1:3100" }, data: { envelope: attempt.envelope, answers: attempt.questions.map(q => ({ questionId: q.id, answer: q.type === "multiple-choice" ? q.options![0].id : "risposta" })) } });
    expect(response.status()).toBe(410); expect(JSON.stringify(await response.json())).toContain("non è disponibile");
  } finally { await guest.close(); }
});
