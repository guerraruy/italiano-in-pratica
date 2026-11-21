import { expect, test, type Page } from "@playwright/test";
import { openAdminAuthFixture } from "../fixtures/admin-auth";
import type { PublicAttempt } from "@/lib/attempts/public-attempt";

const group = "30000000-0000-4000-8000-000000000001";
const persons = ["io", "tu", "lui/lei", "noi", "voi", "loro"];
const forms: Record<string, string> = { io: "vado", tu: "vai", "lui/lei": "va", noi: "andiamo", voi: "andate", loro: "vanno" };
async function layout(page: Page) {
  // Establish keyboard modality before checking :focus-visible, as in the
  // existing retrieval acceptance helper (mouse/programmatic focus may hide it).
  await page.keyboard.press("Tab");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  for (const control of await page.locator("main button:visible, main select:visible, main input:not([type=checkbox]):visible").all()) {
    const box = (await control.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44); expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    if (!await control.isDisabled()) {
      await control.focus(); expect(await control.evaluate(e => getComputedStyle(e).outlineStyle)).toBe("solid");
    }
  }
  for (const input of await page.locator("main input:not([type=checkbox]):visible, main select:visible").all()) await expect(input).toHaveCSS("font-size", "16px");
}
async function filter(page: Page, dimension: string, value: string) {
  const field = page.getByRole("group", { name: dimension, exact: true });
  await field.getByRole("checkbox", { name: "Tutti", exact: true }).uncheck();
  await field.getByRole("checkbox", { name: value, exact: true }).check();
}

test("native conjugation discovery, six-person preparation, trusted correction and fresh retry", async ({ page }, info) => {
  const auth = await openAdminAuthFixture();
  try {
    const current = (await auth.db.query("select active_revision_id from public.quiz_editions where id=$1", [group])).rows[0].active_revision_id;
    expect((await auth.db.query("select backend from private.revision_storage where revision_id=$1", [current])).rows[0].backend).toBe("versions");
    expect((await auth.db.query("select count(*)::int n from public.revision_questions where revision_id=$1", [current])).rows[0].n).toBe(0);
    const captured: Promise<string>[] = [];
    page.on("response", r => { if (/html|x-component|json/.test(r.headers()["content-type"] ?? "")) captured.push(r.text().catch(() => "")); });
    await page.goto("/"); await page.getByRole("link", { name: "Coniugazioni verbali", exact: true }).click();
    await page.locator('a[href="/catalogo/ripasso-sintetico/1"]').click();
    await expect(page.getByRole("button", { name: "Inizia il test", exact: true })).toBeEnabled();
    await filter(page, "Verbi", "andare"); await filter(page, "Tempi verbali", "presente");
    await expect(page.getByText("6 domande nel test.", { exact: true })).toBeVisible();
    await layout(page); await page.screenshot({ path: info.outputPath("native-preparation.png"), fullPage: true });
    const response = page.waitForResponse("**/api/attempts/start");
    await page.getByRole("button", { name: "Inizia il test", exact: true }).click();
    const started = await response; expect(started.status()).toBe(201);
    const attempt: PublicAttempt = await started.json();
    expect(attempt.revisionId).toBe(current); expect(attempt.questions).toHaveLength(6);
    expect(attempt.filters).toEqual({ verb: ["andare"], tense: ["presente"] });
    expect(attempt.questions.map(q => q.metadata!.person).sort()).toEqual([...persons].sort());
    expect(attempt.questions.every(q => q.metadata!.verb === "andare" && q.metadata!.tense === "presente")).toBe(true);
    const preSubmit = (await Promise.all(captured)).join("\n");
    expect(preSubmit).not.toMatch(/acceptedAnswers|accepted_answers|correctOptionId|correct_option_id|version_id|content_hash|Spiegazione sintetica riservata/);
    expect(preSubmit).not.toContain('"vado"');
    await expect(page.getByRole("textbox")).toBeFocused();
    for (let i = 0; i < 6; i++) {
      const input = page.getByLabel(`La tua risposta alla domanda ${i + 1}`, { exact: true });
      await input.fill(i === 0 ? "errore sintetico" : `  ${forms[attempt.questions[i].metadata!.person!].toLocaleUpperCase("it-IT")}  `);
      await input.press("Enter");
    }
    await expect(page.getByRole("button", { name: "Correggi il test", exact: true })).toBeFocused();
    const submitted = page.waitForResponse("**/api/attempts/submit");
    await page.keyboard.press("Enter");
    const result = await (await submitted).json();
    expect(result).toMatchObject({ total: 6, attempted: 6, correct: 5, percentage: 5 / 6 * 100 });
    expect(result.items).toHaveLength(6);
    await expect(page.getByText("5 / 6 corrette", { exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Risultato del test", exact: true })).toBeFocused();
    await expect(page.getByRole("status").filter({ has: page.getByRole("progressbar") })).toContainText("Risposte inviate: 6 su 6");
    await layout(page); await page.screenshot({ path: info.outputPath("native-results.png"), fullPage: true });
    const retried = page.waitForResponse("**/api/attempts/start");
    await page.getByRole("button", { name: "Riprova", exact: true }).click();
    const retry: PublicAttempt = await (await retried).json();
    expect(retry.attemptId).not.toBe(attempt.attemptId); expect(retry.filters).toEqual(attempt.filters);
    expect(retry.questions).toHaveLength(6); expect(retry.questions.map(q => q.metadata!.person).sort()).toEqual([...persons].sort());
    expect(retry.questions.map(q => q.id)).not.toEqual(attempt.questions.map(q => q.id));
    await expect(page.getByRole("textbox")).toBeFocused(); await expect(page.getByRole("textbox")).toHaveValue("");
    if (info.project.name === "desktop-1280") {
      // Actual native HTTP boundary, not another selector-unit campaign.
      for (const [filters, count] of [[{ verb: ["andare"], tense: ["gerundio"] }, 1], [{ verb: ["andare"], tense: ["imperativo"], polarity: ["negative"] }, 4], [{ verb: ["andare"], tense: ["presente", "gerundio", "imperativo"], polarity: ["negative"] }, 11]] as const) {
        const prep = await page.request.post("/api/practice/prepare", { data: { editionId: group, filters, attemptSize: "all" } });
        expect(prep.status()).toBe(200); expect((await prep.json()).selectedCount).toBe(count);
        const r = await page.request.post("/api/attempts/start", { data: { editionId: group, filters, attemptSize: "all", expectedCount: count }, headers: { origin: "http://127.0.0.1:3100" } });
        expect(r.status()).toBe(201); const a: PublicAttempt = await r.json(); expect(a.questions).toHaveLength(count);
        if (count === 4) expect(a.questions.map(q => q.metadata!.person).sort()).toEqual(["Lei", "noi", "tu", "voi"]);
        expect(a.questions.every(q => q.metadata!.tense !== "imperativo" || q.metadata!.polarity === "negative")).toBe(true);
      }
      for (const filters of [{ verb: [] }, { verb: ["inesistente"] }, { verb: ["potere"], tense: ["imperativo"] }, { verb: ["andare"], tense: ["presente"], person: ["io"] }]) {
        const r = await page.request.post("/api/attempts/start", { data: { editionId: group, filters }, headers: { origin: "http://127.0.0.1:3100" } });
        expect(r.status()).toBe(400); expect(await r.json()).toHaveProperty("error");
      }
      const hidden = (await auth.db.query("select e.id from public.quiz_editions e join public.quizzes q on q.id=e.quiz_id where q.slug='native-study-unpublished'")).rows[0].id;
      expect((await page.request.post("/api/attempts/start", { data: { editionId: hidden, filters: {} }, headers: { origin: "http://127.0.0.1:3100" } })).status()).toBe(404);
    }
  } finally { await auth.db.end(); }
});

test("native fixed-group study composes personal, single-form and both imperative blocks without writes", async ({ page }, info) => {
  const auth = await openAdminAuthFixture();
  try {
    const snapshot = async () => (await auth.db.query("select (select count(*) from public.attempts)::int attempts,(select count(*) from public.attempt_answers)::int answers")).rows[0];
    const before = await snapshot(); const writes: string[] = [];
    page.on("request", r => { if (/\/api\/(attempts|admin|account)/.test(r.url())) writes.push(r.url()); });
    await page.goto("/studia/coniugazioni");
    await page.getByLabel("Verbo", { exact: true }).selectOption("andare");
    await page.locator("summary").filter({ hasText: "tempi selezionati" }).click();
    for (const tense of ["presente", "gerundio", "participio passato", "imperativo"]) await page.getByRole("checkbox", { name: tense, exact: true }).check();
    const read = page.waitForResponse(r => r.url().includes("/api/studio/coniugazioni?") && r.url().includes("tense="));
    await page.getByRole("button", { name: "Studia i tempi selezionati" }).click();
    const projection = await (await read).json(); expect(projection.tables.map((t: { slots: unknown[] }) => t.slots.length)).toEqual([6, 1, 1, 4, 4]);
    expect(JSON.stringify(projection)).not.toMatch(/prompt|explanation|version_id|content_hash|potere/);
    const personal = page.getByRole("region", { name: "presente", exact: true });
    await expect(personal.getByRole("textbox")).toHaveCount(6);
    await layout(page);
    await personal.getByLabel("io", { exact: true }).fill("  VADO  ");
    await personal.getByLabel("tu", { exact: true }).fill("errore");
    await personal.getByRole("button", { name: "Verifica e mostra le risposte" }).click();
    await expect(personal.getByRole("textbox")).toHaveCount(0);
    await expect(personal.getByRole("button", { name: "Riprova", exact: true })).toBeFocused();
    await expect(personal.getByText("(errore)", { exact: true })).toBeVisible();
    await expect(personal.getByRole("status")).toHaveText("Risposte mostrate.");
    await page.screenshot({ path: info.outputPath("native-study.png"), fullPage: true });
    await personal.getByRole("button", { name: "Riprova", exact: true }).click();
    await expect(personal.getByLabel("io", { exact: true })).toBeFocused();
    await expect(personal.getByLabel("io", { exact: true })).toHaveValue("");
    expect(writes).toEqual([]); expect(await snapshot()).toEqual(before);
    if (info.project.name === "desktop-1280") for (const query of ["verb=inesistente", "verb=andare&tense=inesistente", `verb=andare&editionId=${group}`]) {
      const response = await page.request.get(`/api/studio/coniugazioni?${query}`);
      expect(response.status()).toBe(400); expect(await response.json()).toHaveProperty("error");
    }
  } finally { await auth.db.end(); }
});
