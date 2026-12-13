import Link from "@/components/page-link";
import { it } from "@/lib/strings/it";
import { StatePanel } from "./state-panel";

export function ErrorState({ reset }: { reset: () => void }) {
  return (
    <StatePanel title={it.error.title} description={it.error.description}>
      <p role="alert" className="sr-only">{it.error.title}. {it.error.description}</p>
      <div className="mt-6 flex flex-wrap gap-3">
        <button type="button" onClick={reset} className="action-primary">{it.error.retry}</button>
        <Link href="/" className="action-secondary">{it.backHome}</Link>
      </div>
    </StatePanel>
  );
}
