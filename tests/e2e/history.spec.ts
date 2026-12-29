import { expect,test,type Page } from "@playwright/test";
import { openHistoryFixture } from "../fixtures/history";
let f:Awaited<ReturnType<typeof openHistoryFixture>>;
test.beforeAll(async()=>{f=await openHistoryFixture("Versione 1");});
test.afterAll(async()=>{await f?.close();});
async function login(page:Page,user:{email:string;password:string}) {expect((await page.request.post("/api/auth/learner-login",{headers:{origin:"http://127.0.0.1:3100"},data:{email:user.email,password:user.password}})).status()).toBe(200);}
async function bounds(page:Page) {
  await expect(page.locator("main a").first()).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  for(const link of await page.locator("main a").all()) {if(!await link.isVisible())continue;const b=(await link.boundingBox())!;expect(b.height).toBeGreaterThanOrEqual(44);expect(b.x).toBeGreaterThanOrEqual(0);expect(b.x+b.width).toBeLessThanOrEqual(page.viewportSize()!.width);}
}
test("history: two isolated devices see an actual new saved result and original corrections",async({page,browser},info)=>{
  const user=await f.identity("student");await login(page,user);
  const second=await browser.newContext({viewport:page.viewportSize()!,locale:"it-IT"});const b=await second.newPage();
  try {
    await login(b,user);await b.goto("/account/attivita");await expect(b.getByText("Non hai ancora completato esercizi con il tuo account.")).toBeVisible();
    await page.goto("/catalogo/articoli/1");const pending=page.waitForResponse("**/api/attempts/start");await page.getByRole("button",{name:"Inizia il test",exact:true}).click();const a=await (await pending).json();
    for(let i=0;i<2;i++) {await page.getByLabel(`La tua risposta alla domanda ${i+1}`,{exact:true}).fill("risposta personale");if(i===0)await page.getByRole("button",{name:"Successiva",exact:true}).click();}
    await page.getByRole("button",{name:"Correggi il test",exact:true}).click();await expect(page.getByText("Risultato salvato.",{exact:true})).toBeVisible();
    await b.reload();await expect(b.locator(`a[href='/account/attivita/${a.attemptId}']`)).toBeVisible();
    await b.locator(`a[href='/account/attivita/${a.attemptId}']`).click();await expect(b.getByRole("heading",{name:"Dettaglio del tentativo",exact:true})).toBeVisible();
    await expect(b.getByRole("heading",{name:"Gruppo 1",exact:true})).toBeVisible();
    await expect(b.getByText("Famiglia attuale: Articoli",{exact:true})).toBeVisible();
    await expect(b.getByText("Titolo originale: Versione 1",{exact:true})).toBeVisible();
    await expect(b.getByText("0 / 2 corrette",{exact:true})).toBeVisible();expect(await b.locator("main ol > li > div > div.row-start-2 > p:first-child").allTextContents()).toEqual(a.questions.map((q:{prompt:string})=>q.prompt.replace("___","il")));
    await expect(b.locator("p.text-red-800").filter({hasText:"risposta personale"})).toHaveCount(2);await expect(b.getByRole("button",{name:"Riprova",exact:true})).toHaveCount(0);
    await bounds(b);await b.screenshot({path:info.outputPath("history-detail.png"),fullPage:true});
    await b.goto("/account/progressi");await expect(b.getByRole("heading",{name:"I miei progressi",exact:true})).toBeVisible();await expect(b.getByText("0 / 2 · 0%",{exact:true})).toHaveCount(2);await bounds(b);await b.screenshot({path:info.outputPath("progress.png"),fullPage:true});
    await page.goto("/account/progressi");await expect(page.getByRole("heading",{name:"I miei progressi",exact:true})).toBeVisible();
    expect(await page.locator("main dl").allTextContents()).toEqual(await b.locator("main dl").allTextContents());
    const other=await f.identity("student");await login(b,other);await b.goto(`/account/attivita/${a.attemptId}`);await expect(b.getByText("Tentativo non trovato.",{exact:true})).toBeVisible();await expect(b.getByText(/risposta personale/)).toHaveCount(0);
  } finally {await second.close();}
});
test("history: stable pages, historical revision after correction and archive, read-only ordered details",async({page},info)=>{
  const user=await f.identity("student");await login(page,user);const ids=[];
  for(let i=0;i<22;i++)ids.push(await f.saved(user.id));
  await page.goto("/account");await page.getByRole("link",{name:"Le mie attività",exact:true}).click();await expect(page.locator("main ol > li")).toHaveCount(20);
  const first=await page.locator("main ol > li a").evaluateAll(es=>es.map(e=>e.getAttribute("href")));
  await bounds(page);await page.screenshot({path:info.outputPath("history-list.png"),fullPage:true});
  await page.keyboard.press("Tab");await page.getByRole("link",{name:"Tentativi precedenti",exact:true}).focus();expect(await page.getByRole("link",{name:"Tentativi precedenti",exact:true}).evaluate(e=>getComputedStyle(e).outlineStyle)).toBe("solid");
  await page.keyboard.press("Enter");await expect(page.locator("main ol > li")).toHaveCount(2);const rest=await page.locator("main ol > li a").evaluateAll(es=>es.map(e=>e.getAttribute("href")));
  expect([...first,...rest].sort()).toEqual(ids.map(id=>`/account/attivita/${id}`).sort());
  await f.db.query("update public.quiz_editions set active_revision_id=$1,visibility='archived' where id=$2",[f.newRevision,f.edition]);
  const renamedFamily="Famiglia rinominata " + "contenuto".repeat(35);
  await f.db.query("update public.quizzes set title=$1 where id=$2",[renamedFamily,f.quiz]);
  await page.goto(`/account/attivita/${ids[0]}`);await expect(page.getByRole("heading",{name:"Gruppo 1",exact:true})).toBeVisible();
  await expect(page.getByText(`Famiglia attuale: ${renamedFamily}`,{exact:true})).toBeVisible();
  await expect(page.getByText("Titolo originale: Versione 1",{exact:true})).toBeVisible();await expect(page.getByText("Revisione originale: 1",{exact:true})).toBeVisible();
  expect(await page.locator("main ol > li > div > div.row-start-2 > p:first-child").allTextContents()).toEqual(["Scelta originale.","Frase originale."]);await expect(page.getByText("Spiegazione originale.",{exact:true})).toHaveCount(2);for(const text of await page.getByText("Spiegazione originale.",{exact:true}).all())await expect(text).not.toBeVisible();for(const button of await page.getByRole("button",{name:/spiegazione$/}).all())await button.click();for(const text of await page.getByText("Spiegazione originale.",{exact:true}).all())await expect(text).toBeVisible();await expect(page.getByText("CORRETTA",{exact:true})).toHaveCount(1);
  for(const chip of await page.locator("main ol strong").all())await expect(chip).toHaveClass(/bg-(emerald-50|stone-100)/);
  await expect(page.locator("p.text-red-800")).toHaveText("✗ Risposta data errata: gli");
  for(const button of await page.getByRole("button",{name:"Nascondi spiegazione",exact:true}).all())await expect(button).toHaveClass(/bg-primary-soft/);
  await expect(page.getByText("ERRATA",{exact:true})).toBeVisible();await expect(page.locator("main input")).toHaveCount(0);await expect(page.getByRole("button",{name:"Riprova",exact:true})).toHaveCount(0);await bounds(page);
  await page.screenshot({path:info.outputPath("original-detail.png"),fullPage:true});
  await page.goto("/account/attivita");await expect(page.locator("main ol > li")).toHaveCount(20);await bounds(page);
  await expect(page.getByText(`Famiglia attuale: ${renamedFamily}`,{exact:true})).toHaveCount(20);
  await page.goto("/account/progressi");await expect(page.getByRole("heading",{name:"I miei progressi",exact:true})).toBeVisible();await expect(page.getByText("22 / 44 · 50%",{exact:true})).toHaveCount(2);await bounds(page);
  await page.screenshot({path:info.outputPath("renamed-progress.png"),fullPage:true});
});
test("history: empty progress, safe invalid pages and IDs, live suspension, expired session and guest denial",async({page},info)=>{
  const user=await f.identity("student");await login(page,user);await page.goto("/account/progressi");await expect(page.getByText("I tuoi progressi appariranno dopo il primo esercizio completato.")).toBeVisible();await expect(page.getByRole("link",{name:"Vai al catalogo",exact:true})).toBeVisible();await bounds(page);await page.screenshot({path:info.outputPath("empty.png"),fullPage:true});
  await page.goto("/account/attivita?prima=invalid");await expect(page.getByRole("main").getByRole("alert")).toContainText("pagina richiesta non è valida");
  await page.goto("/account/attivita/not-an-id");await expect(page.getByText("Tentativo non trovato.",{exact:true})).toBeVisible();
  const id=await f.saved(user.id);
  const cursor=Buffer.from(JSON.stringify({time:"2020-01-01T00:00:00Z",id})).toString("base64url");
  await page.goto(`/account/attivita?prima=${cursor}`);await expect(page.getByText("Non ci sono tentativi da mostrare in questa pagina.",{exact:true})).toBeVisible();
  await expect(page.getByRole("link",{name:"Attività più recenti",exact:true})).toBeVisible();
  await f.db.query("update public.profiles set approval_status='suspended' where id=$1",[user.id]);
  for(const route of ["/account/attivita","/account/progressi",`/account/attivita/${id}`]) {await page.goto(route);await expect(page.getByRole("main").getByRole("alert")).toContainText("attualmente approvato");await expect(page.getByText("Spiegazione originale.",{exact:true})).toHaveCount(0);}
  await page.goto("/account");await expect(page.getByRole("link",{name:"Le mie attività",exact:true})).toHaveCount(0);
  await page.goto("/esercizi");await expect(page.getByRole("heading",{name:"Scegli un esercizio",exact:true})).toBeVisible();
  await page.context().clearCookies();await page.goto("/account/attivita");await expect(page).toHaveURL(/\/account\/accedi$/);
});
