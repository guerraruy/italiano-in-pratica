import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { openTransportFixture } from "../fixtures/question-storage-admin-transport";
import { basicQuiz } from "../fixtures/import-schema";
test("creates and publishes native content through the existing administrative interface",async({page,request},info)=>{
 const f=await openTransportFixture(),q=basicQuiz();q.quiz.slug=`native-browser-${randomUUID()}`;
 try {
  await f.gate(true);
  expect((await request.post("/api/admin/import",{headers:{origin:"http://127.0.0.1:3100","x-import-action":"new-edition","x-import-source":"paste","content-type":"application/json"},data:q})).status()).toBe(401);
  await page.goto("/accedi");await page.getByLabel("Indirizzo email").fill(f.actor.email);await page.getByLabel("Password",{exact:true}).fill(f.actor.password);await page.getByRole("button",{name:"Accedi",exact:true}).click();await expect(page).toHaveURL("/admin");
  // The preserved legacy draft has a safe, explicit preparation action; no GET
  // can adopt it or publish through the obsolete full-document path.
  const legacy=(await f.db.query("select id from public.edition_revisions where edition_id='30000000-0000-4000-8000-000000000001' and status='draft'")).rows[0].id;
  await page.goto(`/admin/bozze/${legacy}/modifica`);
  const adoption=page.getByRole("button",{name:"Prepara la bozza",exact:true});await expect(adoption).toBeVisible();
  await adoption.focus();await expect(adoption).toBeFocused();expect(await adoption.evaluate(el=>el.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.screenshot({path:`test-results/native-adoption-${info.project.name}.png`,fullPage:true});
  await page.goto("/admin/importa");await page.getByLabel("Operazione",{exact:true}).selectOption("new-edition");await page.getByLabel("Contenuto JSON",{exact:true}).fill(JSON.stringify(q));await page.getByRole("button",{name:"Valida e salva bozza",exact:true}).click();
  await expect(page).toHaveURL(/\/admin\/bozze\/[a-f0-9-]+$/);
  const id=page.url().split("/").at(-1)!;
  expect((await f.db.query("select backend from private.revision_storage where revision_id=$1",[id])).rows[0].backend).toBe("versions");
  await expect(page.getByRole("button",{name:"Verifica la pagina successiva"})).toBeVisible();
  for(let i=0;i<12;i++){
   await page.getByRole("button",{name:"Verifica la pagina successiva"}).click();
   await expect(page.getByRole("button",{name:"Verifica la pagina successiva"})).toBeEnabled();
   if(await page.getByText(/^Validazione completata/).count())break;
  }
  await expect(page.getByText(/^Validazione completata/)).toBeVisible();
  await page.getByLabel("Confermo la pubblicazione della revisione verificata").check();await page.getByRole("button",{name:"Pubblica",exact:true}).click();
  await expect(page.getByText("Revisione pubblicata: i contenuti sono immutabili.")).toBeVisible();
  const row=(await f.db.query("select e.active_revision_id from public.quiz_editions e join public.edition_revisions r on r.edition_id=e.id where r.id=$1",[id])).rows[0];expect(row.active_revision_id).toBe(id);
  await expect(page.getByRole("button",{name:"Prepara bozza di correzione"})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.screenshot({path:`test-results/native-published-${info.project.name}.png`,fullPage:true});
  for(const input of await page.locator("input:not([type=checkbox]),textarea,select").all())expect(await input.evaluate(el=>parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(16);
 }finally{
  const family=(await f.db.query("select id from public.quizzes where slug=$1",[q.quiz.slug])).rows[0];if(family)f.trackFamily(family.id);
  await f.close();
 }
});
