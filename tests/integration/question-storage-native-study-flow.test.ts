import { randomUUID } from "node:crypto";
import { expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { openDisposable } from "../../scripts/question-storage/tool";
import { studyQuestions } from "../fixtures/conjugation-study";
import { basicQuiz } from "../fixtures/import-schema";
import { metadataSchemaV1 } from "@/lib/validation/import-schema";
import { fixture, identity, call, generation, certify, certCall, publishInput } from "../fixtures/question-storage-publication";

// Persistent setup belongs only to the exact runner-owned acceptance invocation.
// Ordinary integration discovery registers a skipped test and opens no connection.
it.runIf(Boolean(process.env.SQS08E_PROJECT))("prepares certified native-only fixed-group content for composed learner acceptance", async () => {
  const f = { db: await openDisposable(process.env.TEST_DATABASE_URL!, process.env.SQS08E_PROJECT!) };
  try {
    await identity(f.db);
    const data = basicQuiz();
    // The opt-in performance fixture needs an unrelated complete verb so a
    // filtered 24 start is both feasible and narrower than a broad 24 start.
    const verbs = process.env.SQS08F2_PROJECT ? ["andare", "potere", "credere"] : ["andare", "potere"];
    const { questions, keys } = studyQuestions(verbs, ["presente", "gerundio", "participio passato", "imperativo"]);
    data.questions = questions.map(q => ({ id: q.question_id, type: "text-input", prompt: "Coniuga la forma sintetica richiesta.", metadata: metadataSchemaV1.parse(q.metadata),
      acceptedAnswers: keys.get(q.question_id)!, explanation: "Spiegazione sintetica riservata." }));
    // Several candidates for the same personal slots; selection must stay six.
    data.questions.push(...data.questions.slice(0, 6).map(q => ({ ...q, id: `${q.id}-alternativa` })));
    data.filters = [{ key: "verb", label: "Verbo", values: verbs },
      { key: "tense", label: "Tempo verbale", values: ["presente", "gerundio", "participio passato", "imperativo"] }];
    const source = await fixture(f.db, data, "conjugation");
    // Retain all synthetic seed rows. Finalize its complete legacy draft through
    // existing guards so the fixed destination has no competing editable draft.
    const groupId = "30000000-0000-4000-8000-000000000001";
    await f.db.query("update public.edition_revisions set status='published',published_at=now() where edition_id=$1 and status='draft'", [groupId]);
    const activeRevisionId = (await f.db.query("select active_revision_id from public.quiz_editions where id=$1", [groupId])).rows[0].active_revision_id;
    const begun = await call(f.db, "begin", { groupId, sourceId: source.revisionId, activeRevisionId, operationId: randomUUID() });
    let step = 0, complete = false;
    for (let n = 0; n < 10; n++) {
      const copied = await call(f.db, "copy", { revisionId: begun.revisionId, step, limit: 100 });
      step = copied.step;
      if (copied.state === "complete") { complete = true; break; }
    }
    expect(complete).toBe(true);
    const target: Parameters<typeof certify>[1] = { groupId, revisionId: begun.revisionId, generation: Number(await generation(f.db, begun.revisionId)), activeRevisionId };
    expect(await certify(f.db, target, 100)).toBe("complete");
    await certCall(f.db, "publish", publishInput(target));
    expect((await f.db.query("select backend,state from private.revision_storage where revision_id=$1", [target.revisionId])).rows[0]).toMatchObject({ backend: "versions", state: "ready" });
    expect((await f.db.query("select count(*)::int n from public.revision_questions where revision_id=$1", [target.revisionId])).rows[0].n).toBe(0);
    // A known unpublished native source for HTTP negative probes.
    await f.db.query("update public.quizzes set slug='native-study-unpublished' where id=(select quiz_id from public.quiz_editions where id=$1)", [source.groupId]);
  } finally { await f.db.end(); } // Whole synthetic stack is owned/removed by runner.
}, 60000);
