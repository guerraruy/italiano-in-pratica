import { historyGroupName } from "@/lib/history/model";
import { getHistoryDetail } from "@/lib/history/queries";
import { HistoryFamilyContext, HistoryNavigation, HistoryFailure, AttemptSummary } from "@/components/history";
import { Corrections } from "@/components/corrections";
import { practiceIt } from "@/lib/strings/practice-it";
import { historyIt as t } from "@/lib/strings/history-it";
export const dynamic="force-dynamic";
export const metadata={title:t.detail,robots:{index:false,follow:false}};
export default async function AttemptDetailPage({params}:{params:Promise<{id:string}>}) {
  let detail;
  try {detail=await getHistoryDetail((await params).id);}catch(error){return <HistoryFailure title={t.detail} error={error}/>;}
  if(!detail)return <section className="space-y-6"><HistoryNavigation/><h1 className="text-3xl font-bold text-primary-ink">{t.detail}</h1><p>{t.missing}</p></section>;
  return <section className="min-w-0 space-y-6 [overflow-wrap:anywhere]"><HistoryNavigation/>
    <h1 className="text-3xl font-bold text-primary-ink">{t.detail}</h1>
    <h2 className="text-2xl font-semibold">{historyGroupName(detail.summary)}</h2>
    <HistoryFamilyContext group={detail.summary}/>
    {historyGroupName(detail.summary)!==detail.summary.title && <p>{t.originalTitle}: {detail.summary.title}</p>}
    <p>{t.revision}: {detail.summary.revision_number}</p><AttemptSummary attempt={detail.summary}/><p>{t.readOnly}</p>
    {detail.result.attempted < detail.result.total && <p role="status">{practiceIt.unansweredCount(detail.result.total - detail.result.attempted)}</p>}
    <Corrections questions={detail.questions} result={detail.result}/></section>;
}
