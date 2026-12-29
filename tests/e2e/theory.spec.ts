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

test("theory: individual guest progress survives reload and is available from home", async ({ page }) => {
  await page.goto("/teoria/teoria-fixture-start");
  const check = page.getByRole("checkbox", { name: "Lezione studiata" });
  await expect(check).toBeEnabled();
  await expect(check).not.toBeChecked();
  const review = page.getByRole("button", { name: /Da ripassare/ });
  await review.press("Enter");
  await expect(check).toBeChecked();
  await page.reload();
  await expect(review).toHaveAttribute("aria-pressed", "true");
  await page.goto("/");
  await page.getByRole("button", { name: "Ripasso (1)" }).click();
  const matches = page.getByRole("navigation", { name: "Lezioni di teoria" }).getByRole("link");
  await expect(matches).toHaveCount(1);
  await expect(matches).toHaveAccessibleDescription("Da ripassare");
  await matches.click();
  await page.getByRole("button", { name: "Rimuovi valutazione" }).click();
  await expect(check).toBeChecked();
  await check.uncheck();
  await page.goto("/teoria");
  await expect(page.getByRole("button", { name: "Ripasso (0)" })).toBeVisible();
});

test("theory: approved learners sync their own marks across sessions and isolate guest data", async ({ page, browser }, info) => {
  test.skip(info.project.name !== "desktop-1280", "Account persistence is independent of viewport size.");
  const { openAdminAuthFixture } = await import("../fixtures/admin-auth");
  const fixture = await openAdminAuthFixture();
  const origin = "http://127.0.0.1:3100";
  const path = "/teoria/teoria-fixture-start";
  const second = await browser.newContext({ baseURL: origin });
  const login = async (client: typeof page.request, { email, password }: { email: string; password: string }) => {
    const response = await client.post("/api/auth/learner-login", { headers: { origin }, data: { email, password } });
    expect(response.status()).toBe(200);
  };
  try {
    const a = await fixture.identity("student"), b = await fixture.identity("student");
    const check = page.getByRole("checkbox", { name: "Lezione studiata" });
    await page.goto(path);
    await page.getByRole("button", { name: /^Acquisita/ }).click();
    await expect(check).toBeChecked();
    await login(page.request, a);
    await page.reload();
    await expect(check).toBeEnabled();
    await expect(check).not.toBeChecked();
    await page.getByRole("button", { name: /^Da consolidare/ }).click();
    await expect(check).toBeChecked();
    await login(second.request, b);
    const other = await second.newPage();
    await other.goto("/");
    await expect(other.getByRole("button", { name: "Ripasso (0)" })).toBeVisible();
    await second.clearCookies();
    await login(second.request, a);
    await other.reload();
    await other.getByRole("button", { name: "Ripasso (1)" }).click();
    const lesson = other.getByRole("link", { name: "Introduzione sintetica", exact: true });
    await expect(lesson).toHaveAccessibleDescription("Da consolidare");
    await lesson.click();
    const remote = other.getByRole("checkbox", { name: "Lezione studiata" });
    await expect(remote).toBeChecked();
    await remote.click();
    await expect(remote).not.toBeChecked();
    await page.reload();
    await expect(check).toBeEnabled();
    await expect(check).not.toBeChecked();
    await page.context().clearCookies();
    await page.reload();
    await expect(page.getByRole("button", { name: /^Acquisita/ })).toHaveAttribute("aria-pressed", "true");
  } finally {
    await second.close();
    await fixture.close();
  }
});
