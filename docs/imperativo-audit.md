# Audit dell’imperativo — S-CONJ-IMP-01

Il derivato `tmp/import-validation/imperativo_77_verbi_616_INCREMENTALE_CONIUGAZIONI.json` contiene 616 domande per 77 verbi, con 154 blocchi completi: tu, Lei, noi, voi per ogni polarità. Usa verbo, tempo `imperativo`, persona e polarità validati sul server. Nessuno slot io/loro; nessuna forma per potere, dovere, bastare, appartenere. Gli ID, i testi e tutte le risposte non elencate sotto restano quelli della fonte. Rimosso il vecchio metadato di categoria separata; l’aggiunta appartiene alle coniugazioni.

Originale preservato: `tmp/import-validation/imperativo_77_verbi_616_GRUPPO_SEPARATO.json`, 254.648 byte, SHA-256 `27264a3266de9ead4d700275b94b41115cd644f348ec78472073bd2819b49be8`. Il generatore offline `node scripts/prepare-imperative.mjs` verifica l’hash prima e dopo, rifiuta di sovrascrivere la fonte e controlla l’intera matrice di slot.

## Correzioni e varianti

- Dire, tu affermativo: rimosso `dì`; conservati `di'` e `di’`, senza normalizzare apostrofo e accento. È la convenzione didattica richiesta per questo insieme. [Treccani distingue la grafia con apostrofo](https://www.treccani.it/enciclopedia/di-o-di-di_(La-grammatica-italiana)/), pur registrando anche l’uso secondario accentato: non si presenta qui un giudizio assoluto su ogni attestazione.
- Applaudire: rimosse le varianti desuete `applaudisci`, `applaudisca`, `non applaudisca` da tre domande; conservate `applaudi`, `applauda`, `non applauda`. Spiegazione aggiornata nelle otto domande del verbo per indicare la scelta delle forme correnti. [Treccani: distribuzione delle forme con -isc-](https://www.treccani.it/enciclopedia/applaudo-o-applaudisco_(La-grammatica-italiana)/).
- Confermate le forme irregolari di andare, essere, avere, fare, dare, dire, venire, sapere e bere; mantenuti va'/va’/vai, fa'/fa’/fai, da'/da’/dai. Conservato `vogli`, con la spiegazione originale che segnala l’uso raro: è un uso esortativo attestato, soprattutto in locuzioni come voler bene ([Accademia della Crusca](https://accademiadellacrusca.it/it/consulenza/abbiate-cura-della-lingua-e-vogliateci-bene/21180)).
- Controllate le sei serie riflessive: abituarsi, accorgersi, alzarsi, annoiarsi, arrabbiarsi, chiedersi. Affermativo con enclisi per tu/noi/voi, proclisi per Lei; negativo tu con infinito e pronome prima/dopo (`non ti alzare` / `non alzarti`), noi/voi con entrambe le collocazioni, Lei con `non si …`. Conservate tutte queste alternative.
- Confermate le doppie forme di aborrire e assorbire ([aborrire](https://www.treccani.it/vocabolario/aborrire/), [assorbire](https://www.treccani.it/vocabolario/assorbire/)). Conservato `non crediate` accanto a `non credete`: è un negativo esortativo documentato. Controllati non + infinito per tu e le forme negative delle altre persone ([Treccani](https://www.treccani.it/enciclopedia/imperativo-negativo_(La-grammatica-italiana)/)).

## Misura della vera unione

Letta soltanto in transazione SQL READ ONLY la revisione pubblicata `930f197c-981c-4952-88ba-be07bdbc786f` del gruppo esistente `30000000-0000-4000-8000-000000000001`. Ricostruzione secondo lo stesso ordine/campi dell’importatore, quindi validazione effettiva di fonte e revisione, `mergeIncremental`, e validazione di pubblicazione del risultato. Nessuna importazione o pubblicazione eseguita.

| Misura | Risultato |
|---|---:|
| Base pubblicata | 4.560 domande / 1.776.603 byte |
| Derivato compatto | 616 domande / 232.404 byte |
| Unione finale `Buffer.byteLength(JSON.stringify(data), "utf8")` | **5.176 domande / 2.007.629 byte** |
| Margine sui 2.097.152 byte | **89.523 byte** |
| Slot del tentativo Tutte | **5.152** (oltre il limite di 5.000) |

Il prefisso di 4.560 domande è identico alla ricostruzione originale; zero collisioni di ID, zero avvisi di copertura e pubblicazione strutturalmente valida. I filtri aggiunti sono inclusi nella misura. Il risultato è un JSON incrementale pronto sul piano del contratto e della capacità, **con supporto SQL ora attivato nell’istanza LOCAL quotidiana (27 migrazioni), ma con importazione e pubblicazione ancora da autorizzare**. Non importare come gruppo separato. Il report numerico locale è `tmp/import-validation/imperativo_77_verbi_616_VALIDATION.json`; il documento unito di verifica resta ignorato sotto `supabase/.temp/s-conj-imp-01/final-review-merged.json`. Ricontrollare l’unione contro la revisione attiva al momento dell’importazione.

Il derivato locale resta ignorato da Git ed è stato preservato senza rigenerarlo o sovrascriverlo durante l’installazione. Percorso esatto: `/Users/ruyguerra/__portfolio/italiano-in-pratica/tmp/import-validation/imperativo_77_verbi_616_INCREMENTALE_CONIUGAZIONI.json`. SHA-256: `19269c1b5339556324b44972d22902635c55f2f4f7219fbc8fe69b321149d312`. La ricostruzione finale usa il numero del gruppo 1, distinto dal numero di revisione 9; il conteggio dei byte riportato sopra è confermato.
