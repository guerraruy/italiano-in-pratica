import "server-only";
import { requireAdmin, AuthorizationError } from "@/lib/auth/authorization";
import { ImportError } from "@/lib/admin/import";
import { readCategorySettings } from "@/lib/categories/read";
import { categoryDisplay, categoryInputSchema } from "@/lib/categories/display";
import { categoryDisplayIt as t } from "@/lib/strings/category-display-it";
import { z } from "zod";

export async function getAdminCategories() {
  const { client } = await requireAdmin();
  try {
    const settings = await readCategorySettings(client);
    const ids = new Set<string>();
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await client.from("quizzes").select("primary_category").order("id").range(offset, offset + 999);
      if (error || !data) throw new Error();
      for (const row of data) ids.add(z.string().min(1).parse(row.primary_category));
      if (data.length < 1000) break;
    }
    return [...ids].sort().map(id => categoryDisplay(id, settings));
  } catch { throw new ImportError(t.unavailable, 503); }
}
export async function saveCategoryDisplay(input: unknown) {
  const { client } = await requireAdmin();
  const parsed = categoryInputSchema.safeParse(input);
  if (!parsed.success) throw new ImportError(t.invalid);
  const { id, title, description, version } = parsed.data;
  const { data, error } = await client.rpc("save_category_display", {
    target_category: id, public_title: title, public_description: description, expected_version: version,
  });
  if (error) {
    if (error.code === "42501") throw new AuthorizationError(403);
    if (["P0002", "23505"].includes(error.code)) throw new ImportError(t.conflict, 409);
    if (["22023", "23514"].includes(error.code)) throw new ImportError(t.invalid);
    throw new ImportError(t.unavailable, 503);
  }
  const token = z.iso.datetime({ offset: true }).safeParse(data);
  if (!token.success) throw new ImportError(t.unavailable, 503);
  return { id, title, description, version: token.data };
}
