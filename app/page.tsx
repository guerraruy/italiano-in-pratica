import { redirect } from "next/navigation";
import TheoryPage from "./teoria/page";

export const dynamic = "force-dynamic";

export default async function HomePage({ searchParams }: { searchParams: Promise<{ cursor?: string }> }) {
  // Preserve old exercise pagination bookmarks.
  const { cursor } = await searchParams;
  if (typeof cursor === "string" && cursor) redirect(`/esercizi?cursor=${encodeURIComponent(cursor)}`);
  return <TheoryPage />;
}
