import "server-only";

export class AttemptError extends Error {
  constructor(message: string, readonly status: number = 400, readonly retryAfter?: number) { super(message); }
}
export const attemptMessages = {
  capacity: "Il test supera il limite di 5.000 domande. Seleziona meno verbi o tempi, oppure scegli un test da 12, 24 o 48 domande.",
  submission: "Invia una risposta valida per ogni domanda, senza duplicati o risposte aggiuntive.",
  gradingService: "Non è stato possibile correggere il test. Riprova tra poco.",
  invalid: "I parametri del tentativo non sono validi.",
  unavailable: "Il gruppo selezionato non è disponibile. Scegli un test dal catalogo.",
  service: "Non è stato possibile iniziare il test. Riprova tra poco.",
  selection: "Nessuna selezione completa disponibile. Controlla i filtri e riprova.",
  envelope: "Il tentativo non è valido o è scaduto. Inizia un nuovo test.",
} as const;
