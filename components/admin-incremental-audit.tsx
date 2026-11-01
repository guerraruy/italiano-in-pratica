import { incrementalIt as t } from "@/lib/strings/incremental-it";
export function AdminIncrementalAudit({ imports }: { imports?: Array<{ origin: string; fingerprint: string; count: number; actor: string; at: string }> }) {
  if (!imports?.length) return null;
  return <details className="[overflow-wrap:anywhere]"><summary className="min-h-11 cursor-pointer">Importazioni incrementali della revisione</summary>
    <ul className="space-y-3">{imports.map((entry,i) => <li key={i}>
      <p>{new Date(entry.at).toLocaleString("it-IT", { timeZone: "Europe/Rome" })} · {entry.origin === "file" ? "File JSON" : "JSON incollato"} · {t.incoming}: {entry.count}</p>
      <p>Amministratore: {entry.actor}</p><p>Impronta SHA-256: {entry.fingerprint}</p>
    </li>)}</ul>
  </details>;
}
