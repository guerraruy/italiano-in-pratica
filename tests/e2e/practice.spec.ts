import { expect, test, type Page } from "@playwright/test";
import type { PublicAttempt } from "@/lib/attempts/public-attempt";

async function edition(page: Page) { await page.goto("/catalogo/ripasso-sintetico/1"); }
async function begin(page: Page, type: "conjugation" | "pronoun" = "conjugation") {
  if (type === "pronoun") {
    await page.goto("/catalogo/pronomi/1");
    await page.getByRole("button", { name: "Deseleziona tutti" }).click();
    await page.getByRole("checkbox", { name: "Pronomi diretti atoni", exact: true }).check();
  }
  if (type === "conjugation") {
    await page.getByLabel("Verbo", { exact: true }).click(); await page.getByRole("checkbox", { name: "andare", exact: true }).check();
    await page.getByRole("button", { name: /^Conferma selezione/ }).click();
    await page.getByLabel("Tempo verbale", { exact: true }).click(); await page.getByRole("checkbox", { name: "presente", exact: true }).check();
  }
  const response = page.waitForResponse("**/api/attempts/start");
  await page.getByRole("button", { name: "Inizia il test" }).click();
  const started = await response;
  expect(started.status()).toBe(201);
  return await started.json() as PublicAttempt;
}
async function layout(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  for (const control of await page.locator("main button:visible, main select:visible, main input[type=text]:visible, main label:has(input[type=radio]):visible").all()) {
    const box = (await control.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(44); expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  }
  for (const input of await page.locator("main input[type=text], main select").all()) {
    expect(await input.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(16);
  }
}
async function fillText(page: Page, total: number) {
  for (let index = 0; index < total; index++) {
    await page.getByLabel(/^La tua risposta alla domanda \d+$/).fill("È l'amica");
    if (index < total - 1) await page.getByRole("button", { name: "Successiva" }).click();
  }
  await page.getByRole("button", { name: "Vai al riepilogo" }).click();
}

test("practice: anonymous six-question typed attempt, keyboard, review and real grading handoff", async ({ page }, info) => {
  const payloads: Promise<string>[] = [];
  const dataPayloads: Promise<string>[] = [];
  const submissions: unknown[] = [];
  page.on("response", (response) => {
    if (!/javascript/.test(response.headers()["content-type"] ?? "") && !response.url().endsWith("/submit")) dataPayloads.push(response.text().catch(() => ""));
    if (response.url().startsWith("http://127.0.0.1:3100") && /html|x-component|javascript|json/.test(response.headers()["content-type"] ?? "") && !response.url().endsWith("/submit")) payloads.push(response.text().catch(() => ""));
  });
  page.on("request", (request) => { if (request.url().endsWith("/submit")) submissions.push(request.postDataJSON()); });
  await page.goto("/catalogo");
  await page.getByRole("link", { name: "Coniugazione dei verbi", exact: true }).click();
  await page.getByRole("link", { name: /Coniugazione dei verbi · Gruppo 1.*30 domande/ }).click();
  await expect(page.getByRole("button", { name: "Inizia il test" })).toBeVisible();
  await layout(page);
  await page.evaluate(() => scrollTo(0, 0)); await page.screenshot({ path: info.outputPath("filters.png"), fullPage: true });
  const html = await page.request.get("/catalogo/ripasso-sintetico/1");
  expect(html.status()).toBe(200); payloads.push(html.text());
  const rsc = await page.request.get("/catalogo/ripasso-sintetico/1?_rsc=practice", { headers: { RSC: "1" } });
  expect(rsc.headers()["content-type"]).toContain("text/x-component");
  payloads.push(rsc.text());
  const started = await begin(page);
  expect(started.questions).toHaveLength(6);
  expect(new Set(started.questions.map((q) => q.metadata?.person)).size).toBe(6);
  await expect(page.getByRole("textbox", { name: "La tua risposta alla domanda 1", exact: true })).toBeFocused();
  await expect(page.getByRole("progressbar")).toHaveAttribute("value", "0");
  await page.getByRole("button", { name: "Vai al riepilogo" }).click();
  await expect(page.getByRole("button", { name: "Conferma e invia il test" })).toBeDisabled();
  await expect(page.getByText("Da rispondere", { exact: true })).toHaveCount(6);
  await page.getByRole("button", { name: "Modifica: domanda 1", exact: true }).click();
  const input = page.getByLabel(/^La tua risposta alla domanda \d+$/);
  await input.fill("È l'amica"); await input.press("Enter");
  expect(submissions).toHaveLength(0);
  await expect(page.getByRole("heading", { name: "Domanda 2 di 6" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "La tua risposta alla domanda 2", exact: true })).toBeFocused();
  await page.getByRole("button", { name: "Precedente" }).click();
  await expect(input).toHaveValue("È l'amica");
  await input.focus(); await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Successiva" })).toBeFocused();
  expect(await page.getByRole("button", { name: "Successiva" }).evaluate((el) => getComputedStyle(el).outlineStyle)).toBe("solid");
  await layout(page);
  await page.evaluate(() => scrollTo(0, 0)); await page.screenshot({ path: info.outputPath("text-question.png"), fullPage: true });
  await fillText(page, 6);
  await expect(page.getByRole("progressbar")).toHaveAttribute("value", "6");
  await layout(page);
  await page.evaluate(() => scrollTo(0, 0)); await page.screenshot({ path: info.outputPath("review.png"), fullPage: true });
  expect((await Promise.all(dataPayloads)).join("\n")).not.toContain("explanation");
  const beforeSubmit = (await Promise.all(payloads)).join("\n");
  for (const marker of ["acceptedAnswers", "accepted_answers", "correctOptionId", "correct_option_id", "local-fixture:", "Forma del presente indicativo di andare.", "import_fingerprint", "get_attempt_grading_items", "IIP_PRACTICE_SIGNING_CANARY"]) expect(beforeSubmit).not.toContain(marker);
  const submitted = page.waitForResponse("**/api/attempts/submit");
  await page.getByRole("button", { name: "Conferma e invia il test" }).click();
  expect((await submitted).status()).toBe(200);
  await expect(page.getByRole("heading", { name: "Test completato" })).toBeFocused();
  expect(submissions).toEqual([{ envelope: started.envelope, answers: started.questions.map((q) => ({ questionId: q.id, answer: "È l'amica" })) }]);
  await expect(page.getByRole("heading", { name: "Correzioni" })).toBeVisible();
});

test("practice: eight pronouns, ordered single choices, answer preservation and leave warning", async ({ page }, info) => {
  await edition(page); const started = await begin(page, "pronoun");
  expect(started.questions).toHaveLength(8);
  expect(new Set(started.questions.map((q) => q.metadata?.pronounVariant)).size).toBe(8);
  const first = started.questions[0]; expect(first.type).toBe("multiple-choice");
  if (first.type !== "multiple-choice") throw new Error("Expected fixture choices");
  expect(await page.getByRole("radio").evaluateAll((radios) => radios.map((radio) => (radio as HTMLInputElement).value))).toEqual(first.options.map((o) => o.id));
  await page.getByRole("radio").first().focus(); await page.keyboard.press("Space");
  await expect(page.getByRole("radio").first()).toBeChecked();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("radio").nth(1)).toBeChecked();
  await expect(page.getByRole("radio").first()).not.toBeChecked();
  await page.getByRole("button", { name: "Successiva" }).click();
  await page.getByRole("button", { name: "Precedente" }).click();
  await expect(page.getByRole("radio").nth(1)).toBeChecked();
  await layout(page); await page.evaluate(() => scrollTo(0, 0)); await page.screenshot({ path: info.outputPath("choice-question.png"), fullPage: true });
  await page.getByRole("button", { name: "Abbandona il test", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "Continua il test" }).click();
  await expect(page.getByRole("heading", { name: "Domanda 1 di 8" })).toBeVisible();
  for (let index = 0; index < 8; index++) {
    await expect(page.getByRole("heading", { name: `Domanda ${index + 1} di 8` })).toBeVisible();
    await page.getByRole("radio").first().check();
    if (index < 7) await page.getByRole("button", { name: "Successiva" }).click();
  }
  await page.getByRole("button", { name: "Vai al riepilogo" }).click();
  await expect(page.getByRole("button", { name: "Conferma e invia il test" })).toBeEnabled();
});

test("practice: fixed category preparation and network/expiry errors retain answers", async ({ page }, info) => {
  await page.goto("/catalogo/pronomi/1");
  await expect(page.getByLabel("Argomento", { exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Verbo", { exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Tempo verbale")).toHaveCount(0);
  await expect(page.getByText("Il test contiene 32 domande.")).toBeVisible();
  await page.getByRole("checkbox", { name: "Pronomi indiretti atoni", exact: true }).uncheck();
  await page.getByRole("checkbox", { name: "Pronomi indiretti tonici", exact: true }).uncheck();
  await expect(page.getByText("Il test contiene 16 domande.")).toBeVisible();
  await page.getByRole("checkbox", { name: "Pronomi diretti tonici", exact: true }).uncheck();
  await expect(page.getByText("Il test contiene 8 domande.")).toBeVisible();
  await layout(page); await page.screenshot({ path: info.outputPath("pronoun-preparation.png"), fullPage: true });
  await page.goto("/catalogo/articoli/1");
  await expect(page.locator("main select")).toHaveCount(0);
  await expect(page.getByText("Il test contiene 2 domande.")).toBeVisible();
  await layout(page); await page.screenshot({ path: info.outputPath("article-preparation.png"), fullPage: true });
  await edition(page);
  await expect(page.getByLabel("Argomento", { exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Verbo", { exact: true })).toContainText("1 verbo selezionato");
  await expect(page.getByLabel("Tempo verbale")).toContainText("1 tempo selezionato");
  await expect(page.getByText("Il test contiene 6 domande.")).toBeVisible();
  await layout(page); await page.screenshot({ path: info.outputPath("conjugation-preparation.png"), fullPage: true });
  await page.route("**/api/attempts/start", (route) => route.abort());
  await page.getByRole("button", { name: "Inizia il test" }).click();
  await expect(page.locator("main").getByRole("alert")).toContainText("Controlla la connessione");
  await page.unroute("**/api/attempts/start");
  await begin(page); await fillText(page, 6);
  await page.route("**/api/attempts/submit", (route) => route.abort());
  await page.getByRole("button", { name: "Conferma e invia il test" }).click();
  await expect(page.locator("main").getByRole("alert")).toContainText("Le risposte sono ancora qui");
  await expect(page.getByText("La tua risposta: È l'amica", { exact: true })).toHaveCount(6);
  await page.unroute("**/api/attempts/submit");
  await page.route("**/api/attempts/submit", (route) => route.fulfill({ status: 400, json: { error: "Il tentativo non è valido o è scaduto. Inizia un nuovo test." } }));
  await page.getByRole("button", { name: "Conferma e invia il test" }).click();
  await expect(page.locator("main").getByRole("alert")).toContainText("Dura due ore");
  await expect(page.getByRole("button", { name: "Conferma e invia il test" })).toBeDisabled();
  await expect(page.getByText("La tua risposta: È l'amica", { exact: true })).toHaveCount(6);
});


test("practice: article start contains only the explicitly selected subject", async ({ page }) => {
  await page.goto("/catalogo/articoli/1");
  const response = page.waitForResponse("**/api/attempts/start");
  await page.getByRole("button", { name: "Inizia il test" }).click();
  const started = await response;
  expect(started.status()).toBe(201);
  const attempt: PublicAttempt = await started.json();
  expect(attempt.filters).toEqual({ family: ["grammar"], category: ["articoli"] });
  expect(attempt.questions).toHaveLength(2);
  expect(attempt.questions.every((question) => question.metadata?.category === "articoli" && !question.metadata.verb && !question.metadata.pronounVariant)).toBe(true);
  await expect(page.getByRole("heading", { name: "Domanda 1 di 2" })).toBeVisible();
  await layout(page);
});
