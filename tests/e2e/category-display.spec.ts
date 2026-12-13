import { expect, test } from "@playwright/test";
import { openAdminAuthFixture } from "../fixtures/admin-auth";
let fixture: Awaited<ReturnType<typeof openAdminAuthFixture>>;
let admin: Awaited<ReturnType<typeof fixture.identity>>;
test.beforeAll(async () => { fixture = await openAdminAuthFixture(); admin = await fixture.identity(); });
test.afterAll(async () => { await fixture?.close(); });
test("category-display: secure editing, live public copy, stable routing and compact responsive rows", async ({ page, context }, info) => {
  const original = (await fixture.db.query("select * from public.category_display_settings where category_id='conjugation'")).rows[0];
  try {
    expect((await page.request.post("/api/admin/categories", { data: { id: "conjugation", title: "Forged", description: "", version: null } })).status()).toBe(401);
    await page.goto("/admin/categorie"); await expect(page).toHaveURL("/accedi");
    await page.getByLabel("Indirizzo email").fill(admin.email); await page.getByLabel("Password", { exact: true }).fill(admin.password);
    await page.getByRole("button", { name: "Accedi", exact: true }).click(); await expect(page).toHaveURL("/admin");
    await page.getByRole("link", { name: "Gestione categorie" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Gestione categorie");
    const form = page.getByRole("form", { name: "conjugation", exact: true });
    await expect(form.getByText("conjugation", { exact: true })).toBeVisible();
    await expect(form.getByRole("textbox")).toHaveCount(2);
    await expect(form.getByLabel("Titolo pubblico")).toHaveValue("Coniugazioni verbali");
    await form.getByLabel("Titolo pubblico").fill("Coniugazioni da praticare");
    await form.getByLabel("Descrizione pubblica").fill("Una descrizione italiana più lunga per verificare il testo su telefoni stretti e schermi grandi senza spazi verticali eccessivi.");
    await form.getByLabel("Descrizione pubblica").press("Tab");
    await expect(form.getByRole("button", { name: "Salva categoria" })).toBeFocused();
    expect(await form.getByRole("button").evaluate(e => getComputedStyle(e).outlineStyle)).toBe("solid");
    await form.getByRole("button").click();
    await expect(form.getByRole("status")).toHaveText("Categoria salvata.");
    await page.reload(); await expect(form.getByLabel("Titolo pubblico")).toHaveValue("Coniugazioni da praticare");
    for (const control of await page.locator("main input, main textarea, main button").all()) {
      const box = (await control.boundingBox())!;
      expect(box.width).toBeGreaterThanOrEqual(44); expect(box.height).toBeGreaterThanOrEqual(44);
      expect(await control.evaluate(e => getComputedStyle(e).fontSize)).toBe("16px");
      expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x+box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath("category-admin.png"), fullPage: true });
    await context.clearCookies();
    await page.goto("/");
    const link = page.getByRole("button", { name: /^Coniugazioni da praticare / });
    await expect(link).toHaveAttribute("aria-expanded", "false");
    await expect(link).not.toHaveAttribute("aria-describedby");
    await expect(page.getByText(/Una descrizione italiana/)).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Articoli Prepara il test", exact: true })).toHaveAttribute("href", "/catalogo/articoli/1");
    for (const card of await page.locator(".category-list .category-row").all()) {
      const sizes = await card.evaluate(element => {
        const style = getComputedStyle(element); const box = element.getBoundingClientRect();
        const parentWidth = element.parentElement!.getBoundingClientRect().width;
        return { height: box.height, min: style.minHeight, width: box.width, parentWidth };
      });
      expect(parseFloat(sizes.min)).toBeGreaterThanOrEqual(44);
      expect(sizes.width).toBeCloseTo(sizes.parentWidth, 0);
      expect(sizes.height).toBeGreaterThanOrEqual(44); expect(sizes.width).toBeGreaterThanOrEqual(44);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath("category-catalog.png"), fullPage: true });
    await link.click();
    await expect(link).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByRole("link", { name: /Gruppo 1/ }).first()).toHaveAttribute("href", "/catalogo/ripasso-sintetico/1");
    await page.goto("/catalogo/categorie/conjugation");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Coniugazioni da praticare");
    await expect(page.getByRole("link", { name: /Gruppo 1/ }).first()).toHaveAttribute("href", "/catalogo/ripasso-sintetico/1");
    await page.goto("/catalogo/ripasso-sintetico/1"); await expect(page.getByRole("button", { name: "Inizia il test", exact: true })).toBeVisible();
    const html = await (await page.request.get("/")).text();
    for (const key of ["accepted_answers", "correct_option_id", "import_fingerprint"]) expect(html).not.toContain(key);
  } finally {
    await fixture.db.query("update public.category_display_settings set title=$1,description=$2,updated_at=$3 where category_id='conjugation'", [original.title, original.description, original.updated_at]);
  }
});
