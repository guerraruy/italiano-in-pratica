import { randomUUID, createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { expect, it, vi } from "vitest";
import { z } from "zod";
import { openDisposable } from "../../scripts/question-storage/tool";
import { openTransportFixture } from "../fixtures/question-storage-admin-transport";
import { basicQuiz } from "../fixtures/import-schema";
vi.mock("server-only", () => ({}));
const auth = vi.hoisted(() => ({ actor: "" }));
// Only session lookup is substituted. The production caller, SDK, HTTP, SQL
// authorization and all mutations below are real on the owned synthetic stack.
vi.mock("@/lib/auth/authorization", () => ({ requireAdmin: async () => ({ user: { id: auth.actor } }) }));
import { nativeAdminRpc } from "@/lib/admin/scalable-transport";
import { certifyNativePage } from "@/lib/admin/scalable-publication";

// Never persist fixture DDL during ordinary test discovery, even with DB env set.
it.runIf(Boolean(process.env.SQS08F1_PROJECT))("verifies hoisted admin deadlines, rollback, abort survival, retry and learner progress", async () => {
  const observer = await openDisposable(process.env.TEST_DATABASE_URL!, process.env.SQS08F1_PROJECT!);
  const f = await openTransportFixture();
  auth.actor = f.actor.id;
  vi.stubEnv("SCALABLE_ADMIN_TRANSPORT_ENABLED", "1");
  const timings: Record<string, number> = {};
  const batch = (draft: { revisionId: string; groupId: string; generation: number }) => {
    const questions = basicQuiz().questions.map(q => ({ ...q, id: `${q.id}-${randomUUID()}` }));
    return { revisionId: draft.revisionId, groupId: draft.groupId, generation: draft.generation,
      activeRevisionId: null, operationId: randomUUID(), action: "append", origin: "paste",
      rawSha256: createHash("sha256").update(JSON.stringify(questions)).digest("hex"), questions, filters: [] };
  };
  async function sleeping() {
    const result = await observer.query("select a.pid from pg_stat_activity a join pg_locks l on l.pid=a.pid where l.locktype='advisory' and l.classid=0 and l.objid=8041001 and l.granted and a.wait_event='PgSleep'");
    return result.rows[0]?.pid as number | undefined;
  }
  async function waitFor(predicate: () => Promise<boolean>) {
    for (let n = 0; n < 100; n++) { if (await predicate()) return; await delay(10); }
    throw Error("Bounded deadline observation expired");
  }
  async function snapshot(revisionId: string, groupId: string) {
    const result: Record<string, unknown> = {};
    for (const table of ["revision_storage", "revision_question_memberships", "revision_filter_definitions", "revision_filter_values", "revision_validation", "certification_progress", "revision_validation_errors", "revision_summaries", "revision_inventory", "revision_slot_counts", "import_batches"]) {
      result[table] = (await observer.query(`select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text),'[]') rows from private.${table} t where revision_id=$1`, [revisionId])).rows[0].rows;
    }
    result.versions = (await observer.query("select coalesce(jsonb_agg(to_jsonb(q) order by version_id),'[]') rows from private.question_versions q where edition_id=$1", [groupId])).rows[0].rows;
    result.keys = (await observer.query("select coalesce(jsonb_agg(to_jsonb(k) order by k.version_id),'[]') rows from private.question_version_keys k join private.question_versions q using(version_id) where q.edition_id=$1", [groupId])).rows[0].rows;
    return result;
  }
  try {
    const settings = (await observer.query("select proconfig from pg_proc where oid='public.qs_admin_transport(uuid,text,jsonb)'::regprocedure")).rows[0].proconfig;
    expect(settings).toEqual(expect.arrayContaining(["statement_timeout=60s", "lock_timeout=5s"]));
    await f.gate(true);
    const draft = await f.draft();
    const first = await nativeAdminRpc("append", batch(draft), z.object({ generation: z.number(), inserted: z.literal(2) }));
    const target = { revisionId: draft.revisionId, groupId: draft.groupId, generation: first.generation };
    const certification = { revisionId: target.revisionId, generation: target.generation, activeRevisionId: null };
    const checkpoint = await certifyNativePage(certification);
    expect(checkpoint.step).toBeGreaterThan(0);
    const baseline = await snapshot(target.revisionId, target.groupId);
    // The only altered deadline is on this disposable copy. Inner routines keep
    // their original 60s settings. No role/database/provider setting is changed.
    await observer.query(`
      create table private.qs_deadline_delay(operation_id uuid primary key, seconds double precision not null);
      create function private.qs_deadline_delay() returns trigger language plpgsql set search_path='' as $$
      declare seconds double precision;
      begin
        select d.seconds into seconds from private.qs_deadline_delay d where operation_id=new.operation_id;
        if found then perform pg_advisory_xact_lock(8041001); perform pg_sleep(seconds); end if;
        return new;
      end $$;
      create trigger qs_deadline_delay after insert on private.import_batches for each row execute function private.qs_deadline_delay();
      alter function public.qs_admin_transport(uuid,text,jsonb) set statement_timeout='500ms';
      create function public.qs_deadline_cache_marker() returns boolean language sql as 'select true';
      revoke all on function public.qs_deadline_cache_marker() from public;
      grant execute on function public.qs_deadline_cache_marker() to service_role;
      notify pgrst,'reload schema';
    `);
    await waitFor(async () => !(await f.service.rpc("qs_deadline_cache_marker")).error);
    const input = batch(target);
    await observer.query("insert into private.qs_deadline_delay values($1,3)", [input.operationId]);
    const started = performance.now();
    const rpcInput = { actor_id: f.actor.id, operation: "append", input };
    const request = f.service.rpc("qs_admin_transport", rpcInput).abortSignal(AbortSignal.timeout(4000)).then(value => value);
    await waitFor(async () => Boolean(await sleeping()));
    const learnerStart = performance.now();
    const learner = await f.client().rpc("qs_catalog_page", { category: "conjugation", after_slug: "", after_number: 0 }).abortSignal(AbortSignal.timeout(1000));
    timings.learnerMs = performance.now() - learnerStart;
    expect(learner.error).toBeNull();
    expect(learner.data.groups.length).toBeGreaterThan(0);
    expect(await sleeping()).toBeTypeOf("number");
    const result = await request;
    timings.sqlTimeoutMs = performance.now() - started;
    expect(result.error?.code).toBe("57014");
    expect(timings.sqlTimeoutMs).toBeLessThan(1500);
    expect(await sleeping()).toBeUndefined();
    expect(await snapshot(target.revisionId, target.groupId)).toEqual(baseline);

    // Exercise the unchanged application error mapping against the real timeout.
    await expect(nativeAdminRpc("append", input, z.unknown())).rejects.toMatchObject({ status: 503 });
    expect(await snapshot(target.revisionId, target.groupId)).toEqual(baseline);

    // A client abort is a separate event: observe rather than assume SQL cancel.
    const controller = new AbortController();
    const aborted = f.service.rpc("qs_admin_transport", rpcInput).abortSignal(controller.signal).then(value => value);
    await waitFor(async () => Boolean(await sleeping()));
    controller.abort();
    expect((await aborted).error).not.toBeNull();
    const survivesAbort = Boolean(await sleeping());
    await waitFor(async () => !await sleeping());
    expect(await snapshot(target.revisionId, target.groupId)).toEqual(baseline);
    const resumed = await certifyNativePage(certification);
    expect(resumed.step).toBeGreaterThan(checkpoint.step);

    // Retry the exact original bytes/UUID after rollback; committed replay once.
    await observer.query("delete from private.qs_deadline_delay where operation_id=$1", [input.operationId]);
    const committed = await nativeAdminRpc("append", input, z.object({ generation: z.number(), inserted: z.literal(2), replayed: z.literal(false) }));
    const afterCommit = await snapshot(target.revisionId, target.groupId);
    expect(await f.invoke("append", input)).toMatchObject({ ...committed, replayed: true });
    expect(await snapshot(target.revisionId, target.groupId)).toEqual(afterCommit);
    expect((await observer.query("select count(*)::int n from private.revision_question_memberships where revision_id=$1", [target.revisionId])).rows[0].n).toBe(4);
    writeFileSync(join(tmpdir(), `iip-sqs08f1-${process.env.SQS08F1_PROJECT}.json`), JSON.stringify({
      ...timings, survivesAbort, productionStatementSeconds: 60, testStatementMs: 500,
      checkpointStep: checkpoint.step, resumedStep: resumed.step,
    }, null, 2), { mode: 0o600, flag: "wx" });
  } finally {
    await observer.query(`drop trigger if exists qs_deadline_delay on private.import_batches;
      drop function if exists private.qs_deadline_delay(); drop table if exists private.qs_deadline_delay;
      drop function if exists public.qs_deadline_cache_marker();
      alter function public.qs_admin_transport(uuid,text,jsonb) set statement_timeout='60s'; notify pgrst,'reload schema';`);
    await f.close();
    await observer.end();
    vi.unstubAllEnvs();
  }
}, 20000);
