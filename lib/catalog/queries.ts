import "server-only";
import { selectiveCatalog } from "@/lib/question-storage/catalog";
import { createClient } from "@/lib/supabase/server";
import type { CatalogQuiz, CatalogEdition } from "./catalog";
import { it } from "@/lib/strings/it";

// Explicit public fields only. No full revisions, prompts, answers or provenance.
// Pagination avoids PostgREST's row cap silently truncating counts/categories.
export async function readCatalog(client: Awaited<ReturnType<typeof createClient>>, slug?: string, number?: number): Promise<CatalogQuiz[]> {
  try { const selective = await selectiveCatalog(client, slug, number); if (selective) return selective; } catch { throw new Error(it.error.description); }
  const quizzes: CatalogQuiz[] = [];
  for (let offset = 0; ; offset += 100) {
    let query = client.from("quizzes").select("id,slug,title,description,level,catalog_metadata,primary_category").order("slug").range(offset, offset + 99);
    if (slug) query = query.eq("slug", slug);
    const { data, error } = await query;
    if (error || !data) throw new Error(it.error.description);
    for (const quiz of data) {
      const { data: rows, error: editionError } = await client.from("quiz_editions")
        .select("id,number,active_revision_id,display_name").eq("quiz_id", quiz.id).eq("visibility", "published").order("number");
      if (editionError || !rows) throw new Error(it.error.description);
      const editions: CatalogEdition[] = [];
      for (const edition of rows) {
        const { data: revision, error: revisionError } = await client.from("published_revisions")
          .select("id,title").eq("id", edition.active_revision_id).eq("edition_id", edition.id).maybeSingle();
        if (revisionError) throw new Error(it.error.description);
        if (!revision) continue;
        let questionCount = 0;
        const categories = new Set<string>();
        for (let position = 0; ; position += 1000) {
          const { data: questions, error: questionError } = await client.from("revision_questions")
            .select("metadata").eq("revision_id", revision.id).order("position").range(position, position + 999);
          if (questionError || !questions) throw new Error(it.error.description);
          questionCount += questions.length;
          for (const question of questions) {
            const category = question.metadata?.category;
            if (typeof category === "string" && category.trim()) categories.add(category);
          }
          if (questions.length < 1000) break;
        }
        if (!questionCount) continue;
        editions.push({ number: edition.number, title: revision.title, displayName: edition.display_name, questionCount, categories: [...categories] });
      }
      if (editions.length) quizzes.push({
        primaryCategory: quiz.primary_category, slug: quiz.slug, title: quiz.title, description: quiz.description, level: quiz.level,
        topic: typeof quiz.catalog_metadata?.topic === "string" && quiz.catalog_metadata.topic.trim() ? quiz.catalog_metadata.topic : null,
        categories: [...new Set(editions.flatMap((edition) => edition.categories))], editions,
      });
    }
    if (data.length < 100) break;
  }
  return quizzes;
}
export async function getCatalog(slug?: string, number?: number) { return readCatalog(await createClient(), slug, number); }
