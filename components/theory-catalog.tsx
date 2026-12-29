import type { TheoryIdentity } from "./use-theory-progress";
import Link from "@/components/page-link";
import { buildTheoryNavigation } from "@/lib/theory/navigation";
import { TheoryNavigation } from "./theory-navigation";
import type { Lesson } from "@/lib/theory/lessons";
import { theoryIt } from "@/lib/strings/theory-it";
import styles from "./theory-catalog.module.css";

export function TheoryCatalog({ lessons, identity = { source: "guest" } }: { lessons: Lesson[]; identity?: TheoryIdentity }) {
  return <section className={styles.page}>
    {lessons.length ? <TheoryNavigation identity={identity} nodes={buildTheoryNavigation(lessons)} /> : <>
      <h1 className="text-3xl font-semibold text-primary-ink">{theoryIt.title}</h1>
      <div className="mt-8 rounded-xl border border-stone-300 bg-white p-6">
        <p>{theoryIt.empty}</p><Link href="/esercizi" className="action-secondary mt-4">Vai al catalogo degli esercizi</Link>
      </div>
    </>}
  </section>;
}
