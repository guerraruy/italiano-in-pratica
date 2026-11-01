export const coverageIt = {
  export: "Esporta copertura del gruppo",
  exportHint: "Scarica un manifesto JSON strutturale, senza testi o risposte. La fonte è la sola bozza modificabile, se presente; altrimenti la revisione pubblicata conservata. Il file indica ID e stato della fonte e non è importabile come quiz JSON v1.",
  unsupported: "La copertura verbo, tempo e persona è disponibile solo per i gruppi di coniugazione.",
  unavailable: "Impossibile esportare la copertura. Riapri il gruppo e riprova.",
  conflict: "Il gruppo o la revisione sono cambiati durante la lettura. Scarica nuovamente la copertura.",
  title: "Copertura delle coniugazioni dopo l’unione",
  complete: "Completezza grammaticale: completa", incomplete: "Completezza grammaticale: incompleta",
  completeCount: "Combinazioni complete", incompleteCount: "Combinazioni incomplete",
  countHint: "Le celle indicano il numero di domande prima → dopo. Le alternative per la stessa persona aumentano il conteggio e non richiedono nuovi posti grammaticali.",
  existing: "Combinazione esistente", added: "Combinazione nuova", missing: "Combinazione dichiarata senza domande",
  rowComplete: "Completa", rowIncomplete: "Incompleta", questions: "Domande prima → dopo",
  missingPersons: "Persone mancanti", none: "nessuna",
} as const;
