import "server-only";
import { createClient } from "@/lib/supabase/server";
import { primaryCategory } from "@/lib/quiz/exercise-family";
import type { QuestionMetadata } from "@/lib/quiz/metadata";
import { getPracticeFilters } from "@/lib/catalog/practice-filters";
import { missingReader, preparationSchema } from "@/lib/question-storage/retrieval";
import { practiceIt } from "@/lib/strings/practice-it";

/** Metadata only, through public RLS reads; no pool or selection algorithm in the browser. */
export async function getPracticeSetup(slug: string, number: number) {
  const client = await createClient();
  const fail = () => new Error(practiceIt.startError);
  const { data: quiz, error } = await client.from("quizzes").select("id,primary_category").eq("slug", slug).maybeSingle();
  if (error) throw fail();
  if (!quiz) return null;
  const { data: edition, error: editionError } = await client.from("quiz_editions")
    .select("id,active_revision_id").eq("quiz_id", quiz.id).eq("number", number).eq("visibility", "published").maybeSingle();
  if (editionError) throw fail();
  if (!edition) return null;
  const prepared = await client.rpc("qs_prepare", { target: edition.id });
  if (!prepared.error) {
    const parsed = preparationSchema.safeParse(prepared.data);
    if (!parsed.success) throw fail();
    const { dimensions, independentSize, publicationToken } = parsed.data;
    const subtopicRevision = independentSize && dimensions?.length === 1 && dimensions[0] === "subtopic" ? publicationToken : undefined;
    const simpleRevision = independentSize && dimensions?.length === 0 ? publicationToken : undefined;
    return { editionId: edition.id as string, subject: null, selective: { category: quiz.primary_category as string, subtopicRevision, simpleRevision } };
  }
  if (!missingReader(prepared.error)) throw fail();
  const { data: revision, error: revisionError } = await client.from("published_revisions")
    .select("settings,filters").eq("id", edition.active_revision_id).maybeSingle();
  if (revisionError || !revision) throw fail();
  const metadata: QuestionMetadata[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error: questionError } = await client.from("revision_questions").select("metadata")
      .eq("revision_id", edition.active_revision_id).order("position").range(offset, offset + 999);
    if (questionError || !data) throw fail();
    for (const row of data) metadata.push(row.metadata ?? {});
    if (data.length < 1000) break;
  }
  if (metadata.some((item) => primaryCategory(item) !== quiz.primary_category)) throw fail();
  const { subjects } = getPracticeFilters(metadata, revision.settings, revision.filters);
  return { editionId: edition.id as string, subject: subjects.length === 1 ? subjects[0] : null };
}
