import { expect, test } from "@playwright/test";

test("theme: responsive catalog, blue hover/focus, reduced motion and compact spacing", async ({ page }, info) => {
  await page.goto("/esercizi");
  const grid = page.locator(".category-list");
  const card = grid.locator(".category-row").first();
  await expect(card).toBeVisible();
  const width = page.viewportSize()!.width;
  const listWidth = await grid.evaluate(el => el.clientWidth);
  const boxes = await grid.locator(".category-row").evaluateAll(els => els.map(el => ({ height: el.getBoundingClientRect().height, width: el.getBoundingClientRect().width })));
  expect(boxes.length).toBeGreaterThanOrEqual(3);
  for (const box of boxes) {
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.width).toBeCloseTo(listWidth, 0);
  }
  expect(new Set(boxes.map(box => Math.round(box.width))).size).toBe(1);
  expect(await page.locator("main").evaluate(el => parseFloat(getComputedStyle(el).paddingTop))).toBe(width >= 768 ? 40 : 24);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(page.getByText("Esercizi sull’uso dei pronomi italiani.")).toHaveCount(0);
  await expect(page.getByText("Esercizi sugli articoli italiani.")).toHaveCount(0);
  await expect(page.getByText("Allenati con i tempi e le forme verbali.")).toHaveCount(0);
  const brand = page.getByRole("banner").getByRole("link", { name: "Italiano in Pratica" });
  await expect(brand).toHaveCSS("border-top-width", "0px");
  await expect(brand).toHaveCSS("outline-style", "none");
  await page.keyboard.press("Tab"); // skip, brand, theory, admin, learner login, registration, first category
  await page.keyboard.press("Tab");
  await expect(brand).toBeFocused();
  await expect(brand).toHaveCSS("outline-color", "rgb(37, 99, 235)");
  await expect(brand).toHaveCSS("outline-width", "3px");
  await page.screenshot({ path: info.outputPath("brand-keyboard-focus.png"), fullPage: true });
  const header = page.getByRole("banner");
  const stops = await header.locator("nav a:visible, nav button:visible").count();
  expect(stops).toBe(width < 704 ? 4 : 6);
  for (let index = 0; index <= stops; index++) await page.keyboard.press("Tab");
  await expect(brand).toHaveCSS("outline-style", "none");
  await expect(card).toBeFocused();
  await expect(card).toHaveCSS("outline-color", "rgb(37, 99, 235)");
  await expect(card).toHaveCSS("outline-width", "3px");
  await expect(card).toHaveCSS("color", "rgb(30, 64, 175)");
  await expect(card).toHaveCSS("background-color", "rgb(239, 246, 255)");
  await expect(card).toHaveCSS("box-shadow", "none");
  await expect(card).toHaveCSS("transform", "none");
  await page.screenshot({ path: info.outputPath("catalog-focus.png"), fullPage: true });
  await page.keyboard.press("Shift+Tab");
  // Desktop hover also works independently of keyboard focus.
  if (!info.project.use.isMobile) {
    await card.hover();
    await expect(card).toHaveCSS("background-color", "rgb(239, 246, 255)");
    await expect(card).toHaveCSS("transform", "none");
  }
  await card.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL("/catalogo/articoli/1");
  await expect(page.getByRole("button", { name: "Inizia il test" })).toBeEnabled();
  await page.goto("/catalogo/categorie/grammar%3Aarticoli");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Articoli");
  const redirect = await page.request.get("/catalogo", { maxRedirects: 0 });
  expect(redirect.status()).toBe(308);
  expect(redirect.headers().location).toBe("/esercizi");
});

test("theme: shared primary buttons, neutral secondary controls and blue form focus", async ({ page }, info) => {
  await page.goto("/accedi");
  const button = page.getByRole("button", { name: "Accedi", exact: true });
  await expect(button).toHaveCSS("background-color", "rgb(37, 99, 235)");
  await expect(button).toHaveCSS("color", "rgb(255, 255, 255)");
  if (!info.project.use.isMobile) {
    await button.hover();
    await expect(button).toHaveCSS("background-color", "rgb(29, 78, 216)");
  }
  await page.keyboard.press("Tab");
  const email = page.getByLabel("Indirizzo email");
  await email.focus();
  await expect(email).toHaveCSS("outline-color", "rgb(37, 99, 235)");
  await expect(email).toHaveCSS("border-top-color", "rgb(37, 99, 235)");
  await expect(email).toHaveCSS("font-size", "16px");
  await page.goto("/catalogo/pronomi/1");
  const secondary = page.getByRole("link", { name: "Torna ai gruppi della categoria" });
  await expect(secondary).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await page.keyboard.press("Tab");
  await secondary.focus();
  await expect(secondary).toHaveCSS("background-color", "rgb(239, 246, 255)");
  await expect(secondary).toHaveCSS("border-top-color", "rgb(37, 99, 235)");
  const start = page.getByRole("button", { name: "Inizia il test" });
  await expect(start).toHaveCSS("background-color", "rgb(37, 99, 235)");
  await start.click();
  const progress = page.getByRole("progressbar");
  await expect(progress).toHaveCSS("accent-color", "rgb(37, 99, 235)");
  await expect(progress).toHaveCSS("appearance", "none");
  const option = page.getByRole("radio").first();
  await option.check();
  await expect(option).toHaveCSS("accent-color", "rgb(37, 99, 235)");
  await expect(page.locator("label:has(input:checked)")).toHaveCSS("border-top-color", "rgb(37, 99, 235)");
  await expect(page.locator("label:has(input:checked)")).toHaveCSS("background-color", "rgb(239, 246, 255)");
  await page.screenshot({ path: info.outputPath("quiz-blue-selection.png"), fullPage: true });
});
