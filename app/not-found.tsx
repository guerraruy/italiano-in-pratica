import Link from "@/components/page-link";
import { StatePanel } from "@/components/state-panel";
import { it } from "@/lib/strings/it";

export default function NotFound() {
  return (
    <StatePanel title={it.notFound.title} description={it.notFound.description}>
      <Link href="/" className="action-primary mt-6">{it.backHome}</Link>
    </StatePanel>
  );
}
