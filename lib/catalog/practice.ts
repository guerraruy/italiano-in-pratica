import "server-only";
import { createClient } from "@/lib/supabase/server";
import { FILTER_KEYS } from "@/lib/quiz/metadata";
import type { PracticeFilter } from "@/lib/attempts/public-attempt";
import { practiceIt } from "@/lib/strings/practice-it";

/** Metadata only, through public RLS reads; no pool or selection algorithm in the browser. */
export async function getPracticeSetup(slug: string, number: number) {
  const client = await createClient();
  const fail = () => new Error(practiceIt.startError);
  const { data: quiz, error } = await client.from("quizzes").select("id").eq("slug", slug).maybeSingle();
  if (error) throw fail();
  if (!quiz) return null;
  const { data: edition, error: editionError } = await client.from("quiz_editions")
    .select("id,active_revision_id").eq("quiz_id", quiz.id).eq("number", number).eq("visibility", "published").maybeSingle();
  if (editionError) throw fail();
  if (!edition) return null;
  const values = new Map(FILTER_KEYS.map((key) => [key, new Set<string>()]));
  for (let offset = 0; ; offset += 1000) {
    const { data, error: questionError } = await client.from("revision_questions").select("metadata")
      .eq("revision_id", edition.active_revision_id).order("position").range(offset, offset + 999);
    if (questionError || !data) throw fail();
    for (const row of data) for (const key of FILTER_KEYS) {
      const value = row.metadata?.[key];
      if (typeof value === "string" && value.trim()) values.get(key)!.add(value);
    }
    if (data.length < 1000) break;
  }
  const filters: PracticeFilter[] = FILTER_KEYS.flatMap((key) => {
    const available = [...values.get(key)!];
    return available.length ? [{ key, label: practiceIt.filters[key], values: available }] : [];
  });
  return { editionId: edition.id as string, filters };
}
