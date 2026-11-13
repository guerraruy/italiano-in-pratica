import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { openAdminAuthFixture } from "../fixtures/admin-auth";
import { multiConjugationQuiz } from "../fixtures/conjugation-multi";
import { impersonalQuiz } from "../fixtures/impersonal";
import { imperativeQuiz } from "../fixtures/imperative";
import type { PublicAttempt } from "@/lib/attempts/public-attempt";
let fixture: Awaited<ReturnType<typeof openAdminAuthFixture>>;
let admin: Awaited<ReturnType<typeof fixture.identity>>;
const slugs: string[] = [];
test.beforeAll(async () => { fixture = await openAdminAuthFixture(); admin = await fixture.identity(); });
test.afterAll(async () => {
  if (!fixture) return;
  try {
    await fixture.db.query("begin"); await fixture.db.query("set local session_replication_role='replica'");
    for (const table of ["revision_answer_keys", "revision_questions"]) await fixture.db.query(`delete from ${table} where revision_id in(select r.id from edition_revisions r join quiz_editions e on e.id=r.edition_id join quizzes q on q.id=e.quiz_id where q.slug=any($1))`, [slugs]);
    await fixture.db.query("delete from edition_revisions where edition_id in(select e.id from quiz_editions e join quizzes q on q.id=e.quiz_id where q.slug=any($1))", [slugs]);
    await fixture.db.query("delete from quiz_editions where quiz_id in(select id from quizzes where slug=any($1))", [slugs]);
    await fixture.db.query("delete from quizzes where slug=any($1)", [slugs]); await fixture.db.query("commit");
  } finally { await fixture.close(); }
});

test("imperative: additive admin coverage/editor and guest polarity, direct grading and retry", async ({ page, browser }, info) => {
  await page.goto("/admin"); await page.getByLabel("Indirizzo email").fill(admin.email); await page.getByLabel("Password", {exact:true}).fill(admin.password);
  await page.getByRole("button",{name:"Accedi",exact:true}).click(); await expect(page).toHaveURL("/admin");
  const personal = multiConjugationQuiz(["andare"],["presente"],1), forms = impersonalQuiz();
  const base = {...personal, filters: personal.filters.map(f=>f.key === "tense" ? {...f, values:["presente","gerundio","participio passato"]}:f), questions:[...personal.questions,...forms.questions]};
  base.quiz.slug = `imperative-browser-${randomUUID()}`; slugs.push(base.quiz.slug);
  const response = await page.request.post("/api/admin/import",{headers:{origin:"http://127.0.0.1:3100","content-type":"application/json","x-import-action":"new-edition","x-import-source":"paste"},data:base});
  expect(response.status()).toBe(201); const {id} = await response.json();
  await page.goto(`/admin/bozze/${id}`); await page.getByRole("checkbox").check(); await page.getByRole("button",{name:"Pubblica questa bozza"}).click(); await expect(page).toHaveURL("/admin?pubblicato=1");
  const group = (await fixture.db.query("select edition_id from edition_revisions where id=$1",[id])).rows[0].edition_id;
  await page.goto(`/admin/versioni/${group}/aggiungi`);
  await page.getByLabel("JSON delle nuove domande").fill(JSON.stringify(imperativeQuiz(["andare"])));
  await page.getByRole("button",{name:"Anteprima delle aggiunte"}).click();
  await expect(page.getByText("Forma dell’imperativo: Affermativo, Negativo", {exact:true})).toBeVisible();
  const matrix = page.getByRole("region",{name:"Copertura delle coniugazioni dopo l’unione"});
  await expect(matrix.getByText("andare / imperativo / Affermativo",{exact:true})).toBeVisible();
  await expect(matrix.getByText("andare / imperativo / Negativo",{exact:true})).toBeVisible();
  await expect(matrix.getByText("Combinazioni complete: 5 · Combinazioni incomplete: 0",{exact:true})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({path:info.outputPath("imperative-admin.png"),fullPage:true});
  await page.getByRole("button",{name:"Conferma aggiunta alla bozza"}).click();
  await page.getByRole("link",{name:"Apri l’editor della bozza"}).click();
  await expect(page).toHaveURL(/\/admin\/bozze\/[^/]+\/modifica$/);
  const draft = page.url().split("/").at(-2)!;
  await page.getByLabel("Domanda",{exact:true}).selectOption("8");
  await expect(page.getByLabel("Persona",{exact:true}).locator("option")).toHaveText(["Non specificato","tu","Lei","noi","voi"]);
  await expect(page.getByLabel("Forma dell’imperativo",{exact:true})).toHaveValue("affirmative");
  await page.getByLabel("Spiegazione",{exact:true}).fill("Spiegazione imperativa protetta. Confermata.");
  await page.getByRole("button",{name:"Salva bozza e apri anteprima",exact:true}).click(); await expect(page).toHaveURL(`/admin/bozze/${draft}`);
  await page.getByRole("checkbox").check(); await page.getByRole("button",{name:"Pubblica questa bozza"}).click(); await expect(page).toHaveURL("/admin?pubblicato=1");
  const context = await browser.newContext({locale:"it-IT",viewport:page.viewportSize(),reducedMotion:info.project.use.reducedMotion??"no-preference"});
  const guest=await context.newPage();
  try {
    await guest.goto(`/catalogo/${base.quiz.slug}/1`);
    await expect(guest.getByText("12 domande previste",{exact:true})).toBeVisible();
    const polarity=guest.getByLabel("Forma dell’imperativo",{exact:true}); await expect(polarity).toHaveValue("both");
    await expect(polarity.locator("option")).toHaveText(["Entrambi","Affermativo","Negativo"]);
    await polarity.focus(); await expect(polarity).toBeFocused();
    await guest.getByRole("radio",{name:"Tutte le domande disponibili"}).check();
    await expect(guest.getByText("16 domande previste",{exact:true})).toBeVisible();
    await polarity.selectOption("negative"); await expect(guest.getByText("12 domande previste",{exact:true})).toBeVisible();
    await guest.getByLabel("Tempo verbale",{exact:true}).click();
    const field=guest.locator("fieldset").filter({has:guest.locator("legend",{hasText:/^Tempo verbale$/})}).last();
    await field.getByRole("button",{name:"Deseleziona tutti",exact:true}).click();
    await guest.getByRole("checkbox",{name:"imperativo",exact:true}).check();
    await expect(guest.getByText("4 domande previste",{exact:true})).toBeVisible();
    await guest.getByLabel("Tempo verbale",{exact:true}).click();
    await polarity.selectOption("both"); await expect(guest.getByText("8 domande previste",{exact:true})).toBeVisible();
    await polarity.selectOption("affirmative"); await expect(guest.getByText("4 domande previste",{exact:true})).toBeVisible();
    expect(await guest.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await guest.screenshot({path:info.outputPath("imperative-filters.png"),fullPage:true});
    const issued=guest.waitForResponse("**/api/attempts/start"); await guest.getByRole("button",{name:"Inizia il test"}).click();
    const a:PublicAttempt=await(await issued).json(); expect(a.questions).toHaveLength(4); expect(a.revisionId).toBe(draft);
    expect(new Set(a.questions.map(q=>q.metadata?.person))).toEqual(new Set(["tu","Lei","noi","voi"]));
    expect(a.filters.polarity).toEqual(["affirmative"]); expect(JSON.stringify(a)).not.toMatch(/acceptedAnswers|explanation|risposta sintetica/);
    await expect(guest.getByRole("textbox")).toHaveCSS("font-size","16px");
    for (let i=0;i<4;i++) {
      await expect(guest.getByText(`Domanda ${i+1} di 4`,{exact:true})).toBeVisible();
      await guest.getByRole("textbox").fill("risposta sintetica imperativa");
      if(i<3) await guest.getByRole("button",{name:"Successiva",exact:true}).click();
    }
    for(const target of await guest.locator("main button:visible,main input:visible").all()) {
      const box=(await target.boundingBox())!; expect(box.height).toBeGreaterThanOrEqual(44); expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x+box.width).toBeLessThanOrEqual(guest.viewportSize()!.width);
    }
    await guest.getByRole("button",{name:"Correggi il test",exact:true}).click();
    await expect(guest.getByText("4 risposte corrette su 4",{exact:true})).toBeVisible(); await expect(guest.getByText("100%",{exact:true})).toBeVisible();
    const again=guest.waitForResponse("**/api/attempts/start"); await guest.getByRole("button",{name:"Riprova",exact:true}).click();
    const retry:PublicAttempt=await(await again).json(); expect(retry.attemptId).not.toBe(a.attemptId); expect(retry.filters).toEqual(a.filters); expect(retry.questions.map(q=>q.id)).not.toEqual(a.questions.map(q=>q.id));
    await expect(guest.getByRole("textbox")).toHaveValue("");
    for (let i=0;i<3;i++) await guest.getByRole("button",{name:"Successiva",exact:true}).click();
    await guest.getByRole("button",{name:"Correggi il test",exact:true}).click();
    await expect(guest.getByRole("dialog")).toBeVisible(); await guest.getByRole("button",{name:"Correggi comunque",exact:true}).click();
    await expect(guest.getByText("0%",{exact:true})).toBeVisible(); await expect(guest.getByText("Domande senza risposta: 4",{exact:true})).toBeVisible();
    await guest.screenshot({path:info.outputPath("imperative-results.png"),fullPage:true});
  } finally {await context.close();}
});
