import Link from "next/link";
import { catalogCategories, categoryHref, editionLabel, type CatalogQuiz } from "@/lib/catalog/catalog";
import { primaryCategoryLabel } from "@/lib/quiz/exercise-family";
import { it } from "@/lib/strings/it";

export function QuizDescription({ quiz }: { quiz: CatalogQuiz }) {
  return <>
    {quiz.description && <p className="mt-3 leading-relaxed text-stone-600">{quiz.description}</p>}
    <p className="mt-4 font-medium text-emerald-950">{primaryCategoryLabel(quiz.primaryCategory)}{quiz.level ? ` · ${it.catalog.level} ${quiz.level}` : ""}</p>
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
export function CategoryVersions({ quizzes }: { quizzes: CatalogQuiz[] }) {
  return <section className="mt-8 rounded-2xl border border-stone-200 bg-white p-5 sm:p-8">
    <h2 className="text-2xl font-semibold">{it.catalog.editions}</h2>
    <p className="mt-3 text-stone-600">{it.catalog.choose}</p>
    {quizzes.map((quiz) => <div key={quiz.slug} className="mt-5">
      {quizzes.length > 1 && <h3 className="font-semibold">{quiz.title}</h3>}
      {quiz.level && <p className="text-sm text-stone-600">{it.catalog.level} {quiz.level}</p>}
      <EditionLinks quiz={quiz} />
    </div>)}
  </section>;
}
export function Catalog({ quizzes }: { quizzes: CatalogQuiz[] }) {
  const categories = catalogCategories(quizzes);
  return <>
    <h1 className="text-4xl font-semibold tracking-tight text-emerald-950">{it.catalog.title}</h1>
    <p className="mt-4 text-lg text-stone-600">{it.catalog.description}</p>
    {!categories.length ? <div role="status" className="mt-8 rounded-2xl border border-stone-200 bg-white p-6">
      <h2 className="text-xl font-semibold">{it.catalog.empty}</h2><p className="mt-3 text-stone-600">{it.catalog.emptyDescription}</p>
    </div> : <ul className="mt-8 grid gap-4 sm:grid-cols-2">
      {categories.map((category) => <li key={category.id}>
        <Link className="action-secondary min-h-24 w-full justify-start rounded-2xl bg-white p-5 text-left text-xl" href={categoryHref(category.id)}>{category.label}</Link>
      </li>)}
    </ul>}
  </>;
}
