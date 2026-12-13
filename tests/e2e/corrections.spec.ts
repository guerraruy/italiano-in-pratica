import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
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
    await fixture.db.query("begin"); await fixture.db.query("set local session_replication_role='replica'");
    for (const table of ["revision_answer_keys", "revision_questions"]) await fixture.db.query(`delete from ${table} where revision_id in(select r.id from edition_revisions r join quiz_editions e on e.id=r.edition_id join quizzes q on q.id=e.quiz_id where q.slug=any($1))`,[slugs]);
    await fixture.db.query("delete from edition_revisions where edition_id in(select e.id from quiz_editions e join quizzes q on q.id=e.quiz_id where q.slug=any($1))",[slugs]);
    await fixture.db.query("delete from quiz_editions where quiz_id in(select id from quizzes where slug=any($1))",[slugs]); await fixture.db.query("delete from quizzes where slug=any($1)",[slugs]); await fixture.db.query("commit");
  } finally { await fixture.close(); }
});
async function login(page:Page) {
  await page.goto("/admin"); await page.getByLabel("Indirizzo email").fill(admin.email); await page.getByLabel("Password",{exact:true}).fill(admin.password); await page.getByRole("button",{name:"Accedi",exact:true}).click(); await expect(page).toHaveURL("/admin");
}
async function bounds(page:Page) {
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  for(const el of await page.locator('main button, main a, form[aria-label="Correggi la revisione attuale"] label').all()) {
    const box=(await el.boundingBox())!; expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x+box.width).toBeLessThanOrEqual(page.viewportSize()!.width); expect(box.height).toBeGreaterThanOrEqual(44);
  }
}
test("corrections: publish changed keys without rebuilding; old attempts and inspectable history retain the original snapshot",async({page,browser,context},info)=>{
  test.setTimeout(90000); await login(page);
  const data=basicQuiz(); data.quiz.slug=`corrections-browser-${randomUUID()}`; data.quiz.title=`Correzione di grammatica ${data.quiz.slug}`; slugs.push(data.quiz.slug);
  const imported=await page.request.post("/api/admin/import",{headers:{origin:"http://127.0.0.1:3100","content-type":"application/json","x-import-action":"new-edition","x-import-source":"paste"},data}); expect(imported.status()).toBe(201); const {id}=await imported.json();
  await page.goto(`/admin/bozze/${id}`); await page.getByRole("checkbox").check(); await page.getByRole("button",{name:"Pubblica questa bozza"}).click(); await expect(page).toHaveURL("/admin?pubblicato=1");
  const editionId=(await fixture.db.query("select edition_id from edition_revisions where id=$1",[id])).rows[0].edition_id;
  const guest=await browser.newContext({viewport:page.viewportSize()!,locale:"it-IT"}); const study=await guest.newPage();
  try {
    await study.goto(`http://127.0.0.1:3100/catalogo/${data.quiz.slug}/1`);
    expect(await study.content()).not.toMatch(/correctOptionId|acceptedAnswers|Il pronome diretto maschile/);
    const started=study.waitForResponse("**/api/attempts/start"); await study.getByRole("button",{name:"Inizia il test"}).click(); const attempt:PublicAttempt=await(await started).json(); expect(attempt.revisionId).toBe(id);
    expect(JSON.stringify(attempt)).not.toMatch(/correctOptionId|acceptedAnswers|explanation/);
    // Follow the dashboard's actual edition history link.
    await page.reload(); const quiz = page.getByRole("article").filter({ has: page.getByRole("heading", { name: data.quiz.title, exact: true }) });
    await quiz.getByRole("button", { name: /Altre azioni/ }).click();
    await quiz.getByRole("link",{name:"Cronologia delle revisioni"}).click(); await expect(page).toHaveURL(`/admin/versioni/${editionId}/revisioni`);
    await page.getByRole("link",{name:"Ispeziona revisione"}).click(); await expect(page).toHaveURL(`/admin/revisioni/${id}`);
    await expect(page.getByRole("main")).toContainText(data.questions[0].explanation!); await expect(page.getByRole("main")).toContainText("Pubblicata · attuale"); await bounds(page);
    await page.screenshot({path:info.outputPath("published-history-detail.png"),fullPage:true});
    const stale=await context.newPage(); await stale.goto(`/admin/revisioni/${id}`);
    const button=page.getByRole("button",{name:"Crea bozza di correzione"}); await expect(button).toBeDisabled(); await page.getByRole("checkbox",{name:"Confermo la creazione di una bozza di correzione"}).check();
    await page.keyboard.press("Tab"); await expect(button).toBeFocused(); expect(await button.evaluate(e=>getComputedStyle(e).outlineStyle)).toBe("solid");
    const copied=page.waitForResponse("**/correction"); await page.keyboard.press("Enter"); expect((await copied).status()).toBe(201); await expect(page).toHaveURL(/\/admin\/bozze\/[a-f0-9-]+$/); const draftId=page.url().split("/").pop()!;
    await expect(page.getByRole("status")).toContainText("Bozza salvata"); await expect(page.getByRole("main")).toContainText("Bozza 2");
    await stale.bringToFront(); await stale.getByRole("checkbox").check(); await stale.getByRole("button",{name:"Crea bozza di correzione"}).click(); await expect(stale.getByRole("main").getByRole("alert")).toContainText("Riapri la cronologia"); await expect(stale.getByRole("main").getByRole("alert")).toBeFocused(); await bounds(stale); await stale.close();
    await page.getByRole("link",{name:"Modifica bozza"}).click(); await page.getByLabel("Testo della domanda").fill("Testo corretto <script>inerti</script>"); await page.getByLabel("Risposta corretta").selectOption("b"); await page.getByLabel("Spiegazione",{exact:true}).fill("Spiegazione riservata della nuova revisione.");
    await page.getByLabel("Domanda",{exact:true}).selectOption("1"); await page.getByLabel("Risposte accettate (una per riga)").fill("risposta nuova"); await page.getByRole("button",{name:"Salva bozza e apri anteprima"}).click(); await expect(page).toHaveURL(`/admin/bozze/${draftId}`);
    const stillLive=await study.request.post("http://127.0.0.1:3100/api/attempts/start",{headers:{origin:"http://127.0.0.1:3100"},data:{editionId,filters:{}}}); expect((await stillLive.json()).revisionId).toBe(id);
    await page.getByRole("checkbox").check(); await page.getByRole("button",{name:"Pubblica questa bozza"}).click(); await expect(page).toHaveURL("/admin?pubblicato=1");
    // Complete the mounted, pre-publication attempt against the original keys.
    for(let i=0;i<attempt.questions.length;i++) {
      const q=attempt.questions[i]; const source=data.questions.find(item=>item.id===q.id)!;
      if(source.type==="multiple-choice")await study.locator(`input[type=radio][value="${source.correctOptionId}"]`).check();else await study.getByLabel(/^La tua risposta alla domanda \d+$/).fill(source.acceptedAnswers[0]);
      if(i<attempt.questions.length-1)await study.getByRole("button",{name:"Successiva"}).click();
    }
    const submitted=study.waitForResponse("**/api/attempts/submit"); await study.getByRole("button",{name:"Correggi il test"}).click(); expect((await submitted).status()).toBe(200); await expect(study.getByText("2 / 2 corrette")).toBeVisible();
    await expect(study.getByRole("main")).not.toContainText("Spiegazione riservata della nuova revisione.");
    const retry=study.waitForResponse("**/api/attempts/start"); await study.getByRole("button",{name:"Riprova"}).click(); const fresh:PublicAttempt=await(await retry).json(); expect(fresh.revisionId).toBe(draftId); expect(fresh.envelope).not.toBe(attempt.envelope); expect(JSON.stringify(fresh)).not.toMatch(/correctOptionId|acceptedAnswers|explanation|Spiegazione riservata/);
    await page.goto(`/admin/versioni/${editionId}/revisioni`); await expect(page.getByRole("main")).toContainText("Pubblicata · precedente"); await expect(page.getByRole("main")).toContainText("Pubblicata · attuale"); await bounds(page); await page.screenshot({path:info.outputPath("revision-history.png"),fullPage:true});
    await page.goto(`/admin/revisioni/${id}`); await expect(page.getByRole("main")).toContainText(data.questions[0].explanation!); await expect(page.getByRole("button",{name:"Crea bozza di correzione"})).toHaveCount(0); await expect(page.getByRole("link",{name:"Modifica bozza"})).toHaveCount(0);
    await page.goto(`/admin/revisioni/${draftId}`); await expect(page.getByRole("main")).toContainText("Testo corretto <script>inerti</script>"); expect(await page.locator("main script").count()).toBe(0);
    for(const path of [`/api/admin/revisions/${id}`,`/api/admin/editions/${editionId}/revisions`]) {const denied=await guest.request.get(`http://127.0.0.1:3100${path}`);expect(denied.status()).toBe(401);expect(await denied.text()).not.toContain(data.questions[0].explanation!);}
    expect((await guest.request.post(`http://127.0.0.1:3100/api/admin/revisions/${draftId}/correction`,{data:{}})).status()).toBe(401);
    const deniedPage=await guest.newPage(); await deniedPage.goto(`http://127.0.0.1:3100/admin/revisioni/${id}`); await expect(deniedPage).toHaveURL(/\/accedi$/); expect(await deniedPage.content()).not.toContain(data.questions[0].explanation!);
  } finally {await guest.close();}
});
