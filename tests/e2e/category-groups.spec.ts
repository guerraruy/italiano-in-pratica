import { expect, test } from "@playwright/test";

test("PM3-03: direct group cards, keyboard multi-select, empty selection and count at every width", async ({ page }, info) => {
  await page.goto("/catalogo/categorie/pronouns");
  await expect(page.locator("main h1")).toHaveText("Pronomi personali — forme semplici");
  const groups = page.locator('main a[href^="/catalogo/"]:not([href="/catalogo"])');
  await expect(groups.first()).toBeVisible();
  const names = await groups.allTextContents();
  expect(new Set(names).size).toBe(names.length);
  expect(await page.locator("main").innerText()).not.toMatch(/Versione|Livello|B1|B2|Argomento/);
  for (const link of await groups.all()) {
    const box = (await link.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    expect((await link.innerText()).match(/domande disponibili/g)).toHaveLength(1);
  }
  await page.screenshot({ path: info.outputPath("category-groups.png"), fullPage: true });
  await page.locator('main a[href="/catalogo/pronomi/1"]').click();
  await expect(page.getByRole("checkbox")).toHaveCount(4);
  await page.getByRole("button", { name: "Deseleziona tutti" }).click();
  await expect(page.getByRole("button", { name: "Inizia il test" })).toBeDisabled();
  await expect(page.locator("main").getByRole("alert")).toContainText("Seleziona almeno un tipo");
  const checkbox = page.getByRole("checkbox", { name: "Pronomi diretti atoni", exact: true });
  await checkbox.focus(); await page.keyboard.press("Space");
  await expect(checkbox).toBeChecked();
  await expect(checkbox).toHaveCSS("outline-style", "solid");
  await expect(checkbox).toHaveCSS("outline-color", "rgb(37, 99, 235)");
  await page.getByRole("checkbox", { name: "Pronomi indiretti tonici", exact: true }).check();
  await expect(page.getByText("Il test contiene 16 domande.", { exact: true })).toBeVisible();
  for (const label of await page.locator("main label:has(input[type=checkbox])").all()) {
    const box = (await label.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44); expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.evaluate(() => scrollTo(0, 0));
  await page.screenshot({ path: info.outputPath("multi-select.png"), fullPage: true });
  const response = page.waitForResponse("**/api/attempts/start");
  await page.getByRole("button", { name: "Inizia il test" }).click();
  const started = await response; expect(started.status()).toBe(201);
  const attempt = await started.json();
  expect(attempt.questions).toHaveLength(16);
  expect(attempt.questions.every((q: { metadata: { category: string } }) => ["direct-unstressed", "indirect-stressed"].includes(q.metadata.category))).toBe(true);
  expect(JSON.stringify(attempt)).not.toMatch(/acceptedAnswers|correctOptionId|explanation|import_fingerprint/);
});
