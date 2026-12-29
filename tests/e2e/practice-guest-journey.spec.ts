import { expect, test, type Page } from "@playwright/test";
import type { PublicAttempt } from "@/lib/attempts/public-attempt";
import type { AttemptResult } from "@/lib/attempts/result";
import { resultsAttempt, resultsResponse } from "@/tests/fixtures/results";
import pronounsOne from "@/tests/fixtures/database/pronouns-1.json";
import pronounsTwo from "@/tests/fixtures/database/pronouns-2.json";

async function bounds(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  for (const control of await page.locator("#results-title ~ div button, #results-title ~ div a").all()) {
    const box = (await control.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44); expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  }
}

test("practice guest-journey: real corrections for both editions and formats, fresh retry and catalog", async ({ page }, info) => {
  test.setTimeout(60000);
  for (const edition of [1, 2]) {
    await page.goto(`/catalogo/ripasso-sintetico/${edition}`);
    const verbs = page.getByRole("group", { name: "Verbi", exact: true });
    await verbs.getByRole("checkbox", { name: "Tutti", exact: true }).uncheck();
    await verbs.getByRole("checkbox", { name: "andare", exact: true }).check();
    const tenses = page.getByRole("group", { name: "Tempi verbali", exact: true });
    await tenses.getByRole("checkbox", { name: "Tutti", exact: true }).uncheck();
    await tenses.getByRole("checkbox", { name: "presente", exact: true }).check();
    const startResponse = page.waitForResponse("**/api/attempts/start");
    await page.getByRole("button", { name: "Inizia il test" }).click();
    const attempt: PublicAttempt = await (await startResponse).json();
    expect(attempt.questions).toHaveLength(6);
    expect(await page.locator("main").textContent()).not.toContain("Correzioni");
    const answers: Record<string, string> = { io: "vado", tu: "vai", "lui/lei": "va", noi: "andiamo", voi: "andate", loro: "vanno" };
    for (let index = 0; index < 6; index++) {
      const question = attempt.questions[index];
      await page.getByLabel(/^La tua risposta alla domanda \d+$/).fill(answers[question.metadata!.person!]!);
      if (index < 5) await page.getByRole("button", { name: "Successiva" }).click();
    }
    const response = page.waitForResponse("**/api/attempts/submit");
    await page.getByRole("button", { name: "Correggi il test" }).click();
    const result: AttemptResult = await (await response).json();
    expect(result.correct).toBe(6);
    await expect(page.getByRole("heading", { name: "Risultato del test" })).toBeFocused();
    await expect(page.getByText("6 / 6 corrette")).toBeVisible();
    await expect(page.getByText("100%", { exact: true })).toBeVisible();
    await expect(page.locator("h4")).toHaveCount(6);
    const corrections = page.getByRole("region", { name: "Correzioni", exact: true });
    const cards = corrections.getByRole("listitem");
    for (const [index, question] of attempt.questions.entries()) {
      const card = cards.nth(index), form = answers[question.metadata!.person!];
      await expect(card.getByRole("heading", { name: `Domanda ${index + 1} di 6`, exact: true })).toBeVisible();
      expect(result.items.find(item => item.questionId === question.id)!.correctAnswers).toContain(form);
      const sentence = card.locator("p").first();
      await expect(sentence).toHaveText(question.prompt.replace("___", form));
      const chip = sentence.locator("strong");
      await expect(chip).toBeVisible(); await expect(chip).toHaveText(form);
      await expect(chip).toHaveClass(/bg-emerald-50/); await expect(chip).toHaveClass(/text-emerald-900/);
      await expect(card.getByText("CORRETTA", { exact: true })).toBeVisible();
      await expect(card.locator("p.text-red-800")).toHaveCount(0);
    }
    await expect(page.getByRole("button", { name: "Mostra spiegazione", exact: true })).toHaveCount(6);
    for (const button of await page.getByRole("button", { name: /spiegazione$/ }).all()) await button.click();
    for (const explanation of await page.getByText("Forma del presente indicativo di andare.", { exact: true }).all()) await expect(explanation).toBeVisible();
    await bounds(page);
    await page.screenshot({ path: info.outputPath(`results-${edition}.png`), fullPage: true });
    // Failed retry retains the complete result. A successful one uses a new envelope.
    await page.route("**/api/attempts/start", (route) => route.abort());
    await page.getByRole("button", { name: "Riprova" }).click();
    await expect(page.locator("main").getByRole("alert")).toContainText("I risultati sono ancora qui");
    await expect(page.getByText("100%", { exact: true })).toBeVisible();
    await page.unroute("**/api/attempts/start");
    await page.keyboard.press("Tab");
    await page.getByRole("button", { name: "Riprova" }).focus();
    expect(await page.getByRole("button", { name: "Riprova" }).evaluate((el) => getComputedStyle(el).outlineStyle)).toBe("solid");
    const retryResponse = page.waitForResponse("**/api/attempts/start");
    await page.keyboard.press("Enter");
    const freshResponse = await retryResponse;
    const fresh: PublicAttempt = await freshResponse.json();
    expect(freshResponse.request().postDataJSON()).toEqual({ editionId: attempt.edition.id, filters: attempt.filters, previousEnvelope: attempt.envelope, ...(attempt.attemptSize !== undefined ? { attemptSize: attempt.attemptSize, expectedCount: attempt.questions.length } : {}) });
    expect(fresh.envelope).not.toBe(attempt.envelope); expect(fresh.attemptId).not.toBe(attempt.attemptId);
    expect(fresh.questions.map((q) => q.id)).not.toEqual(attempt.questions.map((q) => q.id));
    await expect(page.getByRole("textbox", { name: "La tua risposta alla domanda 1", exact: true })).toBeFocused();
    await expect(page.getByLabel(/^La tua risposta alla domanda \d+$/)).toHaveValue("");
    await expect(page.getByRole("progressbar")).toHaveAttribute("value", "0");
    await expect(page.getByText("Correzioni", { exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "Abbandona il test", exact: true }).click();
    await page.getByRole("button", { name: "Abbandona e torna ai gruppi" }).click();
    await expect(page).toHaveURL(/\/catalogo\/categorie\/conjugation$/);
    await page.goto(`/catalogo/pronomi/${edition}`);
    const pronouns = page.getByRole("group", { name: "Tipi di pronome", exact: true });
    await pronouns.getByRole("checkbox", { name: "Tutti", exact: true }).uncheck();
    await pronouns.getByRole("checkbox", { name: "Pronomi diretti atoni", exact: true }).check();
    const choicesStarted = page.waitForResponse("**/api/attempts/start");
    await page.getByRole("button", { name: "Inizia il test" }).click();
    const choiceAttempt: PublicAttempt = await (await choicesStarted).json();
    const source = edition === 1 ? pronounsOne : pronounsTwo;
    for (let index = 0; index < 8; index++) {
      const question = choiceAttempt.questions[index];
      if (question.type !== "multiple-choice") throw new Error("Expected a synthetic choice question");
      const original = source.questions.find(item => item.id === question.id)!;
      const incorrect = question.options.find(option => option.id !== original.correctOptionId)!;
      await page.getByRole("radio", { name: incorrect.text, exact: true }).check();
      if (index < 7) await page.getByRole("button", { name: "Successiva" }).click();
    }
    const choicesResponse = page.waitForResponse("**/api/attempts/submit");
    await page.getByRole("button", { name: "Correggi il test" }).click();
    const choicesSubmitted = await choicesResponse;
    expect(choicesSubmitted.status()).toBe(200);
    const choiceResult: AttemptResult = await choicesSubmitted.json();
    expect(choiceResult.correct).toBe(0);
    await expect(page.getByRole("heading", { name: "Correzioni" })).toBeVisible();
    const choiceCards = page.getByRole("region", { name: "Correzioni", exact: true }).getByRole("listitem");
    for (const [index, question] of choiceAttempt.questions.entries()) {
      if (question.type !== "multiple-choice") throw new Error("Expected a synthetic choice question");
      const card = choiceCards.nth(index), item = choiceResult.items.find(item => item.questionId === question.id)!;
      expect(item.correct).toBe(false);
      // These identification questions have no blank: retain the full prompt and a highlighted fallback key.
      await expect(card.locator("p").first()).toHaveText(question.prompt);
      const correctText = question.options.find(option => option.id === item.correctAnswers[0])!.text;
      await expect(card.locator("strong")).toHaveText(correctText);
      await expect(card.locator("strong")).toHaveClass(/bg-stone-100/);
      const submitted = question.options.find(option => option.id === item.answer)!.text;
      const mistake = card.locator("p.text-red-800");
      await expect(mistake).toBeVisible(); await expect(mistake).toHaveText(`✗ Risposta data errata: ${submitted}`);
      await expect(mistake.locator('[aria-hidden="true"]')).toHaveText("✗");
      await expect(card.getByText("ERRATA", { exact: true })).toBeVisible();
    }
    await expect(page.locator("h4")).toHaveCount(8);
    await bounds(page);
    await page.screenshot({ path: info.outputPath(`choice-results-${edition}.png`), fullPage: true });
    // Results navigation requires no unfinished-test confirmation.
    page.once("dialog", () => { throw new Error("Unexpected results leave warning"); });
    await page.locator("section[aria-labelledby=results-title]").getByRole("link", { name: "Torna al catalogo" }).click();
    await expect(page).toHaveURL("/esercizi");
    page.removeAllListeners("dialog");
  }
});

test("practice guest-journey: 32 long corrections, alternatives, missing explanations and keyboard", async ({ page }, info) => {
  test.setTimeout(60000);
  const long = "È l'amica: " + "spiegazione ".repeat(40) + "parola".repeat(100);
  const attempt: PublicAttempt = { ...resultsAttempt, questions: Array.from({ length: 32 }, (_, i) => ({ id: `q-${i}`, type: "text-input", prompt: `Completa la frase ${i + 1}.` })) };
  const result: AttemptResult = { total: 32, attempted: 32, correct: 16, percentage: 50, items: attempt.questions.map((q, i) => ({ ...resultsResponse.items[1], questionId: q.id, answer: "È l'amica " + "risposta".repeat(80), correct: i % 2 === 0, ...(i % 2 === 0 ? { explanation: long } : {}) })) };
  await page.route("**/api/attempts/start", (route) => route.fulfill({ status: 201, json: attempt }));
  await page.route("**/api/attempts/submit", (route) => route.fulfill({ status: 200, json: result }));
  await page.goto("/catalogo/ripasso-sintetico/1");
  await page.getByRole("button", { name: "Inizia il test" }).click();
  for (let i = 0; i < 32; i++) {
    await page.getByLabel(/^La tua risposta alla domanda \d+$/).fill("risposta");
    if (i < 31) await page.getByRole("button", { name: "Successiva" }).click();
  }
  await page.getByRole("button", { name: "Correggi il test" }).click();
  const heading = page.getByRole("heading", { name: "Risultato del test" });
  await expect(heading).toBeFocused();
  await expect(page.getByText("16 / 32 corrette")).toBeVisible();
  await expect(page.locator("h4")).toHaveCount(32);
  await expect(page.getByRole("button", { name: "Mostra spiegazione", exact: true })).toHaveCount(16);
  await expect(page.getByText("Risposte accettate:", { exact: true })).toHaveCount(32);
  await expect(page.getByText("CORRETTA", { exact: true })).toHaveCount(16);
  await expect(page.getByText("ERRATA", { exact: true })).toHaveCount(16);
  expect(await page.getByText("CORRETTA", { exact: true }).first().evaluate(el => getComputedStyle(el).backgroundColor)).not.toBe(await page.getByText("ERRATA", { exact: true }).first().evaluate(el => getComputedStyle(el).backgroundColor));
  const corrections = page.getByRole("region", { name: "Correzioni", exact: true });
  const cards = corrections.getByRole("listitem");
  for (const [index, item] of result.items.entries()) {
    const card = cards.nth(index);
    await expect(card.locator("p").first()).toHaveText(attempt.questions[index].prompt);
    expect(await card.locator("strong").allTextContents()).toEqual(item.correctAnswers);
    for (const chip of await card.locator("strong").all()) await expect(chip).toHaveClass(item.correct ? /bg-emerald-50/ : /bg-stone-100/);
    if (!item.correct) {
      await expect(card.locator("p.text-red-800")).toHaveText(`✗ Risposta data errata: ${item.answer}`);
      await expect(card.locator('p.text-red-800 [aria-hidden="true"]')).toHaveText("✗");
    } else await expect(card.locator("p.text-red-800")).toHaveCount(0);
  }
  const explanations = corrections.getByRole("button", { name: /spiegazione$/ });
  for (const button of await explanations.all()) await button.click();
  await bounds(page);
  // Test setup establishes a deterministic start; product focus behavior is unchanged.
  await page.mouse.move(0, 0);
  await heading.focus(); await expect(heading).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Riprova" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.locator("section[aria-labelledby=results-title]").getByRole("link", { name: "Torna al catalogo" })).toBeFocused();
  for (const name of ["Tutte", "Solo errate", "Solo non risposte"]) {
    await page.keyboard.press("Tab"); await expect(corrections.getByRole("button", { name, exact: true })).toBeFocused();
  }
  await page.keyboard.press("Tab"); await expect(explanations.first()).toBeFocused();
  await expect(explanations.first()).toHaveCSS("outline-style", "solid");
  await expect(page.getByRole("tooltip")).toHaveText("Nascondi spiegazione");
  const region = await explanations.first().getAttribute("aria-controls");
  await page.keyboard.press("Enter"); await expect(explanations.first()).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator(`[id="${region}"]`)).not.toBeVisible();
  await expect(page.getByRole("tooltip")).toHaveText("Mostra spiegazione");
  await page.keyboard.press("Space"); await expect(explanations.first()).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator(`[id="${region}"]`)).toBeVisible();
  await expect(page.getByRole("tooltip")).toHaveText("Nascondi spiegazione");
  await page.keyboard.press("Escape"); await expect(page.getByRole("tooltip")).toHaveCount(0);
  await page.keyboard.press("Tab"); await expect(explanations.nth(1)).toBeFocused();
  await page.keyboard.press("Shift+Tab"); await expect(explanations.first()).toBeFocused();
  for (let index = 1; index < await explanations.count(); index++) {
    await page.keyboard.press("Tab"); await expect(explanations.nth(index)).toBeFocused();
  }
  await page.keyboard.press("Tab"); await expect(page.getByRole("link", { name: "Informativa sulla privacy", exact: true })).toBeFocused();
  await page.getByRole("heading", { name: "Domanda 32 di 32" }).scrollIntoViewIfNeeded();
  await bounds(page);
  await page.screenshot({ path: info.outputPath("long-results-bottom.png"), fullPage: false });
});
