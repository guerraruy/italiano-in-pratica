import { createClient } from "@supabase/supabase-js";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { readCatalog } from "@/lib/catalog/queries";
import { catalogCategories } from "@/lib/catalog/catalog";
const endpoint = process.env.TEST_SUPABASE_URL!;
const key = process.env.TEST_SUPABASE_PUBLISHABLE_KEY;
if (!key) throw new Error("Set TEST_SUPABASE_PUBLISHABLE_KEY to the local anonymous key.");
const url = new URL(process.env.TEST_DATABASE_URL ?? "http://invalid");
if (url.protocol !== "postgresql:" || url.hostname !== "127.0.0.1" || url.port !== "55422" || url.pathname !== "/postgres" || url.username !== "postgres" || url.search || url.hash) throw new Error("Use only the disposable local database.");
const db = new Client({ connectionString: url.href, ssl: false });
const client = createClient(endpoint, key, { auth: { persistSession: false, autoRefreshToken: false } });
const edition1 = "30000000-0000-4000-8000-000000000001";
const edition2 = "30000000-0000-4000-8000-000000000002";
beforeAll(async () => { await db.connect(); expect((await db.query("select slug from public.quizzes where id='20000000-0000-4000-8000-000000000001'")).rows).toEqual([{ slug: "ripasso-sintetico" }]); });
afterAll(async () => { await db.end(); });
describe("category-first catalog", () => {
  it("discovers three homogeneous categories with independently selectable versions and safe fields", async () => {
    const catalog = await readCatalog(client);
    // Preserve additional locally imported content; assert the known fixtures exactly.
    const seededCatalog = catalog.filter((quiz) => ["ripasso-sintetico", "pronomi", "articoli"].includes(quiz.slug));
    expect(seededCatalog).toHaveLength(3);
    const categories = catalogCategories(seededCatalog);
    expect(categories.map((category) => category.label)).toEqual(["Articoli", "Coniugazione dei verbi", "Pronomi personali — forme semplici"]);
    expect(categories.find((c) => c.id === "conjugation")!.quizzes[0].editions.map((e) => [e.number, e.questionCount])).toEqual([[1, 30], [2, 40]]);
    expect(categories.find((c) => c.id === "pronouns")!.quizzes[0].editions.map((e) => [e.number, e.questionCount])).toEqual([[1, 32], [2, 40]]);
    expect(categories.find((c) => c.id === "grammar:articoli")!.quizzes[0].editions.map((e) => e.number)).toEqual([1]);
    for (const marker of ["accepted_answers", "correct_option_id", "explanation", "import_origin", "edited_by", "prompt"]) expect(JSON.stringify(catalog)).not.toContain(marker);
  });
  it.each(["unpublished", "archived"])("hides %s editions without hiding an independent sibling", async (visibility) => {
    try {
      await db.query("update public.quiz_editions set visibility=$1 where id=$2", [visibility, edition1]);
      const catalog = await readCatalog(client, "ripasso-sintetico");
      expect(catalog[0].editions.map((e) => e.number)).toEqual([2]);
      expect((await client.from("quiz_editions").select("id").eq("id", edition1)).data).toEqual([]);
    } finally { await db.query("update public.quiz_editions set visibility='published' where id=$1", [edition1]); }
  });
  it("omits an empty category when all its versions are hidden", async () => {
    try {
      await db.query("update public.quiz_editions set visibility='unpublished' where id=any($1::uuid[])", [[edition1, edition2]]);
      expect(catalogCategories(await readCatalog(client)).map((c) => c.id)).not.toContain("conjugation");
    } finally { await db.query("update public.quiz_editions set visibility='published' where id=any($1::uuid[])", [[edition1, edition2]]); }
  });
  it("does not discover drafts, unknown categories, private keys or provenance", async () => {
    expect(await readCatalog(client, "missing")).toEqual([]);
    const drafts = await client.from("revision_questions").select("question_id").eq("revision_id", "40000000-0000-4000-8000-000000000003");
    expect(drafts.error).toBeNull(); expect(drafts.data).toEqual([]);
    for (const table of ["revision_answer_keys", "edition_revisions", "profiles", "attempts"]) expect((await client.from(table).select("*")).error).not.toBeNull();
  });
  it("translates provider failures into safe Italian errors", async () => {
    const failed = createClient(endpoint, key, { global: { fetch: async () => new Response('{"message":"PRIVATE_PROVIDER_DETAIL"}', { status: 400 }) } });
    await expect(readCatalog(failed)).rejects.toThrow("Non è stato possibile caricare la pagina.");
  });
});
