import Link from "next/link";
import { it } from "@/lib/strings/it";

export default function HomePage() {
  return (
    <div className="max-w-2xl">
      <p className="mb-4 font-semibold text-emerald-800">{it.name}</p>
      <h1 className="text-4xl leading-tight font-semibold tracking-tight text-emerald-950 sm:text-6xl">
        {it.tagline}
      </h1>
      <p className="mt-6 max-w-xl text-lg leading-relaxed text-stone-600">{it.introduction}</p>
      <section aria-labelledby="disponibilita" className="mt-10 rounded-2xl border border-stone-200 bg-white p-6 sm:mt-12 sm:p-8">
        <span aria-hidden="true" className="mb-5 block h-1 w-10 rounded-full bg-emerald-700" />
        <h2 id="disponibilita" className="text-xl font-semibold text-stone-900">{it.catalog.title}</h2>
        <p className="mt-3 max-w-lg leading-relaxed text-stone-600">{it.catalog.description}</p>
        <Link href="/catalogo" className="action-primary mt-6">{it.catalog.navigation}</Link>
      </section>
    </div>
  );
}
