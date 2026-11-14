import "server-only";
import { createClient } from "@/lib/supabase/server";
import { categorySettingSchema, type CategorySetting } from "./display";

export async function readCategorySettings(client: Awaited<ReturnType<typeof createClient>>): Promise<CategorySetting[]> {
  const result: CategorySetting[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await client.from("category_display_settings").select("category_id,title,description,updated_at")
      .order("category_id").range(offset, offset + 999);
    if (error || !data) throw new Error("Impossibile caricare le categorie.");
    for (const row of data) {
      const parsed = categorySettingSchema.safeParse(row);
      if (parsed.success) result.push(parsed.data);
      else throw new Error("Impossibile caricare le categorie.");
    }
    if (data.length < 1000) return result;
  }
}
export async function getPublicCategorySettings() {
  try { return await readCategorySettings(await createClient()); }
  catch { return []; } // Practice stays available before activation or during a metadata outage.
}
