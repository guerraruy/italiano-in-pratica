import { createClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { openTheoryExercise } from "../fixtures/theory-exercise";
import { readCatalog } from "@/lib/catalog/queries";
import { publishedExerciseHref } from "@/lib/theory/associations";
let fixture: Awaited<ReturnType<typeof openTheoryExercise>>;
beforeAll(async () => { fixture = await openTheoryExercise(); });
afterAll(async () => { await fixture?.close(); });
it("resolves real anonymous published queries without keys and omits withdrawn/archived targets", async () => {
  const client = createClient(process.env.TEST_SUPABASE_URL!, process.env.TEST_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false } });
  const catalog = await readCatalog(client, "congiuntivo-che-o-di-infinito");
  expect(publishedExerciseHref("congiuntivo-che-di-infinito", catalog)).toBe("/catalogo/congiuntivo-che-o-di-infinito/1");
  expect(JSON.stringify(catalog)).not.toMatch(/THEORY_PRIVATE|accepted_answers|explanation|correct_option_id/);
  for (const visibility of ["unpublished", "archived"]) {
    await fixture.db.query("update quiz_editions set visibility=$1 where id=$2", [visibility, fixture.edition]);
    expect(publishedExerciseHref("congiuntivo-che-di-infinito", await readCatalog(client, "congiuntivo-che-o-di-infinito"))).toBeNull();
  }
  expect((await client.from("revision_answer_keys").select("*")).error).not.toBeNull();
});
