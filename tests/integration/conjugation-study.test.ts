import { createClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { openStudyFixture } from "@/tests/fixtures/conjugation-study-database";
import { readConjugationStudy } from "@/lib/study/read-conjugations";
import { studyAnswerStatus } from "@/lib/study/conjugations";
import { studyVerbs } from "@/tests/fixtures/conjugation-study";
import { startAttempt } from "@/lib/attempts/start";
import { newAnonymousSession } from "@/lib/attempts/envelope";
let fixture: Awaited<ReturnType<typeof openStudyFixture>>;
const service = () => createClient(process.env.TEST_SUPABASE_URL!, process.env.TEST_SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
beforeAll(async () => { fixture = await openStudyFixture(); });
afterAll(async () => { await fixture?.close(); });

it("anonymous catalog/availability reads contain no answers and expose all 81 synthetic published verbs", async () => {
  const data = await readConjugationStudy(fixture.client(), {}, service);
  expect(data.verbs).toHaveLength(81); expect(data.verbs).toEqual([...studyVerbs].sort((a,b) => a.localeCompare(b,"it")));
  expect(data.tables).toEqual([]); expect(data.tenses).toEqual([]);
  const available = await readConjugationStudy(fixture.client(), { verb: "potere" }, service);
  expect(available.tenses).not.toContain("imperativo"); expect(available.tables).toEqual([]);
  const draftOnly = "verbo-solo-bozza";
  await fixture.db.query("update edition_revisions set filters=filters || $1::jsonb where id=$2", [JSON.stringify([{ key: "other", values: [draftOnly] }]), fixture.draft]);
  expect(JSON.stringify(await readConjugationStudy(fixture.client(), {}, service))).not.toContain(draftOnly);
});
it("returns only the selected current conjugations, unions repeated slots and preserves all accepted variants", async () => {
  const data = await readConjugationStudy(fixture.client(), { verb: "andare", tenses: ["presente", "passato prossimo", "gerundio", "imperativo"] }, service);
  expect(data.tables.map(table => table.slots.length)).toEqual([6,6,1,4,4]);
  expect(data.tables[0].slots[0].acceptedAnswers).toEqual(["vado", "forma alternativa pubblicata"]);
  expect(data.tables[1].slots[0].acceptedAnswers).toEqual(["sono andato", "sono andata"]);
  expect(studyAnswerStatus(" SONO  ANDATA ", data.tables[1].slots[0].acceptedAnswers)).toBe("correct");
  expect(JSON.stringify(data)).not.toMatch(/STUDY_(DRAFT|SUPERSEDED|PRIVATE)|prompt|explanation|questionId|question_id|correctOption|revision|attempt|user|history/);
  expect(JSON.stringify(data)).not.toContain("applaudisco");
  expect(data.tables.flatMap(table => table.slots).every(slot => Object.keys(slot).sort().join() === "acceptedAnswers,person")).toBe(true);
});
it.each([{ editionId: "forged" }, { revisionId: "forged" }, { questionIds: ["forged"] }, { verb: "andare", tenses: ["non-pubblicato"] }, { verb: "verbo-solo-bozza" }])("rejects attempted arbitrary private selectors: %j", async input => {
  await expect(readConjugationStudy(fixture.client(), input, service)).rejects.toMatchObject({ status: 400 });
});
it("keeps anonymous direct key access and service table access denied, and quiz preparation key-free", async () => {
  expect((await fixture.client().from("revision_answer_keys").select("accepted_answers").eq("revision_id", fixture.revision)).error).not.toBeNull();
  expect((await service().from("revision_answer_keys").select("accepted_answers").eq("revision_id", fixture.revision)).error).not.toBeNull();
  const forgedRpc = await fixture.client().rpc("get_attempt_grading_items", { pinned_edition: fixture.edition, pinned_revision: fixture.revision, selected_questions: [fixture.questions[0].question_id] });
  expect(forgedRpc.error).not.toBeNull();
  const attempt = await startAttempt(fixture.client(), { editionId: fixture.edition, filters: { family: ["conjugation"], verb: ["andare"], tense: ["presente"] } }, newAnonymousSession());
  expect(attempt.questions).toHaveLength(6);
  expect(JSON.stringify(attempt)).not.toMatch(/acceptedAnswers|STUDY_PRIVATE_EXPLANATION|forma alternativa pubblicata/);
});
it("rejects withdrawal and a publication change between keys and final pointer recheck", async () => {
  await fixture.db.query("update quiz_editions set visibility='unpublished' where id=$1", [fixture.edition]);
  try { await expect(readConjugationStudy(fixture.client(), { verb: "andare", tenses: ["presente"] }, service)).rejects.toMatchObject({ status: 404 }); }
  finally { await fixture.db.query("update quiz_editions set visibility='published' where id=$1", [fixture.edition]); }
  const racingFactory = () => {
    const client = service();
    const original = client.rpc.bind(client);
    client.rpc = ((...args: Parameters<typeof client.rpc>) => {
      return Promise.resolve(original(...args)).then(async result => {
        await fixture.db.query("update quiz_editions set active_revision_id=$1 where id=$2", [fixture.superseded, fixture.edition]); return result;
      });
    }) as unknown as typeof client.rpc;
    return client;
  };
  try { await expect(readConjugationStudy(fixture.client(), { verb: "andare", tenses: ["presente"] }, racingFactory)).rejects.toMatchObject({ status: 409 }); }
  finally { await fixture.db.query("update quiz_editions set active_revision_id=$1 where id=$2", [fixture.revision, fixture.edition]); }
});
it("read-only study does not change content, users, attempts or history", async () => {
  async function fingerprint() {
    const values = [];
    for (const table of ["revision_questions", "revision_answer_keys", "edition_revisions", "quiz_editions", "profiles", "attempts", "attempt_answers"]) {
      values.push((await fixture.db.query(`select count(*)::int as count,md5(coalesce(string_agg(row_to_json(t)::text,'' order by row_to_json(t)::text),'')) as hash from ${table} t`)).rows[0]);
    }
    return values;
  }
  const before = await fingerprint();
  await readConjugationStudy(fixture.client(), { verb: "applaudire", tenses: ["presente", "congiuntivo presente"] }, service);
  await readConjugationStudy(fixture.client(), { verb: "andare", tenses: ["participio passato"] }, service);
  expect(await fingerprint()).toEqual(before);
});
