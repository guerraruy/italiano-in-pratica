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
  await expect(page.getByRole("button", { name: "Inizia il test", exact: true })).toBeVisible();
  // Inspect final canonical-page bodies explicitly: redirect response bodies can
  // be evicted by Chromium before an asynchronous response listener reads them.
  const html = await page.request.get(page.url());
  const rsc = await page.request.get(`${page.url()}?_rsc=prompt-security`, { headers: { RSC: "1" } });
  expect(html.ok()).toBe(true);
  expect(rsc.ok()).toBe(true);
  expect(rsc.headers()["content-type"]).toContain("text/x-component");
  const publicPayloads = [await html.text(), await rsc.text()];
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
    if (index < 4) await section.getByRole("button", { name: "Successiva", exact: true }).click();
  }
  for (const payload of publicPayloads) {
    expect(payload).not.toMatch(/acceptedAnswers|correctOptionId|correct_answers|accepted_answers/);
    for (const question of fixture.data.questions) if (question.explanation) expect(payload).not.toContain(question.explanation);
  }
  await page.getByRole("button", { name: "Correggi il test" }).click();
  await expect(page.getByText("100%", { exact: true })).toBeVisible();
  await expect(page.getByText("5 / 5 corrette", { exact: true })).toBeVisible();
  const correctionCards = page.getByRole('region', { name: 'Correzioni', exact: true }).locator('ol > li');
  for (const [index, q] of attempt.questions.entries()) {
    const prompt = correctionCards.nth(index).locator(".row-start-2");
    const { main, note } = splitQuestionPrompt(q.prompt);
    const expected = q.id === "choice-note" ? main.replace("___", "fra") : q.id === "typed-note" ? main.replace("___", "di") : q.id === "ci-ne" ? main.replace("___", "Ne") : q.id === "literal" ? main.replace("___", "testo") : main;
    expect(await prompt.locator("p").first().textContent()).toBe(expected);
    await expect(prompt.locator("p").first()).toHaveCSS("white-space", "pre-wrap");
    if (note !== null) {
      const secondary = prompt.getByText(`Nota: ${note}`, { exact: true });
      await expect(secondary).toHaveCSS("font-size", "14px");
    }
  }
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

test("prompt presentation: import proposals preserve source by default and require a fresh explicit preview", async ({ page }, info) => {
  const admin = await fixture.identity();
  await page.goto("/accedi");
  await page.getByLabel("Indirizzo email").fill(admin.email);
  await page.getByLabel("Password", { exact: true }).fill(admin.password);
  await page.getByRole("button", { name: "Accedi", exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await page.goto("/admin/importa");
  await page.getByLabel("Operazione").selectOption("draft-revision");
  const data = structuredClone(fixture.data);
  data.questions[0].prompt = "Completa: Il manuale ___ Marco è qui.\nNota: Conserva il contesto.";
  await page.getByLabel("Contenuto JSON").fill(JSON.stringify(data));
  const previewButton = page.getByRole("button", { name: "Anteprima dell’importazione", exact: true });
  await previewButton.click();
  const preview = page.getByRole("region", { name: "Anteprima dell’importazione", exact: true });
  await expect(preview.getByRole("heading", { name: "Controlla l’importazione" })).toBeVisible();
  await expect(preview.getByRole("heading", { name: "Completa: Il manuale ___ Marco è qui." })).toBeVisible();
  await preview.getByText(/^Testi delle domande:/).click();
  await expect(preview.getByText("Proposta: Il manuale ___ Marco è qui.\nNota: Conserva il contesto.", { exact: true })).toBeVisible();
  await page.getByLabel("Propongo di semplificare le istruzioni ridondanti").check();
  await expect(preview).toHaveCount(0);
  const response = page.waitForResponse("**/api/admin/import");
  await previewButton.click();
  const result = await (await response).json();
  expect(result.simplified).toBe(true);
  expect(result.data.questions[0]).toEqual({ ...data.questions[0], prompt: "Il manuale ___ Marco è qui.\nNota: Conserva il contesto." });
  await expect(preview.getByRole("heading", { name: "Il manuale ___ Marco è qui." })).toBeVisible();
  await bounds(page, page.locator("main"));
  await preview.getByText(/^Testi delle domande:/).click();
  await preview.scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath("prompt-proposals.png") });
  expect((await fixture.db.query("select count(*)::int n from edition_revisions where edition_id=$1", [fixture.editionId])).rows[0].n).toBe(1);
});
