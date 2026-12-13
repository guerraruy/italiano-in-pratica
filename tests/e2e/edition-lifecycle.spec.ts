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
    await fixture.db.query("delete from edition_lifecycle_metadata where edition_id in(select e.id from quiz_editions e join quizzes q on q.id=e.quiz_id where q.slug=any($1))",[slugs]);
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
  for(const el of await page.locator('main button:visible, main input:visible, main a:visible, form[aria-label="Copia in un nuovo gruppo"] label:visible').all()) {
    const box=(await el.boundingBox())!; expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x+box.width).toBeLessThanOrEqual(page.viewportSize()!.width); expect(box.height).toBeGreaterThanOrEqual(44);
  }
}
test("edition-lifecycle: independent editable copy, collisions, withdraw/archive and pinned grading without rebuild", async ({page,browser,context},info)=>{
  test.setTimeout(90000);await login(page);
  const data=basicQuiz();data.quiz.slug=`lifecycle-browser-${randomUUID()}`;data.quiz.title=`Gestione di grammatica ${data.quiz.slug}`;slugs.push(data.quiz.slug);
  const imported=await page.request.post("/api/admin/import",{headers:{origin:"http://127.0.0.1:3100","content-type":"application/json","x-import-action":"new-edition","x-import-source":"paste"},data});expect(imported.status()).toBe(201);const {id}=await imported.json();
  await page.goto(`/admin/bozze/${id}`);await page.getByRole("checkbox").check();await page.getByRole("button",{name:"Pubblica questa bozza"}).click();await expect(page).toHaveURL("/admin?pubblicato=1");
  const editionId=(await fixture.db.query("select edition_id from edition_revisions where id=$1",[id])).rows[0].edition_id;
  const snapshot=async()=>(await fixture.db.query("select to_jsonb(r) item from edition_revisions r where id=$1",[id])).rows;
  const original=await snapshot();
  const quiz = page.getByRole("article").filter({ has: page.getByRole("heading", { name: data.quiz.title, exact: true }) });
  await quiz.getByRole("button", { name: /Altre azioni/ }).click();
  await quiz.getByRole("link",{name:"Gestisci gruppo"}).click();await expect(page).toHaveURL(`/admin/versioni/${editionId}/gestione`);
  await bounds(page);expect(await page.getByLabel("Titolo del nuovo gruppo").evaluate(e=>getComputedStyle(e).fontSize)).toBe("16px");
  await page.screenshot({path:info.outputPath("edition-lifecycle.png"),fullPage:true});
  await page.getByLabel("Nome pubblico", { exact: true }).fill("Identificare il pronome");
  await page.getByRole("button", { name: "Salva nome", exact: true }).click();
  await expect(page).toHaveURL("/admin?nome=1");
  await expect(page.getByRole("status")).toContainText("Nome del gruppo aggiornato");
  await page.goto(`/admin/versioni/${editionId}/gestione`);
  await expect(page.getByLabel("Nome pubblico", { exact: true })).toHaveValue("Identificare il pronome");
  expect(await snapshot()).toEqual(original);
  const publicGroup = await context.newPage();
  await publicGroup.goto(`/catalogo/${data.quiz.slug}/1`);
  await expect(publicGroup.locator("main h1")).toHaveText("Identificare il pronome");
  await publicGroup.close();
  const copy=page.getByRole("button",{name:"Copia in un nuovo gruppo"});await expect(copy).toBeDisabled();
  await page.getByLabel("Numero del nuovo gruppo").fill("1");await page.getByRole("checkbox",{name:"Confermo la creazione di un gruppo indipendente"}).check();await copy.click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("numero è già utilizzato");await expect(page.getByRole("main").getByRole("alert")).toBeFocused();
  await page.getByLabel("Numero del nuovo gruppo").fill("2");await page.getByLabel("Titolo del nuovo gruppo").fill("Copia indipendente <script>inerte</script>");
  await page.getByRole("checkbox",{name:"Confermo la creazione di un gruppo indipendente"}).focus();await page.keyboard.press("Tab");await expect(copy).toBeFocused();expect(await copy.evaluate(e=>getComputedStyle(e).outlineStyle)).toBe("solid");
  await page.keyboard.press("Enter");await expect(page).toHaveURL(/\/admin\/bozze\/[a-f0-9-]+$/);const copyId=page.url().split("/").pop()!;
  await expect(page.getByRole("main")).toContainText("Copia indipendente <script>inerte</script>");expect(await page.locator("main script").count()).toBe(0);
  // Add/remove through the established editor, then explicitly publish the copy.
  await page.getByRole("link",{name:"Modifica bozza"}).click();
  await page.getByRole("button",{name:"Rimuovi domanda",exact:true}).click();
  await page.getByRole("button",{name:"Aggiungi domanda a risposta scritta"}).click();await page.getByLabel("Testo della domanda").fill("Domanda della copia");await page.getByLabel("Categoria",{exact:true}).fill("articoli");await page.getByLabel("Risposte accettate (una per riga)").fill("una");
  await page.getByRole("button",{name:"Salva bozza e apri anteprima"}).click();await expect(page).toHaveURL(`/admin/bozze/${copyId}`);
  await page.getByRole("checkbox").check();await page.getByRole("button",{name:"Pubblica questa bozza"}).click();await expect(page).toHaveURL("/admin?pubblicato=1");expect(await snapshot()).toEqual(original);
  const guest=await browser.newContext({viewport:page.viewportSize()!,locale:"it-IT"});const study=await guest.newPage();
  try {
    await study.goto(`http://127.0.0.1:3100/catalogo/${data.quiz.slug}/1`);expect(await study.content()).not.toMatch(/correctOptionId|acceptedAnswers|Il pronome diretto maschile/);
    const started=study.waitForResponse("**/api/attempts/start");await study.getByRole("button",{name:"Inizia il test"}).click();const attempt:PublicAttempt=await(await started).json();expect(attempt.revisionId).toBe(id);expect(JSON.stringify(attempt)).not.toMatch(/acceptedAnswers|correctOptionId|explanation/);
    const direct=await guest.newPage();await direct.goto(`http://127.0.0.1:3100/catalogo/categorie/grammar%3Aarticoli`);await expect(direct.locator(`a[href="/catalogo/${data.quiz.slug}/2"]`)).toBeVisible();
    await page.goto(`/admin/versioni/${editionId}/gestione`);const stale=await context.newPage();await stale.goto(`/admin/versioni/${editionId}/gestione`);
    await page.getByRole("checkbox",{name:"Confermo l’operazione sul gruppo indicato"}).check();await page.getByRole("button",{name:"Ritira dalla pubblicazione"}).click();await expect(page).toHaveURL("/admin?gestione=1");await expect(page.getByRole("status")).toContainText("Visibilità del gruppo aggiornata");
    await stale.bringToFront();await stale.getByRole("checkbox",{name:"Confermo l’operazione sul gruppo indicato"}).check();await stale.getByRole("button",{name:"Archivia gruppo"}).click();await expect(stale.getByRole("main").getByRole("alert")).toContainText("Riapri la gestione");await expect(stale.getByRole("main").getByRole("alert")).toBeFocused();await stale.close();
    for(const path of [`/catalogo/${data.quiz.slug}/1`,`/catalogo/${data.quiz.slug}/2`]){
      await direct.goto(`http://127.0.0.1:3100${path}`);
      if(path.endsWith("/1"))await expect(direct.getByRole("heading",{name:"Pagina non trovata"})).toBeVisible();else await expect(direct.getByRole("button",{name:"Inizia il test"})).toBeEnabled();
    }
    const hiddenStart=await guest.request.post("http://127.0.0.1:3100/api/attempts/start",{headers:{origin:"http://127.0.0.1:3100"},data:{editionId,filters:{}}});expect(hiddenStart.status()).toBe(404);
    await page.goto(`/admin/versioni/${editionId}/gestione`);await page.getByRole("checkbox",{name:"Confermo l’operazione sul gruppo indicato"}).check();await page.getByRole("button",{name:"Archivia gruppo"}).click();await expect(page).toHaveURL("/admin?gestione=1");
    await direct.goto(`http://127.0.0.1:3100/catalogo/${data.quiz.slug}/1`);await expect(direct.getByRole("heading",{name:"Pagina non trovata"})).toBeVisible();
    // The mounted source attempt is still gradeable after both operations.
    for(let i=0;i<attempt.questions.length;i++){
      const source=data.questions.find(q=>q.id===attempt.questions[i].id)!;
      if(source.type==="multiple-choice")await study.locator(`input[type=radio][value="${source.correctOptionId}"]`).check();else await study.getByLabel(/^La tua risposta alla domanda \d+$/).fill(source.acceptedAnswers[0]);
      if(i<attempt.questions.length-1)await study.getByRole("button",{name:"Successiva"}).click();
    }
    await study.getByRole("button",{name:"Correggi il test"}).click();await expect(study.getByText("2 / 2 corrette")).toBeVisible();
    await study.getByRole("button",{name:"Riprova"}).click();await expect(study.getByRole("main").getByRole("alert")).toBeVisible();
    await direct.goto(`http://127.0.0.1:3100/catalogo/${data.quiz.slug}/2`);const siblingStart=direct.waitForResponse("**/api/attempts/start");await direct.getByRole("button",{name:"Inizia il test"}).click();expect((await(await siblingStart).json()).revisionId).toBe(copyId);
    await page.goto(`/admin/versioni/${editionId}/revisioni`);await page.getByRole("link",{name:"Ispeziona revisione"}).click();await expect(page.getByRole("main")).toContainText(data.questions[0].explanation!);expect(await snapshot()).toEqual(original);
    await page.goto(`/admin/versioni/${editionId}/gestione`);await expect(page.getByRole("heading",{name:"Gestisci gruppo",exact:true})).toBeVisible();await expect(page.getByRole("button",{name:"Archivia gruppo"})).toHaveCount(0);await bounds(page);await page.screenshot({path:info.outputPath("edition-archived.png"),fullPage:true});
    const denied=await guest.request.post(`http://127.0.0.1:3100/api/admin/editions/${editionId}/lifecycle`,{data:{}});expect(denied.status()).toBe(401);expect(await denied.text()).not.toContain(data.questions[0].explanation!);
    await direct.goto(`http://127.0.0.1:3100/admin/versioni/${editionId}/gestione`);await expect(direct).toHaveURL(/\/accedi$/);
  } finally {await guest.close();}
});
