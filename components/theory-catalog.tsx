import Link from "next/link";
import type { Lesson } from "@/lib/theory/lessons";
import { theoryIt } from "@/lib/strings/theory-it";

export function TheoryCatalog({ lessons }: { lessons: Lesson[] }) {
  return <section className="mx-auto max-w-3xl">
    <h1 className="text-3xl font-semibold text-primary-ink">{theoryIt.title}</h1>
    <p className="mt-4 text-lg text-stone-700">{theoryIt.introduction}</p>
    {lessons.length ? <ul className="mt-8 space-y-5">{lessons.map(lesson => <li key={lesson.slug} className="rounded-xl border border-stone-300 bg-white p-5">
      <h2 className="text-xl font-semibold text-primary-ink">{lesson.title}</h2>
      {lesson.level && <p className="mt-2 text-sm font-medium">Livello {lesson.level}</p>}
      {lesson.summary && <p className="mt-3 text-stone-700">{lesson.summary}</p>}
      <Link href={`/teoria/${lesson.slug}`} className="action-secondary mt-4" aria-label={`${theoryIt.open}: ${lesson.title}`}>{theoryIt.open}</Link>
    </li>)}</ul> : <div className="mt-8 rounded-xl border border-stone-300 bg-white p-6">
      <p>{theoryIt.empty}</p><Link href="/" className="action-secondary mt-4">Vai al catalogo degli esercizi</Link>
    </div>}
  </section>;
}
