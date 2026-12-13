import Link from "@/components/page-link";
import { buildTheoryNavigation } from "@/lib/theory/navigation";
import { TheoryNavigation } from "./theory-navigation";
import type { Lesson } from "@/lib/theory/lessons";
import { theoryIt } from "@/lib/strings/theory-it";

export function TheoryCatalog({ lessons }: { lessons: Lesson[] }) {
  return <section className="mx-auto max-w-3xl">
    <h1 className="text-3xl font-semibold text-primary-ink">{theoryIt.title}</h1>
    {lessons.length ? <TheoryNavigation nodes={buildTheoryNavigation(lessons)} /> : <div className="mt-8 rounded-xl border border-stone-300 bg-white p-6">
      <p>{theoryIt.empty}</p><Link href="/" className="action-secondary mt-4">Vai al catalogo degli esercizi</Link>
    </div>}
  </section>;
}
