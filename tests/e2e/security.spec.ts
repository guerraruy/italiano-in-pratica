import { expect, test, type Page, type APIResponse } from "@playwright/test";
import { openSecurityFixture } from "../fixtures/security";
import { inspectBrowserArtifacts } from "../../scripts/security-assets.mjs";
import type { Response as BrowserResponse } from "@playwright/test";
import type { PublicAttempt } from "../../lib/attempts/public-attempt";
let f: Awaited<ReturnType<typeof openSecurityFixture>>;
const origin = "http://127.0.0.1:3100";
test.beforeAll(async () => { f = await openSecurityFixture(); });
test.afterAll(async () => { await f?.close(); });
async function login(page: Page, user: { email: string; password: string }, admin = false) {
  const r = await page.request.post(`/api/auth/${admin ? "login" : "learner-login"}`, { headers: { origin }, data: { email: user.email, password: user.password } });
  expect(r.status()).toBe(200);
}
function clean(body: string, markers = f.privateMarkers) {
  for (const marker of markers) for (const value of [marker, JSON.stringify(marker).slice(1, -1), encodeURIComponent(marker), Buffer.from(marker).toString("base64")]) {
    if (body.includes(value)) throw new Error("Protected fixture marker exposed");
  }
}
type Captured = { url: string; path: string; status: number; prefetch: boolean; rsc: boolean; replayed: boolean; body: string; error?: string };
function collectResponses(page: Page) {
  const pending: Promise<Captured>[] = [];
  const listener = (response: BrowserResponse) => {
    if (new URL(response.url()).origin !== origin || !/^text\/|javascript|json|xml/.test(response.headers()["content-type"] ?? "")) return;
    const capture = async (): Promise<Captured> => {
      const headers = await response.request().allHeaders();
      const record = { url: response.url(), path: new URL(response.url()).pathname, status: response.status(), prefetch: headers["next-router-prefetch"] === "1", rsc: headers.rsc === "1", replayed: false, body: "" };
      try { record.body = await response.text(); }
      catch {
        // Only a safe GET explicitly marked by Next is replayable. This API
        // request is separate from Page network events and is counted once.
        if (!record.prefetch || response.request().method() !== "GET") return { ...record, error: "Unreadable ordinary response" };
        const replay = await page.request.get(record.url, { headers, maxRedirects: 0 });
        expect(replay.status()).toBe(record.status);
        expect(replay.headers()["content-type"]).toBe(response.headers()["content-type"]);
        record.body = await replay.text(); record.replayed = true;
      }
      return record;
    };
    // Handle immediately, but retain every failure as a mandatory assertion.
    pending.push(capture().catch(() => ({ url: response.url(), path: new URL(response.url()).pathname, status: response.status(), prefetch: false, rsc: false, replayed: false, body: "", error: "Response inspection failed" })));
  };
  page.on("response", listener);
  return async () => {
    // Stop observation before taking the snapshot, so no late appended promise
    // can escape the final scan. HTTP status does not filter captured errors.
    page.off("response", listener);
    const records = await Promise.all(pending);
    for (const record of records) expect(record).not.toHaveProperty("error");
    return records;
  };
}
async function privateResponse(response: APIResponse, statuses = [200]) {
  expect(statuses).toContain(response.status());
  expect(response.headers()["cache-control"]).toContain("no-store");
  expect(response.headers()["cache-control"]).toContain("private");
  const vary = response.headers().vary?.toLowerCase();
  // Verify on-wire behavior: App Router renders replace the Proxy's Cookie
  // variation with framework dimensions. No-store/private is the isolation
  // contract; JSON handlers additionally retain Cookie/Origin variation.
  if (response.headers()["content-type"]?.includes("application/json")) {
    expect(vary).toContain("cookie"); expect(vary).toContain("origin");
  } else {
    expect(vary).toContain("rsc"); expect(vary).toContain("next-router-prefetch");
  }
  return response.text();
}
async function flight(page: Page, path: string, prefetch = false, statuses = [200]) {
  const r = await page.request.get(`${path}${path.includes("?") ? "&" : "?"}_rsc=security`, { headers: { RSC: "1", ...(prefetch ? { "Next-Router-Prefetch": "1" } : {}) } });
  expect(r.headers()["content-type"]).toContain("text/x-component");
  return privateResponse(r, statuses);
}

test("security: actual public HTML, Flight, network, errors, static assets and completion boundary", async ({ page, browser }, info) => {
  // Deliberately exposed only by a test interception, never an application
  // endpoint: prove the same collector and marker checker reject real bytes.
  const positivePath = "/__security-scanner-positive";
  const positiveContext = await browser.newContext();
  try {
    const positivePage = await positiveContext.newPage();
    await positivePage.route(`**${positivePath}`, route => route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ accepted: f.markers.accepted, explanation: f.markers.explanation, draft: f.markers.unpublished, admin: f.markers.admin, correctOptionId: f.markers.option, correct_option_id: f.markers.option }) }));
    const stopPositive = collectResponses(positivePage);
    await positivePage.goto(origin + positivePath);
    const positive = (await stopPositive()).find(r => r.path === positivePath)!;
    expect(positive).toBeDefined(); expect(positive.status).toBe(400);
    for (const marker of f.privateMarkers) {
      expect(positive.body).toContain(marker);
      expect(() => clean(positive.body, [marker])).toThrow("Protected fixture marker exposed");
    }
    expect(() => clean(f.markers.option)).not.toThrow();
  } finally { await positiveContext.close(); }
  const stop = collectResponses(page);
  let explicitHtml = 0, explicitFlight = 0;
  for (const path of ["/", "/privacy", "/catalogo/categorie/grammar%3Aarticoli", `/catalogo/${f.slug}/1`]) {
    await page.goto(path); await expect(page.getByRole("main")).toBeVisible();
    await page.waitForLoadState("networkidle");
    clean(await privateResponse(await page.request.get(path))); explicitHtml++;
    clean(await flight(page, path)); explicitFlight++;
  }
  const started = page.waitForResponse("**/api/attempts/start");
  await page.getByRole("button", { name: "Inizia il test", exact: true }).click();
  const response = await started; expect(response.status()).toBe(201);
  const attempt = await response.json() as PublicAttempt;
  clean(JSON.stringify(attempt));
  // The marker identifying an ordinary visible option is deliberately permitted.
  expect(JSON.stringify(attempt)).toContain(f.markers.option);
  expect(JSON.stringify(attempt)).not.toMatch(/correctOptionId|correct_option_id|acceptedAnswers|accepted_answers|explanation/);
  await page.waitForLoadState("networkidle");
  const records = await stop();
  for (const record of records) clean(record.body);
  clean(await page.content());
  const invalid = await page.request.post("/api/attempts/submit", { headers: { origin }, data: { envelope: attempt.envelope, answers: [] } });
  expect(invalid.status()).toBe(400); clean(await privateResponse(invalid, [400]));
  for (const path of [`/api/admin/drafts/${f.draft}`, `/api/admin/revisions/${f.revision}`, "/api/admin/content-export", `/api/admin/editions/${f.edition}/revisions`]) {
    const denied = await page.request.get(path); expect(denied.status()).toBe(401); clean(await privateResponse(denied, [401]));
  }
  clean(await flight(page, `/admin/bozze/${f.draft}`)); explicitFlight++;
  clean(await flight(page, `/catalogo/${f.slug}/999`, false, [200, 404])); explicitFlight++;
  const scanned = inspectBrowserArtifacts(f.privateMarkers);
  // Complete via the real UI; only now may the protected correction markers appear.
  for (const [index, q] of attempt.questions.entries()) {
    if (q.type === "text-input") await page.getByLabel(`La tua risposta alla domanda ${index + 1}`, { exact: true }).fill("risposta errata");
    else await page.locator(`input[type=radio][value='${f.markers.option}']`).check();
    if (index < attempt.questions.length - 1) await page.getByRole("button", { name: "Successiva", exact: true }).click();
  }
  await page.getByRole("button", { name: "Vai al riepilogo", exact: true }).click();
  const submitted = page.waitForResponse("**/api/attempts/submit");
  await page.getByRole("button", { name: "Conferma e invia il test", exact: true }).click();
  const completed = await submitted; expect(completed.status()).toBe(200);
  const result = await completed.json(); expect(result).toMatchObject({ correct: 1, total: 2 });
  expect(JSON.stringify(result)).toContain(f.markers.accepted);
  expect(JSON.stringify(result)).toContain(f.markers.explanation);
  clean(JSON.stringify(result), [f.markers.admin, f.markers.unpublished]);
  await expect(page.getByRole("heading", { name: "Correzioni", exact: true })).toBeVisible();
  await info.attach("security-exposure-counts", { body: JSON.stringify({ networkResponses: records.length, refetchedPrefetches: records.filter(r => r.replayed).length, directBodies: records.filter(r => !r.replayed).length, uniquePaths: new Set(records.map(r => r.path)).size, uniqueRequestSignatures: new Set(records.map(r => JSON.stringify([r.url, r.status, r.prefetch, r.rsc]))).size, prefetchResponses: records.filter(r => r.prefetch).length, statusCounts: records.reduce<Record<string, number>>((counts, r) => ({ ...counts, [r.status]: (counts[r.status] ?? 0) + 1 }), {}), networkPaths: [...new Set(records.map(r => r.path))], browserArtifacts: scanned.files, explicitHtml, explicitFlight, positiveControlMarkers: f.privateMarkers.length }), contentType: "application/json" });
});

test("security: independent students, account switching, logout/back and administrator cache isolation", async ({ page, browser }) => {
  const a = await f.identity("student"), b = await f.identity("student"), admin = await f.identity();
  const privateA = `Risposta personale A ${a.id}`, privateB = `Risposta personale B ${b.id}`;
  const savedA = await f.saved(a.id, privateA), savedB = await f.saved(b.id, privateB);
  const second = await browser.newContext({ locale: "it-IT" }); const bp = await second.newPage();
  try {
    await login(page, a); await login(bp, b);
    await page.goto(`/account/attivita/${savedA}`); await expect(page.getByText(privateA, { exact: true })).toBeVisible();
    await bp.goto(`/account/attivita/${savedB}`); await expect(bp.getByText(privateB, { exact: true })).toBeVisible();
    for (const [p, foreign, marker] of [[page, savedB, privateB], [bp, savedA, privateA]] as const) {
      for (const path of ["/account/attivita", "/account/progressi", `/account/attivita/${foreign}`]) {
        clean(await privateResponse(await p.request.get(path)), [marker]); clean(await flight(p, path), [marker]); clean(await flight(p, path, true), [marker]);
      }
    }
    await page.goto("/account");
    await page.getByRole("button", { name: "Esci", exact: true }).click();
    await expect(page).toHaveURL("/account/accedi");
    await page.goBack();
    await expect(page.getByText(privateA, { exact: true })).toHaveCount(0);
    clean(await flight(page, `/account/attivita/${savedA}`), [privateA, f.markers.explanation]);
    await login(page, b); await page.goto(`/account/attivita/${savedA}`);
    await expect(page.getByText("Tentativo non trovato.", { exact: true })).toBeVisible();
    clean(await page.content(), [privateA]);
    await f.db.query("update public.profiles set approval_status='pending' where id=$1", [b.id]);
    clean(await flight(bp, `/account/attivita/${savedB}`, true), [privateB, f.markers.explanation]);
    clean(await privateResponse(await bp.request.get(`/account/attivita/${savedB}`)), [privateB, f.markers.explanation]);
    await bp.goto(`/account/attivita/${savedB}`);
    await expect(bp.getByRole("main").getByRole("alert")).toContainText("attualmente approvato");
    await f.db.query("update public.profiles set approval_status='approved' where id=$1", [b.id]);
    await login(page, admin, true);
    const preview = await page.request.get(`/api/admin/drafts/${f.draft}`);
    expect(preview.status()).toBe(200); expect(await privateResponse(preview)).toContain(f.markers.unpublished);
    await page.goto(`/admin/bozze/${f.draft}`); await expect(page.getByRole("heading", { name: `1. ${f.markers.unpublished}`, exact: true })).toBeVisible();
    await flight(page, `/admin/bozze/${f.draft}`, true);
    await login(page, b);
    for (const path of [`/admin/bozze/${f.draft}`, `/admin/revisioni/${f.revision}`, "/admin/studenti", "/admin/importa"]) {
      clean(await privateResponse(await page.request.get(path))); clean(await flight(page, path)); clean(await flight(page, path, true));
    }
    await page.goto(`/admin/bozze/${f.draft}`); await expect(page.getByRole("heading", { name: `1. ${f.markers.unpublished}`, exact: true })).toHaveCount(0);
    await expect(page.getByRole("main").getByRole("alert")).toHaveText("Non hai i permessi per accedere all’amministrazione.");
  } finally { await second.close(); }
});

test("security: old browser sessions lose history/saving on suspension and erasure", async ({ page, context, browser }) => {
  const user = await f.identity("student"); const answer = `Risposta cancellabile ${user.id}`;
  const id = await f.saved(user.id, answer); await login(page, user);
  await page.goto(`/account/attivita/${id}`); await expect(page.getByText(answer, { exact: true })).toBeVisible();
  const attempt = await (await page.request.post("/api/attempts/start", { headers: { origin }, data: { editionId: f.edition, filters: {} } })).json() as PublicAttempt;
  await f.db.query("update public.profiles set approval_status='suspended' where id=$1", [user.id]);
  for (const path of ["/account/attivita", "/account/progressi", `/account/attivita/${id}`]) {
    clean(await privateResponse(await page.request.get(path)), [answer, f.markers.explanation]);
    clean(await flight(page, path), [answer, f.markers.explanation]);
  }
  const result = await page.request.post("/api/attempts/submit", { headers: { origin }, data: { envelope: attempt.envelope, answers: attempt.questions.map(q => ({ questionId: q.id, answer: q.type === "text-input" ? "errata" : f.markers.option })) } });
  expect(result.status()).toBe(200); expect(await result.json()).toMatchObject({ persistence: "ineligible" });
  expect((await f.db.query("select id from public.attempts where id=$1", [attempt.attemptId])).rows).toEqual([]);
  // Suspended users can freshly authorize their own erasure.
  const staleCookies = await context.cookies();
  const prepared = await page.request.post("/api/account/erase", { headers: { origin }, data: { action: "prepare", password: user.password, confirmation: "ELIMINA" } });
  expect(prepared.status()).toBe(200);
  expect((await page.request.post("/api/account/erase", { headers: { origin }, data: { action: "complete", confirmation: "ELIMINA" } })).status()).toBe(200);
  const stale = await browser.newContext();
  try {
    await stale.addCookies(staleCookies); const p = await stale.newPage();
    for (const path of ["/account", "/account/attivita", "/account/progressi", `/account/attivita/${id}`]) {
      clean(await privateResponse(await p.request.get(path)), [answer, f.markers.explanation]);
    }
    expect((await p.request.post("/api/auth/learner-login", { headers: { origin }, data: { email: user.email, password: user.password } })).status()).toBe(401);
    expect((await f.db.query("select id from public.profiles where id=$1", [user.id])).rows).toEqual([]);
  } finally { await stale.close(); }
});
