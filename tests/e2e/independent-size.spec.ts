import { expect, test, type Page } from "@playwright/test";
import { openIndependentFixture } from "../fixtures/independent-database";
import { subtopicQuiz } from "../fixtures/subtopics";
import type { PublicAttempt } from "@/lib/attempts/public-attempt";
let fixture: Awaited<ReturnType<typeof openIndependentFixture>>;
test.beforeAll(async()=>{
  const data=subtopicQuiz(true,1770);
  data.filters=[{key:"subtopic",label:"Sottoargomenti",values:Array.from({length:22},(_,i)=>`tema-${i}`),labels:Array.from({length:22},(_,i)=>({value:`tema-${i}`,label:`Tema ${String(i).padStart(2,"0")}`}))}];
  data.questions=data.questions.map((q,i)=>({...q,metadata:{category:"preposizioni",...(i===1769?{}:{subtopic:`tema-${i%22}`})}}));
  // Each topic must exercise both formats, without first-type partitioning.
  data.questions=data.questions.map((q,i)=>({...q,metadata:{...q.metadata,...(i===1769?{}:{subtopic:`tema-${Math.floor(i/2)%22}`})}}));
  fixture=await openIndependentFixture(data);
});
test.afterAll(async()=>{if(fixture)await fixture.close();});
async function begin(page:Page){
  const pending=page.waitForResponse("**/api/attempts/start");await page.getByRole("button",{name:"Inizia il test",exact:true}).click();
  const response=await pending;expect(response.status()).toBe(201);const a:PublicAttempt=await response.json();
  expect(JSON.stringify(a)).not.toMatch(/acceptedAnswers|correctOptionId|explanation/);
  expect(new Set(a.questions.map(q=>q.id)).size).toBe(a.questions.length);
  await expect(page.getByRole("heading",{name:`Domanda 1 di ${a.questions.length}`,exact:true})).toBeVisible();return a;
}
async function finish(page:Page,a:PublicAttempt,data=fixture.data){
  for(const [index,q] of a.questions.entries()){
    const source=data.questions.find(item=>item.id===q.id)!;
    if(source.type==="text-input")await page.getByRole("textbox").fill(source.acceptedAnswers[0]);
    else await page.locator(`input[type=radio][value="${source.correctOptionId}"]`).check();
    if(index<a.questions.length-1) await page.getByRole("button",{name:"Successiva",exact:true}).click();
  }
  await page.getByRole("button",{name:"Correggi il test"}).click();
  await expect(page.getByText(`${a.questions.length} / ${a.questions.length} corrette`,{exact:true})).toBeVisible();
  await expect(page.getByText("100%",{exact:true})).toBeVisible();
}
test("independent size: single-subtopic twelve, keyboard selection, corrections and signed fresh retry",async({page},info)=>{
  await page.goto(`/catalogo/${fixture.data.quiz.slug}/1`);
  const sizes=page.getByRole("group",{name:"Numero di domande"});await expect(sizes).toHaveCount(1);
  await expect(sizes.getByRole("radio",{name:/^24 domande/})).toBeChecked();
  await expect(page.getByText("24 domande su 1.770 disponibili",{exact:true})).toBeVisible();
  expect(await page.content()).not.toMatch(/acceptedAnswers|correctOptionId|Il pronome diretto maschile singolare è/);
  const manual=page.getByRole("radio",{name:"Scelgo io"});await manual.focus();await page.keyboard.press("Space");
  await page.getByText("Cerca un sottoargomento",{exact:true}).click();
  await page.getByRole("searchbox").fill("Tema 00");
  await page.getByRole("checkbox",{name:"Tema 00",exact:true}).check();
  const short=sizes.getByRole("radio",{name:/^12 domande/});await short.focus();await page.keyboard.press("Space");await expect(short).toBeChecked();
  expect(await short.evaluate(element=>getComputedStyle(element.closest("label")!).outlineStyle)).toBe("solid");
  await expect(page.getByText("12 domande su 82 disponibili",{exact:true})).toBeVisible();
  for(const label of await sizes.locator("label").all()){const box=(await label.boundingBox())!;expect(box.height).toBeGreaterThanOrEqual(44);expect(box.x).toBeGreaterThanOrEqual(0);expect(box.x+box.width).toBeLessThanOrEqual(page.viewportSize()!.width);}
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await sizes.scrollIntoViewIfNeeded();await page.screenshot({path:info.outputPath("independent-size.png"),fullPage:true});
  const a=await begin(page);expect(a.questions).toHaveLength(12);expect(a.attemptSize).toBe(12);expect(a.filters.subtopic).toEqual(["tema-0"]);expect(a.questions.every(q=>q.metadata?.subtopic==="tema-0")).toBe(true);
  await finish(page,a);await expect(page.getByRole("heading",{name:"Correzioni",exact:true})).toBeVisible();
  const pending=page.waitForResponse("**/api/attempts/start");await page.getByRole("button",{name:"Riprova",exact:true}).click();const response=await pending;expect(response.status()).toBe(201);
  const retry:PublicAttempt=await response.json();expect(retry.attemptId).not.toBe(a.attemptId);expect(retry.attemptSize).toBe(12);expect(retry.filters).toEqual(a.filters);expect(retry.revisionId).toBe(a.revisionId);expect(retry.questions).toHaveLength(12);
  expect(response.request().postDataJSON()).toEqual({editionId:a.edition.id,filters:a.filters,previousEnvelope:a.envelope,attemptSize:12,expectedCount:12});
  await expect(page.getByText("0 / 12 risposte",{exact:true})).toBeVisible();
});
test("independent size: 24, 48, large All, empty selection and a smaller unassigned pool",async({page})=>{
  page.on("dialog",dialog=>void dialog.accept());
  for(const size of [24,48,"all"] as const){
    await page.goto(`/catalogo/${fixture.data.quiz.slug}/1`);
    if(size!==24)await page.getByText(size==="all"?"Completo":"Lungo",{exact:true}).click();
    if(size===48){
      await page.getByRole("radio",{name:"Scelgo io"}).check();
      for(const name of ["Tema 00","Tema 01"])await page.getByRole("checkbox",{name,exact:true}).check();
    }
    if(size==="all")await expect(page.getByText("Il test potrebbe richiedere molto tempo.",{exact:true})).toBeVisible();
    const a=await begin(page);expect(a.questions).toHaveLength(size==="all"?1770:size);expect(a.attemptSize).toBe(size);
    if(size===48){expect(a.filters.subtopic).toEqual(["tema-0","tema-1"]);expect(a.questions.every(q=>["tema-0","tema-1"].includes(q.metadata?.subtopic??""))).toBe(true);}
  }
  await page.goto(`/catalogo/${fixture.data.quiz.slug}/1`);
  await page.getByRole("radio",{name:"Scelgo io"}).check();
  await expect(page.getByRole("button",{name:"Inizia il test"})).toBeDisabled();
  await expect(page.getByText("Seleziona almeno un sottoargomento per iniziare il test.",{exact:true})).toBeVisible();
  await page.getByRole("checkbox",{name:"Senza sottoargomento",exact:true}).check();
  await expect(page.getByRole("radio",{name:/^24 domande/})).toBeChecked();
  await expect(page.getByText("1 domanda su 1 disponibile",{exact:true})).toBeVisible();
  const small=await begin(page);expect(small.questions).toHaveLength(1);expect(small.questions[0].metadata?.subtopic).toBeUndefined();await finish(page,small);
});
test("independent size: legacy no-subtopic mixed group and single-subtopic typed group use small pools",async({page})=>{
  for(const single of [false,true]){
    const data=subtopicQuiz(false,single?8:19);data.filters=[];
    data.questions=data.questions.map(q=>({...q,metadata:{category:"preposizioni",...(single?{subtopic:"unico"}:{})}}));
    if(single)data.questions=data.questions.filter(q=>q.type==="text-input");
    const extra=await openIndependentFixture(data);
    try{
      await page.goto(`/catalogo/${extra.data.quiz.slug}/1`);
      if(single)await expect(page.getByRole("radio",{name:/^24 domande/})).toBeChecked();
      else await expect(page.getByRole("combobox",{name:"Numero di domande"})).toHaveValue("24");
      await expect(page.getByRole("radio",{name:"Scelgo io"})).toHaveCount(single?1:0);
      const a=await begin(page);expect(a.questions).toHaveLength(data.questions.length);expect(a.attemptSize).toBe(24);await finish(page,a,extra.data);
    }finally{await extra.close();}
  }
});
