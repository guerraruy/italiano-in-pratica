"use client";
import { useEffect, useRef } from "react";
import Link from "@/components/page-link";
import { privacyIt as t } from "@/lib/strings/privacy-it";
export function ErasureCompletion({ completed }: { completed: boolean }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);
  return <section className="space-y-6"><h1 ref={heading} tabIndex={-1} className="text-3xl font-bold text-primary-ink">{completed ? t.completed : "Verifica dell’eliminazione"}</h1>
    <p role={completed ? "status" : "alert"}>{completed ? t.completedDetail : t.unavailable}</p>
    <div className="flex flex-wrap gap-3"><Link href="/esercizi" className="action-primary">Continua a esercitarti</Link>
      <Link href="/account/elimina" className="action-secondary">Verifica o riprendi la richiesta</Link>
      <Link href="/privacy" className="action-secondary">{t.title}</Link></div></section>;
}
