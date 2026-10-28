import { StatePanel } from "@/components/state-panel";
import { it } from "@/lib/strings/it";

export default function Loading() {
  return (
    <div role="status" aria-live="polite">
      <StatePanel title={it.loading.title} description={it.loading.description} />
    </div>
  );
}
