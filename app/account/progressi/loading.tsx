import { RouteLoading } from "@/components/navigation-feedback";
import { historyIt as t } from "@/lib/strings/history-it";

export default function Loading() {
  return <RouteLoading label={t.loading} />;
}
