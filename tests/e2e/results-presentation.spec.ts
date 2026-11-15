import { expect, test, type Locator, type Page } from "@playwright/test";
import { openIndependentFixture } from "../fixtures/independent-database";
import { promptPresentationQuiz } from "../fixtures/prompt-presentation";
import type { PublicAttempt } from "@/lib/attempts/public-attempt";

const data = promptPresentationQuiz();
data.questions.push(
  { id: "year", type: "text-input", metadata: { category: "preposizioni" }, prompt: "Ho iniziato l'università ___ 2019.", acceptedAnswers: ["nel"] },
  { id: "articulated", type: "text-input", metadata: { category: "preposizioni" }, prompt: "su + lo → ___", acceptedAnswers: ["sullo"] },
  { id: "instruction", type: "text-input", metadata: { category: "preposizioni" }, prompt: "Sostituisci «del concerto» con il pronome corretto.\nParli ancora del concerto? → Sì, ___ parlo con entusiasmo.", acceptedAnswers: ["ne"] },
  { id: "apostrophe", type: "text-input", metadata: { category: "preposizioni" }, prompt: "È l’___ di cui parlo.", acceptedAnswers: ["amica"] },
  { id: "between", type: "text-input", metadata: { category: "preposizioni" }, prompt: "Il sentiero passa ___ la piazza e il municipio.", acceptedAnswers: ["tra", "fra"] },
  { id: "long", type: "text-input", metadata: { category: "preposizioni" }, prompt: "Scrivi una forma accettata.", acceptedAnswers: ["risposta attesa"] },
  { id: "single", type: "text-input", metadata: { category: "preposizioni" }, prompt: "Domani finisco ___ preparare le valigie.", acceptedAnswers: ["di"], explanation: "Finire di + infinito." },
  { id: "missing", type: "text-input", metadata: { category: "preposizioni" }, prompt: "Devi restituire il libro ___ il 15 dicembre.\nNota: È una scadenza.", acceptedAnswers: ["entro"] },
  { id: "variants", type: "text-input", metadata: { category: "preposizioni" }, prompt: "Io ___ a casa.", acceptedAnswers: ["sono andato", "sono andata"] },
  { id: "imperative", type: "text-input", metadata: { category: "preposizioni" }, prompt: "Imperativo negativo di andare: tu", acceptedAnswers: ["non andare"], explanation: "Con tu, non + infinito." },
);
let fixture: Awaited<ReturnType<typeof openIndependentFixture>>;
test.beforeAll(async () => { fixture = await openIndependentFixture(data); });
test.afterAll(async () => { await fixture?.close(); });
async function bounds(page: Page, scope: Locator) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  for (const control of await scope.locator("button:visible, a:visible").all()) {
    const box = (await control.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44); expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  }
}
async function contrast(locator: Locator, background?: string) {
  return locator.evaluate((element, bg) => {
    const ctx = document.createElement("canvas").getContext("2d")!;
    function luminance(color: string) {
      ctx.fillStyle = color; ctx.fillRect(0, 0, 1, 1);
      const [r, g, b] = Array.from(ctx.getImageData(0, 0, 1, 1).data).slice(0, 3).map(v => { const c = v / 255; return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4; });
      return .2126 * r + .7152 * g + .0722 * b;
    }
    const style = getComputedStyle(element), a = luminance(style.color), b = luminance(bg ?? style.backgroundColor);
    return (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
  }, background);
}

test("results presentation: real guest completion, compact corrections, disclosures and filters", async ({ page }, info) => {
  await page.goto(`/catalogo/${fixture.data.quiz.slug}/1`);
  const publicPayloads = [];
  for (const headers of [{}, { RSC: "1" }] as Record<string, string>[]) {
    const response = await page.request.get(page.url(), { headers }); expect(response.ok()).toBe(true);
    if (headers.RSC) expect(response.headers()["content-type"]).toContain("text/x-component");
    publicPayloads.push(await response.text());
  }
  const issued = page.waitForResponse("**/api/attempts/start"); await page.getByRole("button", { name: "Inizia il test", exact: true }).click();
  const attempt: PublicAttempt = await (await issued).json(); expect(attempt.questions).toHaveLength(15);
  expect(JSON.stringify(attempt)).not.toMatch(/acceptedAnswers|correctOptionId|explanation/);
  for (const payload of publicPayloads) {
    expect(payload).not.toMatch(/acceptedAnswers|correctOptionId|correct_answers|accepted_answers/);
    for (const q of fixture.data.questions) if (q.explanation) expect(payload).not.toContain(q.explanation);
  }
  for (const [index, q] of attempt.questions.entries()) {
    const original = fixture.data.questions.find(item => item.id === q.id)!;
    expect(await page.getByRole("button", { name: "Mostra spiegazione", exact: true }).count()).toBe(0);
    if (original.type === "multiple-choice") await page.locator(`input[value="${q.id === "whole-sentence" ? "b" : original.correctOptionId}"]`).check();
    else {
      await expect(page.getByRole("textbox")).toHaveCSS("font-size", "16px");
      await page.getByRole("textbox").fill(q.id === "missing" ? " \t " : q.id === "typed-note" ? "tra" : q.id === "variants" ? " SONO ANDATA " : q.id === "between" ? " FRA " : q.id === "long" ? "errore".repeat(70) : original.acceptedAnswers[0]);
    }
    if (index < attempt.questions.length - 1) await page.getByRole("button", { name: "Successiva", exact: true }).click();
  }
  const submitted = page.waitForResponse("**/api/attempts/submit"); await page.getByRole("button", { name: "Correggi il test", exact: true }).click();
  await page.getByRole("button", { name: "Correggi comunque", exact: true }).click();
  const response = await submitted; expect(response.status()).toBe(200);
  expect(await response.json()).toMatchObject({ total: 15, attempted: 14, correct: 11, persistence: "not-saved" });
  const scope = page.locator("section[aria-labelledby=results-title]");
  const heading = scope.getByRole("heading", { name: "Risultato del test", exact: true });
  await expect(heading).toBeFocused(); await expect(heading).toHaveCSS("outline-style", "none");
  await expect(scope.getByText("73,3%", { exact: true })).toBeVisible(); await expect(scope.getByText("11 / 15 corrette", { exact: true })).toBeVisible();
  for (const label of ["11 corrette", "3 errate", "1 non risposta"]) await expect(scope.getByText(label, { exact: true })).toBeVisible();
  await expect(scope.getByText(/Risultati disponibili solo qui/)).toBeVisible(); await expect(scope.getByText("Risultato salvato.", { exact: true })).toHaveCount(0);
  const cards = scope.locator("ol > li"); await expect(cards).toHaveCount(15);
  const card = (id: string) => cards.nth(attempt.questions.findIndex(q => q.id === id));
  await expect(card("single").locator("strong")).toHaveClass(/text-emerald-900/);
  await expect(card("single")).toContainText("Domani finisco di preparare le valigie.");
  await expect(card("typed-note")).toContainText("È l’amica di cui ti ho parlato.");
  await expect(card("typed-note").locator("strong")).toHaveClass(/text-stone-950/);
  await expect(card("typed-note").locator("p.text-red-800")).toHaveClass(/text-red-800/);
  await expect(card("missing").getByText("NON RISPOSTA", { exact: true })).toBeVisible(); await expect(card("missing").locator("p.text-red-800")).toHaveCount(0);
  await expect(card("missing").locator("strong")).toHaveClass(/text-stone-950/); await expect(card("missing").getByRole("button")).toHaveCount(0);
  for (const id of ["variants", "ci-ne", "literal"]) await expect(card(id).locator("p").first()).not.toContainText("___");
  await expect(card("variants").locator("p").first()).toHaveText("Io sono andata a casa.");
  await expect(card("variants").getByText("Altre risposte accettate: sono andato", { exact: true })).toBeVisible();
  await expect(card("year").locator("p").first()).toHaveText("Ho iniziato l'università nel 2019.");
  await expect(card("articulated").locator("p").first()).toHaveText("su + lo → sullo");
  expect(await card("instruction").locator("p").first().textContent()).toBe("Sostituisci «del concerto» con il pronome corretto.\nParli ancora del concerto? → Sì, ne parlo con entusiasmo.");
  await expect(card("apostrophe").locator("p").first()).toHaveText("È l’amica di cui parlo.");
  await expect(card("between").locator("p").first()).toHaveText("Il sentiero passa fra la piazza e il municipio.");
  await expect(card("between").getByText("Altre risposte accettate: tra", { exact: true })).toBeVisible();
  await expect(card("long").locator("p.text-red-800")).toContainText("errore".repeat(70));
  for (const id of ["single", "typed-note", "missing", "long", "between"]) {
    const chip = card(id).locator("strong").first();
    await expect(chip).toHaveClass(/rounded/); await expect(chip).toHaveCSS("vertical-align", "baseline");
    expect(await contrast(chip)).toBeGreaterThanOrEqual(4.5);
  }
  await expect(card("typed-note").locator("p.text-red-800")).toHaveText("✗ Risposta data errata: tra");
  await expect(card("typed-note").locator("p.text-red-800 [aria-hidden=true]")).toHaveText("✗");
  await expect(card("typed-note").getByText("Risposta data errata:", { exact: true })).toHaveClass(/sr-only/);
  await expect(card("imperative")).toContainText("non andare");
  expect(await scope.locator("img,script").count()).toBe(0);
  const note = card("missing").getByText("Nota: È una scadenza.", { exact: true }); await expect(note).toHaveCSS("font-size", "14px");
  expect(await contrast(note, "white")).toBeGreaterThanOrEqual(4.5);
  for (const label of ["CORRETTA", "ERRATA", "NON RISPOSTA"]) expect(await contrast(scope.getByText(label, { exact: true }).first())).toBeGreaterThanOrEqual(4.5);
  for (const q of fixture.data.questions) if (q.explanation) await expect(scope.getByText(q.explanation, { exact: true })).not.toBeVisible();
  const toggle = card("single").getByRole("button");
  await expect(toggle).toHaveAccessibleName("Mostra spiegazione");
  const collapsed = await toggle.evaluate(el => ({ background: getComputedStyle(el).backgroundColor, border: getComputedStyle(el).borderColor }));
  await expect(toggle).toHaveClass(/bg-white/);
  await toggle.hover(); await expect(scope.getByRole("tooltip")).toHaveText("Mostra spiegazione");
  await page.keyboard.press("Escape"); await expect(scope.getByRole("tooltip")).toHaveCount(0);
  await page.keyboard.press("Tab"); await toggle.focus(); await expect(toggle).toHaveCSS("outline-style", "solid");
  await page.keyboard.press("Enter"); await expect(toggle).toHaveAttribute("aria-expanded", "true"); await expect(toggle).toHaveAccessibleName("Nascondi spiegazione");
  const expanded = await toggle.evaluate(el => ({ background: getComputedStyle(el).backgroundColor, border: getComputedStyle(el).borderColor }));
  expect(expanded.background).not.toBe(collapsed.background); expect(expanded.border).not.toBe(collapsed.border);
  await expect(toggle).toHaveClass(/bg-primary-soft/);
  await expect(scope.getByRole("tooltip")).toHaveText("Nascondi spiegazione"); await expect(card("single").getByText("Finire di + infinito.", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape"); await expect(scope.getByRole("tooltip")).toHaveCount(0);
  await page.keyboard.press("Space"); await expect(toggle).toHaveAttribute("aria-expanded", "false");
  // Chromium touch input verifies that hover is not required on narrow viewports.
  if (page.viewportSize()!.width <= 390) {
    const box = (await toggle.boundingBox())!; const touch = await page.context().newCDPSession(page);
    await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }] });
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await touch.detach();
  } else await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await bounds(page, scope); await heading.scrollIntoViewIfNeeded(); await page.screenshot({ path: info.outputPath("compact-results.png"), fullPage: true });
  const wrongPositions = attempt.questions.flatMap((q, i) => ["typed-note", "whole-sentence", "long"].includes(q.id) ? [String(i + 1)] : []);
  await scope.getByRole("button", { name: "Solo errate", exact: true }).click(); await expect(cards).toHaveCount(3);
  expect(await cards.evaluateAll(elements => elements.map(el => el.getAttribute("value")))).toEqual(wrongPositions);
  await scope.getByRole("button", { name: "Solo non risposte", exact: true }).click(); await expect(cards).toHaveCount(1); await expect(cards.first()).toHaveAttribute("value", String(attempt.questions.findIndex(q => q.id === "missing") + 1));
  await scope.getByRole("button", { name: "Tutte", exact: true }).click(); await expect(cards).toHaveCount(15);
  await bounds(page, scope);
  const retry = page.waitForResponse("**/api/attempts/start"); await scope.getByRole("button", { name: "Riprova", exact: true }).click();
  const fresh: PublicAttempt = await (await retry).json(); expect(fresh.attemptId).not.toBe(attempt.attemptId); expect(fresh.filters).toEqual(attempt.filters);
  await expect(page.getByRole("heading", { name: "Correzioni", exact: true })).toHaveCount(0);
});
