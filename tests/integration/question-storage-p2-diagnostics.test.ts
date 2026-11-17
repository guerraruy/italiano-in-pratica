import { readFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import type { Client } from "pg";
import { expect, it } from "vitest";
import { collectionPart, openReport, resourceReader } from "../fixtures/question-storage-acceptance";
import { batch, call, certCall, connect, draft, identity, publishInput } from "../fixtures/question-storage-publication";
import { validateIncrementalBatch } from "@/lib/validation/incremental-batch";
import { validateCertificationPage, type CertificationPage } from "@/lib/validation/revision-certification";

// A separate opt-in cannot invoke the old 10k progression or generate 64k.
it.runIf(process.env.SQS08_P2_DIAGNOSTICS === "1")("bounds P2 certification diagnostics before any capacity generation", async () => {
  const output = openReport();
  const { report, save } = output;
  console.log(`Private P2 diagnostic report: ${output.path}`);
  let db: Client | undefined, observer: Client | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;
  let stop = "", pressure = 0, previousSwap = 0;
  const deadline = output.started + 10 * 60_000;
  const guard = () => {
    if (performance.now() >= deadline) stop ||= "Ten-minute diagnostic budget reached.";
    if (stop) throw new Error(stop);
  };
  async function measured<T>(name: string, work: () => Promise<T>, details: Record<string, unknown> = {}) {
    guard(); const start = performance.now();
    try {
      const value = await work(); const ms = performance.now() - start;
      report.operations.push({ name, ...details, ms }); save();
      if (ms >= 60_000) stop ||= "Individual SQL statement budget reached.";
      guard(); return value;
    } catch (error) {
      report.operations.push({ name, ...details, ms: performance.now() - start, errorCode: (error as { code?: string }).code ?? "diagnostic" });
      save(); throw error;
    }
  }
  try {
    db = await connect(); observer = await connect(); await identity(db);
    await db.query("set statement_timeout='60s'"); await db.query("set lock_timeout='5s'");
    const read = resourceReader(); const initial = read(); previousSwap = initial.swapIn + initial.swapOut;
    const sample = () => {
      const r = read();
      if (!Object.values(r).every(Number.isFinite)) throw new Error("Incomplete resource probe.");
      report.resources.push({ elapsedMs: performance.now() - output.started, ...r });
      const swap = r.swapIn + r.swapOut;
      pressure = swap > previousSwap || r.psi10 >= 10 ? pressure + 1 : 0; previousSwap = swap;
      if (r.availableKiB < 2 * 1024 ** 2 || r.oom > initial.oom || pressure >= 3 || r.diskUsedPercent > 70 ||
        r.diskFreeKiB < 5 * 1024 ** 2 || initial.diskFreeKiB - r.diskFreeKiB > 5 * 1024 ** 2 ||
        initial.availableKiB - r.availableKiB > 4 * 1024 ** 2) stop ||= "Resource safety threshold reached.";
      save(); guard(); return r;
    };
    expect(sample().availableKiB).toBeGreaterThanOrEqual(5 * 1024 ** 2);
    const pid = (await db.query("select pg_backend_pid() pid")).rows[0].pid;
    timer = setInterval(() => {
      try { sample(); } catch { stop ||= "Resource/deadline monitoring stopped diagnostics."; }
      if (stop) void observer!.query("select pg_cancel_backend($1)", [pid]).catch(() => {});
    }, 5000);
    const baselineSql = `select
      (select md5(coalesce(string_agg(to_jsonb(q)::text,'' order by revision_id,question_id),'')) from public.revision_questions q) questions,
      (select md5(coalesce(string_agg(to_jsonb(k)::text,'' order by revision_id,question_id),'')) from public.revision_answer_keys k) keys,
      (select md5(coalesce(string_agg(to_jsonb(a)::text,'' order by id),'')) from public.attempts a) attempts,
      (select md5(coalesce(string_agg(to_jsonb(a)::text,'' order by attempt_id,question_id),'')) from public.attempt_answers a) answers,
      (select md5(coalesce(string_agg(to_jsonb(p)::text,'' order by id),'')) from public.profiles p) profiles,
      (select md5(string_agg(row(conname,pg_get_constraintdef(oid),convalidated)::text,'' order by conname)) from pg_constraint where conrelid='public.attempt_answers'::regclass) constraints`;
    const baseline = (await db.query(baselineSql)).rows;
    const lsn = (await db.query("select pg_current_wal_lsn() lsn")).rows[0].lsn;
    const source = readFileSync("supabase/migrations/20261116000000_generation_bound_publication.sql", "utf8");
    const pageSql = /for row in\s+(with declarations as \([\s\S]*?limit cap\+1)\s+loop/.exec(source)?.[1];
    if (!pageSql) throw new Error("Exact certification page SQL not found.");
    const target = { ...await draft(db, "conjugation"), activeRevisionId: null as string | null };
    let previous = 0;
    for (const verbs of [8, 32]) {
      guard(); expect(sample().availableKiB).toBeGreaterThanOrEqual(5 * 1024 ** 2);
      if (previous) {
        const copy = await call(db, "begin", { groupId: target.groupId, sourceId: target.revisionId, activeRevisionId: target.revisionId, operationId: crypto.randomUUID() });
        target.activeRevisionId = target.revisionId; target.revisionId = copy.revisionId;
        let step = copy.step, done = false;
        for (let i = 0; i < 8; i++) {
          const r = await measured("fork-page", () => call(db!, "copy", { revisionId: target.revisionId, step, limit: 1000 }));
          step = r.step; if (r.state === "complete") { done = true; break; }
        }
        expect(done).toBe(true);
        target.generation = Number((await db.query("select generation from private.revision_storage where revision_id=$1", [target.revisionId])).rows[0].generation);
      }
      for (let first = previous; first < verbs; first += 22) {
        const parsed = validateIncrementalBatch(JSON.stringify(collectionPart(first, Math.min(first + 22, verbs))));
        expect(parsed.success).toBe(true); if (!parsed.success) throw new Error("Invalid synthetic batch.");
        const r = await measured("import", () => call(db!, "apply", batch(target, parsed.data.questions, { filters: parsed.data.filters, activeRevisionId: target.activeRevisionId })), { questions: parsed.data.questions.length });
        target.generation = r.generation;
      }
      const count = verbs * 64;
      // Exact loop SQL, substituted parameters only. Plans retain protected details privately.
      for (const phase of ["questions", "coverage"] as const) {
        const sql = pageSql.replaceAll("p.phase", `'${phase}'`).replaceAll("p.cursor", "$2::jsonb").replace(/\btarget\b/g, "$1::uuid").replace(/\bcap\b/g, "$3::integer");
        for (const cursor of phase === "questions" ? [null, Math.floor(count / 2)] : [null]) {
          const plan = await measured("plan-page", () => db!.query(`explain (analyze,buffers,verbose,settings,format json) ${sql}`, [target.revisionId, cursor === null ? null : JSON.stringify(cursor), 500]), { questions: count, phase, cursor });
          report.plans.push({ name: "exact-page-loop", questions: count, phase, cursor, context: "owner / actual definer SQL, not invoker RLS", plan: plan.rows[0]["QUERY PLAN"] }); save();
        }
      }
      const start = performance.now();
      await measured("cert-begin", () => certCall(db!, "begin", { revisionId: target.revisionId, generation: target.generation, activeRevisionId: target.activeRevisionId }), { questions: count });
      let complete = false;
      for (let i = 0; i < Math.ceil(count * 2 / 500) + 10; i++) {
        const request = { revisionId: target.revisionId, generation: target.generation, limit: 500 };
        const page = await measured("cert-page", () => certCall(db!, "page", request), { questions: count }) as CertificationPage;
        if (page.status !== "running") { expect(page.status).toBe("complete"); complete = true; break; }
        const zodStart = performance.now(); const errors = validateCertificationPage(page);
        report.operations.push({ name: "zod", questions: count, phase: page.phase, units: page.items?.length, ms: performance.now() - zodStart });
        expect(errors).toHaveLength(0);
        await measured("cert-attest", () => certCall(db!, "attest", { ...request, step: page.step, pageHash: page.pageHash, errors }), { questions: count, phase: page.phase, units: page.items?.length });
      }
      expect(complete).toBe(true);
      const total = performance.now() - start;
      report.operations.push({ name: "cert-total", questions: count, ms: total });
      expect((await db.query("select question_count,selected_all_count,complete from private.revision_summaries where revision_id=$1", [target.revisionId])).rows[0]).toEqual({ question_count: String(count), selected_all_count: String(count), complete: true });
      await measured("publication", () => certCall(db!, "publish", publishInput(target)), { questions: count });
      expect((await db.query(baselineSql)).rows).toEqual(baseline);
      report.checks.push(`Complete ${count} certification/manifest counts; original legacy content/history/profiles/FK fingerprints unchanged.`);
      report.operations.push({ name: "storage", questions: count, ...(await db.query(`select pg_database_size(current_database()) database_bytes,
        pg_wal_lsn_diff(pg_current_wal_lsn(),$1::pg_lsn)::text wal_bytes,
        (select sum(pg_total_relation_size(oid))::text from pg_class where relnamespace='private'::regnamespace and relkind='r') private_bytes`, [lsn])).rows[0] });
      previous = verbs; save();
      const questionMs = report.operations.filter(x => x.name === "cert-attest" && x.questions === count && x.phase === "questions").reduce((sum, x) => sum + Number(x.ms), 0);
      report.operations.push({ name: "projection-not-measurement", questions: count, total64kMs: total * 64000 / count, questionAttest64kMs: questionMs * 64000 / count }); save();
      // Gate fails conservatively; no capacity generation lives in this test.
      if (verbs === 32 && (total * 64000 / count > 300_000 || questionMs * 64000 / count > 300_000)) {
        report.state = "blocked"; report.stop = "Small certification cost projects above 300s; inspect retained exact plans before separate correction approval.";
        break;
      }
    }
    if (report.state === "running") {
      report.state = "diagnostics-complete-awaiting-plan-review";
      report.stop = "No automatic 64k generation; combine measured plans with recorded 10k risk before capacity approval gate.";
    }
    sample(); save();
  } catch (error) {
    report.state = "blocked";
    report.stop = stop || `Diagnostic failure (${(error as { code?: string }).code ?? "assertion"}); inspect private evidence.`;
    save(); throw new Error(`P2 diagnostics stopped; private report: ${output.path}`);
  } finally {
    if (timer) clearInterval(timer);
    try { await db?.query("rollback"); } catch { /* Retain original failure. */ }
    await db?.end(); await observer?.end(); save();
  }
}, 10 * 60_000);
