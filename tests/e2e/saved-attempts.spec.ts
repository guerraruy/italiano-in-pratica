import { expect, test, type Page } from "@playwright/test";
import { openAdminAuthFixture } from "../fixtures/admin-auth";
let fixture: Awaited<ReturnType<typeof openAdminAuthFixture>>;
test.beforeAll(async()=>{fixture=await openAdminAuthFixture();});
test.afterAll(async()=>{await fixture?.close();});
async function login(page:Page,user:{email:string;password:string}) {
  const r=await page.request.post("/api/auth/learner-login",{headers:{origin:"http://127.0.0.1:3100"},data:{email:user.email,password:user.password}}); expect(r.status()).toBe(200);
}
async function begin(page:Page) {
  await page.goto("/catalogo/articoli/1"); const pending=page.waitForResponse("**/api/attempts/start");
  await page.getByRole("button",{name:"Inizia il test",exact:true}).click();
  const a=await (await pending).json(); expect(a.questions).toHaveLength(2);
  expect(JSON.stringify(a)).not.toMatch(/acceptedAnswers|correctOptionId|explanation/); return a;
}
async function finish(page:Page) {
  for(let i=0;i<2;i++) { await page.getByLabel(`La tua risposta alla domanda ${i+1}`,{exact:true}).fill("risposta errata"); if(i===0) await page.getByRole("button",{name:"Successiva",exact:true}).click(); }
  await page.getByRole("button",{name:"Vai al riepilogo",exact:true}).click();
  const response=page.waitForResponse("**/api/attempts/submit"); await page.getByRole("button",{name:"Conferma e invia il test",exact:true}).click();
  const r=await response; expect(r.status()).toBe(200); const result=await r.json();
  await expect(page.getByRole("heading",{name:"Correzioni",exact:true})).toBeVisible(); return result;
}
async function bounds(page:Page) {
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  for(const button of await page.getByRole("button").all()) {if(!await button.isVisible())continue; const b=(await button.boundingBox())!;expect(b.height).toBeGreaterThanOrEqual(44);expect(b.x).toBeGreaterThanOrEqual(0);expect(b.x+b.width).toBeLessThanOrEqual(page.viewportSize()!.width);}
}
test("saved-attempts: approved completion, duplicate delivery, separate retry and abandonment",async({page},info)=>{
  const user=await fixture.identity("student"); await login(page,user); const a=await begin(page);
  const result=await finish(page); expect(result).toMatchObject({correct:0,total:2,persistence:"saved"});
  await expect(page.getByText("Risultato salvato.",{exact:true})).toBeVisible();
  expect((await fixture.db.query("select user_id,revision_id,item_count,correct_count from public.attempts where id=$1",[a.attemptId])).rows).toEqual([{user_id:user.id,revision_id:a.revisionId,item_count:2,correct_count:0}]);
  const body={envelope:a.envelope,answers:a.questions.map((q:{id:string})=>({questionId:q.id,answer:"risposta errata"}))};
  for(const r of await Promise.all([page.request.post("/api/attempts/submit",{data:body}),page.request.post("/api/attempts/submit",{data:body})])) expect((await r.json()).persistence).toBe("saved");
  expect((await fixture.db.query("select count(*)::int n from public.attempt_answers where attempt_id=$1",[a.attemptId])).rows[0].n).toBe(2);
  await bounds(page); await page.keyboard.press("Tab"); const retry=page.getByRole("button",{name:"Riprova",exact:true}); await retry.focus();
  expect(await retry.evaluate(e=>getComputedStyle(e).outlineStyle)).toBe("solid");
  await page.screenshot({path:info.outputPath("saved.png"),fullPage:true});
  const next=page.waitForResponse("**/api/attempts/start"); await retry.click(); const b=await (await next).json();expect(b.attemptId).not.toBe(a.attemptId);
  await expect(page.getByLabel("La tua risposta alla domanda 1",{exact:true})).toBeFocused(); await finish(page);
  expect((await fixture.db.query("select count(*)::int n from public.attempts where user_id=$1",[user.id])).rows[0].n).toBe(2);
  await page.getByRole("button",{name:"Riprova",exact:true}).click();await page.getByRole("button",{name:"Abbandona il test",exact:true}).click();await page.getByRole("button",{name:"Abbandona e torna ai gruppi"}).click();
  expect((await fixture.db.query("select count(*)::int n from public.attempts where user_id=$1",[user.id])).rows[0].n).toBe(2);
});
test("saved-attempts: suspension during an exercise and later login preserve public grading without claiming history",async({page},info)=>{
  const user=await fixture.identity("student");await login(page,user);const a=await begin(page);
  await fixture.db.query("update public.profiles set approval_status='suspended' where id=$1",[user.id]);
  expect((await finish(page)).persistence).toBe("ineligible");await expect(page.getByText(/Test valutato. Salvataggio non disponibile/)).toBeVisible();
  expect((await fixture.db.query("select id from public.attempts where id=$1",[a.attemptId])).rows).toEqual([]);await bounds(page);await page.screenshot({path:info.outputPath("not-saved.png"),fullPage:true});
  await page.request.post("/api/auth/logout",{headers:{origin:"http://127.0.0.1:3100"}});const guest=await begin(page);
  await fixture.db.query("update public.profiles set approval_status='approved' where id=$1",[user.id]);await login(page,user);
  expect((await finish(page)).persistence).toBe("not-saved");await expect(page.getByText("Risultato salvato.",{exact:true})).toHaveCount(0);
  expect((await fixture.db.query("select id from public.attempts where id=$1",[guest.attemptId])).rows).toEqual([]);
});
test("saved-attempts: uncertain acknowledgment retains corrections and saving retry is idempotent",async({page},info)=>{
  const user=await fixture.identity("student");await login(page,user);const a=await begin(page);
  // Model an uncertain acknowledgment after a real transaction committed.
  await page.route("**/api/attempts/submit",async route=>{const r=await route.fetch();const data=await r.json();expect(data.persistence).toBe("saved");await route.fulfill({response:r,json:{...data,persistence:"failed"}});},{times:1});
  await finish(page);await expect(page.getByText(/Non è stato possibile confermare il salvataggio/)).toBeVisible();
  await bounds(page);await page.screenshot({path:info.outputPath("uncertain.png"),fullPage:true});
  await page.getByRole("button",{name:"Riprova il salvataggio",exact:true}).click();await expect(page.getByText("Risultato salvato.",{exact:true})).toBeVisible();
  await expect(page.getByRole("heading",{name:"Correzioni",exact:true})).toBeVisible();
  expect((await fixture.db.query("select count(*)::int n from public.attempts where id=$1",[a.attemptId])).rows[0].n).toBe(1);
  expect((await fixture.db.query("select count(*)::int n from public.attempt_answers where attempt_id=$1",[a.attemptId])).rows[0].n).toBe(2);
});
