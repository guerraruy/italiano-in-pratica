import { requireAdmin } from "@/lib/auth/authorization";
import { getEditionMetadata } from "@/lib/admin/edition-lifecycle";
import { AdminCoverageExport } from "./admin-coverage-export";
import { coverageIt as t } from "@/lib/strings/coverage-it";

/** Read-only availability, independent of administrative mutation gates. */
export async function AdminGroupCoverageExport({ id }: { id: string }) {
  const { client } = await requireAdmin();
  const group = await getEditionMetadata(id);
  if (group.category !== "conjugation") return null;
  const { data, error } = await client.from("edition_revisions").select("id").eq("edition_id", id).eq("status", "draft").limit(2);
  if (error || !data) return <p role="alert">{t.unavailable}</p>;
  const sources: Array<"published" | "draft"> = [];
  if (group.active_revision_id) sources.push("published");
  if (data.length === 1) sources.push("draft");
  if (!sources.length) return <p role="status">{t.unavailable}</p>;
  return <AdminCoverageExport id={id} category={group.category} sources={sources} />;
}
