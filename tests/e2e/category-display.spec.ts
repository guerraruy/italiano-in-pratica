import { expect, test } from "@playwright/test";
import { openAdminAuthFixture } from "../fixtures/admin-auth";
let fixture: Awaited<ReturnType<typeof openAdminAuthFixture>>;
let admin: Awaited<ReturnType<typeof fixture.identity>>;
test.beforeAll(async () => { fixture = await openAdminAuthFixture(); admin = await fixture.identity(); });
test.afterAll(async () => { await fixture?.close(); });
test("category-display: continuous administration, secure editing and stable public routing", async ({ page, context }, info) => {
  const original = (await fixture.db.query("select * from public.category_display_settings where category_id='conjugation'")).rows[0];
  try {
    expect((await page.request.post("/api/admin/categories", { data: { id: "conjugation", title: "Forged", description: "", version: null } })).status()).toBe(401);
    for (const path of ["/admin", "/admin/studenti", "/admin/categorie"]) {
      await page.goto(path);
      await expect(page).toHaveURL("/accedi");
    }
    await page.getByLabel("Indirizzo email").fill(admin.email); await page.getByLabel("Password", { exact: true }).fill(admin.password);
    await page.getByRole("button", { name: "Accedi", exact: true }).click(); await expect(page).toHaveURL("/admin");
    const nav = page.getByRole("navigation", { name: "Amministrazione", exact: true });
    const heading = page.getByRole("heading", { level: 1 });
    const search = page.getByRole("searchbox", { name: "Cerca una categoria" });
    await expect(heading).toHaveText("Amministrazione");
    const top = (await nav.boundingBox())!.y;
    await nav.evaluate(element => { element.dataset.navigationProbe = "mounted"; });
    await expect(nav.locator('a[aria-current="page"]')).toHaveText("Test e gruppi");
    if (info.project.name === "desktop-1280") {
      const release = Promise.withResolvers<void>();
      await page.route("**/admin/categorie?_rsc=*", async route => {
        await release.promise;
        await route.continue();
      }, { times: 1 });
      try {
        await nav.getByRole("link", { name: "Categorie" }).click();
        await expect(nav.locator(".loading-ring")).toBeVisible();
        await expect(page.locator(".loading-ring")).toHaveCount(1);
        await expect(page.locator(".page-loading")).toHaveCount(0);
        await expect(page.getByRole("region", { name: "Test e gruppi" })).toBeVisible();
        await expect(nav).toHaveAttribute("data-navigation-probe", "mounted");
      } finally { release.resolve(); }
    } else {
      await nav.getByRole("link", { name: "Categorie" }).click();
    }
    await expect(nav.locator('a[aria-current="page"]')).toHaveText("Categorie");
    await expect(search).toBeVisible();
    await expect(page.locator(".page-loading")).toHaveCount(0);
    await expect(nav).toHaveAttribute("data-navigation-probe", "mounted");
    expect((await nav.boundingBox())!.y).toBe(top);
    await nav.getByRole("link", { name: "Studenti" }).click();
    await expect(nav.locator('a[aria-current="page"]')).toHaveText("Studenti");
    await expect(page.getByLabel("Stato degli studenti")).toHaveValue("pending");
    await expect(page.getByRole("button", { name: "Aggiorna la lista" })).toBeEnabled();
    const activity = page.getByText("Attività amministrativa recente", { exact: true });
    await expect(activity.locator("..")).not.toHaveAttribute("open");
    await activity.press("Enter");
    await expect(page.getByText(/Ultime 30 modifiche/)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.goBack();
    await expect(nav.locator('a[aria-current="page"]')).toHaveText("Categorie");
    await expect(nav).toHaveAttribute("data-navigation-probe", "mounted");
    expect((await nav.boundingBox())!.y).toBe(top);
    await search.fill("conjugation");
    await expect(page.getByRole("button", { name: "Tutte 1" })).toBeVisible();
    const edit = page.getByRole("button", { name: "Modifica · Coniugazioni verbali" });
    await expect(edit).toBeVisible();
    await edit.press("Enter");
    const form = page.getByRole("dialog", { name: "Modifica categoria" });
    await expect(form.getByLabel("Titolo pubblico")).toBeFocused();
    await expect(form.getByText("conjugation", { exact: true })).toBeHidden();
    await form.getByText("Dettagli tecnici", { exact: true }).press("Enter");
    await expect(form.getByText("conjugation", { exact: true })).toBeVisible();
    await expect(form.getByRole("textbox")).toHaveCount(2);
    await expect(form.getByLabel("Titolo pubblico")).toHaveValue("Coniugazioni verbali");
    await page.keyboard.press("Escape");
    await expect(form).toBeHidden();
    await expect(edit).toBeFocused();
    await edit.click();
    await form.getByLabel("Titolo pubblico").fill("Coniugazioni da praticare");
    const description = "Una descrizione italiana più lunga per verificare il testo su telefoni stretti e schermi grandi senza spazi verticali eccessivi.";
    await form.getByLabel("Descrizione pubblica").fill(description);
    const confirmation = page.getByRole("dialog", { name: "Modifiche non salvate" });
    const resume = confirmation.getByRole("button", { name: "Continua a modificare" });
    await page.keyboard.press("Escape");
    await expect(resume).toBeFocused();
    await expect(page.getByRole("dialog")).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(form.getByLabel("Descrizione pubblica")).toHaveValue(description);
    await page.evaluate(() => history.back());
    await expect(resume).toBeFocused();
    await resume.click();
    await expect(page).toHaveURL("/admin/categorie");
    await expect(form.getByLabel("Titolo pubblico")).toHaveValue("Coniugazioni da praticare");
    await form.getByLabel("Descrizione pubblica").press("Tab");
    await expect(form.getByText("Dettagli tecnici", { exact: true })).toBeFocused();
    const save = form.getByRole("button", { name: "Salva modifiche" });
    await form.getByRole("button", { name: "Annulla" }).press("Tab");
    await expect(save).toBeFocused();
    expect(await save.evaluate(e => getComputedStyle(e).outlineStyle)).toBe("solid");
    for (const control of await form.locator("input, textarea, button").all()) {
      const box = (await control.boundingBox())!;
      expect(box.width).toBeGreaterThanOrEqual(44); expect(box.height).toBeGreaterThanOrEqual(44);
      expect(await control.evaluate(e => getComputedStyle(e).fontSize)).toBe("16px");
      expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x+box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    }
    await form.getByLabel("Descrizione pubblica").fill("");
    await save.click();
    await expect(form).toBeHidden();
    await expect(page.getByRole("region", { name: "Gestione categorie" }).getByRole("status")).toHaveText("Categoria salvata.");
    const updated = page.getByRole("button", { name: "Modifica · Coniugazioni da praticare" });
    await expect(updated).toBeFocused();
    await expect(search).toHaveValue("conjugation");
    await page.getByRole("button", { name: "Senza descrizione 1" }).click();
    await updated.click();
    await form.getByLabel("Titolo pubblico").fill("Coniugazioni: secondo salvataggio");
    await form.getByLabel("Descrizione pubblica").fill(description);
    await save.click();
    await expect(form).toBeHidden();
    await expect(search).toBeFocused();
    await expect(page.getByRole("button", { name: "Senza descrizione 0" })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("region", { name: "Gestione categorie" }).getByRole("status")).toContainText("non rientra più nei filtri attivi");
    await page.getByRole("button", { name: "Tutte 1" }).click();
    await page.getByRole("button", { name: "Modifica · Coniugazioni: secondo salvataggio" }).click();
    await form.getByLabel("Titolo pubblico").fill("Titolo locale da conservare");
    await fixture.db.query("update public.category_display_settings set title=$1, updated_at=clock_timestamp() where category_id='conjugation'", ["Coniugazioni da praticare"]);
    await save.click();
    await expect(form.getByRole("alert")).toContainText("La categoria è cambiata");
    await expect(form.getByLabel("Titolo pubblico")).toHaveValue("Titolo locale da conservare");
    await form.getByRole("button", { name: "Annulla" }).click();
    await confirmation.getByRole("button", { name: "Scarta modifiche" }).click();
    await expect(form).toBeHidden();
    await page.reload();
    await expect(updated).toBeVisible();
    await search.fill("conjugation");
    await page.getByRole("button", { name: "Senza descrizione 0" }).click();
    await expect(page.getByText(/Nessuna categoria corrisponde/)).toBeVisible();
    await page.getByRole("button", { name: "Azzera filtri" }).click();
    await expect(search).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath("category-admin.png"), fullPage: true });
    await context.clearCookies();
    await page.goto("/esercizi");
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
    const firstGroup = page.getByRole("link").and(page.locator('a[href="/catalogo/ripasso-sintetico/1"]'));
    await expect(firstGroup).toBeVisible();
    await page.goto("/catalogo/categorie/conjugation");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Coniugazioni da praticare");
    await expect(firstGroup).toBeVisible();
    await page.goto("/catalogo/ripasso-sintetico/1"); await expect(page.getByRole("button", { name: "Inizia il test", exact: true })).toBeVisible();
    const html = await (await page.request.get("/esercizi")).text();
    for (const key of ["accepted_answers", "correct_option_id", "import_fingerprint"]) expect(html).not.toContain(key);
  } finally {
    await fixture.db.query("update public.category_display_settings set title=$1,description=$2,updated_at=$3 where category_id='conjugation'", [original.title, original.description, original.updated_at]);
  }
});
