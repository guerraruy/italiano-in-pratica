import { expect, test } from "@playwright/test";
import { openIndependentFixture } from "../fixtures/independent-database";
import { subtopicQuiz } from "../fixtures/subtopics";
import type { PublicAttempt } from "@/lib/attempts/public-attempt";
import { subtopicLabel } from "@/lib/quiz/subtopics";
import { practiceIt as t } from "@/lib/strings/practice-it";
let fixture: Awaited<ReturnType<typeof openIndependentFixture>>;
test.beforeAll(async () => {
  const data = subtopicQuiz(true, 66);
  data.filters = [{ key: "subtopic", label: "Sottoargomenti", values: Array.from({ length: 22 }, (_, i) => `tema-${i}`) }];
  data.questions = data.questions.map((q, i) => ({ ...q, metadata: { category: "preposizioni", subtopic: `tema-${i % 22}` } }));
  fixture = await openIndependentFixture(data);
});
test.afterAll(async () => { await fixture?.close(); });
for (const size of [12, 24, 48, "all"] as const) test(`direct submission: missing mixed answers, accessible confirmation and ${size} with 22 subtopics`, async ({ page }, info) => {
  let submissions = 0;
  page.on("request", request => { if (request.url().endsWith("/api/attempts/submit")) submissions++; });
  if (size === 12) {
    const learner = await fixture.identity("student");
    const login = await page.request.post("/api/auth/learner-login", { headers: { origin: "http://127.0.0.1:3100" }, data: { email: learner.email, password: learner.password } });
    expect(login.status()).toBe(200);
  }
  await page.goto(`/catalogo/${fixture.data.quiz.slug}/1`);
  const allTopics = page.getByRole("radio", { name: t.subtopics.all });
  await expect(allTopics).toBeChecked();
  await page.getByRole("radio", { name: t.subtopics.manual }).check();
  const subtopics = page.getByRole("group", { name: t.subtopics.list, exact: true });
  await expect(subtopics.getByRole("checkbox")).toHaveCount(22);
  for (const value of fixture.data.filters![0].values) {
    await subtopics.getByRole("checkbox", { name: subtopicLabel(value), exact: true }).check();
  }
  await expect(page.getByText("22 sottoargomenti selezionati", { exact: true })).toBeVisible();
  if (size !== 24) await page.getByText(t.subtopicSetup.durations[size], { exact: true }).click();
  const pending = page.waitForResponse("**/api/attempts/start"); await page.getByRole("button", { name: t.start }).click();
  const started = await pending; expect(started.status()).toBe(201); const a: PublicAttempt = await started.json();
  expect(a.questions).toHaveLength(size === "all" ? 66 : size); expect(a.filters.subtopic).toHaveLength(22);
  expect(JSON.stringify(a)).not.toMatch(/acceptedAnswers|correctOptionId|explanation/);
  // Numerical random samples may legitimately contain only one type. All/48
  // necessarily exercise both; avoid assuming the random 12/24 sample is mixed.
  const choice = a.questions.findIndex(q => q.type === "multiple-choice");
  const typed = a.questions.findIndex(q => q.type === "text-input");
  const missing = choice >= 0 && typed >= 0 ? [choice, typed] : [0, 1];
  const answers: { questionId: string; answer: string }[] = [];
  for (const [i, q] of a.questions.entries()) {
    const source = fixture.data.questions.find(item => item.id === q.id)!;
    let answer = "";
    if (q.type === "text-input") {
      answer = missing.includes(i) ? "   " : source.type === "text-input" ? source.acceptedAnswers[0] : "";
      await page.getByRole("textbox").fill(answer);
    } else if (!missing.includes(i) && source.type === "multiple-choice") {
      answer = source.correctOptionId; await page.locator(`input[type=radio][value="${answer}"]`).check();
    }
    answers.push({ questionId: q.id, answer });
    if (i < a.questions.length - 1) await page.getByRole("button", { name: t.next, exact: true }).click();
  }
  expect(submissions).toBe(0);
  const correction = page.getByRole("button", { name: t.submit, exact: true });
  await expect(correction).toBeVisible();
  await expect(page.getByRole("button", { name: "Vai al riepilogo" })).toHaveCount(0);
  await correction.click();
  const modal = page.getByRole("dialog", { name: t.missingAnswers(2) });
  await expect(modal).toHaveAccessibleDescription(t.missingDescription);
  const cancel = modal.getByRole("button", { name: t.continueTest });
  const confirm = modal.getByRole("button", { name: t.submitAnyway });
  await expect(cancel).toBeFocused(); await page.keyboard.press("Shift+Tab"); await expect(confirm).toBeFocused();
  await page.keyboard.press("Tab"); await expect(cancel).toBeFocused();
  for (const button of [cancel, confirm]) {
    const b = (await button.boundingBox())!; expect(b.width).toBeGreaterThanOrEqual(44); expect(b.height).toBeGreaterThanOrEqual(44);
    expect(b.x).toBeGreaterThanOrEqual(0); expect(b.x + b.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  if (info.project.name.includes("reduced-motion")) await expect(cancel).toHaveCSS("transition-duration", "0s");
  await page.screenshot({ path: info.outputPath(`missing-${size}.png`), fullPage: true });
  await page.keyboard.press("Escape"); await expect(modal).not.toBeVisible(); await expect(correction).toBeFocused();
  await correction.click(); await cancel.click();
  const first = Math.min(...missing);
  await expect(page.getByRole("heading", { name: t.question(first + 1, a.questions.length), exact: true })).toBeVisible();
  // Returning through the existing sequential navigation preserves every raw response.
  for (let i = first; i < a.questions.length; i++) {
    const q = a.questions[i];
    if (q.type === "text-input") await expect(page.getByRole("textbox")).toHaveValue(answers[i].answer);
    else if (answers[i].answer) await expect(page.locator(`input[value="${answers[i].answer}"]`)).toBeChecked();
    else await expect(page.locator("input:checked")).toHaveCount(0);
    if (i < a.questions.length - 1) await page.getByRole("button", { name: t.next, exact: true }).click();
  }
  expect(submissions).toBe(0); await correction.click();
  const submitted = page.waitForResponse("**/api/attempts/submit"); await confirm.click();
  const response = await submitted; expect(response.status()).toBe(200);
  expect(response.request().postDataJSON()).toEqual({ envelope: a.envelope, answers });
  expect(await response.json()).toMatchObject({ total: a.questions.length, attempted: a.questions.length - 2, correct: a.questions.length - 2, persistence: size === 12 ? "saved" : "not-saved" });
  await expect(page.getByRole("heading", { name: t.completed })).toBeFocused();
  await expect(page.getByRole("heading", { name: t.corrections })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Controlla prima di inviare" })).toHaveCount(0); expect(submissions).toBe(1);
  if (size === 12) {
    await expect(page.getByText(t.persistence.saved, { exact: true })).toBeVisible();
    await expect(page.getByText(t.persistence.failed, { exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: t.saveAgain })).toHaveCount(0);
    expect((await fixture.db.query("select count(*)::int n from attempts where id=$1", [a.attemptId])).rows[0].n).toBe(1);
    const stored=(await fixture.db.query("select question_id,response,is_correct from attempt_answers where attempt_id=$1 order by position",[a.attemptId])).rows;
    expect(stored.map(item=>({questionId:item.question_id,answer:item.response}))).toEqual(answers);
    const repeated=await page.request.post("/api/attempts/submit",{data:{envelope:a.envelope,answers}});expect(repeated.status()).toBe(200);expect((await repeated.json()).persistence).toBe("saved");
    await page.getByRole("button", { name: t.retry }).click();
    await expect(page.getByRole("progressbar")).toHaveAttribute("value","0");
    if(await page.getByRole("textbox").count())await expect(page.getByRole("textbox")).toHaveValue("");
    else await expect(page.locator("input:checked")).toHaveCount(0);
    // Cancel the fresh retry locally before following the permanent historical URL.
    await page.getByRole("button",{name:t.abandon,exact:true}).click();await page.getByRole("button",{name:t.confirmAbandon}).click();
    await expect(page).toHaveURL(/\/catalogo\/categorie\//);
    await page.goto(`/account/attivita/${a.attemptId}`);
    await expect(page.getByRole("heading",{name:"Dettaglio del tentativo",exact:true})).toBeVisible();
    await expect(page.getByText("2 non risposte",{exact:true})).toBeVisible();
    await expect(page.getByText("NON RISPOSTA",{exact:true})).toHaveCount(2);
    await expect(page.getByText(t.noAnswer,{exact:true})).toHaveCount(0);
    await expect(page.getByRole("heading",{name:t.corrections,exact:true})).toBeVisible();
    await page.screenshot({path:info.outputPath("incomplete-history.png"),fullPage:true});
    expect((await fixture.db.query("select count(*)::int n from attempt_answers where attempt_id=$1",[a.attemptId])).rows[0].n).toBe(12);
  }
});

test("direct submission: an entirely unanswered test saves and reconstructs all questions",async({page},info)=>{
  const learner=await fixture.identity("student");
  expect((await page.request.post("/api/auth/learner-login",{headers:{origin:"http://127.0.0.1:3100"},data:{email:learner.email,password:learner.password}})).status()).toBe(200);
  await page.goto(`/catalogo/${fixture.data.quiz.slug}/1`);
  await page.getByText(t.subtopicSetup.durations[12],{exact:true}).click();
  const pending=page.waitForResponse("**/api/attempts/start");await page.getByRole("button",{name:t.start}).click();
  const a:PublicAttempt=await(await pending).json();expect(a.questions).toHaveLength(12);
  for(let i=0;i<11;i++)await page.getByRole("button",{name:t.next,exact:true}).click();
  await page.getByRole("button",{name:t.submit,exact:true}).click();
  const modal=page.getByRole("dialog",{name:t.missingAnswers(12)});await expect(modal).toBeVisible();
  const sent=page.waitForResponse("**/api/attempts/submit");await modal.getByRole("button",{name:t.submitAnyway}).click();
  const r=await sent;expect(r.status()).toBe(200);expect(await r.json()).toMatchObject({total:12,attempted:0,correct:0,percentage:0,persistence:"saved"});
  expect(r.request().postDataJSON()).toEqual({envelope:a.envelope,answers:a.questions.map(q=>({questionId:q.id,answer:""}))});
  await expect(page.getByText(t.persistence.saved,{exact:true})).toBeVisible();await expect(page.getByText("NON RISPOSTA",{exact:true})).toHaveCount(12);
  await page.goto(`/account/attivita/${a.attemptId}`);
  await expect(page.getByText("12 non risposte",{exact:true})).toBeVisible();await expect(page.getByText("NON RISPOSTA",{exact:true})).toHaveCount(12);
  await expect(page.getByText(t.noAnswer,{exact:true})).toHaveCount(0);
  const stored=(await fixture.db.query("select question_id,response,is_correct from attempt_answers where attempt_id=$1 order by position",[a.attemptId])).rows;
  expect(stored.map(x=>x.question_id)).toEqual(a.questions.map(q=>q.id));expect(stored.every(x=>x.response==="" && x.is_correct===false)).toBe(true);
  await page.screenshot({path:info.outputPath("entirely-unanswered-history.png"),fullPage:true});
});
