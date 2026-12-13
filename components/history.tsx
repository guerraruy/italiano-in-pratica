import Link from "@/components/page-link";
import { redirect } from "next/navigation";
import { AuthorizationError } from "@/lib/auth/authorization";
import { HistoryError } from "@/lib/history/queries";
import { hasGenericHistoryTitle, historyGroupName, formatDate, formatPercentage, type HistorySummary, type Progress } from "@/lib/history/model";
import { historyIt as t } from "@/lib/strings/history-it";
export function HistoryNavigation() {
  return <nav aria-label="Navigazione dell’account" className="flex flex-wrap gap-3">
    <Link className="action-secondary" href="/account">{t.account}</Link>
    <Link prefetch={false} className="action-secondary" href="/account/attivita">{t.activity}</Link>
    <Link prefetch={false} className="action-secondary" href="/account/progressi">{t.progress}</Link>
  </nav>;
}
export function HistoryFailure({error,title}:{error:unknown;title:string}) {
  if(error instanceof AuthorizationError && error.status===401)redirect("/account/accedi");
  return <section className="space-y-6"><h1 className="text-3xl font-bold text-primary-ink">{title}</h1>
    <p role="alert">{error instanceof AuthorizationError ? error.status===403 ? t.denied : error.message : error instanceof HistoryError ? error.message : t.unavailable}</p>
    <Link className="action-secondary" href="/account">{t.account}</Link> {!(error instanceof AuthorizationError) && <Link className="action-secondary" href="/account/attivita">{t.first}</Link>}
    <Link className="action-secondary" href="/catalogo">{t.catalog}</Link></section>;
}
export function HistoryEmpty({progress=false,olderPage=false}:{progress?:boolean;olderPage?:boolean}) {
  return <div className="space-y-4"><p>{progress?t.emptyProgress:olderPage?t.emptyPage:t.empty}</p><Link className="action-primary" href="/catalogo">{t.catalog}</Link></div>;
}
export function HistoryFamilyContext({ group }: { group: { title: string; family_title: string } }) {
  return hasGenericHistoryTitle(group) ? <p className="mt-2 text-stone-600">{t.currentFamily}: {group.family_title}</p> : null;
}
export function AttemptSummary({attempt:a}:{attempt:HistorySummary}) {
  return <dl className="mt-3 grid gap-3 sm:grid-cols-2">
    <div><dt className="font-semibold">{t.date} (ora italiana)</dt><dd><time dateTime={a.submitted_at}>{formatDate(a.submitted_at)}</time></dd></div>
    <div><dt className="font-semibold">{t.score}</dt><dd>{a.correct_count} / {a.item_count} · {formatPercentage(a.correct_count,a.item_count)}</dd></div>
  </dl>;
}
export function ProgressSummary({progress:p}:{progress:Progress}) {
  return <><p>{t.formula}</p><dl className="grid gap-4 rounded-2xl border border-stone-200 bg-white p-5 sm:grid-cols-2">
    <div><dt className="font-semibold">{t.completed}</dt><dd>{p.attempts}</dd></div>
    <div><dt className="font-semibold">{t.total}</dt><dd>{p.total}</dd></div>
    <div><dt className="font-semibold">{t.correct}</dt><dd>{p.correct} / {p.total} · {formatPercentage(p.correct,p.total)}</dd></div>
    <div><dt className="font-semibold">{t.latest} (ora italiana)</dt><dd>{p.latest && <time dateTime={p.latest}>{formatDate(p.latest)}</time>}</dd></div>
  </dl><h2 className="text-2xl font-semibold">{t.byGroup}</h2>
  <ul className="grid min-w-0 gap-4">{p.groups.map(g=><li key={g.edition_id} className="min-w-0 rounded-2xl border border-stone-200 bg-white p-5 [overflow-wrap:anywhere]">
    <h3 className="text-xl font-semibold">{historyGroupName(g)}</h3><HistoryFamilyContext group={g}/><dl className="mt-3 grid gap-3 sm:grid-cols-2">
      <div><dt className="font-semibold">{t.completed}</dt><dd>{g.attempts}</dd></div>
      <div><dt className="font-semibold">{t.correct}</dt><dd>{g.correct} / {g.total} · {formatPercentage(g.correct,g.total)}</dd></div>
      <div><dt className="font-semibold">{t.latest} (ora italiana)</dt><dd><time dateTime={g.latest}>{formatDate(g.latest)}</time></dd></div>
    </dl></li>)}</ul></>;
}
