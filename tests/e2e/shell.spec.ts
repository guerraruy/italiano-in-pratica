import { expect, test, type Page } from "@playwright/test";

async function expectResponsiveControls(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  for (const control of await page.locator("a:visible, button:visible").all()) {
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

test("shell: Italian branding, semantics and responsive theory entry", async ({ page }, testInfo) => {
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("lang", "it");
  await expect(page).toHaveTitle("Italiano in Pratica");
  await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", "Esercitati, impara, migliora. Pratica la grammatica italiana.");
  await expect(page.getByRole("banner").getByRole("link", { name: "Italiano in Pratica" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Navigazione principale" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Teoria");
  const header = page.getByRole("banner");
  const menu = header.getByRole("button", { name: "Menu", exact: true });
  const mobile = page.viewportSize()!.width < 704;
  if (mobile) {
    await expect(menu).toHaveAttribute("aria-expanded", "false");
    await expect(header.getByRole("link")).toHaveCount(4);
    await expectResponsiveControls(page);
    await menu.click();
    await expect(menu).toHaveAttribute("aria-expanded", "true");
  } else {
    await expect(menu).toBeHidden();
  }
  await expect(header.getByRole("link")).toHaveCount(7);
  await expect(header.getByRole("link", { name: "Italiano in Pratica" })).toHaveAttribute("href", "/");
  await expect(page.getByRole("navigation", { name: "Navigazione principale" }).getByRole("link")).toHaveCount(6);
  await expect(header.getByRole("link", { name: "Pagina iniziale" })).toHaveCount(0);
  await expect(header.getByRole("link", { name: "Catalogo", exact: true })).toHaveCount(0);
  await expect(page.getByRole("searchbox", { name: "Cerca una lezione o un argomento" })).toBeInViewport();
  await expect(header.getByRole("link", { name: "Teoria" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  await expect(page.getByRole("main")).toHaveCount(1);
  await expectResponsiveControls(page);
  if (mobile) {
    const theory = await header.getByRole("link", { name: "Teoria", exact: true }).boundingBox();
    const utilities = await header.getByRole("link", { name: "Amministrazione", exact: true }).boundingBox();
    expect(utilities!.y).toBeGreaterThanOrEqual(theory!.y + theory!.height);
    await page.keyboard.press("Escape");
    await expect(menu).toBeFocused();
    await expect(menu).toHaveAttribute("aria-expanded", "false");
    await menu.click();
    await page.getByRole("heading", { level: 1 }).click({ position: { x: 2, y: 8 } });
    await expect(menu).toHaveAttribute("aria-expanded", "false");
  }
  if (testInfo.project.name === "reduced-motion-390") {
    await expect(header.getByRole("link", { name: "Esercizi" })).toHaveCSS("transition-duration", "0s");
    expect(await page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches)).toBe(true);
    expect(await page.locator("main").evaluate((element) => getComputedStyle(element).animationName)).toBe("none");
  }
  const screenshotPath = testInfo.outputPath("home.png");
  await page.screenshot({ path: screenshotPath, fullPage: true });
  await testInfo.attach("home", { path: screenshotPath, contentType: "image/png" });
});

test("shell: keyboard skip link and mobile menu retain visible focus", async ({ page }) => {
  await page.goto("/");
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Vai al contenuto" });
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  expect(await skip.evaluate((element) => getComputedStyle(element).outlineStyle)).toBe("solid");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("banner").getByRole("link", { name: "Italiano in Pratica" })).toBeFocused();
  const menu = page.getByRole("navigation", { name: "Navigazione principale" }).getByRole("button", { name: "Menu", exact: true });
  const mobile = await menu.isVisible();
  for (const label of ["Teoria", "Studia le coniugazioni", "Esercizi", "Amministrazione"]) {
    if (label === "Amministrazione" && mobile) {
      await page.keyboard.press("Tab");
      await expect(menu).toBeFocused();
      await page.keyboard.press("Enter");
    }
    await page.keyboard.press("Tab");
    const link = page.getByRole("navigation", { name: "Navigazione principale" }).getByRole("link", { name: label, exact: true });
    await expect(link).toBeFocused();
    expect(await link.evaluate(element => getComputedStyle(element).outlineStyle)).toBe("solid");
  }
  if (mobile) {
    await page.keyboard.press("Escape");
    await expect(menu).toBeFocused();
  }
  for (let index = 0; index < 5; index++) await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("main")).toBeFocused();
  if (mobile) {
    await page.goto("/account/accedi");
    await menu.press("Enter");
    const signIn = page.getByRole("navigation", { name: "Navigazione principale" }).getByRole("link", { name: "Accedi", exact: true });
    await expect(signIn).toHaveAttribute("aria-current", "page");
    await signIn.press("Enter");
    await expect(menu).toHaveAttribute("aria-expanded", "false");
    await expect(menu).toBeFocused();
    await expect(menu).toHaveCSS("outline-width", "3px");
  }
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
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Teoria");
});

test("shell: brand returns from a category to theory with the keyboard", async ({ page }) => {
  await page.goto("/catalogo/categorie/conjugation");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  const brand = page.getByRole("banner").getByRole("link", { name: "Italiano in Pratica" });
  await expect(brand).toBeFocused();
  expect(await brand.evaluate((element) => getComputedStyle(element).outlineStyle)).toBe("solid");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Teoria");
});

test("shell: exercises opens the catalog by keyboard and active navigation follows routes", async ({ page }) => {
  await page.goto("/teoria");
  const nav = page.getByRole("navigation", { name: "Navigazione principale" });
  await expect(nav.getByRole("link", { name: "Teoria", exact: true })).toHaveAttribute("aria-current", "page");
  const exercises = nav.getByRole("link", { name: "Esercizi", exact: true });
  await expect(exercises).toHaveAttribute("href", "/esercizi");
  await expect(exercises).not.toHaveAttribute("aria-current");
  await exercises.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL("/esercizi");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Scegli un esercizio");
  await expect(page.getByRole("link", { name: "Articoli Prepara il test", exact: true })).toBeInViewport();
  await expect(exercises).toHaveAttribute("aria-current", "page");
  await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);
  const rows = page.locator(".category-list .category-row");
  await expect(rows.first()).toBeVisible();
  const names = await rows.locator("span:nth-of-type(2)").allTextContents();
  expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, "it-IT")));
  await expect(page.locator(".category-list p")).toHaveCount(0);
  await expect(page.getByText(`${names.length} argomenti`, { exact: true })).toHaveCount(1);
  await expect(page.getByText("Non serve un account.", { exact: true })).toHaveCount(0);
  const articles = page.getByRole("link", { name: "Articoli Prepara il test", exact: true });
  await articles.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL("/catalogo/articoli/1");
  await expect(exercises).toHaveAttribute("aria-current", "page");
});
