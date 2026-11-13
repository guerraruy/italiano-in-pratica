import { expect, test, type Page } from "@playwright/test";
import type { PublicAttempt } from "@/lib/attempts/public-attempt";

const questions: PublicAttempt["questions"] = [
  { id: "identify", type: "text-input", prompt: "Scrivi il pronome diretto atono per «lui».", metadata: { category: "direct-unstressed", pronounVariant: "lui" } },
  { id: "sentence", type: "text-input", prompt: "Completa la frase: Ho incontrato Luca e ___ ho salutato prima di partire.", metadata: { category: "direct-unstressed", pronounVariant: "lui" } },
  { id: "choice", type: "multiple-choice", prompt: "Scegli il pronome per completare la frase: Ho visto Luca e ___ ho salutato.", metadata: { category: "direct-unstressed", pronounVariant: "lui" }, options: [{ id: "a", text: "lo" }, { id: "b", text: "gli" }] },
  { id: "final", type: "text-input", prompt: "Scrivi il pronome indiretto tonico per noi.", metadata: { category: "indirect-stressed", pronounVariant: "noi" } },
];
async function bounds(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  for (const control of await page.locator("main button:visible, main input[type=text]:visible, main label:has(input[type=radio]):visible").all()) {
    const box = (await control.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44); expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  }
}

test("quiz-interface: compact targets, keyboard answering, direct completion and modal focus across viewports", async ({ page }, info) => {
  let submissions = 0;
  page.on("request", request => { if (request.url().endsWith("/api/attempts/submit")) submissions++; });
  await page.route("**/api/attempts/start", route => route.fulfill({ status: 201, json: {
    envelope: "ui-only-synthetic-context", attemptId: "ui-only", edition: { id: "ui-only", number: 1, title: "Gruppo" }, revisionId: "ui-only", filters: {}, createdAt: Date.now() / 1000, expiresAt: Date.now() / 1000 + 7200, questions,
  } satisfies PublicAttempt }));
  await page.goto("/catalogo/pronomi/1");
  await page.getByRole("button", { name: "Inizia il test" }).click();
  const section = page.locator("section[aria-labelledby=practice-title]");
  const first = page.getByRole("textbox", { name: "La tua risposta alla domanda 1", exact: true });
  await expect(first).toBeFocused();
  await expect(first).toHaveAttribute("placeholder", "Scrivi qui la risposta…");
  await expect(first).toHaveAccessibleDescription(questions[0].prompt);
  await expect(section.locator("#question-prompt + div")).not.toContainText("Scrivi il pronome");
  await expect(first).toHaveCSS("font-size", "16px");
  await expect(first).toHaveCSS("outline-width", "3px");
  await expect(section.getByText(/Hai due ore|Da rispondere|Scrivi la risposta completa/)).toHaveCount(0);
  await expect(section.locator("label").first()).toHaveClass(/sr-only/);
  await expect(section.locator("strong")).toHaveText(["diretto atono", "lui"]);
  await expect(section.getByText("0 / 4 risposte", { exact: true })).toBeVisible();
  await expect(page.getByRole("progressbar", { name: "Risposte inserite" })).toHaveAttribute("max", "4");
  await bounds(page);
  await page.evaluate(() => scrollTo(0, 0));
  await page.screenshot({ path: info.outputPath("identification-focus.png"), fullPage: true });
  if (page.viewportSize()!.width >= 1280) {
    const box = (await page.getByRole("button", { name: "Successiva" }).boundingBox())!;
    expect(box.y + box.height).toBeLessThan(page.viewportSize()!.height);
  }
  await first.fill("lo"); await expect(section.getByText("1 / 4 risposte", { exact: true })).toBeVisible();
  await first.clear(); await expect(page.getByRole("progressbar")).toHaveAttribute("value", "0");
  await first.fill("È l'amica");
  await first.dispatchEvent("keydown", { key: "Enter", isComposing: true });
  await expect(first).toBeFocused();
  await first.press("Enter");
  const second = page.getByRole("textbox", { name: "La tua risposta alla domanda 2", exact: true });
  await expect(second).toBeFocused();
  await second.dispatchEvent("keydown", { key: "Enter", repeat: true }); await expect(second).toBeFocused();
  await expect(section.locator("#question-prompt + div")).toHaveText(questions[1].prompt.slice("Completa la frase: ".length));
  await expect(second).toHaveAccessibleDescription(questions[1].prompt);
  await expect(section.locator("strong")).toHaveCount(0);
  await bounds(page);
  await page.evaluate(() => scrollTo(0, 0));
  await page.screenshot({ path: info.outputPath("sentence-completion.png"), fullPage: true });
  const trigger = page.getByRole("button", { name: "Abbandona il test", exact: true });
  await trigger.click();
  const dialog = page.getByRole("dialog"); const cancel = dialog.getByRole("button", { name: "Continua il test" });
  await expect(cancel).toBeFocused();
  await page.keyboard.press("Escape"); await expect(trigger).toBeFocused();
  await trigger.click(); await page.keyboard.press("Enter");
  await expect(dialog).not.toBeVisible(); await expect(trigger).toBeFocused();
  await expect(second).toHaveValue("");
  await page.getByRole("button", { name: "Precedente" }).click();
  await expect(first).toBeFocused(); await expect(first).toHaveValue("È l'amica");
  await page.getByRole("button", { name: "Successiva" }).click(); await expect(second).toBeFocused();
  const viewport = page.viewportSize()!;
  if (viewport.width < 768) {
    // Reduced visible space approximates keyboard occlusion; real OS keyboards need device testing.
    await page.setViewportSize({ width: viewport.width, height: 480 });
    await second.fill("lo"); await second.scrollIntoViewIfNeeded();
    await expect(second).toBeInViewport({ ratio: 1 }); await bounds(page);
    await page.screenshot({ path: info.outputPath("short-viewport-input.png"), fullPage: false });
    await page.setViewportSize(viewport); await expect(second).toBeFocused();
  }
  await second.fill("lo"); await second.press("Enter");
  await expect(page.getByRole("heading", { name: "Domanda 3 di 4", exact: true })).toBeFocused();
  const radios = page.getByRole("radio");
  await expect(page.getByRole("group")).toHaveAccessibleDescription(questions[2].prompt);
  await radios.first().focus(); await page.keyboard.press("Space"); await expect(radios.first()).toBeChecked();
  await page.keyboard.press("ArrowDown"); await expect(radios.nth(1)).toBeChecked();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Domanda 3 di 4", exact: true })).toBeVisible();
  await bounds(page);
  await page.screenshot({ path: info.outputPath("multiple-choice.png"), fullPage: true });
  await page.getByRole("button", { name: "Successiva" }).click();
  const final = page.getByRole("textbox", { name: "La tua risposta alla domanda 4", exact: true });
  await expect(final).toBeFocused(); await final.fill("a noi"); await final.press("Enter");
  await expect(page.getByRole("button", { name: "Correggi il test" })).toBeFocused();
  await expect(page.getByRole("button", { name: "Correggi il test" })).toBeEnabled();
  await expect(page.getByRole("progressbar")).toHaveAttribute("value", "4");
  expect(submissions).toBe(0);
  for (let i = 0; i < 3; i++) await page.getByRole("button", { name: "Precedente" }).click();
  await expect(first).toHaveValue("È l'amica");
  for (let i = 0; i < 3; i++) await page.getByRole("button", { name: "Successiva" }).click();
  await final.press("Enter");
  await expect(page.getByRole("button", { name: "Correggi il test" })).toHaveCSS("outline-width", "3px");
  await expect(page.getByRole("heading", { name: "Controlla prima di inviare" })).toHaveCount(0);
  expect(submissions).toBe(0);
});

test("quiz-interface: structured conjugation targets, context extraction and safe fallbacks", async ({ page }, info) => {
  const metadata = { verb: "andare", tense: "presente", person: "voi" as const };
  const items: PublicAttempt["questions"] = [
    { id: "context", type: "text-input", metadata, prompt: "Completa con andare al presente: voi ___ a casa. (Esercizio 11)" },
    { id: "fallback", type: "text-input", metadata, prompt: "Per descrivere il viaggio, coniuga andare per voi: ___ (con l’amica di Èlia)." },
    { id: "no-context", type: "text-input", metadata, prompt: "Coniuga 'andare' al presente: voi" },
    { id: "long-metadata", type: "text-input", metadata: { ...metadata, tense: "trapassato remoto con concordanza esplicita", verb: "riorganizzare".repeat(8) }, prompt: "Completa il testo: voi ___ la riunione." },
  ];
  let submissions = 0;
  page.on("request", request => { if (request.url().endsWith("/api/attempts/submit")) submissions++; });
  await page.route("**/api/attempts/start", route => route.fulfill({ status: 201, json: {
    envelope: "ui-only-synthetic-context", attemptId: "ui-only", edition: { id: "ui-only", number: 1, title: "Gruppo" }, revisionId: "ui-only", filters: {}, createdAt: Date.now() / 1000, expiresAt: Date.now() / 1000 + 7200, questions: items,
  } satisfies PublicAttempt }));
  await page.goto("/catalogo/ripasso-sintetico/1");
  await page.getByRole("button", { name: "Inizia il test" }).click();
  const input = page.getByRole("textbox");
  const visual = page.locator("#question-prompt + div");
  await expect(input).toBeFocused();
  await expect(input).toHaveAccessibleName("La tua risposta alla domanda 1");
  await expect(input).toHaveAccessibleDescription(items[0].prompt);
  await expect(visual.locator("dt")).toHaveText(["Verbo", "Tempo", "Persona"]);
  await expect(visual.locator("dd")).toHaveText(["andare", "presente", "voi"]);
  await expect(visual.locator("p")).toHaveText("Voi ___ a casa.");
  await bounds(page); await page.evaluate(() => scrollTo(0, 0));
  await page.screenshot({ path: info.outputPath("conjugation-context.png"), fullPage: true });
  if (page.viewportSize()!.width >= 1280) {
    const next = (await page.getByRole("button", { name: "Successiva" }).boundingBox())!;
    expect(next.y + next.height).toBeLessThan(page.viewportSize()!.height);
  }
  await input.fill("andate"); await input.press("Enter");
  await expect(input).toBeFocused();
  await expect(input).toHaveAccessibleName("La tua risposta alla domanda 2");
  await expect(visual.locator("p")).toHaveText(items[1].prompt);
  await expect(input).toHaveAccessibleDescription(`Verbo: andare. Tempo: presente. Persona: voi. ${items[1].prompt}`);
  await expect(visual.locator("dd")).toHaveText(["andare", "presente", "voi"]);
  await bounds(page); await page.evaluate(() => scrollTo(0, 0));
  await page.screenshot({ path: info.outputPath("conjugation-fallback.png"), fullPage: true });
  await page.getByRole("button", { name: "Precedente" }).click();
  await expect(input).toHaveValue("andate"); await expect(input).toBeFocused();
  await page.getByRole("button", { name: "Successiva" }).click();
  await input.fill("andate"); await input.press("Enter");
  await expect(input).toBeFocused();
  await expect(visual.locator("p")).toHaveCount(0);
  await expect(input).toHaveAccessibleDescription(items[2].prompt);
  await expect(visual.locator("dd")).toHaveText(["andare", "presente", "voi"]);
  await bounds(page); await page.evaluate(() => scrollTo(0, 0));
  await page.screenshot({ path: info.outputPath("conjugation-no-context.png"), fullPage: true });
  await input.fill("andate"); await input.press("Enter");
  await expect(visual.locator("dd").first()).toHaveText(items[3].metadata!.verb!);
  await bounds(page);
  await input.fill("andate"); await input.press("Enter");
  await expect(page.getByRole("button", { name: "Correggi il test" })).toBeFocused();
  await expect(page.getByRole("button", { name: "Correggi il test" })).toBeEnabled();
  // Returning retains the authored accessible prompt and answer; presentation
  // shortening never rewrites the original question, with no review page.
  for (let i = 0; i < items.length - 1; i++) await page.getByRole("button", { name: "Precedente" }).click();
  await expect(input).toHaveAccessibleDescription(items[0].prompt);
  await expect(input).toHaveValue("andate");
  expect(submissions).toBe(0);
});
