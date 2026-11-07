import { expect, test } from "@playwright/test";

test("theme: responsive catalog, blue hover/focus, reduced motion and compact spacing", async ({ page }, info) => {
  await page.goto("/");
  const grid = page.locator(".catalog-grid");
  const card = grid.getByRole("link").first();
  await expect(card).toBeVisible();
  const reduced = info.project.use.reducedMotion === "reduce";
  const width = page.viewportSize()!.width;
  const columns = width >= 1024 ? 3 : width >= 768 ? 2 : 1;
  expect(await grid.evaluate(el => getComputedStyle(el).gridTemplateColumns.split(" ").length)).toBe(columns);
  const boxes = await grid.getByRole("link").evaluateAll(els => els.map(el => ({ height: el.getBoundingClientRect().height, width: el.getBoundingClientRect().width })));
  expect(boxes.length).toBeGreaterThanOrEqual(3);
  expect(new Set(boxes.map(box => box.height)).size).toBe(1);
  expect(new Set(boxes.map(box => Math.round(box.width))).size).toBe(1);
  expect(await page.locator("main").evaluate(el => parseFloat(getComputedStyle(el).paddingTop))).toBe(width >= 768 ? 40 : 24);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(page.getByText("Esercizi sull’uso dei pronomi italiani.")).toBeVisible();
  await expect(page.getByText("Esercizi sugli articoli italiani.")).toBeVisible();
  await expect(page.getByText("Allenati con i tempi e le forme verbali.")).toBeVisible();
  const brand = page.getByRole("banner").getByRole("link", { name: "Italiano in Pratica" });
  await expect(brand).toHaveCSS("border-top-width", "0px");
  await expect(brand).toHaveCSS("outline-style", "none");
  await page.keyboard.press("Tab"); // skip, brand, theory, admin, learner login, registration, first category
  await page.keyboard.press("Tab");
  await expect(brand).toBeFocused();
  await expect(brand).toHaveCSS("outline-color", "rgb(37, 99, 235)");
  await expect(brand).toHaveCSS("outline-width", "3px");
  await page.screenshot({ path: info.outputPath("brand-keyboard-focus.png"), fullPage: true });
  await page.keyboard.press("Tab");
  await expect(brand).toHaveCSS("outline-style", "none");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("navigation").getByRole("link", { name: "Amministrazione" })).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab"); // learner login → registration
  await page.keyboard.press("Tab"); // registration → first category
  await expect(card).toBeFocused();
  await expect(card).toHaveCSS("outline-color", "rgb(37, 99, 235)");
  await expect(card).toHaveCSS("outline-width", "3px");
  await expect(card).toHaveCSS("border-top-color", "rgb(37, 99, 235)");
  await expect(card).toHaveCSS("color", "rgb(30, 64, 175)");
  await expect(card).not.toHaveCSS("box-shadow", "none");
  await expect(card).toHaveCSS("transform", reduced ? "none" : "matrix(1, 0, 0, 1, 0, -2)");
  await expect(card).toHaveCSS("transition-duration", reduced ? "0s" : "0.18s, 0.18s, 0.18s, 0.18s");
  await page.screenshot({ path: info.outputPath("catalog-focus.png"), fullPage: true });
  await page.keyboard.press("Shift+Tab");
  // Desktop hover also works independently of keyboard focus.
  if (!info.project.use.isMobile) {
    await card.hover();
    await expect(card).toHaveCSS("border-top-color", "rgb(37, 99, 235)");
    await expect(card).toHaveCSS("transform", reduced ? "none" : "matrix(1, 0, 0, 1, 0, -2)");
  }
  await card.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/catalogo\/categorie\//);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Articoli");
  const redirect = await page.request.get("/catalogo", { maxRedirects: 0 });
  expect(redirect.status()).toBe(308);
  expect(redirect.headers().location).toBe("/");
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
