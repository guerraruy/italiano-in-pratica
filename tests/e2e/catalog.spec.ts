import { expect, test, type Page } from "@playwright/test";
async function layout(page: Page) {
  await page.keyboard.press("Tab");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  for (const control of await page.locator("main a, main button, main select").all()) {
    const box = await control.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.width).toBeGreaterThanOrEqual(44);
    expect(box!.height).toBeGreaterThanOrEqual(44);
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    await control.focus();
    expect(await control.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe("solid");
  }
  for (const select of await page.locator("select").all()) expect(await select.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(16);
}
test("catalog: anonymous browse, independent editions and mobile navigation", async ({ page }, info) => {
  const responses: Promise<string>[] = [];
  const dataResponses: Promise<string>[] = [];
  page.on("response", (response) => {
    const type = response.headers()["content-type"] ?? "";
    if (!/javascript/.test(type)) dataResponses.push(response.text().catch(() => ""));
    if (response.url().startsWith("http://127.0.0.1:3100") && /text\/html|text\/x-component|javascript|json/.test(type)) responses.push(response.text().catch(() => ""));
  });
  await page.goto("/");
  await page.getByRole("region", { name: "Scegli un test" }).getByRole("link", { name: "Catalogo" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Scegli un test");
  await expect(page.locator("html")).toHaveAttribute("lang", "it");
  await expect(page.getByLabel("Categoria")).toBeVisible();
  await expect(page.getByLabel("Argomento", { exact: true })).toHaveCount(0);
  await layout(page);
  if (info.project.name === "reduced-motion-390") {
    expect(await page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches)).toBe(true);
    expect(await page.locator("main").evaluate((el) => getComputedStyle(el).animationName)).toBe("none");
  }
  await page.evaluate(() => scrollTo(0, 0));
  await page.screenshot({ path: info.outputPath("catalog.png"), fullPage: true });
  await page.getByRole("link", { name: "Ripasso sintetico" }).click();
  await expect(page).toHaveURL("/catalogo/ripasso-sintetico");
  await layout(page);
  await page.evaluate(() => scrollTo(0, 0));
  await page.screenshot({ path: info.outputPath("quiz.png"), fullPage: true });
  for (const [version, count] of [[1, 30], [2, 40]]) {
    await page.getByRole("link", { name: new RegExp(`Versione ${version}.*${count} domande disponibili`) }).click();
    await expect(page).toHaveURL(`/catalogo/ripasso-sintetico/${version}`);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(`Versione ${version}`);
    await expect(page.getByText(`${count} domande disponibili`, { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Inizia il test" })).toBeVisible();
    await layout(page);
    await page.screenshot({ path: info.outputPath(`edition-${version}.png`), fullPage: true });
    await page.getByRole("link", { name: "Versioni disponibili" }).click();
  }
  expect((await Promise.all(dataResponses)).join("\n")).not.toContain("explanation");
  const payload = (await Promise.all(responses)).join("\n");
  for (const marker of ["acceptedAnswers", "accepted_answers", "correctOptionId", "correct_option_id", "local-fixture:", "import_fingerprint", "Forma del presente indicativo di andare."]) expect(payload).not.toContain(marker);
  expect(await page.context().cookies()).toEqual([]);
});
test("catalog: filters, empty results, reset and direct URLs", async ({ page }) => {
  await page.goto("/catalogo");
  await page.getByLabel("Categoria").selectOption("direct-unstressed");
  await page.getByRole("button", { name: "Applica filtri" }).click();
  await expect(page.getByRole("heading", { name: "Ripasso sintetico" })).toBeVisible();
  await page.goto("/catalogo?level=inesistente");
  await expect(page.getByRole("status")).toContainText("Nessun test corrisponde ai filtri scelti.");
  await layout(page);
  await page.getByRole("link", { name: "Rimuovi filtri" }).click();
  await expect(page.getByRole("heading", { name: "Ripasso sintetico" })).toBeVisible();
  for (const version of [1, 2]) {
    await page.goto(`/catalogo/ripasso-sintetico/${version}`);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(`Versione ${version}`);
    await page.getByRole("link", { name: "Torna al catalogo" }).click();
    await expect(page).toHaveURL("/catalogo");
  }
  for (const path of ["/catalogo/inesistente", "/catalogo/ripasso-sintetico/3", "/catalogo/ripasso-sintetico/01"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Pagina non trovata");
  }
});
