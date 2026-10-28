import "server-only";

export class AttemptError extends Error {
  constructor(message: string, readonly status: number = 400) { super(message); }
}
export const attemptMessages = {
  invalid: "I parametri del tentativo non sono validi.",
  unavailable: "La versione selezionata non è disponibile. Scegli un test dal catalogo.",
  service: "Non è stato possibile iniziare il test. Riprova tra poco.",
  selection: "Nessuna selezione completa disponibile. Controlla i filtri e riprova.",
  envelope: "Il tentativo non è valido o è scaduto. Inizia un nuovo test.",
} as const;
