import type { PromptProposal } from "@/lib/quiz/prompt-normalization";

/** Only used inside authorized administrative previews. No answers are needed. */
export function PromptReview({ proposals, applied = false }: { proposals: PromptProposal[]; applied?: boolean }) {
  if (!proposals.length) return null;
  const safe = proposals.filter(proposal => proposal.status === "safe").length;
  return <details className="min-w-0 rounded-lg border border-stone-300 p-3">
    <summary className="min-h-11 cursor-pointer font-semibold">Testi delle domande: {safe} {safe === 1 ? "proposta" : "proposte"}, {proposals.length - safe} da esaminare</summary>
    <p role="status" className="mt-3">{applied ? "Le proposte sicure sono applicate soltanto all’anteprima. Il salvataggio crea una bozza." : "I testi originali sono conservati. Le proposte richiedono una scelta esplicita prima del salvataggio."}</p>
    <ul className="mt-3 max-h-96 space-y-4 overflow-y-auto [overflow-wrap:anywhere]">{proposals.map(proposal => <li key={proposal.id}>
      <p className="font-semibold">{proposal.path} · {proposal.id}</p>
      <p>{proposal.status === "safe" ? "Semplificazione proposta" : "Da esaminare: istruzione conservata; potrebbe contenere informazioni necessarie."}</p>
      <p className="whitespace-pre-wrap">Originale: {proposal.before}</p>
      {proposal.status === "safe" && <p className="whitespace-pre-wrap">Proposta: {proposal.after}</p>}
    </li>)}</ul>
  </details>;
}
