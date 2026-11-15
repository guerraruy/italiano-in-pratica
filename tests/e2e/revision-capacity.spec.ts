import { expect, test, type Page } from "@playwright/test";
import type { PublicAttempt } from "@/lib/attempts/public-attempt";
import { CONJUGATION_PERSONS } from "@/lib/quiz/metadata";
import { openRevisionCapacityFixture } from "../fixtures/revision-capacity";

let fixture: Awaited<ReturnType<typeof openRevisionCapacityFixture>>;
test.beforeAll(async () => { fixture = await openRevisionCapacityFixture(); });
test.afterAll(async () => { if (fixture) await fixture.close(); });
async function setup(page: Page) {
  await page.goto(`/catalogo/${fixture.slug}/1`);
  await expect(page.getByRole("radio", { name: /^24 domande/ })).toBeChecked();
  await expect(page.getByText("24 domande previste", { exact: true })).toBeVisible();
}
function completePairs(attempt: PublicAttempt, count: number) {
  expect(attempt.revisionId).toBe(fixture.revisionId);
  expect(attempt.questions).toHaveLength(count);
  expect(new Set(attempt.questions.map(q => q.id)).size).toBe(count);
  expect(JSON.stringify(attempt)).not.toMatch(/acceptedAnswers|correctOptionId|explanation|risposta sintetica/);
  const pairs = new Map<string, string[]>();
  for (const q of attempt.questions) {
    expect(fixture.verbs).toContain(q.metadata!.verb);
    expect(fixture.tenses).toContain(q.metadata!.tense);
    const key = `${q.metadata!.verb}:${q.metadata!.tense}`;
    pairs.set(key, [...(pairs.get(key) ?? []), q.metadata!.person!]);
  }
  for (const people of pairs.values()) expect(people.sort()).toEqual([...CONJUGATION_PERSONS].sort());
}
async function start(page: Page, count: number) {
  const pending = page.waitForResponse("**/api/attempts/start");
  await page.getByRole("button", { name: "Inizia il test", exact: true }).click();
  const response = await pending;
  expect(response.status()).toBe(201);
  const attempt: PublicAttempt = await response.json();
  completePairs(attempt, count);
  await expect(page.getByText(`Domanda 1 di ${count}`, { exact: true })).toBeVisible();
  return attempt;
}
async function leave(page: Page) {
  await page.getByRole("button", { name: "Abbandona il test", exact: true }).click();
  await page.getByRole("button", { name: "Abbandona e torna ai gruppi" }).click();
}

test("6,000 published questions: default 24 and numeric 12/24/48 retain complete personal pairs", async ({ page }) => {
  test.setTimeout(90000);
  for (const count of [24, 12, 48]) {
    await setup(page);
    await page.getByRole("radio", { name: new RegExp(`^${count} domande`) }).check();
    const attempt = await start(page, count);
    expect(attempt.attemptSize).toBe(count);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await leave(page);
  }
});

test("All counts the entire 6,000-question revision and rejects with 413 without truncation", async ({ page }) => {
  await setup(page);
  await page.getByRole("radio", { name: "Tutte le domande disponibili" }).check();
  await expect(page.getByText("6000 domande previste", { exact: true })).toBeVisible();
  const pending = page.waitForResponse("**/api/attempts/start");
  await page.getByRole("button", { name: "Inizia il test", exact: true }).click();
  const response = await pending;
  expect(response.request().postDataJSON()).toMatchObject({ attemptSize: "all", expectedCount: 6000 });
  expect(response.status()).toBe(413);
  // The UI handles 413 without consuming its fetch body. Read the error through
  // the shared-cookie API context rather than Chromium's unread response cache.
  const replay = await page.request.post("/api/attempts/start", {
    data: response.request().postDataJSON(),
    headers: { origin: new URL(page.url()).origin },
  });
  expect(replay.status()).toBe(413);
  const body = await replay.json();
  expect(body).toMatchObject({ error: expect.stringContaining("Il test supera il limite di 5.000 domande.") });
  expect(body).not.toHaveProperty("questions");
  expect(body).not.toHaveProperty("envelope");
  await expect(page.getByRole("alert").filter({ hasText: "La selezione supera il limite tecnico del test." })).toContainText("La selezione supera il limite tecnico del test.");
  await expect(page.getByRole("button", { name: "Inizia il test", exact: true })).toBeVisible();
  await expect(page.getByText(/^Domanda 1 di /)).toHaveCount(0);
});

test("one-verb All stays safe; small incomplete direct submission and retry preserve selection", async ({ page }) => {
  test.setTimeout(90000);
  await setup(page);
  await page.getByRole("button", { name: "Verbo", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Deseleziona tutti", exact: true }).click();
  await dialog.getByRole("searchbox").fill(fixture.verbs[99]);
  await dialog.getByRole("checkbox", { name: fixture.verbs[99], exact: true }).check();
  await dialog.getByRole("button", { name: "Conferma selezione (1)" }).click();
  await page.getByRole("radio", { name: "Tutte le domande disponibili" }).check();
  await expect(page.getByText("60 domande previste", { exact: true })).toBeVisible();
  const safe = await start(page, 60);
  expect(safe.questions.every(q => q.metadata!.verb === fixture.verbs[99])).toBe(true);
  await leave(page);
  await setup(page);
  await page.getByRole("radio", { name: /^12 domande/ }).check();
  const small = await start(page, 12);
  await page.getByRole("textbox").fill("risposta sintetica");
  for (let i = 1; i < 12; i++) await page.getByRole("button", { name: "Successiva", exact: true }).click();
  await page.getByRole("button", { name: "Correggi il test", exact: true }).click();
  const submit = page.waitForResponse("**/api/attempts/submit");
  await page.getByRole("dialog").getByRole("button", { name: "Correggi comunque", exact: true }).click();
  const response = await submit;
  expect(response.status()).toBe(200);
  expect(await response.json()).toMatchObject({ total: 12, attempted: 1, correct: 1 });
  await expect(page.getByRole("heading", { name: "Risultato del test", exact: true })).toBeVisible();
  const retry = page.waitForResponse("**/api/attempts/start");
  await page.getByRole("button", { name: "Riprova", exact: true }).click();
  const next = await retry;
  expect(next.status()).toBe(201);
  const fresh: PublicAttempt = await next.json();
  completePairs(fresh, 12);
  expect(fresh.attemptSize).toBe(12);
  expect(fresh.filters).toEqual(small.filters);
  expect(fresh.attemptId).not.toBe(small.attemptId);
  expect(fresh.envelope).not.toBe(small.envelope);
  expect(fresh.questions.map(q => q.id)).not.toEqual(small.questions.map(q => q.id));
  await expect(page.getByRole("textbox")).toHaveValue("");
  await expect(page.getByRole("progressbar")).toHaveAttribute("value", "0");
});
