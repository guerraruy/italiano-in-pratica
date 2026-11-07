import { expect, test, type Page } from "@playwright/test";
import type { PublicAttempt } from "@/lib/attempts/public-attempt";
import type { AttemptResult } from "@/lib/attempts/result";
import { resultsAttempt, resultsResponse } from "@/tests/fixtures/results";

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
    await page.getByLabel("Verbo", { exact: true }).click(); await page.getByRole("checkbox", { name: "andare", exact: true }).check();
    await page.getByRole("button", { name: /^Conferma selezione/ }).click();
    await page.getByLabel("Tempo verbale", { exact: true }).click(); await page.getByRole("checkbox", { name: "presente", exact: true }).check();
    const startResponse = page.waitForResponse("**/api/attempts/start");
    await page.getByRole("button", { name: "Inizia il test" }).click();
    const attempt: PublicAttempt = await (await startResponse).json();
    expect(attempt.questions).toHaveLength(6);
    expect(await page.locator("main").textContent()).not.toContain("Correzioni");
    for (let index = 0; index < 6; index++) {
      const question = attempt.questions[index];
      const answers: Record<string, string> = { io: "vado", tu: "vai", "lui/lei": "va", noi: "andiamo", voi: "andate", loro: "vanno" };
      await page.getByLabel(/^La tua risposta alla domanda \d+$/).fill(answers[question.metadata!.person!]!);
      if (index < 5) await page.getByRole("button", { name: "Successiva" }).click();
    }
    await page.getByRole("button", { name: "Vai al riepilogo" }).click();
    const response = page.waitForResponse("**/api/attempts/submit");
    await page.getByRole("button", { name: "Conferma e invia il test" }).click();
    const result: AttemptResult = await (await response).json();
    expect(result.correct).toBe(6);
    await expect(page.getByRole("heading", { name: "Test completato" })).toBeFocused();
    await expect(page.getByText("6 risposte corrette su 6")).toBeVisible();
    await expect(page.getByText("100%", { exact: true })).toBeVisible();
    await expect(page.locator("h4")).toHaveCount(6);
    const prompts = await page.locator("h4 + p").allTextContents();
    expect(prompts).toEqual(attempt.questions.map((q) => q.prompt));
    await expect(page.getByText("Forma del presente indicativo di andare.", { exact: true })).toHaveCount(6);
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
    await page.getByRole("button", { name: "Deseleziona tutti" }).click();
    await page.getByRole("checkbox", { name: "Pronomi diretti atoni", exact: true }).check();
    await page.getByRole("button", { name: "Inizia il test" }).click();
    for (let index = 0; index < 8; index++) {
      await page.getByRole("radio").first().check();
      if (index < 7) await page.getByRole("button", { name: "Successiva" }).click();
    }
    await page.getByRole("button", { name: "Vai al riepilogo" }).click();
    const choicesResponse = page.waitForResponse("**/api/attempts/submit");
    await page.getByRole("button", { name: "Conferma e invia il test" }).click();
    expect((await choicesResponse).status()).toBe(200);
    await expect(page.getByRole("heading", { name: "Correzioni" })).toBeVisible();
    await expect(page.locator("h4")).toHaveCount(8);
    await bounds(page);
    await page.screenshot({ path: info.outputPath(`choice-results-${edition}.png`), fullPage: true });
    // Results navigation requires no unfinished-test confirmation.
    page.once("dialog", () => { throw new Error("Unexpected results leave warning"); });
    await page.locator("section[aria-labelledby=results-title]").getByRole("link", { name: "Torna al catalogo" }).click();
    await expect(page).toHaveURL("/");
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
  await page.getByRole("button", { name: "Vai al riepilogo" }).click();
  await page.getByRole("button", { name: "Conferma e invia il test" }).click();
  const heading = page.getByRole("heading", { name: "Test completato" });
  await expect(heading).toBeFocused();
  await expect(page.getByText("16 risposte corrette su 32")).toBeVisible();
  await expect(page.locator("h4")).toHaveCount(32);
  await expect(page.getByText("Spiegazione", { exact: true })).toHaveCount(16);
  await expect(page.getByText("Risposte accettate", { exact: true })).toHaveCount(32);
  const successColor = await page.evaluate(() => {
    const reference = document.createElement("span");
    reference.style.color = "var(--color-emerald-900)";
    document.body.append(reference);
    const color = getComputedStyle(reference).color;
    reference.remove();
    return color;
  });
  await expect(page.getByText(/^✓ Risposta corretta$/).first()).toHaveCSS("color", successColor);
  await expect(page.getByText(/^✗ Risposta errata$/).first()).not.toHaveCSS("color", await page.getByText(/^✓ Risposta corretta$/).first().evaluate(el => getComputedStyle(el).color));
  await bounds(page);
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Riprova" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.locator("section[aria-labelledby=results-title]").getByRole("link", { name: "Torna al catalogo" })).toBeFocused();
  await page.getByRole("heading", { name: "Domanda 32 di 32" }).scrollIntoViewIfNeeded();
  await bounds(page);
  await page.screenshot({ path: info.outputPath("long-results-bottom.png"), fullPage: false });
});
