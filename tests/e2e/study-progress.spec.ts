import { expect, test } from "@playwright/test";
import { studyQuestions } from "../fixtures/conjugation-study";
import { studyTables } from "../../lib/study/conjugations";

test("guest progress follows real slots, survives reload and clears only the confirmed scope", async ({ page }) => {
  const accountCalls: string[] = [];
  page.on("request", r => { if (r.url().includes("/api/studio/progressi")) accountCalls.push(r.method()); });
  await page.route("**/api/studio/coniugazioni**", async route => {
    const url = new URL(route.request().url());
    const verb = url.searchParams.get("verb"), requested = url.searchParams.getAll("tense");
    const s = studyQuestions(verb ? [verb] : [], requested);
    await route.fulfill({ json: { verbs: ["andare", "volere"], verb, tenses: ["imperativo", "gerundio", "participio passato"],
      tables: studyTables(s.questions, requested, s.keys) } });
  });
  await page.goto("/studia/coniugazioni");
  const picker = page.getByRole("dialog", { name: "Scegli verbi e tempi" });
  await picker.getByRole("checkbox", { name: "andare", exact: true }).check();
  if (page.viewportSize()!.width < 736) await picker.getByRole("button", { name: "Scegli i tempi" }).click();
  await picker.getByRole("button", { name: "Seleziona tutti", exact: true }).click();
  await picker.getByRole("button", { name: "Inizia lo studio" }).click();
  await expect(page.locator("[data-study-input]")).toHaveCount(10);
  await expect(page.getByRole("textbox", { name: /· io$/ })).toHaveCount(0);
  await page.getByLabel("andare · imperativo — Forma affermativa · tu").fill("vai");
  await page.getByLabel("andare · imperativo — Forma negativa · tu").fill("errore di prova");
  await page.getByLabel("andare · gerundio · Forma unica").fill("andando");
  await page.getByRole("button", { name: "Verifica e mostra le risposte" }).click();
  await expect(page.getByRole("button", { name: /Dalla meno recente/ })).toHaveCount(3);
  await page.getByRole("button", { name: "Sintesi" }).click();
  await expect(page.getByText("Pochi dati")).toHaveCount(3);
  await page.getByRole("button", { name: "Riprova" }).click();
  await page.getByLabel("andare · gerundio · Forma unica", { exact: true }).fill("ancora");
  await page.getByRole("button", { name: "Azzera le statistiche di andare · imperativo" }).click();
  const confirm = page.getByRole("dialog", { name: "Azzerare queste statistiche?" });
  await expect(confirm.getByText(/affermativo e negativo/)).toBeVisible();
  await confirm.getByRole("button", { name: "Annulla" }).click();
  await expect(page.getByRole("button", { name: /Dalla meno recente/ })).toHaveCount(3);
  await page.getByRole("button", { name: "Azzera le statistiche di andare · imperativo" }).click();
  await confirm.getByRole("button", { name: "Azzera", exact: true }).click();
  await expect(page.getByRole("button", { name: /Dalla meno recente/ })).toHaveCount(1);
  await expect(page.getByLabel("andare · gerundio · Forma unica", { exact: true })).toHaveValue("ancora");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.reload();
  await picker.getByRole("button", { name: "Già studiati" }).click();
  await picker.getByRole("button", { name: /Dettagli di andare/ }).click();
  await expect(picker.getByRole("checkbox", { name: "volere" })).toHaveCount(0);
  await expect(picker.getByRole("button", { name: /statistiche di andare · gerundio/ })).toBeVisible();
  expect(await picker.evaluate(el => Array.from(el.querySelectorAll("section,select,button")).every(n => n.scrollWidth <= n.clientWidth + 2))).toBe(true);
  await picker.getByRole("button", { name: "Azzera tutte le statistiche" }).click();
  await page.getByRole("button", { name: "Azzera tutto", exact: true }).click();
  await expect(picker.getByText(/Non hai ancora verificato/)).toBeVisible();
  expect(accountCalls).toEqual([]);
});

test("approved accounts persist independently across sessions and reset only their own results", async ({ page, browser }) => {
  const { openStudyFixture } = await import("../fixtures/conjugation-study-database");
  const fixture = await openStudyFixture();
  const second = await browser.newContext({ baseURL: "http://127.0.0.1:3100" });
  const api = "/api/studio/progressi";
  const headers = { origin: "http://127.0.0.1:3100" };
  const login = async (client: typeof page.request, { email, password }: { email: string; password: string }) => {
    expect((await client.post("/api/auth/learner-login", { headers, data: { email, password } })).status()).toBe(200);
  };
  try {
    const a = await fixture.identity("student"), b = await fixture.identity("student");
    expect((await page.request.get(api)).status()).toBe(401);
    await login(page.request, a);
    await login(second.request, b);
    await page.goto("/studia/coniugazioni");
    const picker = page.getByRole("dialog", { name: "Scegli verbi e tempi" });
    await picker.getByRole("checkbox", { name: "andare", exact: true }).check();
    if (page.viewportSize()!.width <= 736) await picker.getByRole("button", { name: "Scegli i tempi" }).click();
    for (const name of ["imperativo", "gerundio", "participio passato"]) {
      await picker.getByRole("checkbox", { name, exact: true }).check();
    }
    await picker.getByRole("button", { name: "Inizia lo studio" }).click();
    await page.getByLabel("andare · imperativo — Forma affermativa · tu").fill(" VAI ");
    await page.getByLabel("andare · imperativo — Forma negativa · tu").fill("vai");
    await page.getByLabel("andare · gerundio · Forma unica").fill("andando");
    await page.getByLabel("andare · participio passato · Forma unica").fill("andato");
    await page.getByRole("button", { name: "Verifica e mostra le risposte" }).click();
    await expect(page.getByRole("button", { name: /Dalla meno recente/ })).toHaveCount(4);
    const saved = await (await page.request.get(api)).json();
    const forms = { '["andare","gerundio",null,null]': "1", '["andare","participio passato",null,null]': "1" };
    expect(saved.history).toEqual({ ...forms, '["andare","imperativo","affirmative","tu"]': "1",
      '["andare","imperativo","negative","tu"]': "0" });
    const clear = { token: saved.token, action: { kind: "clear", scope: null } };
    expect((await second.request.post(api, { headers, data: clear })).status()).toBe(409);
    expect((await (await second.request.get(api)).json()).history).toEqual({});
    await second.clearCookies();
    await login(second.request, a);
    expect(await (await second.request.get(api)).json()).toEqual(saved);
    await page.reload();
    await picker.getByRole("button", { name: "Già studiati" }).click();
    await picker.getByRole("button", { name: /Dettagli di andare/ }).click();
    await picker.getByRole("button", { name: /statistiche di andare · imperativo/ }).click();
    await page.getByRole("button", { name: "Azzera", exact: true }).click();
    await expect(picker.getByText(/Statistiche azzerate per/)).toBeVisible();
    expect((await (await second.request.get(api)).json()).history).toEqual(forms);
    expect((await second.request.post(api, { headers, data: clear })).status()).toBe(409);
    await picker.getByRole("button", { name: "Azzera tutte le statistiche" }).click();
    await page.getByRole("button", { name: "Azzera tutto", exact: true }).click();
    await expect(picker.getByText(/Non hai ancora verificato/)).toBeVisible();
    expect((await (await second.request.get(api)).json()).history).toEqual({});
    await page.context().clearCookies();
    await login(page.request, b);
    const refreshed = page.waitForResponse(r => r.url().endsWith(api));
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    expect((await refreshed).status()).toBe(409);
    await fixture.db.query("update public.profiles set approval_status='suspended' where id=$1", [a.id]);
    expect((await second.request.get(api)).status()).toBe(403);
    expect((await second.request.post(api, { headers, data: clear })).status()).toBe(403);
  } finally {
    await second.close();
    await fixture.close();
  }
});
