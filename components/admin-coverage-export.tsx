import { coverageIt as t } from "@/lib/strings/coverage-it";
export function AdminCoverageExport({ id, category }: { id: string; category: string }) {
  if (category !== "conjugation") return null;
  return <div className="space-y-3">
    <a href={`/api/admin/editions/${id}/coverage`} download className="action-secondary">{t.export}</a>
    <p>{t.exportHint}</p>
  </div>;
}
