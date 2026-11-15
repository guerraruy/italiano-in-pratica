import { expect, test, type Locator, type Page } from "@playwright/test";
import { openHistoryFixture } from "../fixtures/history";
import { resultsAttempt, resultsResponse } from "../fixtures/results";

let fixture: Awaited<ReturnType<typeof openHistoryFixture>>;
test.beforeAll(async () => { fixture = await openHistoryFixture(); });
test.afterAll(async () => { await fixture?.close(); });

/** Only tooltip input modality/disclosure; grading and unrelated quiz flows are out of scope. */
async function checkTooltip(page: Page, button: Locator) {
  const tooltip = page.getByRole("tooltip");
  let open = false;
  await button.hover(); await expect(tooltip).toHaveText("Mostra spiegazione");
  await page.mouse.move(0, 0); await expect(tooltip).toHaveCount(0);
  for (let index = 0; index < 3; index++) {
    await button.hover(); await expect(tooltip).toHaveText(open ? "Nascondi spiegazione" : "Mostra spiegazione");
    await button.click(); open = !open;
    await expect(button).toHaveAttribute("aria-expanded", String(open)); await expect(button).toBeFocused();
    await expect(tooltip).toHaveText(open ? "Nascondi spiegazione" : "Mostra spiegazione");
    await page.mouse.move(0, 0); await expect(tooltip).toHaveCount(0); await expect(button).toBeFocused();
  }
  // Real Tab navigation restores a legitimate keyboard tooltip after mouse focus.
  await page.keyboard.press("Shift+Tab"); await page.keyboard.press("Tab");
  await expect(button).toBeFocused(); await expect(button).toHaveCSS("outline-style", "solid");
  await expect(tooltip).toHaveText("Nascondi spiegazione");
  await page.mouse.move(0, 0); await expect(tooltip).toHaveText("Nascondi spiegazione");
  await page.keyboard.press("Enter"); await expect(button).toHaveAttribute("aria-expanded", "false"); await expect(tooltip).toHaveText("Mostra spiegazione");
  await page.keyboard.press("Space"); await expect(button).toHaveAttribute("aria-expanded", "true"); await expect(tooltip).toHaveText("Nascondi spiegazione");
  await page.keyboard.press("Escape"); await expect(tooltip).toHaveCount(0);
  await page.keyboard.press("Space"); await expect(button).toHaveAttribute("aria-expanded", "false"); await expect(tooltip).toHaveCount(0);
  await page.keyboard.press("Shift+Tab"); await page.keyboard.press("Tab");
  await expect(tooltip).toHaveText("Mostra spiegazione");
  await button.click(); await page.mouse.move(0, 0);
  await expect(button).toHaveAttribute("aria-expanded", "true"); await expect(tooltip).toHaveCount(0);
  await expect(button).toHaveClass(/bg-primary-soft/);
  if (page.viewportSize()!.width <= 390) {
    await page.keyboard.press("Shift+Tab"); await page.keyboard.press("Tab");
    await expect(tooltip).toHaveText("Nascondi spiegazione");
    await button.scrollIntoViewIfNeeded();
    const box = (await button.boundingBox())!, touch = await page.context().newCDPSession(page);
    for (const expected of ["false", "true"]) {
      await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }] });
      await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await expect(button).toHaveAttribute("aria-expanded", expected); await expect(tooltip).toHaveCount(0);
    }
    await touch.detach();
  }
  const region = await button.getAttribute("aria-controls");
  expect(region).toBeTruthy();
  await expect(page.locator(`[id="${region}"]`)).toBeVisible();
  await expect(button).toHaveAccessibleName("Nascondi spiegazione");
}

test("explanation tooltip: live results keep pointer, keyboard and touch distinct", async ({ page }) => {
  // Existing synthetic result contract exercises the actual shared live renderer.
  await page.route("**/api/attempts/start", route => route.fulfill({ status: 201, json: resultsAttempt }));
  await page.route("**/api/attempts/submit", route => route.fulfill({ status: 200, json: resultsResponse }));
  await page.goto(`/catalogo/history-${fixture.quiz}/1`);
  await page.getByRole("button", { name: "Inizia il test", exact: true }).click();
  await page.getByRole("radio", { name: "gli", exact: true }).check();
  await page.getByRole("button", { name: "Successiva", exact: true }).click();
  await page.getByRole("textbox").fill("Sono andata");
  await page.getByRole("button", { name: "Correggi il test", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Risultato del test", exact: true })).toBeVisible();
  await checkTooltip(page, page.locator("main ol li button").first());
});

test("explanation tooltip: historical corrections share input modality behavior", async ({ page }) => {
  const student = await fixture.identity("student"), attemptId = await fixture.saved(student.id);
  const login = await page.request.post("/api/auth/learner-login", { headers: { origin: "http://127.0.0.1:3100" }, data: { email: student.email, password: student.password } });
  expect(login.status()).toBe(200);
  await page.goto(`/account/attivita/${attemptId}`);
  await expect(page.getByRole("heading", { name: "Dettaglio del tentativo", exact: true })).toBeVisible();
  await checkTooltip(page, page.locator("main ol li button").first());
});
