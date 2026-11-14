import { z } from "zod";
import { primaryCategoryLabel } from "@/lib/quiz/exercise-family";
import { it } from "@/lib/strings/it";

export const categorySettingSchema = z.object({
  category_id: z.string().min(1), title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(1000), updated_at: z.iso.datetime({ offset: true }),
});
export type CategorySetting = z.infer<typeof categorySettingSchema>;
export type CategoryDisplay = { id: string; title: string; description: string; version: string | null };
export const categoryInputSchema = z.object({
  id: z.string().min(1).max(4096), title: z.string().trim().min(1).max(200), description: z.string().trim().max(1000),
  version: z.iso.datetime({ offset: true }).nullable(),
}).strict();
export function categoryDisplay(id: string, settings: CategorySetting[] = []): CategoryDisplay {
  const configured = settings.find(row => row.category_id === id);
  const descriptions = it.catalog.categoryDescriptions;
  return { id, title: configured?.title ?? primaryCategoryLabel(id),
    description: configured?.description ?? (Object.hasOwn(descriptions, id) ? descriptions[id as keyof typeof descriptions] : ""),
    version: configured?.updated_at ?? null };
}
