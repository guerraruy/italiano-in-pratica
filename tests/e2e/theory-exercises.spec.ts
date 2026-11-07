import { expect, test } from "@playwright/test";
import { openTheoryExercise } from "../fixtures/theory-exercise";

// A fixed association needs one owner; cover all requested viewports sequentially
// inside one test instead of competing for the same slug across project workers.
test("theory: published practice and backlinks, missing destinations and no answer leakage", async ({ page }) => {
  const fixture = await openTheoryExercise();
  try {
    for (const width of [360, 390, 768, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      const html = await (await page.request.get("/teoria/congiuntivo-che-di-infinito")).text();
      expect(html).not.toMatch(/THEORY_PRIVATE|accepted_answers|correct_option_id/);
      const flight = await (await page.request.get("/teoria/congiuntivo-che-di-infinito", { headers: { RSC: "1" } })).text();
      expect(flight).not.toMatch(/THEORY_PRIVATE|accepted_answers|correct_option_id/);
      await page.goto("/teoria/congiuntivo-che-di-infinito");
      await page.getByRole("link", { name: "Vai agli esercizi", exact: true }).click();
      await expect(page).toHaveURL("/catalogo/congiuntivo-che-o-di-infinito/1");
      await expect(page.getByRole("button", { name: "Inizia il test" })).toBeVisible();
      expect(await page.content()).not.toMatch(/THEORY_PRIVATE|accepted_answers|correct_option_id/);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.getByRole("link", { name: "Studia la teoria", exact: true }).click();
      await expect(page).toHaveURL("/teoria/congiuntivo-che-di-infinito");
    }
    for (const visibility of ["unpublished", "archived"]) {
      await fixture.db.query("update quiz_editions set visibility=$1 where id=$2", [visibility, fixture.edition]);
      await page.reload(); await expect(page.getByRole("heading", { level: 1 })).toHaveText("Lezione sintetica per i test");
      await expect(page.getByRole("link", { name: "Vai agli esercizi" })).toHaveCount(0);
    }
  } finally { await fixture.close(); }
  await page.reload(); await expect(page.getByRole("link", { name: "Vai agli esercizi" })).toHaveCount(0);
});
