import Link from "@/components/page-link";
import { historyGroupName } from "@/lib/history/model";
import { listHistory } from "@/lib/history/queries";
import { HistoryFamilyContext, HistoryNavigation, HistoryFailure, HistoryEmpty, AttemptSummary } from "@/components/history";
import { historyIt as t } from "@/lib/strings/history-it";
export const dynamic="force-dynamic";
export const metadata={title:t.activity,robots:{index:false,follow:false}};
export default async function ActivityPage({searchParams}:{searchParams:Promise<{prima?:string|string[]}>}) {
  let page;
  try {page=await listHistory((await searchParams).prima);}catch(error){return <HistoryFailure title={t.activity} error={error}/>;}
  return <section className="min-w-0 space-y-6 [overflow-wrap:anywhere]"><HistoryNavigation/><h1 className="text-3xl font-bold text-primary-ink">{t.activity}</h1>
    <h2 className="text-xl font-semibold">{t.completed}</h2>
    {page.rows.length===0?<HistoryEmpty olderPage={Boolean((await searchParams).prima)}/>:<ol className="grid gap-4">{page.rows.map(a=><li key={a.id} className="min-w-0 rounded-2xl border border-stone-200 bg-white p-5">
      <h3 className="text-xl font-semibold">{historyGroupName(a)}</h3><HistoryFamilyContext group={a}/><AttemptSummary attempt={a}/>
      <Link prefetch={false} className="action-primary mt-4" href={`/account/attivita/${a.id}`}>{t.review}<span className="sr-only">: {historyGroupName(a)}, {a.correct_count} su {a.item_count}</span></Link>
    </li>)}</ol>}
    <nav aria-label={t.pagination} className="flex flex-wrap gap-3">
      {(await searchParams).prima && <Link prefetch={false} className="action-secondary" href="/account/attivita">{t.first}</Link>}
      {page.next && <Link prefetch={false} className="action-secondary" href={`/account/attivita?prima=${page.next}`}>{t.next}</Link>}
    </nav></section>;
}
