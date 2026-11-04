import { getProgress } from "@/lib/history/queries";
import { HistoryNavigation, HistoryFailure, HistoryEmpty, ProgressSummary } from "@/components/history";
import { historyIt as t } from "@/lib/strings/history-it";
export const dynamic="force-dynamic";
export const metadata={title:t.progress,robots:{index:false,follow:false}};
export default async function ProgressPage() {
  let progress;
  try {progress=await getProgress();}catch(error){return <HistoryFailure title={t.progress} error={error}/>;}
  return <section className="min-w-0 space-y-6 [overflow-wrap:anywhere]"><HistoryNavigation/><h1 className="text-3xl font-bold text-primary-ink">{t.progress}</h1>
    {progress.attempts?<ProgressSummary progress={progress}/>:<HistoryEmpty progress/>}</section>;
}
