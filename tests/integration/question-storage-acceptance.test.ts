import { performance } from "node:perf_hooks";
import type { Client } from "pg";
import { expect, it } from "vitest";
import { collectionPart, openReport, percentiles, personalTenses, resourceReader, verb } from "../fixtures/question-storage-acceptance";
import { connect, identity, draft, call, batch, certCall, publishInput } from "../fixtures/question-storage-publication";
import { validateIncrementalBatch } from "@/lib/validation/incremental-batch";
import { validateCertificationPage, type CertificationPage } from "@/lib/validation/revision-certification";
import { diagnoseAndApply, focusedCertificationRegressions, checkPageReplay } from "../fixtures/question-storage-remediation";

// Deliberately opt-in: the ordinary full suite must never create a capacity bank.
const remediation = process.env.SQS08_REMEDIATE === "1";
it.runIf(process.env.SQS08_ACCEPTANCE === "1" || remediation)("measures progressive dormant contracts and stops at the first safety or acceptance failure", async () => {
  const output = openReport(); const { report, save } = output;
  console.log(`Private S-QS-08 report: ${output.path}`);
  let db: Client | undefined, observer: Client | undefined, timer: ReturnType<typeof setInterval> | undefined;
  let stopping = "", pressureSamples = 0, previousSwap = 0;
  let readResource: ReturnType<typeof resourceReader>;
  let initialResource: ReturnType<ReturnType<typeof resourceReader>>;
  const guard = () => {
    if (performance.now() - output.started > 60 * 60_000) stopping ||= "Volume runtime budget exceeded (60 minutes).";
    if (stopping) throw new Error(stopping);
  };
  const sample = () => {
    const r = readResource();
    if (!Object.values(r).every(Number.isFinite)) throw new Error("Resource probe incomplete.");
    report.resources.push({ elapsedMs: performance.now() - output.started, ...r });
    const swap = r.swapIn + r.swapOut;
    pressureSamples = swap > previousSwap || r.psi10 >= 10 ? pressureSamples + 1 : 0; previousSwap = swap;
    if (r.availableKiB < 2 * 1024 ** 2 || r.oom > initialResource.oom || pressureSamples >= 3 || r.diskUsedPercent > 70 ||
      r.diskFreeKiB < 5 * 1024 ** 2 || initialResource.diskFreeKiB - r.diskFreeKiB > 5 * 1024 ** 2 ||
      initialResource.availableKiB - r.availableKiB > 4 * 1024 ** 2) stopping ||= "Resource safety budget reached.";
    save(); return r;
  };
  async function measured<T>(name: string, work: () => Promise<T>, details: Record<string, unknown> = {}) {
    guard(); const started = performance.now();
    try {
      const result = await work(); const ms = performance.now() - started;
      report.operations.push({ name, ms, ...details }); save(); guard();
      if (ms > 60_000) throw new Error(`${name}: outer statement exceeds 60-second budget.`);
      return { result, ms };
    } catch (error) {
      report.operations.push({ name, ms: performance.now() - started, ...details, errorCode: (error as { code?: string }).code ?? "acceptance" }); save(); throw error;
    }
  }
  async function roleQuery(role: "anon" | "authenticated" | "service_role", sql: string, parameters: unknown[] = []) {
    await db!.query("begin");
    try { await db!.query(`set local role ${role}`); return await db!.query(sql, parameters); }
    finally { await db!.query("rollback"); }
  }
  const originalState = async () => (await db!.query(`select table_name,md5(coalesce(string_agg(value,'' order by value),'')) fingerprint from (
    select 'questions' table_name,to_jsonb(q)::text value from public.revision_questions q union all
    select 'keys',to_jsonb(k)::text from public.revision_answer_keys k union all
    select 'attempts',to_jsonb(a)::text from public.attempts a union all
    select 'answers',to_jsonb(a)::text from public.attempt_answers a union all
    select 'profiles',to_jsonb(p)::text from public.profiles p) originals group by table_name order by table_name`)).rows;
  try {
    db = await connect(); observer = await connect(); await identity(db);
    // Function-local statement_timeout alone did not stop the measured outer
    // call at 60s. Enforce the unchanged deadline at the caller boundary too.
    await db.query("set statement_timeout='60s'");
    await db.query("set lock_timeout='5s'");
    readResource = resourceReader(); initialResource = readResource(); previousSwap = initialResource.swapIn + initialResource.swapOut;
    sample(); expect(initialResource.availableKiB).toBeGreaterThanOrEqual(5 * 1024 ** 2);
    const pid = (await db.query("select pg_backend_pid() pid")).rows[0].pid;
    timer = setInterval(() => {
      try { sample(); } catch { stopping ||= "Resource monitor failed."; }
      if (stopping) void observer!.query("select pg_cancel_backend($1)", [pid]).catch(() => {});
    }, 5000);
    const original = await originalState();
    const fks = (await db.query("select conname,pg_get_constraintdef(oid) definition,convalidated from pg_constraint where conrelid='public.attempt_answers'::regclass order by conname")).rows;
    for (const role of ["anon", "authenticated", "service_role"] as const) {
      await expect(roleQuery(role, "select * from private.question_version_keys")).rejects.toMatchObject({ code: "42501" });
      expect((await db.query("select has_function_privilege($1,'private.qs_publish(jsonb)','execute') allowed", [role])).rows[0].allowed).toBe(false);
    }
    await expect(db.query("select public.qs_begin_validation('{}')")).rejects.toMatchObject({ code: "55000" });
    report.checks.push("Real SQL roles deny raw keys/private publisher; operational validation wrapper stays closed."); save();
    const target = { ...await draft(db, "conjugation"), activeRevisionId: null as string | null };
    const lsn = (await db.query("select pg_current_wal_lsn() lsn")).rows[0].lsn;
    let previousVerbs = 0;
    for (const count of remediation ? [8, 157] : [2, 157, 1000]) {
      guard(); const resource = sample();
      if (count > 2 && resource.availableKiB < 5 * 1024 ** 2) throw new Error("Five GiB available-memory stage gate failed.");
      if (previousVerbs) {
        const forkStarted = performance.now();
        const progress = await call(db, "begin", { groupId: target.groupId, sourceId: target.revisionId,
          activeRevisionId: target.revisionId, operationId: crypto.randomUUID() });
        target.activeRevisionId = target.revisionId; target.revisionId = progress.revisionId;
        let step = progress.step;
        for (let pages = 0; pages < 200; pages++) {
          const copied = await measured("fork-page", () => call(db!, "copy", { revisionId: target.revisionId, step, limit: 1000 }), { questions: previousVerbs * 64 });
          if (copied.ms > 5000) throw new Error("Reference-copy page exceeds 5-second target.");
          step = copied.result.step;
          if (copied.result.state === "complete") break;
          if (pages === 199) throw new Error("Reference-copy page bound exhausted.");
        }
        report.operations.push({ name: "fork-total", questions: previousVerbs * 64, ms: performance.now() - forkStarted });
        if (performance.now() - forkStarted > 120_000) throw new Error("Reference fork exceeds 120-second target.");
        target.generation = Number((await db.query("select generation from private.revision_storage where revision_id=$1", [target.revisionId])).rows[0].generation);
      }
      for (let first = previousVerbs; first < count; first += 22) {
        const part = collectionPart(first, Math.min(first + 22, count));
        const started = performance.now(); const raw = JSON.stringify(part);
        const validated = validateIncrementalBatch(raw);
        expect(validated.success).toBe(true); if (!validated.success) throw new Error("Synthetic v1 batch rejected.");
        const input = batch(target, validated.data.questions, { filters: validated.data.filters, activeRevisionId: target.activeRevisionId });
        const imported = await measured("import", () => call(db!, "apply", input), { questions: part.questions.length, rawBytes: Buffer.byteLength(raw), bankTarget: count * 64 });
        target.generation = imported.result.generation;
        if (first === 0) {
          const replay = await call(db, "apply", input); expect(replay.replayed).toBe(true);
          expect(replay.generation).toBe(target.generation); report.checks.push("Exact committed append replay returns original generation.");
        }
        if (performance.now() - started > 10_000) throw new Error("Bounded import confirmation already exceeds 10-second administrative target.");
      }
      const originalDigest = remediation && !previousVerbs ? await diagnoseAndApply(db, target, output) : null;
      if (remediation && !previousVerbs) {
        await focusedCertificationRegressions(output);
        guard();
      }
      const certificationStart = performance.now();
      await measured("certification-begin", () => certCall(db!, "begin", {
        revisionId: target.revisionId, generation: target.generation, activeRevisionId: target.activeRevisionId,
      }), { questions: count * 64 });
      if (remediation && !previousVerbs) {
        await checkPageReplay(db, target);
        report.checks.push("Optimized certification rollback resumes identical page; committed exact receipt replay is a no-op."); save();
      }
      const maximumPages = Math.ceil((count * 64 * 2 + count + 20) / 500) + 20;
      let complete = false;
      for (let pageNumber = 0; pageNumber < maximumPages; pageNumber++) {
        const request = { revisionId: target.revisionId, generation: target.generation, limit: 500 };
        const read = await measured("certification-page", () => certCall(db!, "page", request), { questions: count * 64 });
        const page = read.result as CertificationPage;
        if (page.status !== "running") { expect(page.status).toBe("complete"); complete = true; break; }
        const errors = validateCertificationPage(page); expect(errors).toHaveLength(0);
        await measured("certification-attest", () => certCall(db!, "attest", { ...request, step: page.step, pageHash: page.pageHash, errors }),
          { questions: count * 64, phase: page.phase, units: page.items?.length });
        if (performance.now() - certificationStart > 300_000) throw new Error("Certification exceeds 300-second capacity target before expansion.");
      }
      expect(complete).toBe(true);
      report.operations.push({ name: "certification-total", questions: count * 64, ms: performance.now() - certificationStart }); save();
      const summary = (await db.query("select question_count,selected_all_count,complete from private.revision_summaries where revision_id=$1", [target.revisionId])).rows[0];
      expect(summary).toEqual({ question_count: String(count * 64), selected_all_count: String(count * 64), complete: true });
      if (originalDigest) {
        expect((await db.query("select content_digest from private.revision_summaries where revision_id=$1", [target.revisionId])).rows[0].content_digest).toEqual(originalDigest);
        report.checks.push("Original/optimized complete small-generation certification digests identical after normal invalidation and header restoration."); save();
      }
      const versionsBefore = (await db.query("select count(*) n from private.question_versions where edition_id=$1", [target.groupId])).rows[0].n;
      const published = await measured("publication", () => certCall(db!, "publish", publishInput(target)), { questions: count * 64 });
      expect((await db.query("select count(*) n from private.question_versions where edition_id=$1", [target.groupId])).rows[0].n).toBe(versionsBefore);
      if (published.ms >= 1000) throw new Error("Atomic publication exceeds 1-second target.");
      report.checks.push(`Certified/published ${count * 64} questions with exact manifest counts and no content duplication.`); save();

      const filters = { verb: [verb(0)], tense: [personalTenses[0]] };
      const normalFilters = { verb: [verb(0)], tense: personalTenses.slice(0, 4) };
      const operations = [
        { name: "catalog", role: "anon", sql: "select public.qs_catalog_page('conjugation') result", params: [] },
        { name: "verbs", role: "anon", sql: "select public.qs_inventory_page($1,'verb') result", params: [target.groupId] },
        { name: "prepare-filtered", role: "anon", sql: "select public.qs_prepare($1,$2,'24') result", params: [target.groupId, normalFilters] },
        { name: "prepare-broad", role: "anon", sql: "select public.qs_prepare($1,'{}','24') result", params: [target.groupId] },
        { name: "select-six", role: "service_role", sql: "select public.qs_select_attempt($1,$2,'\"all\"',$3,6) result", params: [target.groupId, filters, target.revisionId] },
        { name: "select-24", role: "service_role", sql: "select public.qs_select_attempt($1,$2,'24',$3,24) result", params: [target.groupId, normalFilters, target.revisionId] },
        { name: "admin-page", role: "authenticated", sql: "select public.qs_preview_page($1) result", params: [{ revisionId: target.revisionId, generation: target.generation, limit: 100 }] },
      ] as const;
      for (const operation of operations) {
        const samples: number[] = []; let maxBytes = 0;
        for (let repetition = 0; repetition < (remediation || count === 2 ? 1 : count === 157 ? 35 : 105); repetition++) {
          const result = await measured(operation.name, () => roleQuery(operation.role, operation.sql, [...operation.params]),
            { questions: count * 64, cache: repetition === 0 ? "cold-first" : repetition < 5 ? "warmup" : "warm" });
          const value = result.result.rows[0].result;
          maxBytes = Math.max(maxBytes, Buffer.byteLength(JSON.stringify(value)));
          if (operation.name !== "admin-page") expect(JSON.stringify(value)).not.toMatch(/acceptedAnswers|correctOptionId|explanation|version_id|content_hash/);
          if (operation.name === "select-six") {
            expect(value.questions).toHaveLength(6);
            expect(new Set(value.questions.map((q: { metadata: { person: string } }) => q.metadata.person)).size).toBe(6);
          }
          if (operation.name === "select-24") expect(value.questions).toHaveLength(24);
          if (repetition >= 5) samples.push(result.ms);
        }
        if (samples.length) {
          const stats = percentiles(samples); report.operations.push({ name: `${operation.name}-summary`, questions: count * 64, ...stats, maxBytes }); save();
          if (stats.p95 >= 1000) throw new Error(`${operation.name}: warm DB p95 exceeds 1-second target.`);
        }
        const plan = await roleQuery(operation.role, `explain (analyze,buffers,format json) ${operation.sql}`, [...operation.params]);
        report.plans.push({ name: operation.name, questions: count * 64, role: operation.role, context: "public wrapper; Function Scan alone is not index evidence", plan: plan.rows[0]["QUERY PLAN"] }); save();
      }
      const underlying = `select m.question_id,m.position from private.revision_question_memberships m where m.revision_id=$1
        and m.verb is not null and private.qs_hash(m.verb)=private.qs_hash($2) and m.verb=$2
        and private.qs_hash(m.tense)=private.qs_hash($3) and m.tense=$3 order by m.position`;
      report.plans.push({ name: "selected-membership-underlying", questions: count * 64, context: "owner, matching definer context; not invoker RLS", plan:
        (await db.query(`explain (analyze,buffers,format json) ${underlying}`, [target.revisionId, verb(0), personalTenses[0]])).rows[0]["QUERY PLAN"] });
      report.operations.push({ name: "storage", questions: count * 64, ...(await db.query(`select pg_database_size(current_database()) database_bytes,
        pg_wal_lsn_diff(pg_current_wal_lsn(),$1::pg_lsn)::text wal_bytes,
        (select sum(pg_total_relation_size(c.oid))::text from pg_class c where relnamespace='private'::regnamespace and relkind='r') private_bytes`, [lsn])).rows[0] }); save();
      expect(await originalState()).toEqual(original);
      expect((await db.query("select conname,pg_get_constraintdef(oid) definition,convalidated from pg_constraint where conrelid='public.attempt_answers'::regclass order by conname")).rows).toEqual(fks);
      report.checks.push(`Original legacy content/keys/profiles/attempts/answers and FKs exact after ${count * 64}.`); save();
      previousVerbs = count;
      console.log(`S-QS-08 stage ${count * 64} passed recorded database checks.`);
    }
    report.state = "measured-stages-complete";
  } catch (error) {
    report.state = "blocked";
    report.stop = stopping || (error instanceof Error && !('code' in error) ? error.message.split("\n")[0] : `SQL ${(error as { code?: string }).code ?? "unknown"}`);
    // Never print provider exceptions, SQL values or a protected failed assertion.
    throw new Error(`S-QS-08 stopped; inspect private report ${output.path}`);
  } finally {
    if (timer) clearInterval(timer);
    if (db) {
      try { await db.query("rollback"); } catch { /* Retain original stop. */ }
    }
    await db?.end(); await observer?.end(); save();
  }
}, 60 * 60_000);
