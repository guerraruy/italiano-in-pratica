import { categoryDisplay, type CategorySetting } from "@/lib/categories/display";
import Link from "next/link";
import { catalogCategories, categoryHref, groupDisplayName, categoryGroups, type CatalogQuiz } from "@/lib/catalog/catalog";
import { primaryCategoryLabel } from "@/lib/quiz/exercise-family";
import { it } from "@/lib/strings/it";

export function QuizDescription({ quiz }: { quiz: CatalogQuiz }) {
  return <>
    {quiz.description && <p className="mt-3 leading-relaxed text-stone-600">{quiz.description}</p>}
    <p className="mt-4 font-medium text-primary-ink">{primaryCategoryLabel(quiz.primaryCategory)}{quiz.level ? ` · ${it.catalog.level} ${quiz.level}` : ""}</p>
  </>;
}
export function EditionLinks({ quiz }: { quiz: CatalogQuiz }) {
  return <ul className="mt-5 grid gap-3">
    {quiz.editions.map((edition) => <li key={edition.number}>
      <Link className="action-secondary w-full flex-col items-start gap-1 text-left" href={`/catalogo/${quiz.slug}/${edition.number}`}>
        <span>{groupDisplayName(quiz, edition)}</span>
        <span className="text-sm font-normal text-stone-600">{edition.questionCount} {it.catalog.questions}</span>
      </Link>
    </li>)}
  </ul>;
}
export function CategoryVersions({ quizzes }: { quizzes: CatalogQuiz[] }) {
  return <section className="mt-3" aria-label={it.catalog.editions}>
    <p className="text-lg text-stone-600">{it.catalog.choose}</p>
    <ul className="mt-6 grid auto-rows-fr gap-4 md:grid-cols-2 lg:grid-cols-3">
      {categoryGroups(quizzes).map((group) => <li key={group.href} className="min-w-0">
        <Link href={group.href} className="catalog-card flex h-full min-h-28 flex-col items-start gap-3 rounded-2xl bg-white p-5 text-left">
          <h2 className="text-xl font-semibold">{group.name}</h2>
          <p className="text-sm text-stone-600">{group.edition.questionCount} {it.catalog.questions}</p>
        </Link>
      </li>)}
    </ul>
  </section>;
}

export function Catalog({ quizzes, settings = [], categoryIds }: { quizzes: CatalogQuiz[]; settings?: CategorySetting[]; categoryIds?: string[] }) {
  const categories = categoryIds ? categoryIds.map(id => ({id})).sort((a,b)=>primaryCategoryLabel(a.id).localeCompare(primaryCategoryLabel(b.id),"it")) : catalogCategories(quizzes);
  return <section className="catalog">
    <h1 className="text-4xl font-semibold tracking-tight text-primary-ink">{it.catalog.title}</h1>
    <p className="mt-3 text-lg text-stone-600">{it.catalog.description}</p>
    {!categories.length ? <div role="status" className="mt-8 rounded-2xl border border-stone-200 bg-white p-6">
      <h2 className="text-xl font-semibold">{it.catalog.empty}</h2><p className="mt-3 text-stone-600">{it.catalog.emptyDescription}</p>
    </div> : <ul className="catalog-grid mt-6 grid items-start gap-3 md:grid-cols-2 lg:grid-cols-3">
      {categories.map((category) => {
        const titleId = `category-${encodeURIComponent(category.id)}`;
        const { title, description } = categoryDisplay(category.id, settings);
        return <li key={category.id} className="min-w-0">
          <Link className="catalog-card flex flex-col items-start gap-2 rounded-2xl bg-white p-4 text-left"
            href={categoryHref(category.id)} aria-labelledby={titleId} aria-describedby={description ? `${titleId}-description` : undefined}>
            <h2 id={titleId} className="text-xl font-semibold">{title}</h2>
            {description && <p id={`${titleId}-description`} className="text-base font-normal leading-relaxed text-stone-600">{description}</p>}
          </Link>
        </li>;
      })}
    </ul>}
  </section>;
}
