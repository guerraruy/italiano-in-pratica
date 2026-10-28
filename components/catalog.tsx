import Link from "next/link";
import { categoryLabel, editionLabel, filterCatalog, filterValues, type CatalogQuiz, type CatalogFilters } from "@/lib/catalog/catalog";
import { it } from "@/lib/strings/it";

export function QuizDescription({ quiz }: { quiz: CatalogQuiz }) {
  return <>
    {quiz.description && <p className="mt-3 leading-relaxed text-stone-600">{quiz.description}</p>}
    <ul className="mt-4 flex flex-wrap gap-2 text-sm text-emerald-950" aria-label="Informazioni sul test">
      {quiz.level && <li className="rounded-lg bg-emerald-50 px-3 py-2">{it.catalog.level} {quiz.level}</li>}
      {quiz.topic && <li className="rounded-lg bg-stone-100 px-3 py-2">{it.catalog.topic}: {quiz.topic}</li>}
      {quiz.categories.map((category) => <li key={category} className="rounded-lg bg-stone-100 px-3 py-2">{categoryLabel(category)}</li>)}
    </ul>
  </>;
}
export function EditionLinks({ quiz }: { quiz: CatalogQuiz }) {
  return <ul className="mt-5 grid gap-3">
    {quiz.editions.map((edition) => <li key={edition.number}>
      <Link className="action-secondary w-full flex-col items-start gap-1 text-left" href={`/catalogo/${quiz.slug}/${edition.number}`}>
        <span>{editionLabel(edition)}</span>
        <span className="text-sm font-normal text-stone-600">{edition.questionCount} {it.catalog.questions}</span>
      </Link>
    </li>)}
  </ul>;
}
export function Catalog({ quizzes, filters }: { quizzes: CatalogQuiz[]; filters: CatalogFilters }) {
  const visible = filterCatalog(quizzes, filters);
  return <>
    <h1 className="text-4xl font-semibold tracking-tight text-emerald-950">{it.catalog.title}</h1>
    <p className="mt-4 text-lg text-stone-600">{it.catalog.description}</p>
    {quizzes.length > 0 && <form action="/catalogo" className="mt-8 rounded-2xl border border-stone-200 bg-white p-5">
      <fieldset><legend className="font-semibold text-emerald-950">{it.catalog.filters}</legend>
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          {(["level", "topic", "category"] as const).map((key) => {
            const values = filterValues(quizzes, key);
            if (!values.length) return null;
            return <div key={key} className="min-w-0"><label htmlFor={key} className="block font-medium">{it.catalog[key]}</label>
              <select id={key} name={key} defaultValue={filters[key] ?? ""} className="mt-2 min-h-11 w-full rounded-lg border border-stone-400 bg-white px-3 py-2">
                <option value="">{it.catalog.all}</option>
                {filters[key] && !values.includes(filters[key]) && <option value={filters[key]}>{filters[key]}</option>}
                {values.map((value) => <option key={value} value={value}>{key === "category" ? categoryLabel(value) : value}</option>)}
              </select></div>;
          })}
        </div>
      </fieldset>
      <div className="mt-5 flex flex-wrap gap-3"><button className="action-primary" type="submit">{it.catalog.apply}</button><Link href="/catalogo" className="action-secondary">{it.catalog.clear}</Link></div>
    </form>}
    {!visible.length ? <div role="status" className="mt-8 rounded-2xl border border-stone-200 bg-white p-6">
      <h2 className="text-xl font-semibold">{it.catalog.empty}</h2>
      <p className="mt-3 text-stone-600">{quizzes.length ? it.catalog.noResults : it.catalog.emptyDescription}</p>
    </div> : <ul className="mt-8 grid gap-6">
      {visible.map((quiz) => <li key={quiz.slug}><article className="rounded-2xl border border-stone-200 bg-white p-5 sm:p-8">
        <h2 className="text-2xl font-semibold text-emerald-950"><Link className="inline-flex min-h-11 items-center underline decoration-emerald-300 underline-offset-4" href={`/catalogo/${quiz.slug}`}>{quiz.title}</Link></h2>
        <QuizDescription quiz={quiz} /><h3 className="mt-6 font-semibold">{it.catalog.editions}</h3><EditionLinks quiz={quiz} />
      </article></li>)}
    </ul>}
  </>;
}
