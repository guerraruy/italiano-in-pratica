export const categoryDisplayIt = {
  title: "Gestione categorie", intro: "Modifica il titolo e la descrizione pubblici. Gli identificativi e gli esercizi restano invariati.",
  id: "Identificativo categoria", publicTitle: "Titolo pubblico", description: "Descrizione pubblica",
  help: "Titolo: massimo 200 caratteri. Descrizione: massimo 1000 caratteri; lasciala vuota per non mostrarla.",
  save: "Salva categoria", saving: "Salvataggio…", success: "Categoria salvata.",
  invalid: "Inserisci un titolo da 1 a 200 caratteri e una descrizione di massimo 1000 caratteri.",
  conflict: "La categoria è cambiata. Ricarica la pagina prima di salvare di nuovo.",
  unavailable: "Impossibile caricare o salvare le categorie. Riprova più tardi.",
  uncertain: "Salvataggio non confermato. Ricarica la pagina per verificare prima di riprovare.",
  denied: "Non hai i permessi per questa operazione. Accedi di nuovo.",
  empty: "Non ci sono categorie disponibili.", back: "Torna all’amministrazione",
} as const;
