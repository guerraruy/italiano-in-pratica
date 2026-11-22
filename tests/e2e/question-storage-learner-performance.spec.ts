import { expect, test, type APIRequestContext, type APIResponse } from "@playwright/test";
import { randomUUID, createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { openTransportFixture } from "../fixtures/question-storage-admin-transport";
import { basicQuiz } from "../fixtures/import-schema";
import { distribution, filters, group, saveReport, verifyPerformanceOwnership } from "../fixtures/learner-performance";
import type { PublicAttempt } from "@/lib/attempts/public-attempt";

test.skip(!process.env.SQS08F2_PROJECT, "Exact disposable runner required");
const origin = "http://127.0.0.1:3100";
const forms: Record<string, string> = { io: "vado", tu: "vai", "lui/lei": "va", noi: "andiamo", voi: "andate", loro: "vanno" };

// Inspector is loopback-only, enabled solely by the exact performance config.
// This reads the actual handler process's OS lifetime high-water RSS; no heap profiler.
async function memoryReader() {
  const targets = await (await fetch("http://127.0.0.1:19229/json/list")).json();
  const socket = new WebSocket(targets[0].webSocketDebuggerUrl);
  await new Promise<void>((resolve, reject) => { socket.onopen = () => resolve(); socket.onerror = reject; });
  let id = 0;
  return { close: () => socket.close(), read: async () => {
    const requestId = ++id;
    const result = new Promise<{ pid: number; rss: number; maxRSS: number }>((resolve, reject) => {
      socket.onmessage = event => {
        const message = JSON.parse(String(event.data));
        if (message.id === requestId) {
          if (message.error || message.result.exceptionDetails) reject(Error("RSS observation failed"));
          else resolve(message.result.result.value);
        }
      };
    });
    socket.send(JSON.stringify({ id: requestId, method: "Runtime.evaluate", params: {
      expression: "({pid:process.pid,rss:process.memoryUsage().rss,maxRSS:process.resourceUsage().maxRSS*1024})", returnByValue: true,
    } }));
    return await result;
  } };
}

test("serial percentiles, handler RSS, bounded writer overlap and one shaped learner journey", async ({ playwright, page, context }) => {
  test.setTimeout(180000);
  verifyPerformanceOwnership();
  const f = await openTransportFixture();
  const db = f.db;
  await db.query("set statement_timeout='60s'; set lock_timeout='5s'");
  const memory = await memoryReader();
  const baseline = await memory.read();
  const report: Record<string, unknown> = { baseline, serial: {}, concurrent: {}, network: {} };
  const rss: unknown[] = [];
  const clients: APIRequestContext[] = [];
  const newClient = async () => {
    const c = await playwright.request.newContext({ baseURL: origin, extraHTTPHeaders: { origin } });
    clients.push(c); return c;
  };
  const sixClient = await newClient(), wideClient = await newClient(), filteredClient = await newClient();
  const read = async (response: APIResponse, status = 200, publicQuiz = false) => {
    expect(response.status()).toBe(status);
    const body = await response.body();
    expect(body.length).toBeLessThan(4 * 1024 * 1024);
    if (publicQuiz) expect(body.toString()).not.toMatch(/acceptedAnswers|accepted_answers|correctOptionId|correct_option_id|explanation|version_id|content_hash/);
    return body;
  };
  const start = async (client: APIRequestContext, wide = false, filtered = false) => {
    const r = await client.post("/api/attempts/start", { data: { editionId: group, filters: wide ? (filtered ? { verb: ["andare", "potere"] } : {}) : filters, attemptSize: wide ? 24 : "all", expectedCount: wide ? 24 : 6 } });
    const bytes = await read(r, 201, true); expect(bytes.length).toBeLessThanOrEqual(256 * 1024);
    const attempt: PublicAttempt = JSON.parse(bytes.toString());
    expect(attempt.questions).toHaveLength(wide ? 24 : 6);
    expect(new Set(attempt.questions.map(q => q.id)).size).toBe(attempt.questions.length);
    if (filtered) expect(attempt.questions.every(q => ["andare", "potere"].includes(q.metadata!.verb!))).toBe(true);
    if (!wide) expect(new Set(attempt.questions.map(q => q.metadata!.person)).size).toBe(6);
    return attempt;
  };
  const submit = async (client: APIRequestContext, attempt: PublicAttempt) => {
    const r = await client.post("/api/attempts/submit", { data: { envelope: attempt.envelope,
      answers: attempt.questions.map(q => ({ questionId: q.id, answer: forms[q.metadata!.person!] })) } });
    const result = JSON.parse((await read(r)).toString());
    expect(result).toMatchObject({ total: 6, attempted: 6, correct: 6, percentage: 100 });
  };
  const catalog = async (c: APIRequestContext) => { const body = await read(await c.get("/")); expect(body.toString()).toContain("Coniugazioni verbali"); };
  const prepare = async (c: APIRequestContext) => {
    const r = await c.post("/api/practice/prepare", { data: { editionId: group, filters } });
    expect(JSON.parse((await read(r, 200, true)).toString()).selectedCount).toBe(6);
  };
  const study = async (c: APIRequestContext) => {
    const r = await c.get("/api/studio/coniugazioni?verb=andare&tense=presente");
    const body = await read(r); expect(body.length).toBeLessThanOrEqual(256 * 1024);
    const data = JSON.parse(body.toString()); expect(data.tables[0].slots).toHaveLength(6);
    expect(body.toString()).not.toMatch(/prompt|explanation|potere|version_id|content_hash/);
  };
  let adminRevision = "";
  try {
    const counts = async () => (await db.query("select (select count(*) from public.attempts)::int attempts,(select count(*) from public.attempt_answers)::int answers")).rows[0];
    const before = await counts();
    const serial = report.serial as Record<string, unknown>;
    if (process.env.SQS08F2_SHAPED_ONLY !== "1") {
    const operations: Record<string, () => Promise<unknown>> = {
      catalog: () => catalog(sixClient),
      group: async () => { expect((await read(await sixClient.get("/catalogo/ripasso-sintetico/1"))).toString()).toContain("Filtri del test"); },
      verbs: async () => { const body = await read(await sixClient.get(`/api/practice/inventory?editionId=${group}&dimension=verb&prefix=a`), 200, true); expect(JSON.parse(body.toString()).values).toEqual(["andare"]); },
      tenses: async () => { const body = await read(await sixClient.get("/api/studio/coniugazioni?verb=andare")); expect(JSON.parse(body.toString()).tenses).toContain("presente"); },
      prepare: () => prepare(sixClient), start6: () => start(sixClient), start24: () => start(wideClient, true), start24Filtered: () => start(filteredClient, true, true), study: () => study(sixClient),
    };
    const attempts: PublicAttempt[] = [];
    for (const [name, operation] of Object.entries(operations)) {
      const ms: number[] = []; let firstMs = 0;
      for (let n = -5; n < 30; n++) {
        const began = performance.now(); const result = await operation(); const elapsed = performance.now() - began;
        if (name === "start6") attempts.push(result as PublicAttempt);
        if (n === -5) firstMs = elapsed;
        if (n >= 0) ms.push(elapsed);
      }
      serial[name] = { firstMs, ...distribution(ms) };
      rss.push({ operation: name, ...await memory.read() });
      saveReport("http", { ...report, rss });
      expect(distribution(ms).p95).toBeLessThan(2000);
    }
    const gradingMs: number[] = [];
    for (const [n, attempt] of attempts.entries()) {
      const began = performance.now(); await submit(sixClient, attempt);
      if (n >= 5) gradingMs.push(performance.now() - began);
    }
    serial.grading = distribution(gradingMs); expect(distribution(gradingMs).p95).toBeLessThan(2000);
    rss.push({ operation: "grading", ...await memory.read() });

    // One real two-question admin append, slowed after its receipt write only
    // in this owned disposable stack. Existing SQL deadline is unchanged (60s).
    try {
      await f.gate(true); const draft = await f.draft();
      adminRevision = draft.revisionId;
      await db.query(`create function private.qs_f2_delay() returns trigger language plpgsql set search_path='' as $$
        begin perform pg_advisory_xact_lock(8082001); perform pg_sleep(15); return new; end $$;
        create trigger qs_f2_delay after insert on private.import_batches for each row execute function private.qs_f2_delay()`);
      const questions = basicQuiz().questions;
      const writer = f.rpc("append", { revisionId: draft.revisionId, groupId: draft.groupId, generation: draft.generation, activeRevisionId: null, operationId: randomUUID(), action: "append", origin: "paste", filters: [], questions,
        rawSha256: createHash("sha256").update(JSON.stringify(questions)).digest("hex") }).then(r => r);
      const sleeping = async () => (await db.query("select count(*)::int n from pg_stat_activity a join pg_locks l on l.pid=a.pid where l.locktype='advisory' and l.classid=0 and l.objid=8082001 and l.granted and a.wait_event='PgSleep'")).rows[0].n === 1;
      for (let n = 0; n < 100 && !await sleeping(); n++) await delay(20);
      expect(await sleeping()).toBe(true);
      const samples: Record<string, number[]> = { catalog: [], prepare: [], start6: [], study: [], grading: [] };
      await Promise.all(Array.from({ length: 10 }, async () => {
        const c = await newClient();
        for (let round = 0; round < 3; round++) {
          let attempt: PublicAttempt;
          const ops: Record<string, () => Promise<unknown>> = { catalog: () => catalog(c), prepare: () => prepare(c), start6: async () => { attempt = await start(c); }, study: () => study(c), grading: () => submit(c, attempt!) };
          for (const [name, operation] of Object.entries(ops)) {
            expect(await sleeping()).toBe(true);
            const began = performance.now(); await operation(); samples[name].push(performance.now() - began);
            expect(await sleeping()).toBe(true); await delay(500);
          }
        }
      }));
      report.concurrent = Object.fromEntries(Object.entries(samples).map(([name, ms]) => [name, distribution(ms)]));
      saveReport("http", { ...report, rss });
      const written = await writer; expect(written.error).toBeNull(); expect(written.data.inserted).toBe(2);
      report.writer = { inserted: written.data.inserted, overlappingReaders: 10, learnerRequests: 150, delaySeconds: 15, committed: true };
      for (const ms of Object.values(samples)) expect(distribution(ms).p95).toBeLessThan(2000);
      expect((await db.query("select count(*)::int n from private.revision_question_memberships where revision_id=$1", [draft.revisionId])).rows[0].n).toBe(2);
      const admin = await newClient();
      expect((await admin.post("/api/auth/login", { data: { email: f.actor.email, password: f.actor.password } })).status()).toBe(200);
      const adminMs: number[] = [];
      for (let n = -5; n < 30; n++) {
        const began = performance.now();
        const response = await admin.post("/api/admin/scalable", { headers: { "x-admin-operation": "page" }, data: { revisionId: draft.revisionId, generation: written.data.generation } });
        const body = await read(response); expect(body.length).toBeLessThanOrEqual(512 * 1024);
        expect(JSON.parse(body.toString()).items).toHaveLength(2);
        if (n >= 0) adminMs.push(performance.now() - began);
      }
      serial.adminPage = distribution(adminMs); expect(distribution(adminMs).p95).toBeLessThan(2000);
      saveReport("http", { ...report, rss });
    } finally {
      await db.query("drop trigger if exists qs_f2_delay on private.import_batches; drop function if exists private.qs_f2_delay()");
    }
    rss.push({ operation: "overlap", ...await memory.read() });
    } else {
      // Resume only the still-missing measurements after a late harness failure.
      // Existing serial SQL/HTTP and overlap evidence is retained, not repeated.
      await f.gate(true); const draft = await f.draft(); adminRevision = draft.revisionId;
      const questions = basicQuiz().questions;
      const written = await f.invoke("append", { revisionId: draft.revisionId, groupId: draft.groupId, generation: draft.generation, activeRevisionId: null,
        operationId: randomUUID(), action: "append", origin: "paste", filters: [], questions,
        rawSha256: createHash("sha256").update(JSON.stringify(questions)).digest("hex") });
      const admin = await newClient();
      expect((await admin.post("/api/auth/login", { data: { email: f.actor.email, password: f.actor.password } })).status()).toBe(200);
      const ms: number[] = [];
      for (let n = -5; n < 30; n++) {
        const began = performance.now();
        const body = await read(await admin.post("/api/admin/scalable", { headers: { "x-admin-operation": "page" }, data: { revisionId: draft.revisionId, generation: written.generation } }));
        expect(body.length).toBeLessThanOrEqual(512 * 1024); expect(JSON.parse(body.toString()).items).toHaveLength(2);
        if (n >= 0) ms.push(performance.now() - began);
      }
      serial.adminPage = distribution(ms); expect(distribution(ms).p95).toBeLessThan(2000);
      rss.push({ operation: "adminPage", ...await memory.read() });
      saveReport("http", { ...report, rss });
    }

    // One 390px browser pass; APIRequestContext measurements above are unshaped.
    const cdp = await context.newCDPSession(page);
    await cdp.send("Network.enable");
    await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
    await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 150, downloadThroughput: 1600000 / 8, uploadThroughput: 1600000 / 8, connectionType: "cellular3g" });
    // CDP completion events do not wait for speculative Next.js prefetch streams
    // that may intentionally stay open after the required controls are usable.
    const requests = new Map<string, { path: string; method: string; started: number; status?: number; responseMs?: number; completedMs?: number; wireBytes?: number; failure?: string }>();
    cdp.on("Network.requestWillBeSent", e => { requests.set(e.requestId, {
      path: new URL(e.request.url).pathname.replace(/[a-f0-9]{8}-[a-f0-9-]{27,}/g, ":id"), method: e.request.method, started: e.timestamp,
    }); });
    cdp.on("Network.responseReceived", e => { const r = requests.get(e.requestId); if (r) { r.status = e.response.status; r.responseMs = (e.timestamp - r.started) * 1000; } });
    cdp.on("Network.loadingFinished", e => { const r = requests.get(e.requestId); if (r) { r.completedMs = (e.timestamp - r.started) * 1000; r.wireBytes = e.encodedDataLength; } });
    cdp.on("Network.loadingFailed", e => { const r = requests.get(e.requestId); if (r) r.failure = e.canceled ? "cancelled" : "failed"; });
    const usable: Record<string, number> = {};
    let began = performance.now(); await page.goto("/"); await expect(page.getByRole("link", { name: "Coniugazioni verbali", exact: true })).toBeVisible(); usable.catalogMs = performance.now() - began;
    await page.getByRole("link", { name: "Coniugazioni verbali", exact: true }).click();
    began = performance.now(); await page.locator('a[href="/catalogo/ripasso-sintetico/1"]').click();
    await expect(page.getByRole("button", { name: "Inizia il test", exact: true })).toBeEnabled(); usable.preparationMs = performance.now() - began;
    for (const [dimension, value] of [["Verbi", "andare"], ["Tempi verbali", "presente"]]) {
      const field = page.getByRole("group", { name: dimension, exact: true });
      await field.getByRole("checkbox", { name: "Tutti", exact: true }).uncheck(); await field.getByRole("checkbox", { name: value, exact: true }).check();
    }
    await expect(page.getByText("6 domande nel test.", { exact: true })).toBeVisible();
    const started = page.waitForResponse("**/api/attempts/start");
    began = performance.now(); await page.getByRole("button", { name: "Inizia il test", exact: true }).click();
    const attempt: PublicAttempt = await (await started).json(); await expect(page.getByRole("textbox")).toBeEditable(); usable.startMs = performance.now() - began;
    for (let n = 0; n < 6; n++) { const input = page.getByLabel(`La tua risposta alla domanda ${n + 1}`, { exact: true }); await input.fill(forms[attempt.questions[n].metadata!.person!]); await input.press("Enter"); }
    began = performance.now(); await page.getByRole("button", { name: "Correggi il test", exact: true }).click(); await expect(page.getByText("6 / 6 corrette", { exact: true })).toBeVisible(); usable.resultsMs = performance.now() - began;
    began = performance.now(); await page.goto("/studia/coniugazioni"); await page.getByLabel("Verbo", { exact: true }).selectOption("andare");
    await page.locator("summary").filter({ hasText: "tempi selezionati" }).click(); await page.getByRole("checkbox", { name: "presente", exact: true }).check();
    await page.getByRole("button", { name: "Studia i tempi selezionati" }).click(); await expect(page.getByRole("region", { name: "presente", exact: true }).getByRole("textbox")).toHaveCount(6); usable.studyMs = performance.now() - began;
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    // The contract also requests one shaped protected paging journey.
    await page.goto("/accedi"); await page.getByLabel("Indirizzo email").fill(f.actor.email); await page.getByLabel("Password", { exact: true }).fill(f.actor.password);
    await page.getByRole("button", { name: "Accedi", exact: true }).click(); await expect(page).toHaveURL("/admin");
    began = performance.now(); await page.goto(`/admin/bozze/${adminRevision}/modifica`);
    await expect(page.getByRole("heading", { name: "1. Completa: Vedo Luca e ___ saluto.", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Modifica domanda", exact: true }).first()).toBeEnabled();
    usable.adminPageMs = performance.now() - began;
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    report.network = { mbps: 1.6, latencyMs: 150, viewport: 390, cacheDisabled: true, usable, waterfall: [...requests.values()] };
    const finalMemory = await memory.read();
    const increment = finalMemory.maxRSS - baseline.rss;
    report.memory = { baseline, final: finalMemory, conservativePeakIncrementMiB: increment / 1024 / 1024 };
    expect(await counts()).toEqual(before);
    saveReport("http", { ...report, rss });
    expect(increment).toBeLessThanOrEqual(128 * 1024 * 1024);
  } finally { memory.close(); await f.close(); await Promise.all(clients.map(c => c.dispose())); }
});
