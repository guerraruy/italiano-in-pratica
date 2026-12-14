import { expect, test } from "@playwright/test";

test("theory: public discovery, safe Markdown, keyboard navigation and responsive tables", async ({ page }, info) => {
  await page.goto("/");
  const menu = page.getByRole("navigation").getByRole("link", { name: "Teoria", exact: true });
  await menu.focus(); expect(await menu.evaluate(el => getComputedStyle(el).outlineStyle)).toBe("solid"); await page.keyboard.press("Enter");
  await expect(page).toHaveURL("/teoria");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Teoria");
  await expect(page.getByText("Livello B1/B2", { exact: true })).toHaveCount(0);
  const search = page.getByRole("searchbox", { name: "Cerca una lezione o un argomento" });
  await expect(search).toBeVisible();
  expect(await search.evaluate(element => parseFloat(getComputedStyle(element).fontSize))).toBeGreaterThanOrEqual(16);
  await search.fill("INTRODUZIONE");
  const results = page.getByRole("navigation", { name: "Lezioni di teoria" }).getByRole("link");
  await expect(results).toHaveCount(1);
  await expect(results).toHaveAttribute("href", "/teoria/teoria-fixture-start");
  await search.fill("nessun-risultato");
  await expect(page.getByRole("heading", { name: "Nessuna lezione trovata" })).toBeVisible();
  await search.press("Escape");
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("");
  await expect(results).toHaveCount(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole("link", { name: "Introduzione sintetica", exact: true }).click();
  await page.getByRole("link", { name: "Continua lo studio" }).click();
  await expect(page).toHaveURL("/teoria/congiuntivo-che-di-infinito");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Lezione sintetica per i test");
  await expect(page.getByRole("table")).toBeVisible();
  await expect(page.getByRole("link", { name: "Collegamento non sicuro" })).toHaveCount(0);
  expect(await page.locator("article script, article img").count()).toBe(0);
  await expect(page.getByRole("link", { name: "Risorsa esterna" })).toHaveAttribute("href", "https://example.org/");
  const table = page.getByRole("region", { name: /Tabella della lezione/ });
  const back = page.getByRole("link", { name: "Torna alla teoria" });
  await back.press("Tab");
  await expect(table).toBeFocused();
  await expect(table).toHaveCSS("outline-style", "solid");
  if (page.viewportSize()!.width < 768) {
    expect(await table.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true);
    await page.keyboard.press("ArrowRight");
    await expect.poll(() => table.evaluate(el => el.scrollLeft)).toBeGreaterThan(0);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const box = (await back.boundingBox())!; expect(box.height).toBeGreaterThanOrEqual(44); expect(box.width).toBeGreaterThanOrEqual(44);
  await page.screenshot({ path: info.outputPath("theory-lesson.png"), fullPage: true });
  await page.getByRole("link", { name: "Altra lezione" }).click(); await expect(page).toHaveURL("/teoria/teoria-fixture-start");
  const response = await page.goto("/teoria/lezione-inesistente");
  expect(response!.status()).toBe(404); await expect(page.getByRole("heading", { level: 1 })).toHaveText("Pagina non trovata");
  for (const slug of ["UPPER", "%2e%2e%2fSPEC", "a%5cb", "congiuntivo-che-di-infinito.md"]) {
    await page.goto(`/teoria/${slug}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Pagina non trovata");
    expect(await page.content()).not.toContain("Product and Technical Specification");
  }
});
