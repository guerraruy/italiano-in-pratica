# Studia le coniugazioni — S-CONJ-STUDY-01

## S-CONJ-STUDY-02 — Progressi (15 dicembre 2026)

La verifica registra al massimo gli ultimi cinque esiti non vuoti per verbo, tempo,
polarità e persona effettiva. Per gerundio e participio passato la persona è nulla.
L’imperativo ha due serie indipendenti di quattro persone. Azzera agisce sul verbo
e sul tempo, comprese entrambe le polarità. Il ripristino globale riguarda solo
i progressi delle coniugazioni, senza vincoli di selezione o filtro.

«Già studiati» considera solo i verbi disponibili con almeno un esito nel filtro.
Il livello usa il rapporto fra risposte corrette e risposte conservate, con
«Pochi dati» prima di cinque risposte. In caso di parità si privilegia il campione
più ampio, poi il nome del verbo. Le risposte vuote e Riprova non creano esiti.

Per gli ospiti, il browser conserva una cronologia locale separata. Gli account
non idonei possono studiare senza persistenza. Gli account verificati e approvati,
inclusi gli amministratori per i propri progressi, usano il percorso privato
`/api/studio/progressi`. Il server verifica le risposte sull’archivio pubblicato
e salva solo sequenze di esiti. La funzione SQL riservata al servizio verifica
di nuovo l’idoneità e blocca aggiornamenti concorrenti con una versione superata.
Il salvataggio avviene in gruppi di massimo 16 verbi. Se si interrompe, i gruppi
già salvati rimangono validi e l’interfaccia segnala l’esito incerto. La rimozione
del profilo elimina i progressi. Non si aggiungono tentativi o voti agli esercizi.

Prima di attivare la sincronizzazione, validare e installare, con autorizzazione
separata, la migrazione `20261215000000_study_progress.sql`. La versione precedente
dell’applicazione può ignorare la nuova tabella.

**Stato precedente (25 novembre 2026)** la selezione comprende più verbi e tempi;
la verifica e «Riprova» agiscono sull’intera sessione, con conteggi complessivi e
indicatori per risposta. Il modal «Scegli verbi e tempi» conserva la selezione e
protegge le risposte in corso con conferma esplicita. Questa è la successiva
decisione approvata, registrata in IMPLEMENTATION_PLAN.md (9963c78 e 5.4-A).
Le frasi più vecchie di SPEC §5.4 sui comandi indipendenti per blocco sono una
discrepanza documentale segnalata; SPEC non viene modificato senza autorizzazione.
L’inventario storico del 13 novembre qui sotto non è il contenuto di rilascio:
il manifest corrente è [release-content-2026-11-25.json](evidence/release-content-2026-11-25.json).

La sezione pubblica `/studia/coniugazioni` usa la revisione pubblicata corrente del gruppo **Coniugazioni — Risposta scritta**, identificato sul server da `30000000-0000-4000-8000-000000000001`. Non usa l’inventario dell’audit come database e non genera forme mancanti. Il riferimento dell’audit del 13 novembre 2026 conta 81 verbi, 5.152 slot completi e 5.176 domande: i sei slot di andare/presente hanno ciascuno cinque candidati. Le risposte di tutti i candidati di uno slot vengono unite senza eliminare alternative distinte.

## Contratto pubblico e sicurezza

Con l’archivio nativo corrente, il selettore usa anche `/api/studio/coniugazioni/verbi`
con `prefix` e `cursor`, paginazione limitata e risposta senza chiavi. La UI compone
più verbi tramite richieste separate: il contratto di ciascuna richiesta di blocchi
resta limitato a un verbo. Le query legacy descritte sotto sono il percorso di
compatibilità; la lettura nativa usa le proiezioni selettive certificate.

`GET /api/studio/coniugazioni` restituisce solo l’inventario dei verbi dichiarati dalla pubblicazione. Con `verb=andare` restituisce i tempi completi osservati per quel verbo, senza risposte. Con `verb=andare&tense=presente&tense=gerundio` restituisce soltanto i blocchi selezionati, con `tense`, eventuale `polarity` e `slots` composti da `person` e `acceptedAnswers`. Le risposte includono anche l’inventario pubblico di selezione (`verbs`, `verb`, `tenses`); mai prompt, spiegazioni, ID di domande/revisioni, opzioni, dati amministrativi o personali. Un solo verbo per richiesta, al massimo 24 tempi distinti e 8.192 caratteri URL; valori non dichiarati o blocchi incompleti vengono rifiutati. Nessun selettore arbitrario di gruppo, revisione o domanda è accettato.

Il lettore server verifica il gruppo, la visibilità pubblicata, la categoria coniugazioni e la revisione attiva. Legge soltanto metadati di quel verbo (e, quando richiesti, dei tempi selezionati), con paginazione. Richiede le chiavi dei soli ID così derivati tramite la funzione di sola lettura `get_attempt_grading_items`, già riservata al server. La funzione restituisce internamente anche campi non necessari allo studio: questi vengono scartati dalla validazione/proiezione e non raggiungono il browser. Prima di rispondere viene ricontrollato il puntatore corrente, anche per sessioni amministrative. Gli errori sono tradotti in messaggi italiani; le risposte HTTP hanno `Cache-Control: private, no-store`.

È l’eccezione didattica intenzionale approvata in SPEC §5.4/§10.1/AC-09. Il lettore pubblico e le regole di accesso alle soluzioni rimangono invariati. Le query dirette alle chiavi restano vietate agli utenti pubblici. Il lettore pubblico non scrive dati. La verifica immediata e la verifica indipendente sul server usano entrambe `normalizeAnswer`.

## Presentazione e limiti linguistici

- Le tabelle rispettano l’ordine dei paradigmi condivisi, con sei persone, una forma unica oppure tu/Lei/noi/voi nei due blocchi dell’imperativo. Il participio passato è indicato nella forma di dizionario maschile singolare. Invio passa al campo successivo, anche nel blocco seguente, e infine al pulsante di verifica senza attivarlo.
- Dopo la verifica, ogni scheda mostra il verbo, il tempo e i conteggi della prova. «Forma corretta» riporta sempre le forme attese. In «La tua risposta» la spunta indica una risposta corretta, il trattino un campo vuoto e la croce precede il testo errato. Le etichette degli esiti sono disponibili ai lettori di schermo. I progressi recenti rimangono separati dalla prova corrente. «Riprova tutto» svuota tutti i campi e riporta il focus al primo, mantenendo la selezione.
- La notazione compatta di genere (`sono andato/a`, `siamo andati/e`) viene usata soltanto nei quattro tempi composti riconosciuti, quando coincidono ausiliare essere/persona, eventuale clitico riflessivo e due forme pubblicate con la stessa base e le desinenze di genere attese. La notazione è solo visiva e non è accettata come nuova risposta. Una forma senza controparte rimane tra le alternative non classificate. Le risposte con avere e tutte le forme non riconosciute rimangono visibili come forme accettate, senza attribuzioni di senso/transitività.
- Per appartenere sono presenti entrambi gli ausiliari nei quattro tempi composti. Per cambiare, cominciare, continuare, correre e diminuire il materiale pubblicato comprende entrambi solo in congiuntivo passato e condizionale passato; passato prossimo e trapassato prossimo riflettono esercizi contestuali con avere. Le tabelle non sono una descrizione esaustiva di tutti gli usi possibili. Occorre revisione linguistica prima di aggiungere rami mancanti o etichette semantiche.
- Potere, dovere e volere hanno avere nei composti pubblicati: non si deduce da questo una regola universale sui verbi servili. Il valore esortativo raro di vogli viene segnalato; le varianti non credete/non crediate e le collocazioni alternative dei pronomi restano accettate senza altre classificazioni. L’ortografia degli apostrofi resta quella pubblicata e non viene equiparata automaticamente ad altre grafie.

## Otto slot di applaudire

Le risposte pubblicate restano esattamente invariate. Soltanto per presente e congiuntivo presente, persone io/tu/lui-lei/loro, la presentazione mostra prima le forme contemporanee già memorizzate e poi quelle in -isc-, etichettate **variante rara**. Entrambe sono accettate dalla verifica; non viene creata una forma contemporanea assente. La scelta di registro segue [Treccani, Applaudo o applaudisco?](https://www.treccani.it/enciclopedia/applaudo-o-applaudisco_%28La-grammatica-italiana%29/) e il [Vocabolario Treccani, applaudire](https://www.treccani.it/vocabolario/applaudire/). La revisione editoriale della coerenza tra esercizi presenti/congiuntivi e imperativo, dove queste forme rare non sono pubblicate, resta aperta.

Gli ID segnalati dall’audit sono:

- `inc-20261106-r6-applaudire-pres-io`
- `inc-20261106-r6-applaudire-pres-tu`
- `inc-20261106-r6-applaudire-pres-lui-lei`
- `inc-20261106-r6-applaudire-pres-loro`
- `inc-20261106-r6-applaudire-congp-io`
- `inc-20261106-r6-applaudire-congp-tu`
- `inc-20261106-r6-applaudire-congp-lui-lei`
- `inc-20261106-r6-applaudire-congp-loro`

Nessuna certificazione lessicografica esaustiva di tutte le forme semplici è implicata dall’audit strutturale o da questa implementazione.
