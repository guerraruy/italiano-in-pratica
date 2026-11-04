import { AsyncLocalStorage } from "node:async_hooks";
import { createHash, randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
vi.mock("server-only", () => ({}));
const context = new AsyncLocalStorage<SupabaseClient>();
vi.mock("@/lib/supabase/server", () => ({ createClient: () => context.getStore() ?? client }));
import { deleteGroup, getGroupDeletionPreview } from "@/lib/admin/group-deletion";
import { GET } from "@/app/api/admin/content-export/route";
import { openAdminAuthFixture } from "@/tests/fixtures/admin-auth";
import { basicQuiz, conjugationQuiz, pronounQuiz, expandedPool } from "@/tests/fixtures/import-schema";
import { saveImport, getDraftPreview } from "@/lib/admin/import";
import { publishDraft } from "@/lib/admin/publication";
import { createCorrection } from "@/lib/admin/revisions";
import { saveDraft } from "@/lib/admin/editor";
import { readExportZip } from "@/tests/fixtures/export-zip";
let fixture: Awaited<ReturnType<typeof openAdminAuthFixture>>, client: SupabaseClient;
const slugs: string[] = [];
async function setup(data = basicQuiz(), published = true) {
  data = structuredClone(data); data.quiz.slug = `export-${randomUUID()}`; slugs.push(data.quiz.slug);
  const saved = await saveImport(JSON.stringify(data), "new-edition", "paste"); if (!saved.success) throw Error("Fixture");
  const draft = await getDraftPreview(saved.id);
  if (published) expect(await publishDraft(saved.id, { version: draft.version, activeRevisionId: null })).toEqual({ success: true });
  return { id: saved.id, group: draft.editionId, data };
}
async function download() { const response = await GET(); expect(response.status).toBe(200); return { response, files: readExportZip(Buffer.from(await response.arrayBuffer())) }; }
async function fingerprint() {
  const tables = ["quizzes", "quiz_editions", "edition_revisions", "revision_questions", "revision_answer_keys", "profiles", "attempts", "attempt_answers", "account_approval_events", "edition_lifecycle_metadata", "auth.users", "auth.identities"];
  const rows = [];
  for (const table of tables) rows.push((await fixture.db.query(`select count(*)::int n, md5(coalesce(string_agg(j,E'\\n' order by j),'')) hash from (select to_jsonb(t)::text j from ${table} t) x`)).rows[0]);
  return rows;
}
beforeAll(async () => { fixture = await openAdminAuthFixture(); const admin = await fixture.identity(); client = fixture.client(); await client.auth.signInWithPassword(admin); });
afterAll(async () => {
  if (!fixture) return;
  try {
    await fixture.db.query("begin"); await fixture.db.query("set local session_replication_role='replica'");
    for (const table of ["revision_answer_keys", "revision_questions"]) await fixture.db.query(`delete from ${table} where revision_id in(select r.id from edition_revisions r join quiz_editions e on e.id=r.edition_id join quizzes q on q.id=e.quiz_id where q.slug=any($1))`, [slugs]);
    await fixture.db.query("delete from edition_revisions where edition_id in(select e.id from quiz_editions e join quizzes q on q.id=e.quiz_id where q.slug=any($1))", [slugs]);
    await fixture.db.query("delete from quiz_editions where quiz_id in(select id from quizzes where slug=any($1))", [slugs]);
    await fixture.db.query("delete from quizzes where slug=any($1)", [slugs]); await fixture.db.query("commit");
  } finally { await fixture.close(); }
});
it("exports all categories and every persisted field/ID, exact counts, hashes, valid JSON/ZIP; reads only educational stores and preserves every record", async () => {
  const a = await setup(), b = await setup(conjugationQuiz()), c = await setup(pronounQuiz());
  await client.from("quiz_editions").update({ display_name: "Nome descrittivo" }).eq("id", a.group);
  // Alter a draft AFTER original import, then publish: exported values must be persisted edits.
  const correction = await createCorrection(a.id, {}), d = await getDraftPreview(correction.id);
  d.data.questions[0].prompt = "Testo corretto: è già l’ora?";
  if (d.data.questions[0].type === "multiple-choice") { d.data.questions[0].correctOptionId = "b"; d.data.questions[0].options[1].text = "Opzione corretta persistita"; }
  d.data.questions[0].explanation = "Spiegazione persistita: così è.";
  d.data.edition.settings.questionSelection = "all-questions";
  expect((await saveDraft(correction.id, d.version, JSON.stringify(d.data))).success).toBe(true);
  const edited = await getDraftPreview(correction.id); expect(await publishDraft(correction.id, { version: edited.version, activeRevisionId: edited.activeRevisionId })).toEqual({ success: true });
  const anotherDraft = await createCorrection(correction.id, {}); expect(anotherDraft.id).not.toBe(correction.id);
  const before = await fingerprint();
  const queries = vi.spyOn(client, "from"); const { response, files } = await download();
  expect(new Set(queries.mock.calls.map(([table]) => table))).toEqual(new Set(["quiz_editions", "edition_revisions", "revision_questions", "revision_answer_keys"])); queries.mockRestore();
  expect(await fingerprint()).toEqual(before);
  expect(response.headers.get("cache-control")).toBe("private, no-store"); expect(response.headers.get("content-type")).toBe("application/zip"); expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  const manifest = JSON.parse(files.get("manifest.json")!.toString());
  const inventory = (await fixture.db.query("select id,active_revision_id from quiz_editions where visibility='published' order by id")).rows;
  expect(manifest.groups.map((g: { id: string; revisionId: string }) => ({ id: g.id, active_revision_id: g.revisionId }))).toEqual(inventory);
  expect(manifest.groupCount).toBe(inventory.length); expect(manifest.revisionCount).toBe(inventory.length); expect(files.size).toBe(inventory.length + 1);
  expect(manifest.categories.map((c: { id: string }) => c.id)).toEqual(expect.arrayContaining(["conjugation", "pronouns", "grammar:articoli"]));
  let count = 0;
  for (const group of manifest.groups) {
    const bytes = files.get(group.file)!; expect(createHash("sha256").update(bytes).digest("hex")).toBe(group.sha256);
    const content = JSON.parse(bytes.toString());
    const persisted = (await fixture.db.query("select q.*,k.correct_option_id,k.accepted_answers,k.explanation from revision_questions q join revision_answer_keys k using(revision_id,question_id) where q.revision_id=$1 order by q.position", [group.revisionId])).rows;
    expect(content.questions).toEqual(persisted.map(row => ({ id: row.question_id, position: row.position, type: row.type, prompt: row.prompt, metadata: row.metadata,
      ...(row.type === "multiple-choice" ? { options: row.options, correctOptionId: row.correct_option_id } : { acceptedAnswers: row.accepted_answers }), ...(row.explanation === null ? {} : { explanation: row.explanation }) })));
    const revision = (await fixture.db.query("select * from edition_revisions where id=$1", [group.revisionId])).rows[0];
    expect(content.revision).toMatchObject({ id: revision.id, number: revision.number, schemaVersion: revision.schema_version, title: revision.title, settings: revision.settings, filters: revision.filters });
    expect(content.group.id).toBe(group.id); expect(content.group.category).toBe(group.category); expect(content.questions.length).toBe(group.questionCount); count += group.questionCount;
    expect(bytes.toString()).not.toMatch(/edited_by|import_origin|fingerprint|incremental_imports|source_revision_id|password|access_token|refresh_token|@example.invalid/);
  }
  expect(manifest.questionCount).toBe(count); expect(manifest.categories.reduce((n: number, c: { questionCount: number }) => n + c.questionCount, 0)).toBe(count);
  const exported = JSON.parse(files.get(`groups/${a.group}.json`)!.toString()); expect(exported.revision.id).toBe(correction.id); expect(exported.group.displayName).toBe("Nome descrittivo");
  expect(exported.questions[0].prompt).toBe(d.data.questions[0].prompt); expect(exported.revision.settings.questionSelection).toBe("all-questions");
  expect(JSON.parse(files.get(`groups/${b.group}.json`)!.toString()).revision.settings).not.toHaveProperty("questionSelection");
  expect(files.has(`groups/${c.group}.json`)).toBe(true);
});
it("excludes draft-only, withdrawn and archived groups while exporting a pool beyond the API row cap without truncation", async () => {
  const draft = await setup(basicQuiz(), false), withdrawn = await setup(), archived = await setup();
  await client.from("quiz_editions").update({ visibility: "unpublished" }).eq("id", withdrawn.group);
  await client.from("quiz_editions").update({ visibility: "archived" }).eq("id", archived.group);
  const large = await setup(expandedPool(basicQuiz(), 510));
  const { files } = await download();
  for (const group of [draft.group, withdrawn.group, archived.group]) expect(files.has(`groups/${group}.json`)).toBe(false);
  const content = JSON.parse(files.get(`groups/${large.group}.json`)!.toString()); expect(content.questions).toHaveLength(1020);
  expect(content.questions.map((q: { id: string }) => q.id)).toEqual(large.data.questions.map(q => q.id));
}, 15000);
it.each([["guest", "approved"], ["student", "pending"], ["student", "approved"], ["student", "rejected"], ["student", "suspended"], ["admin", "pending"], ["admin", "rejected"], ["admin", "suspended"], ["revoked", "approved"]])("denies %s/%s at endpoint and through RLS with no attachment or keys", async (role, status) => {
  const denied = fixture.client();
  if (role !== "guest") {
    const identity = await fixture.identity(role === "revoked" ? "admin" : role, status); await denied.auth.signInWithPassword(identity);
    if (role === "revoked") await fixture.db.query("update auth.users set email_confirmed_at=null where id=$1", [identity.id]);
  }
  await context.run(denied, async () => {
    const response = await GET(); expect(response.status).toBe(role === "guest" ? 401 : 403);
    expect(response.headers.get("content-disposition")).toBeNull(); expect(response.headers.get("cache-control")).toContain("no-store");
    expect(await response.text()).not.toMatch(/acceptedAnswers|correctOptionId|explanation/);
    const keys = await denied.from("revision_answer_keys").select("*"); expect(keys.error || keys.data?.length === 0).toBeTruthy();
  });
});
it("fails safely on storage faults and observed module-shape failures, then recovers without a privileged fallback", async () => {
  for (const error of [new Error("private provider details"), new TypeError("exportPublishedContent is not a function")]) {
    const spy = vi.spyOn(client, "from").mockImplementationOnce(() => { throw error; });
    const response = await GET(); expect(response.status).toBe(503); expect(response.headers.get("content-disposition")).toBeNull();
    expect(await response.text()).not.toMatch(/provider|TypeError|is not a function/); spy.mockRestore();
  }
  await download();
});
it("rejects publication-inventory changes during pagination rather than serving a mixed export", async () => {
  const original = client.from.bind(client);
  const spy = vi.spyOn(client, "from"); let inventoryReads = 0;
  spy.mockImplementation((table: string) => {
    if (table === "quiz_editions" && ++inventoryReads === 2) {
      const chain = { select: () => chain, eq: () => chain, order: () => chain,
        range: () => Promise.resolve({ data: [], error: null }) };
      return chain as unknown as ReturnType<typeof client.from>;
    }
    return original(table);
  });
  try { const response = await GET(); expect(response.status).toBe(409); expect(response.headers.get("content-disposition")).toBeNull(); } finally { spy.mockRestore(); }
});

it("reports a retryable snapshot conflict when a real group deletion occurs after inventory but before its revision read", async () => {
  const target = await setup();
  const preview = await getGroupDeletionPreview(target.group);
  const original = client.from.bind(client);
  let deleted = false;
  const spy = vi.spyOn(client, "from").mockImplementation((table: string) => {
    if (table !== "edition_revisions") return original(table);
    let columns = "*";
    const filters: Array<[string, unknown]> = [];
    const chain = {
      select(value: string) { columns = value; return chain; },
      eq(column: string, value: unknown) { filters.push([column, value]); return chain; },
      async maybeSingle() {
        if (!deleted && filters.some(([column, value]) => column === "id" && value === target.id)) {
          deleted = true;
          await deleteGroup(target.group, { fingerprint: preview.fingerprint, confirmation: "ELIMINA" });
        }
        let query = original(table).select(columns);
        for (const [column, value] of filters) query = query.eq(column, value);
        return query.maybeSingle();
      },
    };
    return chain as unknown as ReturnType<typeof client.from>;
  });
  try {
    const response = await GET();
    expect(deleted).toBe(true); expect(response.status).toBe(409);
    expect(response.headers.get("content-disposition")).toBeNull();
    expect(await response.text()).toContain("Scarica nuovamente");
  } finally { spy.mockRestore(); }
  const { files } = await download();
  expect(files.has(`groups/${target.group}.json`)).toBe(false);
});
