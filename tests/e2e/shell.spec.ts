import { expect, test, type Page } from "@playwright/test";

async function expectResponsiveControls(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  for (const control of await page.locator("a, button").all()) {
    const box = await control.boundingBox();
    expect(box).not.toBeNull();
    if (!box) continue;
    // The skip link is deliberately offscreen until focused.
    if (await control.evaluate((element) => element.classList.contains("skip-link"))) continue;
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  }
}

test("shell: Italian branding, semantics and responsive catalog entry", async ({ page }, testInfo) => {
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("lang", "it");
  await expect(page).toHaveTitle("Italiano in Pratica");
  await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", "Esercitati, impara, migliora. Pratica la grammatica italiana.");
  await expect(page.getByRole("banner").getByRole("link", { name: "Italiano in Pratica" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Navigazione principale" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Scegli una categoria");
  const header = page.getByRole("banner");
  await expect(header.getByRole("link")).toHaveCount(5);
  await expect(header.getByRole("link", { name: "Italiano in Pratica" })).toHaveAttribute("href", "/");
  await expect(page.getByRole("navigation").getByRole("link")).toHaveCount(4);
  await expect(header.getByRole("link", { name: "Pagina iniziale" })).toHaveCount(0);
  await expect(header.getByRole("link", { name: "Catalogo", exact: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Articoli", exact: true })).toBeInViewport();
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  await expect(page.getByRole("main")).toHaveCount(1);
  await expectResponsiveControls(page);
  if (testInfo.project.name === "reduced-motion-390") {
    expect(await page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches)).toBe(true);
    expect(await page.locator("main").evaluate((element) => getComputedStyle(element).animationName)).toBe("none");
  }
  const screenshotPath = testInfo.outputPath("home.png");
  await page.screenshot({ path: screenshotPath, fullPage: true });
  await testInfo.attach("home", { path: screenshotPath, contentType: "image/png" });
});

test("shell: keyboard skip link reaches main content with visible focus", async ({ page }) => {
  await page.goto("/");
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Vai al contenuto" });
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  expect(await skip.evaluate((element) => getComputedStyle(element).outlineStyle)).toBe("solid");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("banner").getByRole("link", { name: "Italiano in Pratica" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("navigation").getByRole("link", { name: "Teoria", exact: true })).toBeFocused();
  await page.keyboard.press("Tab");
  const admin = page.getByRole("navigation").getByRole("link", { name: "Amministrazione" });
  await expect(admin).toBeFocused();
  expect(await admin.evaluate((element) => getComputedStyle(element).outlineStyle)).toBe("solid");
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("main")).toBeFocused();
});

test("shell: Italian not-found state returns home", async ({ page }, testInfo) => {
  const response = await page.goto("/pagina-inesistente");
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Pagina non trovata");
  await expectResponsiveControls(page);
  const back = page.getByRole("link", { name: "Torna alla pagina iniziale" });
  await back.focus();
  expect(await back.evaluate((element) => getComputedStyle(element).outlineStyle)).toBe("solid");
  const screenshotPath = testInfo.outputPath("not-found.png");
  await page.screenshot({ path: screenshotPath, fullPage: true });
  await testInfo.attach("not-found", { path: screenshotPath, contentType: "image/png" });
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Scegli una categoria");
});

test("shell: brand returns from a category to the catalog with the keyboard", async ({ page }) => {
  await page.goto("/catalogo/categorie/conjugation");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  const brand = page.getByRole("banner").getByRole("link", { name: "Italiano in Pratica" });
  await expect(brand).toBeFocused();
  expect(await brand.evaluate((element) => getComputedStyle(element).outlineStyle)).toBe("solid");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Scegli una categoria");
});
