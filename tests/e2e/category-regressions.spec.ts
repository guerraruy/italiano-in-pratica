import { expect, test, type Page } from "@playwright/test";
import type { PublicAttempt } from "@/lib/attempts/public-attempt";
import { PRONOUN_SUBJECTS, LEGACY_PRONOUN_VARIANTS } from "@/lib/quiz/metadata";
import conjugations from "@/tests/fixtures/database/edition-1.json";
import pronouns1 from "@/tests/fixtures/database/pronouns-1.json";
import pronouns2 from "@/tests/fixtures/database/pronouns-2.json";
import articles from "@/tests/fixtures/database/articles-1.json";

declare global { interface Window { iipPracticeFocusCalls: number } }
type Fixture = { questions: { id: string; acceptedAnswers?: string[]; correctOptionId?: string }[] };

async function chooseVersion(page: Page, category: string, version: number, stored: number) {
  await page.goto("/catalogo");
  if (category === "Articoli") {
    await page.goto("/catalogo/categorie/grammar%3Aarticoli");
    await expect(page.locator("main h1")).toHaveText(category);
  } else {
    await page.getByRole("button", { name: `${category} 2 gruppi`, exact: true }).click();
    await expect(page).toHaveURL("/esercizi");
  }
  const link = page.locator(`main a[href="/catalogo/${category === "Articoli" ? "articoli" : category === "Coniugazione dei verbi" ? "ripasso-sintetico" : "pronomi"}/${version}"]`);
  await expect(link).toContainText(`${stored} domande disponibili`);
  await link.click();
  await expect(page.getByRole("button", { name: "Inizia il test" })).toBeEnabled();
  await expect(page.getByLabel("Argomento", { exact: true })).toHaveCount(0);
}
async function start(page: Page): Promise<PublicAttempt> {
  const pending = page.waitForResponse("**/api/attempts/start");
  await page.getByRole("button", { name: "Inizia il test" }).click();
  const response = await pending;
  expect(response.status()).toBe(201);
  const body = await response.text();
  for (const field of ["acceptedAnswers", "correctOptionId", "explanation", "import_fingerprint", "edited_by"]) expect(body).not.toContain(field);
  return JSON.parse(body) as PublicAttempt;
}
async function complete(page: Page, attempt: PublicAttempt, fixture: Fixture) {
  for (const [index, question] of attempt.questions.entries()) {
    const key = fixture.questions.find((item) => item.id === question.id)!;
    expect(key).toBeDefined();
    await expect(page.getByRole("heading", { name: `Domanda ${index + 1} di ${attempt.questions.length}`, exact: true })).toBeVisible();
    if (question.type === "multiple-choice") {
      // Match the actual public projection, including the intentionally two-option fixture.
      expect(await page.getByRole("radio").evaluateAll((radios) => radios.map((radio) => (radio as HTMLInputElement).value))).toEqual(question.options.map((option) => option.id));
      await page.locator(`input[type=radio][value="${key.correctOptionId}"]`).check();
    } else await page.getByLabel(/^La tua risposta alla domanda \d+$/).fill(key.acceptedAnswers![0]);
    if (index < attempt.questions.length - 1) await page.getByRole("button", { name: "Successiva", exact: true }).click();
  }
  const pending = page.waitForResponse("**/api/attempts/submit");
  await page.getByRole("button", { name: "Correggi il test" }).click();
  const response = await pending;
  expect(response.status()).toBe(200);
  expect(await response.json()).toMatchObject({ total: attempt.questions.length, correct: attempt.questions.length, percentage: 100 });
  await expect(page.getByRole("heading", { name: "Risultato del test", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Correzioni", exact: true })).toBeVisible();
}
async function retry(page: Page, attempt: PublicAttempt) {
  const pending = page.waitForResponse("**/api/attempts/start");
  await page.getByRole("button", { name: "Riprova", exact: true }).click();
  const response = await pending;
  expect(response.status()).toBe(201);
  expect(response.request().postDataJSON()).toEqual({ editionId: attempt.edition.id, filters: attempt.filters, previousEnvelope: attempt.envelope, ...(attempt.attemptSize !== undefined ? { attemptSize: attempt.attemptSize, expectedCount: attempt.questions.length } : {}) });
  const fresh: PublicAttempt = await response.json();
  expect(fresh.filters).toEqual(attempt.filters);
  expect(fresh.attemptId).not.toBe(attempt.attemptId);
  expect(fresh.envelope).not.toBe(attempt.envelope);
  expect(fresh.questions).toHaveLength(attempt.questions.length);
  expect(fresh.questions.map((q) => q.id)).not.toEqual(attempt.questions.map((q) => q.id));
  await expect(page.getByRole("heading", { name: `Domanda 1 di ${fresh.questions.length}`, exact: true })).toBeVisible();
  return fresh;
}

test("category regression: clicking every available card resolves the actual category and versions", async ({ page }) => {
  for (const [label, categoryPath, editionPath, versions] of [
    ["Coniugazione dei verbi", "conjugation", "ripasso-sintetico", 2],
    ["Pronomi personali — forme semplici", "pronouns", "pronomi", 2],
    ["Articoli", "grammar%3Aarticoli", "articoli", 1],
  ] as const) {
    await page.goto("/catalogo");
    if (versions === 1) {
      await page.getByRole("link", { name: `${label} Prepara il test` }).click();
      await expect(page).toHaveURL(`/catalogo/${editionPath}/1`);
    } else {
      await page.getByRole("button", { name: `${label} ${versions} gruppi` }).click();
      await expect(page.locator(`main a[href^='/catalogo/${editionPath}/']`)).toHaveCount(versions);
    }
    await page.goto(`/catalogo/categorie/${categoryPath}`);
    await expect(page).toHaveURL(new RegExp(`/catalogo/categorie/${categoryPath}$`));
    await expect(page.locator("main h1")).toHaveText(label); // HTTP 200 alone misses streamed not-found pages.
    const editionLinks = page.locator(`main a[href^='/catalogo/${editionPath}/']`);
    await expect(editionLinks).toHaveCount(versions);
    for (const link of await editionLinks.all()) expect(await link.getAttribute("href")).toMatch(new RegExp(`^/catalogo/${editionPath}/[12]$`));
    await page.reload();
    await expect(page.locator("main h1")).toHaveText(label);
  }
  // Decode once only: a double-encoded identifier must not alias the real article ID.
  await page.goto("/catalogo/categorie/grammar%253Aarticoli");
  await expect(page.locator("main h1")).toHaveText("Pagina non trovata");
});

test("category regression: conjugation has stable idle focus/navigation and completes/retries six persons", async ({ page }) => {
  await page.addInitScript(() => {
    window.iipPracticeFocusCalls = 0;
    const focus = HTMLElement.prototype.focus;
    HTMLElement.prototype.focus = function (...args) {
      if (this.id === "practice-title" || this.id.startsWith("answer-")) window.iipPracticeFocusCalls++;
      return focus.apply(this, args);
    };
  });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await chooseVersion(page, "Coniugazione dei verbi", 1, 30);
  await expect(page.getByLabel("Verbo", { exact: true })).toContainText("1 verbo selezionato");
  await expect(page.getByLabel("Tempo verbale", { exact: true })).toContainText("1 tempo selezionato");
  let navigations = 0; let apiRequests = 0;
  page.on("framenavigated", (frame) => { if (frame === page.mainFrame()) navigations++; });
  page.on("request", (request) => { if (new URL(request.url()).pathname.startsWith("/api/attempts/")) apiRequests++; });
  await page.waitForTimeout(2000); // Observe more than one application expiry-timer interval.
  expect(navigations).toBe(0); expect(apiRequests).toBe(0);
  expect(await page.evaluate(() => window.iipPracticeFocusCalls)).toBe(0);
  const attempt = await start(page);
  expect(attempt.questions).toHaveLength(6);
  expect(new Set(attempt.questions.map((q) => q.metadata?.person)).size).toBe(6);
  await expect(page.getByRole("textbox", { name: "La tua risposta alla domanda 1", exact: true })).toBeFocused();
  const focusCalls = await page.evaluate(() => window.iipPracticeFocusCalls);
  await page.waitForTimeout(2000);
  expect(await page.evaluate(() => window.iipPracticeFocusCalls)).toBe(focusCalls);
  expect(navigations).toBe(0); expect(apiRequests).toBe(1); expect(errors).toEqual([]);
  await complete(page, attempt, conjugations);
  await retry(page, attempt);
});

const types = ["direct-unstressed", "direct-stressed", "indirect-unstressed", "indirect-stressed"] as const;
const combinations = Array.from({ length: 15 }, (_, index) => types.filter((_, bit) => (index + 1) & (1 << bit)));
for (const [version, fixture] of [[1, pronouns1], [2, pronouns2]] as const) {
  test(`category regression: pronoun version ${version} exposes all categories and samples all fifteen checkbox combinations`, async ({ page }) => {
    test.setTimeout(120000);
    page.on("dialog", (dialog) => void dialog.accept()); // Deliberately leave the active count-only attempts.
    for (const [index, categories] of combinations.entries()) {
      await chooseVersion(page, "Pronomi personali — forme semplici", version, fixture.questions.length);
      await expect(page.getByLabel("Verbo", { exact: true })).toHaveCount(0);
      await expect(page.getByLabel("Tempo verbale", { exact: true })).toHaveCount(0);
      await expect(page.getByRole("checkbox")).toHaveCount(4);
      for (const checkbox of await page.getByRole("checkbox").all()) await expect(checkbox).toBeChecked();
      await page.getByRole("button", { name: "Deseleziona tutti" }).click();
      await expect(page.getByRole("button", { name: "Inizia il test" })).toBeDisabled();
      await expect(page.locator("main").getByRole("alert")).toContainText("Seleziona almeno un tipo");
      for (const category of categories) await page.getByRole("checkbox", { name: PRONOUN_SUBJECTS[category], exact: true }).check();
      const count = categories.length * 8;
      await expect(page.getByText(`Il test contiene ${count} domande.`, { exact: true })).toBeVisible();
      const attempt = await start(page);
      expect(attempt.filters.category).toEqual(categories);
      expect(attempt.questions).toHaveLength(count);
      for (const category of categories) expect(attempt.questions.filter((q) => q.metadata?.category === category).map((q) => q.metadata?.pronounVariant).sort()).toEqual(Object.keys(LEGACY_PRONOUN_VARIANTS).sort());
      if (index === 0 || index === combinations.length - 1) {
        await complete(page, attempt, fixture);
        await retry(page, attempt);
      }
    }
  });
}

test("category regression: Articoli card → version → two general questions → corrections → retry", async ({ page }) => {
  await chooseVersion(page, "Articoli", 1, 2);
  await expect(page).toHaveURL(/\/catalogo\/articoli\/1$/);
  await expect(page.locator("main select")).toHaveCount(0);
  const attempt = await start(page);
  expect(attempt.questions).toHaveLength(2);
  expect(attempt.questions.every((q) => q.metadata?.category === "articoli" && !q.metadata?.verb && !q.metadata?.pronounVariant)).toBe(true);
  await complete(page, attempt, articles);
  await retry(page, attempt);
});
