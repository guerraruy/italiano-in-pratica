import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth/authorization";
import { questionSchemaV1, quizSchemaV1 } from "@/lib/validation/import-schema";
import { createExportZip, MAX_EXPORT_BYTES } from "@/lib/admin/export-zip";
import { contentExportIt as t } from "@/lib/strings/content-export-it";

export class ContentExportError extends Error {
  constructor(public readonly status: 409 | 413 | 503) { super(status === 409 ? t.conflict : status === 413 ? t.limit : t.unavailable); }
}
const groupSchema = z.object({ id: z.uuid(), quiz_id: z.uuid(), number: z.number().int(), display_name: z.string().nullable(),
  active_revision_id: z.uuid(), updated_at: z.string(),
  quizzes: z.object({ id: z.uuid(), slug: z.string(), title: z.string(), description: z.string().nullable(), level: z.string().nullable(), primary_category: z.string(), updated_at: z.string() }),
});
const revisionSchema = z.object({ id: z.uuid(), edition_id: z.uuid(), number: z.number().int(), schema_version: z.literal(1),
  title: z.string(), status: z.literal("published"), updated_at: z.string(), published_at: z.string(),
  settings: quizSchemaV1.shape.edition.shape.settings, filters: quizSchemaV1.shape.filters,
});
export async function exportPublishedContent() {
  const { client } = await requireAdmin();
  const fail = (): never => { throw new ContentExportError(503); };
  async function inventory() {
    const groups: z.infer<typeof groupSchema>[] = [];
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await client.from("quiz_editions")
        .select("id,quiz_id,number,display_name,active_revision_id,updated_at,quizzes!inner(id,slug,title,description,level,primary_category,updated_at)")
        .eq("visibility", "published").order("id").range(offset, offset + 999);
      const parsed = z.array(groupSchema).safeParse(data);
      if (error || !parsed.success) return fail();
      groups.push(...parsed.data);
      if (groups.length > 65534) throw new ContentExportError(413);
      if (parsed.data.length < 1000) return groups;
    }
  }
  const groups = await inventory();
  async function inconsistentSnapshot(): Promise<never> {
    // A group can disappear between the inventory and its revision/key reads.
    // Reauthorize before distinguishing observed concurrency from provider/data faults.
    await requireAdmin(client);
    if (JSON.stringify(await inventory()) !== JSON.stringify(groups)) throw new ContentExportError(409);
    return fail();
  }
  const files: Array<{ name: string; bytes: Buffer }> = [];
  const summaries: Array<{ id: string; revisionId: string; revisionNumber: number; category: string; questionCount: number; file: string; sha256: string }> = [];
  const revisions: Array<{ id: string; version: string }> = [];
  let totalBytes = 0;
  function addFile(name: string, document: unknown) {
    const bytes = Buffer.from(JSON.stringify(document, null, 2) + "\n", "utf8");
    totalBytes += bytes.length;
    if (totalBytes > MAX_EXPORT_BYTES) throw new ContentExportError(413);
    files.push({ name, bytes });
    return createHash("sha256").update(bytes).digest("hex");
  }
  for (const group of groups) {
    const { data, error } = await client.from("edition_revisions")
      .select("id,edition_id,number,schema_version,title,status,updated_at,published_at,settings,filters")
      .eq("id", group.active_revision_id).eq("edition_id", group.id).eq("status", "published").maybeSingle();
    const parsed = revisionSchema.safeParse(data);
    if (error) return fail();
    if (!parsed.success) return inconsistentSnapshot();
    const revision = parsed.data;
    revisions.push({ id: revision.id, version: revision.updated_at });
    const questions: Array<z.infer<typeof questionSchemaV1> & { position: number }> = [];
    const ids = new Set<string>(), positions = new Set<number>();
    // Page both stores by the same unique ID, then restore persisted order.
    for (let offset = 0; ; offset += 1000) {
      const [publicRows, privateRows] = await Promise.all([
        client.from("revision_questions").select("question_id,position,type,prompt,metadata,options").eq("revision_id", revision.id).order("question_id").range(offset, offset + 999),
        client.from("revision_answer_keys").select("question_id,type,correct_option_id,accepted_answers,explanation").eq("revision_id", revision.id).order("question_id").range(offset, offset + 999),
      ]);
      if (publicRows.error || privateRows.error) return fail();
      if (!publicRows.data || !privateRows.data || publicRows.data.length !== privateRows.data.length) return inconsistentSnapshot();
      for (let index = 0; index < publicRows.data.length; index++) {
        const row = publicRows.data[index], key = privateRows.data[index];
        if (row.question_id !== key.question_id || row.type !== key.type || ids.has(row.question_id)
          || !Number.isSafeInteger(row.position) || row.position < 0 || positions.has(row.position)) return inconsistentSnapshot();
        const question = questionSchemaV1.safeParse({ id: row.question_id, type: row.type, prompt: row.prompt, metadata: row.metadata,
          ...(row.type === "multiple-choice" ? { options: row.options, correctOptionId: key.correct_option_id } : { acceptedAnswers: key.accepted_answers }),
          ...(key.explanation === null ? {} : { explanation: key.explanation }),
        });
        if (!question.success) return inconsistentSnapshot();
        ids.add(row.question_id); positions.add(row.position);
        questions.push({ ...question.data, position: row.position });
      }
      // Bound accumulated pool memory as well as the final serialized artifact.
      if (Buffer.byteLength(JSON.stringify(questions), "utf8") > MAX_EXPORT_BYTES - totalBytes) throw new ContentExportError(413);
      if (publicRows.data.length < 1000) break;
    }
    if (!questions.length) return inconsistentSnapshot();
    questions.sort((a, b) => a.position - b.position);
    const filename = `groups/${group.id}.json`;
    const sha256 = addFile(filename, {
      format: "italiano-in-pratica/published-group", formatVersion: 1,
      group: { id: group.id, number: group.number, displayName: group.display_name, category: group.quizzes.primary_category,
        quiz: { id: group.quizzes.id, slug: group.quizzes.slug, title: group.quizzes.title, description: group.quizzes.description, level: group.quizzes.level } },
      revision: { id: revision.id, number: revision.number, schemaVersion: revision.schema_version, title: revision.title,
        publishedAt: revision.published_at, settings: revision.settings, filters: revision.filters },
      questions,
    });
    summaries.push({ id: group.id, revisionId: revision.id, revisionNumber: revision.number, category: group.quizzes.primary_category, questionCount: questions.length, file: filename, sha256 });
  }
  // Live reauthorization plus inventory/version checks: no cached sessions or
  // draft preference, and no silently truncated or mixed active revisions.
  await requireAdmin(client);
  if (JSON.stringify(await inventory()) !== JSON.stringify(groups)) throw new ContentExportError(409);
  for (const revision of revisions) {
    const { data, error } = await client.from("edition_revisions").select("status,updated_at").eq("id", revision.id).maybeSingle();
    if (error) return fail();
    if (!data || data.status !== "published" || data.updated_at !== revision.version) throw new ContentExportError(409);
  }
  const categories = [...new Set(summaries.map(g => g.category))].sort().map(id => ({ id,
    groupCount: summaries.filter(g => g.category === id).length,
    questionCount: summaries.filter(g => g.category === id).reduce((sum, g) => sum + g.questionCount, 0),
  }));
  addFile("manifest.json", { format: "italiano-in-pratica/published-content", formatVersion: 1, exportedAt: new Date().toISOString(),
    groupCount: summaries.length, revisionCount: summaries.length, categoryCount: categories.length,
    questionCount: summaries.reduce((sum, g) => sum + g.questionCount, 0), categories, groups: summaries,
  });
  return createExportZip(files);
}
