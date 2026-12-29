import Link from "@/components/page-link";
import { privacyIt as t } from "@/lib/strings/privacy-it";

export const metadata = { title: t.title };

export default function PrivacyPage() {
  return (
    <article className="max-w-3xl space-y-7 break-words">
      <h1 className="text-3xl font-bold text-primary-ink">{t.title}</h1>
      <section className="space-y-3" aria-labelledby="titolare">
        <h2 id="titolare" className="text-xl font-bold">Titolare del trattamento.</h2>
        <p>Italiano in Pratica è un progetto educativo personale, gratuito e non commerciale. Il titolare è {t.controller}. Per informazioni o per esercitare i tuoi diritti puoi scrivere a <a className="inline-flex min-h-11 items-center underline" href={`mailto:${t.email}`}>{t.email}</a>.</p>
      </section>
      <section className="space-y-3" aria-labelledby="account">
        <h2 id="account" className="text-xl font-bold">Esercizi e account.</h2>
        <p>Puoi consultare i contenuti, svolgere esercizi e vedere le correzioni senza creare un account. Un cookie tecnico di sessione permette di completare il tentativo, che ha una validità di due ore. Il servizio non conserva una cronologia permanente degli ospiti. Se richiedi un account, usiamo il tuo indirizzo email, le credenziali gestite da Supabase Auth, lo stato dell’account e le relative date per verificare l’indirizzo, consentire l’accesso e gestire l’approvazione manuale. Agli studenti verificati e approvati il servizio permette di ritrovare i risultati, le risposte e i progressi sui diversi dispositivi. L’account e la cronologia sono facoltativi. L’indirizzo email e una password sono necessari per usare queste funzioni.</p>
        <p>In «Teoria» puoi segnare le lezioni studiate e indicare quanto le conosci. Aprire una lezione non modifica i progressi. Senza accesso, le scelte restano nel profilo del browser, visibili anche a chi lo condivide. Con un account verificato e approvato vengono salvate separatamente nel tuo account fino alla rimozione della spunta o alla cancellazione dell’account. Puoi anche rimuovere soltanto la valutazione.</p>
        <p>In «Studia le coniugazioni» conserviamo solo gli ultimi cinque esiti per forma. Senza accesso, i progressi restano nel browser e sono visibili a chi usa lo stesso profilo del browser. Con un account verificato e approvato vengono salvati separatamente nel tuo account. In questo caso il server verifica le risposte senza conservarne il testo. Puoi azzerare le statistiche di un verbo e di un tempo o tutte quelle delle coniugazioni. I dati del browser restano separati da quelli dell’account.</p>
      </section>
      <section className="space-y-3" aria-labelledby="finalita">
        <h2 id="finalita" className="text-xl font-bold">Finalità e basi giuridiche.</h2>
        <p>Trattiamo i dati necessari per gestire la richiesta di registrazione e fornire l’account e la cronologia richiesti ai sensi dell’articolo 6, paragrafo 1, lettera b), del GDPR. Trattiamo i dati tecnici strettamente necessari per prevenire gli abusi, proteggere gli accessi, diagnosticare i disservizi e ripristinare il servizio ai sensi della lettera f), sulla base del legittimo interesse del titolare a mantenere il servizio sicuro e disponibile. I fornitori possono trattare dati tecnici come indirizzi IP, informazioni sul browser ed eventi di autenticazione. I contatori contro gli abusi usano identificativi pseudonimizzati. Il sito usa cookie tecnici e non invia pubblicità o email di marketing. I punteggi degli esercizi sono calcolati automaticamente a fini didattici. Le decisioni di approvazione degli account sono prese da una persona.</p>
      </section>
      <section className="space-y-3" aria-labelledby="fornitori">
        <h2 id="fornitori" className="text-xl font-bold">Fornitori e trasferimenti.</h2>
        <p>Supabase gestisce autenticazione e database, con il progetto a Francoforte. Vercel ospita l’applicazione, con funzioni a Francoforte e distribuzione globale. Cloudflare gestisce il DNS. Resend invia dall’Irlanda le email di verifica, recupero e cambio dell’indirizzo e conserva negli Stati Uniti il contenuto delle email e i relativi registri per 30 giorni. L’accesso tecnico, l’instradamento o il supporto possono comportare trattamenti fuori dallo Spazio economico europeo. Supabase indica trasferimenti negli Stati Uniti e a Singapore. Per i trasferimenti pertinenti i fornitori indicano, secondo il caso, le clausole contrattuali standard dell’UE nei loro accordi sul trattamento e il quadro UE–USA per la protezione dei dati quando applicabile. Puoi contattare il titolare per informazioni e per ottenere copia delle garanzie applicabili.</p>
      </section>
      <section className="space-y-3" aria-labelledby="conservazione">
        <h2 id="conservazione" className="text-xl font-bold">Conservazione.</h2>
        <p>Conserviamo profili, tentativi e risposte degli studenti approvati finché l’account esiste. Il titolare verifica manualmente le registrazioni non confermate dopo 30 giorni dalla registrazione, quelle confermate ma in attesa dopo 90 giorni dalla verifica e quelle rifiutate dopo 90 giorni dal rifiuto. Per gli account sospesi è prevista una revisione entro 12 mesi dalla sospensione. Il titolare controlla lo stato e decide gli interventi caso per caso. Il servizio non esegue cancellazioni periodiche automatiche. I contatori contro gli abusi scadono 24 ore dopo la fine della relativa finestra di controllo e vengono rimossi gradualmente durante le richieste o con un intervento autorizzato. Il piano Supabase Free indica 24 ore per i registri di autenticazione e un giorno per i log di API e database. La copia dei registri di audit dell’autenticazione nel database del progetto è disattivata. Il piano Vercel Hobby rende consultabili i log di esecuzione per un’ora. Alcuni dati tecnici temporanei del servizio di autenticazione seguono tempi propri del fornitore.</p>
      </section>
      <section className="space-y-3" aria-labelledby="backup">
        <h2 id="backup" className="text-xl font-bold">Copie di sicurezza.</h2>
        <p>Il titolare crea e verifica manualmente copie cifrate per ripristinare il servizio. Per la produzione la politica proposta prevede fino a sette giorni per le copie ordinarie e fino a 30 giorni dall’apertura al pubblico per la copia precedente al lancio. La stessa scadenza vale per le copie indipendenti. La rimozione delle copie scadute è manuale. Le copie di sicurezza sono conservate in uno spazio privato su Google Drive insieme a una copia cifrata della chiave di ripristino. La passphrase che protegge la chiave è custodita al di fuori di Google Drive. Prima di riaprire un ambiente ripristinato, il titolare verifica le richieste di cancellazione aperte e riapplica le cancellazioni già effettuate.</p>
      </section>
      <section className="space-y-3" aria-labelledby="diritti">
        <h2 id="diritti" className="text-xl font-bold">Cancellazione e diritti.</h2>
        <p>Da <em>Il mio account</em> puoi chiedere la cancellazione del tuo account studente confermando la tua identità. Il servizio elimina l’identità di accesso, il profilo, i tentativi, le risposte salvate e gli eventi di approvazione che ti riguardano. Puoi contattare il titolare se non riesci ad accedere o a completare la procedura. I dati già presenti nei log dei fornitori, nelle copie di sicurezza o nelle email ricevute seguono i rispettivi tempi di conservazione. Puoi chiedere accesso, rettifica, cancellazione e limitazione del trattamento, opporti al trattamento basato sul legittimo interesse e chiedere la portabilità quando applicabile. Puoi presentare un reclamo al Garante per la protezione dei dati personali o a un’altra autorità di controllo competente.</p>
      </section>
      <Link href="/esercizi" className="action-secondary">Torna agli esercizi</Link>
    </article>
  );
}
