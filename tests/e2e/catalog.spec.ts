import { expect, test, type Page } from "@playwright/test";
async function layout(page: Page) {
  await page.keyboard.press("Tab");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  for (const control of await page.locator("main a:visible, main button:visible, main select:visible, main summary:visible").all()) {
    const box = await control.boundingBox(); expect(box).not.toBeNull();
    expect(box!.width).toBeGreaterThanOrEqual(44); expect(box!.height).toBeGreaterThanOrEqual(44);
    expect(box!.x).toBeGreaterThanOrEqual(0); expect(box!.x + box!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    if (!await control.isDisabled()) { await control.focus(); expect(await control.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe("solid"); }
  }
  for (const select of await page.locator("select").all()) expect(await select.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(16);
}
test("catalog: anonymous category → version → preparation without repeated subject selection", async ({ page }, info) => {
  const payloads: Promise<string>[] = [];
  page.on("response", (response) => { if (/html|x-component|javascript|json/.test(response.headers()["content-type"] ?? "")) payloads.push(response.text().catch(() => "")); });
  await page.goto("/esercizi");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Scegli un esercizio");
  await expect(page.locator("html")).toHaveAttribute("lang", "it");
  await expect(page.locator("main select")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Pronomi diretti e indiretti / })).toBeVisible();
  await expect(page.getByRole("link", { name: "Articoli Prepara il test", exact: true })).toBeVisible();
  await layout(page); await page.screenshot({ path: info.outputPath("catalog.png"), fullPage: true });
  await page.getByRole("button", { name: /^Coniugazioni verbali / }).click();
  await expect(page).toHaveURL("/esercizi");
  const toggle = page.getByRole("button", { name: "Coniugazioni verbali 2 gruppi" });
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await toggle.focus();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: /Gruppo 1.*30 domande/ })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(toggle).toBeFocused();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await page.keyboard.press("Space");
  await expect(page.getByRole("link", { name: /Coniugazione dei verbi · Gruppo 1.*30 domande/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Coniugazione dei verbi · Gruppo 2.*40 domande/ })).toBeVisible();
  await layout(page); await page.screenshot({ path: info.outputPath("versions.png"), fullPage: true });
  for (const [version, count] of [[1, 30], [2, 40]]) {
    await page.getByRole("link", { name: new RegExp(`Gruppo ${version}.*${count} domande`) }).click();
    await expect(page).toHaveURL(`/catalogo/ripasso-sintetico/${version}`);
    await expect(page.getByLabel("Argomento", { exact: true })).toHaveCount(0);
    await expect(page.getByRole("group", { name: "Verbi", exact: true })).toBeVisible();
    await expect(page.getByLabel("Tipo", { exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Inizia il test" })).toBeEnabled();
    await layout(page); await page.screenshot({ path: info.outputPath(`edition-${version}.png`), fullPage: true });
    await page.getByRole("link", { name: "Torna ai gruppi della categoria" }).click();
    await expect(page).toHaveURL("/catalogo/categorie/conjugation");
  }
  for (const marker of ["acceptedAnswers", "accepted_answers", "correctOptionId", "correct_option_id", "local-fixture:", "import_fingerprint", "Forma del presente indicativo di andare."]) expect((await Promise.all(payloads)).join("\n")).not.toContain(marker);
  expect(await page.context().cookies()).toEqual([]);
});
test("catalog: categories scope versions, preserve direct links and handle invalid destinations", async ({ page }) => {
  const redirect = await page.request.get("/catalogo", { maxRedirects: 0 });
  expect(redirect.status()).toBe(308);
  expect(redirect.headers().location).toBe("/esercizi");
  await page.goto("/catalogo");
  await expect(page).toHaveURL("/esercizi");
  await page.getByRole("button", { name: /^Pronomi diretti e indiretti / }).click();
  await expect(page).toHaveURL("/esercizi");
  await expect(page.locator("main a[href*='/pronomi/']")).toHaveCount(2);
  for (const link of await page.locator("main a[href*='/pronomi/']").all()) expect(await link.getAttribute("href")).toMatch(/^\/catalogo\/pronomi\/[12]$/);
  await page.getByRole("link", { name: /^Pronomi · Gruppo 1.*32 domande/ }).click();
  const pronouns = page.getByRole("group", { name: "Tipi di pronome", exact: true });
  await expect(pronouns.getByRole("checkbox", { name: "Tutti", exact: true })).toBeChecked();
  await pronouns.getByRole("checkbox", { name: "Tutti", exact: true }).uncheck();
  await expect(pronouns.getByRole("checkbox")).toHaveCount(5);
  await expect(page.getByLabel("Verbo", { exact: true })).toHaveCount(0);
  await page.goto("/esercizi");
  await page.getByRole("link", { name: "Articoli Prepara il test" }).click();
  await expect(page).toHaveURL("/catalogo/articoli/1");
  await expect(page.locator("main select")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Inizia il test" })).toBeEnabled();
  await layout(page);
  for (const path of ["/catalogo/ripasso-sintetico", "/catalogo/ripasso-sintetico/1", "/catalogo/ripasso-sintetico/2"]) { await page.goto(path); await expect(page.getByRole("heading", { level: 1 })).not.toHaveText("Pagina non trovata"); }
  for (const path of ["/catalogo/categorie/missing", "/catalogo/missing", "/catalogo/ripasso-sintetico/3", "/catalogo/ripasso-sintetico/01"]) { await page.goto(path); await expect(page.getByRole("heading", { level: 1 })).toHaveText("Pagina non trovata"); }
});

test("catalog: a group without filters has one size selector and one start action", async ({ page }) => {
  await page.goto("/catalogo/articoli/1");
  const main = page.getByRole("main");
  await expect(main.getByRole("radio", { name: /24 domande/ })).toBeChecked();
  await expect(main.getByRole("combobox")).toHaveCount(0);
  await expect(main.getByText("Prepara il test", { exact: true })).toHaveCount(0);
  await expect(main.getByText("2 domande su 2 disponibili")).toBeVisible();
  await expect(main.getByText("Il test include tutte le domande disponibili, senza ripetizioni.")).toBeVisible();
  await main.getByRole("radio", { name: /24 domande/ }).press("ArrowRight");
  await expect(main.getByRole("radio", { name: /48 domande/ })).toBeChecked();
  await main.getByText("Tutte", { exact: true }).click();
  await expect(main.getByText("Il test includerà tutte le 2 domande disponibili.")).toBeVisible();
  const start = main.getByRole("button", { name: "Inizia il test", exact: true });
  await expect(start).toHaveCount(1);
  await expect(start).toBeEnabled();
  await layout(page);
});
