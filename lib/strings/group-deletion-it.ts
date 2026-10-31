export const groupDeletionIt = {
  action: "Elimina definitivamente",
  warning: "Questa operazione eliminerà definitivamente il gruppo, le sue revisioni, le domande e i risultati associati. Non potrà essere annullata.",
  help: "Ritiro e archiviazione conservano contenuti e risultati. L’eliminazione permanente li rimuove, compresi i tentativi salvati. I tentativi già aperti non potranno più essere corretti.",
  confirm: "Per confermare, scrivi ELIMINA",
  cancel: "Annulla", pending: "Eliminazione in corso…", loading: "Caricamento del riepilogo…",
  invalid: "Richiesta di eliminazione non valida.",
  unavailable: "Non è stato possibile completare l’operazione. Controlla la gestione del gruppo prima di riprovare.",
  conflict: "Il gruppo o i dati associati sono cambiati o non sono più disponibili. Chiudi e riapri la conferma prima di riprovare.",
  success: "Gruppo eliminato definitivamente, insieme ai contenuti e ai risultati associati.",
  copies: "Le copie indipendenti restano disponibili; verrà rimosso soltanto il collegamento alla revisione di origine eliminata.",
} as const;
