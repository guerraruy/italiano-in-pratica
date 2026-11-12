import { expect, test, type Page, type Locator } from "@playwright/test";
import { openIndependentFixture } from "../fixtures/independent-database";
import { promptPresentationQuiz } from "../fixtures/prompt-presentation";
import { splitQuestionPrompt } from "@/lib/quiz/prompt-presentation";
import type { PublicAttempt } from "@/lib/attempts/public-attempt";

let fixture: Awaited<ReturnType<typeof openIndependentFixture>>;
test.beforeAll(async () => { fixture = await openIndependentFixture(promptPresentationQuiz()); });
test.afterAll(async () => { if (fixture) await fixture.close(); });
async function bounds(page: Page, scope: Locator) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  for (const control of await scope.locator('button:visible, input[type=text]:visible, label:has(input[type=radio]):visible').all()) {
    const box = (await control.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  }
}
async function hierarchy(prompt: Locator, text: string, position?: number) {
  const { main, note } = splitQuestionPrompt(text);
  const mainElement = prompt.locator("p,h3").first();
  expect(await mainElement.textContent()).toBe(position === undefined ? main : `${position}. ${main}`);
  await expect(mainElement).toHaveCSS("font-size", "20px");
  await expect(mainElement).toHaveCSS("white-space", "pre-wrap");
  if (note !== null) {
    const secondary = prompt.locator("p").last();
    expect(await secondary.textContent()).toBe(`Nota: ${note}`);
    await expect(secondary).toHaveCSS("font-size", "16px");
    await expect(secondary).toHaveCSS("margin-top", "12px");
    const firstBox = (await mainElement.boundingBox())!, noteBox = (await secondary.boundingBox())!;
    expect(noteBox.y).toBeGreaterThanOrEqual(firstBox.y + firstBox.height + 11);
    // Verify rendered subdued text still exceeds AA normal-text contrast on white.
    const contrast = await secondary.evaluate(el => {
      const canvas = document.createElement("canvas"); const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = getComputedStyle(el).color; ctx.fillRect(0, 0, 1, 1);
      const rgb = Array.from(ctx.getImageData(0, 0, 1, 1).data).slice(0, 3).map(v => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
      return 1.05 / (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2] + 0.05);
    });
    expect(contrast).toBeGreaterThanOrEqual(4.5);
  } else await expect(prompt.locator("p,h3")).toHaveCount(1);
}
test("prompt presentation: published mixed questions, multiline notes, keyboard, safe text and unchanged corrections", async ({ page }, info) => {
  await page.goto(`/catalogo/${fixture.data.quiz.slug}/1`);
  const response = page.waitForResponse("**/api/attempts/start");
  await page.getByRole("button", { name: "Inizia il test", exact: true }).click();
  const attempt: PublicAttempt = await (await response).json();
  expect(attempt.questions).toHaveLength(5);
  expect(JSON.stringify(attempt)).not.toMatch(/acceptedAnswers|correctOptionId|explanation/);
  const section = page.locator("section[aria-labelledby=practice-title]");
  for (const [index, q] of attempt.questions.entries()) {
    const original = fixture.data.questions.find(item => item.id === q.id)!;
    await hierarchy(page.locator("#question-prompt"), q.prompt);
    expect(await page.locator("#question-prompt img, #question-prompt script").count()).toBe(0);
    const control = section.getByRole(q.type === "multiple-choice" ? "group" : "textbox");
    await expect(control).toHaveAccessibleDescription(q.prompt.replace(/\s+/g, " "));
    if (original.type === "multiple-choice") {
      await expect(control).toHaveAccessibleName("Scegli una sola risposta.");
      await expect(control.locator("legend")).toHaveClass(/sr-only/);
      expect(await control.locator("legend").boundingBox()).toMatchObject({ width: 1, height: 1 });
      const radio = section.locator(`input[value="${original.correctOptionId}"]`);
      await radio.focus(); await page.keyboard.press("Space"); await expect(radio).toBeChecked();
      await expect(radio).toHaveCSS("outline-width", "3px");
    } else {
      await expect(control).toBeFocused();
      await expect(control).toHaveAccessibleName(`La tua risposta alla domanda ${index + 1}`);
      await expect(control).toHaveCSS("font-size", "16px");
      await control.fill(original.acceptedAnswers[0]);
    }
    await bounds(page, section);
    if (q.id === "choice-note" || q.id === "ci-ne") {
      await page.screenshot({ path: info.outputPath(`${q.id}.png`), fullPage: true });
    }
    await section.getByRole("button", { name: index === 4 ? "Vai al riepilogo" : "Successiva", exact: true }).click();
  }
  await page.getByRole("button", { name: "Conferma e invia il test" }).click();
  await expect(page.getByText("100%", { exact: true })).toBeVisible();
  await expect(page.getByText("5 risposte corrette su 5", { exact: true })).toBeVisible();
  for (const q of attempt.questions) expect(await page.getByText(q.prompt, { exact: true }).textContent()).toBe(q.prompt);
  await bounds(page, section);
});
test("prompt presentation: authorized revision preview shares note hierarchy and labels", async ({ page }, info) => {
  const admin = await fixture.identity();
  await page.goto("/accedi");
  await page.getByLabel("Indirizzo email").fill(admin.email);
  await page.getByLabel("Password", { exact: true }).fill(admin.password);
  await page.getByRole("button", { name: "Accedi", exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await page.goto(`/admin/revisioni/${fixture.revisionId}`);
  for (const [index, q] of fixture.data.questions.entries()) {
    const heading = page.getByRole("heading", { name: `${index + 1}. ${splitQuestionPrompt(q.prompt).main}`, exact: true });
    const prompt = heading.locator("..");
    await hierarchy(prompt, q.prompt, index + 1);
    const id = await prompt.getAttribute("id");
    const controls = page.locator(`[aria-describedby="${id}"]`);
    await expect(controls).toHaveAccessibleDescription(`${index + 1}. ${q.prompt.replace(/\s+/g, " ")}`);
  }
  expect(await page.locator("main img, main script").count()).toBe(0);
  await bounds(page, page.locator("main"));
  await page.getByRole("heading", { name: `1. ${splitQuestionPrompt(fixture.data.questions[0].prompt).main}`, exact: true }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath("admin-notes.png") });
});
