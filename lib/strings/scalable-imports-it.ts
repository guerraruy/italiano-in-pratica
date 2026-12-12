export const scalableImportsIt = {
  title: "Domande del gruppo", inactive: "Importazione scalabile non ancora attivata.",
  unpublished: "Il trasferimento è completato. La bozza non è stata validata per la pubblicazione.",
  copying: "Preparazione della bozza in corso", resume: "Riprendi la preparazione", status: "Controlla l’operazione",
  failed: "Impossibile completare l’operazione. I dati inseriti sono conservati: riprova.",
  categoryMismatch: (category: string | null, group: string, label: string | null) => {
    if (category === "conjugation") return `Il file contiene domande di coniugazione, ma il gruppo selezionato è «${group}». Seleziona un gruppo di coniugazione.`;
    if (!label) return `Il file contiene domande senza categoria. Controlla i metadati prima di aggiungerle al gruppo «${group}».`;
    return `Il file contiene domande della categoria «${label}», incompatibile con il gruppo selezionato «${group}». Seleziona un gruppo della categoria «${label}».`;
  },
  conflict: "La bozza o l’operazione è cambiata. Controlla il risultato e riapri l’anteprima.",
  invalid: "Richiesta non valida. Controlla i campi indicati.", large: "La richiesta è troppo grande. Dividi il JSON in lotti più piccoli.",
  search: "Cerca per identificatore", next: "Pagina successiva", first: "Prima pagina", loading: "Caricamento in corso…",
  preview: "Verifica il lotto", confirm: "Conferma aggiunta", paste: "Incolla JSON delle nuove domande", file: "Carica JSON",
  progress: "Domande trasferite", saved: "Lotto salvato nella bozza.", edit: "Modifica domanda", remove: "Rimuovi domanda dalla bozza",
  retry: "Riprova la stessa operazione", details: "Esamina le nuove domande", back: "Torna alle domande",
  pending: "Operazione in corso…", cancel: "Chiudi modifica", leave: "Ci sono modifiche non salvate. Vuoi lasciarle?",
  operation: "Identificatore dell’operazione", coverage: "Copertura della revisione", history: "Revisioni", declarations: "Filtri dichiarati",
  export: "Scarica questa parte JSON", empty: "Nessuna domanda trovata.",
} as const;

export function questionCountIt(count: number) {
  return `${count} ${count === 1 ? "domanda" : "domande"}`;
}

export function addedQuestionsIt(count: number) {
  return `${questionCountIt(count)} ${count === 1 ? "aggiunta" : "aggiunte"}`;
}
