import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { openAdminAuthFixture } from "../fixtures/admin-auth";
import { conjugationQuiz } from "../fixtures/import-schema";
import type { QuizImportV1 } from "../../lib/validation/import-schema";
import type { PublicAttempt } from "../../lib/attempts/public-attempt";
let fixture: Awaited<ReturnType<typeof openAdminAuthFixture>>;
let admin: Awaited<ReturnType<typeof fixture.identity>>;
const slugs: string[] = [];
test.beforeAll(async () => { fixture = await openAdminAuthFixture(); admin = await fixture.identity(); });
test.afterAll(async () => {
  if (!fixture) return;
  try {
    await fixture.db.query("begin"); await fixture.db.query("set local session_replication_role='replica'");
    for (const table of ["revision_answer_keys", "revision_questions"]) await fixture.db.query(`delete from ${table} where revision_id in(select r.id from edition_revisions r join quiz_editions e on e.id=r.edition_id join quizzes q on q.id=e.quiz_id where q.slug=any($1))`,[slugs]);
    await fixture.db.query("delete from edition_revisions where edition_id in(select e.id from quiz_editions e join quizzes q on q.id=e.quiz_id where q.slug=any($1))",[slugs]);
    await fixture.db.query("delete from quiz_editions where quiz_id in(select id from quizzes where slug=any($1))",[slugs]); await fixture.db.query("delete from quizzes where slug=any($1)",[slugs]); await fixture.db.query("commit");
  } finally { await fixture.close(); }
});
async function login(page: Page) {
  await page.goto("/admin"); await page.getByLabel("Indirizzo email").fill(admin.email); await page.getByLabel("Password",{exact:true}).fill(admin.password); await page.getByRole("button",{name:"Accedi",exact:true}).click(); await expect(page).toHaveURL("/admin");
}
async function bounds(page: Page) {
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  for (const el of await page.locator('form[aria-label="Pubblicazione"] button, form[aria-label="Pubblicazione"] label').all()) {
    const box=(await el.boundingBox())!; expect(box.height).toBeGreaterThanOrEqual(44); expect(box.width).toBeGreaterThanOrEqual(44); expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x+box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  }
}
test("publish-editions: import, preview, edit and publish independent 30/40 pools, then discover, grade and retry without rebuilding",async({page,browser},info)=>{
  test.setTimeout(90000);
  await login(page);
  const slug=`publish-browser-${randomUUID()}`; slugs.push(slug);
  const guest=await browser.newContext({viewport:page.viewportSize()!,locale:"it-IT"}); const study=await guest.newPage();
  try {
    // Visit before publication to exercise freshness in an already running app.
    await study.goto("http://127.0.0.1:3100/catalogo/categorie/conjugation");
    const datasets: QuizImportV1[]=[];
    for(const number of [1,2]) {
      const data: QuizImportV1=JSON.parse(readFileSync(`tests/fixtures/database/edition-${number}.json`,"utf8")); data.quiz.slug=slug; data.quiz.title=`Test pubblicazione ${slug}`; datasets.push(data);
      await page.goto("/admin/importa?avanzate=1"); await page.getByLabel("Operazione",{exact:true}).selectOption("new-edition"); await page.getByLabel("Contenuto JSON").fill(JSON.stringify(data)); await page.getByRole("button", { name: "Anteprima dell’importazione" }).click(); await page.getByRole("button",{name:"Valida e salva bozza"}).click();
      await expect(page).toHaveURL(/\/admin\/bozze\/[a-f0-9-]+$/); await expect(page.getByRole("main")).toContainText(`Domande: ${number===1?30:40}`);
      const previewUrl=page.url(); const id=previewUrl.split("/").pop()!;
      expect((await study.request.get(`http://127.0.0.1:3100/api/admin/drafts/${id}`)).status()).toBe(401);
      await page.getByRole("link",{name:"Modifica bozza"}).click();
      const prompt=`Domanda revisionata per il gruppo ${number}`; await page.getByLabel("Testo della domanda").fill(prompt); data.questions[0].prompt=prompt;
      await page.getByRole("button",{name:"Salva bozza e apri anteprima"}).click(); await expect(page).toHaveURL(previewUrl);
      const publish=page.getByRole("button",{name:"Pubblica questa bozza"}); await expect(publish).toBeDisabled(); await bounds(page);
      await page.getByRole("checkbox",{name:"Confermo la pubblicazione di questa bozza"}).check();
      await page.keyboard.press("Tab"); await expect(publish).toBeFocused(); expect(await publish.evaluate(e=>getComputedStyle(e).outlineStyle)).toBe("solid");
      await page.screenshot({path:info.outputPath(`publication-${number}.png`),fullPage:false});
      const publication=page.waitForResponse("**/publish"); await page.keyboard.press("Enter"); expect((await publication).status()).toBe(200); await expect(page).toHaveURL("/admin?pubblicato=1"); await expect(page.getByRole("main").getByRole("status")).toContainText("Gruppo pubblicato");
      const editionRow=(await fixture.db.query("select e.id,e.active_revision_id from quiz_editions e join quizzes q on q.id=e.quiz_id where q.slug=$1 and e.number=$2",[slug,number])).rows[0]; expect(editionRow.active_revision_id).toBe(id);
    }
    await study.reload();
    await expect(study.locator(`a[href="/catalogo/${slug}/1"]`)).toContainText("30 domande");
    await expect(study.locator(`a[href="/catalogo/${slug}/2"]`)).toContainText("40 domande");
    for (const data of datasets) {
      const number=data.edition.number;
      await study.goto(`http://127.0.0.1:3100/catalogo/${slug}/${number}`);
      const html=await study.content(); expect(html).not.toMatch(/acceptedAnswers|correctOptionId|accepted_answers|correct_option_id|Forma del presente indicativo/);
      await study.getByLabel("Verbo", { exact: true }).click(); await study.getByRole("checkbox", { name: "andare", exact: true }).check(); await study.getByRole("button", { name: /^Conferma selezione/ }).click(); await study.getByLabel("Tempo verbale", { exact: true }).click(); await study.getByRole("checkbox", { name: "presente", exact: true }).check();
      const started=study.waitForResponse("**/api/attempts/start"); await study.getByRole("button",{name:"Inizia il test"}).click(); const startResponse=await started; const attempt:PublicAttempt=await startResponse.json(); expect(attempt.questions).toHaveLength(6); expect(attempt.edition.number).toBe(number); expect(JSON.stringify(attempt)).not.toMatch(/acceptedAnswers|correctOptionId|explanation/);
      for(let i=0;i<6;i++) {
        const q=data.questions.find(q=>q.id===attempt.questions[i].id)!; if(q.type!=="text-input") throw new Error("Expected conjugation text input");
        await study.getByLabel(/^La tua risposta alla domanda \d+$/).fill(q.acceptedAnswers[0]); if(i<5) await study.getByRole("button",{name:"Successiva"}).click();
      }
      const submitted=study.waitForResponse("**/api/attempts/submit"); await study.getByRole("button",{name:"Correggi il test"}).click(); expect((await submitted).status()).toBe(200); await expect(study.getByText("6 / 6 corrette")).toBeVisible();
      const retry=study.waitForResponse("**/api/attempts/start"); await study.getByRole("button",{name:"Riprova"}).click(); const fresh:PublicAttempt=await(await retry).json(); expect(fresh.revisionId).toBe(attempt.revisionId); expect(fresh.envelope).not.toBe(attempt.envelope); expect(fresh.questions.map(q=>q.id)).not.toEqual(attempt.questions.map(q=>q.id));
      await study.getByRole("button",{name:"Abbandona il test",exact:true}).click(); await study.getByRole("button",{name:"Abbandona e torna ai gruppi"}).click();
    }
  } finally { await guest.close(); }
});
test("publish-editions: incomplete drafts show Italian blocking paths and stale preview cannot publish",async({page,context},info)=>{
  await login(page); const data=conjugationQuiz(); data.quiz.slug=`publish-invalid-${randomUUID()}`; slugs.push(data.quiz.slug); data.questions.pop();
  const imported=await page.request.post("/api/admin/import",{headers:{origin:"http://127.0.0.1:3100","content-type":"application/json","x-import-action":"new-edition","x-import-source":"paste"},data}); expect(imported.status()).toBe(201); const {id}=await imported.json();
  await page.goto(`/admin/bozze/${id}`); await expect(page.getByRole("main")).toContainText("Avvisi: questa bozza non è pronta");
  await page.getByRole("checkbox").check(); await page.getByRole("button",{name:"Pubblica questa bozza"}).click();
  const alert=page.getByRole("main").getByRole("alert"); await expect(alert).toContainText("Pubblicazione non riuscita"); await expect(alert).toContainText("loro"); await expect(alert).toBeFocused(); await bounds(page); await page.screenshot({path:info.outputPath("publication-errors.png"),fullPage:false});
  const stale=await context.newPage();
  try {
    await stale.goto(`/admin/bozze/${id}`); await page.getByRole("link",{name:"Modifica bozza"}).click(); await page.getByLabel("Testo della domanda").fill("Testo modificato dopo l’anteprima"); await page.getByRole("button",{name:"Salva bozza e apri anteprima"}).click(); await expect(page).toHaveURL(`/admin/bozze/${id}`);
    await stale.getByRole("checkbox").check(); await stale.getByRole("button",{name:"Pubblica questa bozza"}).click(); await expect(stale.getByRole("main").getByRole("alert")).toContainText("Riapri l’anteprima");
    expect((await fixture.db.query("select status from edition_revisions where id=$1",[id])).rows[0].status).toBe("draft");
  } finally { await stale.close(); }
});
