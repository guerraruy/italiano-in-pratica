import { beforeEach, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/authorization", () => ({ requireAdmin: vi.fn() }));
vi.mock("@/lib/admin/edition-lifecycle", () => ({ getEditionMetadata: vi.fn() }));
import { requireAdmin } from "@/lib/auth/authorization";
import { getEditionMetadata } from "@/lib/admin/edition-lifecycle";
import { AdminGroupCoverageExport } from "@/components/admin-group-coverage-export";
import { coverageIt as t } from "@/lib/strings/coverage-it";
const id = "30000000-0000-4000-8000-000000000001";
const limit = vi.fn();
beforeEach(() => {
  const chain = { select: () => chain, eq: () => chain, limit };
  vi.mocked(requireAdmin).mockResolvedValue({ client: { from: (table: string) => { expect(table).toBe("edition_revisions"); return chain; } } } as unknown as Awaited<ReturnType<typeof requireAdmin>>);
  vi.mocked(getEditionMetadata).mockResolvedValue({ category: "conjugation", active_revision_id: "published" } as Awaited<ReturnType<typeof getEditionMetadata>>);
  limit.mockResolvedValue({ data: [] });
});
it("offers published coverage without a draft or mutation capability", async () => {
  render(await AdminGroupCoverageExport({ id }));
  expect(screen.getByRole("button", { name: t.export })).toBeEnabled();
  expect(screen.getByRole("combobox", { name: t.source })).toHaveValue("published");
  expect(screen.queryByRole("option", { name: t.draft })).not.toBeInTheDocument();
});
it("distinguishes both available sources and defaults to the current publication", async () => {
  limit.mockResolvedValue({ data: [{ id: "draft" }] });
  render(await AdminGroupCoverageExport({ id }));
  expect(screen.getAllByRole("option").map(option => option.textContent)).toEqual([t.published, t.draft]);
  expect(screen.getByRole("combobox")).toHaveValue("published");
});
it("preserves draft-only exports", async () => {
  vi.mocked(getEditionMetadata).mockResolvedValue({ category: "conjugation", active_revision_id: null } as Awaited<ReturnType<typeof getEditionMetadata>>);
  limit.mockResolvedValue({ data: [{ id: "draft" }] });
  render(await AdminGroupCoverageExport({ id }));
  expect(screen.getByRole("combobox")).toHaveValue("draft");
});
it("omits unsupported groups", async () => {
  vi.mocked(getEditionMetadata).mockResolvedValue({ category: "pronouns" } as Awaited<ReturnType<typeof getEditionMetadata>>);
  expect(await AdminGroupCoverageExport({ id })).toBeNull();
  expect(limit).not.toHaveBeenCalled();
});
