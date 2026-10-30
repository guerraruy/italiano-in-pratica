// Foreground, project-scoped supervisor. No reset, migration, seed or volume removal.
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { setTimeout as delay } from "node:timers/promises";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const lock = resolve(root, "supabase/.temp/dev-local.lock");
const ownerFile = resolve(lock, "owner.json");
const url = "http://127.0.0.1:3000";
const project = "italiano-in-pratica";
const operation = process.argv[2];

function identity(pid) {
  if (!Number.isInteger(pid) || pid <= 1) return "";
  const result = spawnSync("ps", ["-p", String(pid), "-o", "lstart=", "-o", "command="], { encoding: "utf8" });
  if (result.error) throw new Error("Impossibile verificare i processi con ps.");
  return result.status === 0 ? result.stdout.trim() : "";
}
function owner() {
  try { return JSON.parse(readFileSync(ownerFile, "utf8")); }
  catch (error) { if (error.code === "ENOENT") return null; throw error; }
}
function isOwner(state) {
  return state?.root === root && state.identity && identity(state.pid) === state.identity;
}
function docker(args) {
  const result = spawnSync("docker", args, { encoding: "utf8" });
  if (result.error?.code === "ENOENT") throw new Error("Docker non trovato. Installa Docker Desktop e avvialo, poi riprova.");
  if (result.status !== 0) throw new Error("Docker non disponibile o risorsa locale mancante. Avvia Docker Desktop e verifica il progetto locale documentato nel README.");
  return result.stdout;
}
function run(command, args, quiet = false) {
  return new Promise((accept, reject) => {
    const child = spawn(command, args, { cwd: root, stdio: quiet ? ["ignore", "pipe", "pipe"] : "inherit" });
    let output = "";
    if (quiet) child.stdout.on("data", (chunk) => { output += chunk; });
    if (quiet) child.stderr.resume(); // Status can include credentials: never print it.
    child.once("error", () => reject(new Error("Comando locale non disponibile. Esegui npm ci e riprova.")));
    child.once("exit", (code) => code === 0 ? accept(output) : reject(new Error("Operazione locale non riuscita. Verifica Docker, le porte 55321/55322/55324 e i messaggi precedenti; non eseguire db:reset.")));
  });
}
const database = (action) => run(process.execPath, [resolve(root, "scripts/local-supabase.mjs"), action]);

async function freePort(port) {
  await new Promise((accept, reject) => {
    const server = createServer();
    server.once("error", () => reject(new Error(`Porta ${port} non disponibile su 127.0.0.1. Chiudi il servizio che la occupa; nessun processo estraneo verrà arrestato.`)));
    server.listen(port, "127.0.0.1", () => server.close(accept));
  });
}

async function acquire() {
  const currentIdentity = identity(process.pid);
  if (!currentIdentity) throw new Error("Impossibile identificare il processo di avvio.");
  mkdirSync(dirname(lock), { recursive: true });
  try {
    mkdirSync(lock, { mode: 0o700 });
    writeFileSync(ownerFile, JSON.stringify({ pid: process.pid, identity: currentIdentity, root }), { mode: 0o600 });
    return true;
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    // Another starter can be between mkdir and writing its owner record.
    let state = owner();
    for (let wait = 0; !state && wait < 20; wait++) { await delay(100); state = owner(); }
    if (!state) throw new Error("Blocco locale incompleto. Verifica che nessun avvio sia in corso prima di rimuovere supabase/.temp/dev-local.lock.");
    if (isOwner(state)) {
      console.log(`Italiano in Pratica è già in avvio o attivo: ${url}\nArresto: npm run dev:stop`);
      return false;
    }
    // Never discard the record of a live but unrecognised process.
    if (identity(state.pid)) throw new Error("Blocco locale appartenente a un altro processo. Verificalo manualmente; nessun servizio è stato arrestato.");
    // Reclaiming a stale directory can race with another starter replacing it.
    // Refuse instead of risking removal of a newly acquired live lock.
    throw new Error("Blocco locale obsoleto. Verifica che i servizi siano fermi prima di rimuovere supabase/.temp/dev-local.lock e riprovare.");
  }
}

async function stop() {
  const state = owner();
  if (isOwner(state)) {
    process.kill(state.pid, "SIGTERM");
    for (let wait = 0; wait < 600; wait++) {
      if (!isOwner(state)) {
        console.log("Servizi locali arrestati. Dati e volumi conservati.");
        return;
      }
      await delay(200);
    }
    throw new Error("Arresto ancora in corso. Controlla il terminale di dev:local e riprova; nessun processo estraneo è stato terminato.");
  }
  if (state && identity(state.pid)) throw new Error("Identità del processo diversa: arresto rifiutato. Verifica il terminale originale.");
  // Covers an already-running database started with db:start, and repeat stops.
  // Supabase stop is project-scoped and preserves volumes by default.
  await database("stop");
  if (state) rmSync(lock, { recursive: true });
  console.log("Servizi locali arrestati. Dati e volumi conservati.");
}

async function start() {
  if (!await acquire()) return;
  let next;
  let exited;
  let requestedStop = false;
  let databaseTouched = false;
  const requestStop = () => { requestedStop = true; };
  process.on("SIGINT", requestStop);
  process.on("SIGTERM", requestStop);
  try {
    await freePort(3000);
    docker(["info", "--format", "{{.ServerVersion}}"]);
    // Refuse first-use initialization: this workflow must reuse existing data.
    docker(["volume", "inspect", `supabase_db_${project}`]);
    const require = createRequire(import.meta.url);
    require("@next/env").loadEnvConfig(root, true, { info() {}, error() {} });
    if (process.env.NEXT_PUBLIC_SUPABASE_URL !== "http://127.0.0.1:55321" ||
        !process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
        !process.env.SUPABASE_SERVICE_ROLE_KEY ||
        !/^[a-f0-9]{64}$/i.test(process.env.ATTEMPT_SIGNING_SECRET ?? "")) {
      throw new Error("Configurazione locale incompleta: verifica .env.local seguendo .env.example (URL locale, chiavi locali e segreto di 64 cifre esadecimali). Nessun file è stato modificato.");
    }
    await database("check"); // Includes network and existing binding checks.
    if (requestedStop) return;
    databaseTouched = true;
    await database("start"); // Reuses existing containers/volumes; never resets.
    const statusOutput = await run(resolve(root, "node_modules/.bin/supabase"), ["status", "-o", "json"], true);
    let status;
    try { status = JSON.parse(statusOutput); }
    catch { throw new Error("Stato Supabase non leggibile. Verifica privatamente la CLI locale; output riservato non mostrato."); }
    if (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY !== status.ANON_KEY ||
        process.env.SUPABASE_SERVICE_ROLE_KEY !== status.SERVICE_ROLE_KEY) {
      throw new Error("Le chiavi configurate non corrispondono al Supabase locale. Verifica privatamente .env.local e supabase status; non condividere le chiavi.");
    }
    if (requestedStop) return;
    next = spawn(process.execPath, [resolve(root, "node_modules/next/dist/bin/next"), "dev", "--hostname", "127.0.0.1", "--port", "3000"], {
      cwd: root, stdio: "inherit", detached: true,
    });
    exited = new Promise((accept) => {
      next.once("error", () => accept(1));
      next.once("exit", (code) => accept(code ?? 1));
    });
    let ready = false;
    for (let wait = 0; wait < 120 && !requestedStop; wait++) {
      if (next.exitCode !== null || next.signalCode) throw new Error("Next.js si è arrestato durante l'avvio. Controlla i messaggi nel terminale.");
      try {
        const response = await fetch(`${url}/catalogo`, { signal: AbortSignal.timeout(2000) });
        await response.body?.cancel();
        if (response.ok) { ready = true; break; }
      } catch { /* Keep waiting within the bounded startup window. */ }
      await delay(500);
    }
    if (requestedStop) return;
    if (!ready) throw new Error("Next.js non è pronto. Controlla i messaggi nel terminale e la configurazione locale.");
    console.log(`\nItaliano in Pratica: ${url}\nCatalogo: ${url}/catalogo\nLascia aperto questo terminale. Arresto: Ctrl-C oppure npm run dev:stop da un altro terminale.\nDati esistenti conservati; nessun reset o seed.\n`);
    while (!requestedStop) {
      const code = await Promise.race([exited, delay(250, null)]);
      if (code !== null) throw new Error(`Next.js si è arrestato (codice ${code}).`);
    }
  } finally {
    try {
      if (next?.pid) {
        // The isolated group remains ours even if its leader has already exited.
        // Descendants may ignore SIGTERM or outlive that leader.
        const signalGroup = (signal) => {
          try { process.kill(-next.pid, signal); return true; }
          catch (error) { if (error.code !== "ESRCH") throw error; return false; }
        };
        if (signalGroup("SIGTERM")) {
          for (let wait = 0; wait < 100 && signalGroup(0); wait++) await delay(100);
          if (signalGroup(0)) signalGroup("SIGKILL");
        }
        await exited;
      }
    } finally {
      try {
        if (databaseTouched) await database("stop");
      } finally {
        rmSync(lock, { recursive: true });
        process.off("SIGINT", requestStop);
        process.off("SIGTERM", requestStop);
      }
    }
    if (databaseTouched) console.log("Servizi locali arrestati. Dati e volumi conservati.");
  }
}

try {
  if (operation === "start") await start();
  else if (operation === "stop") await stop();
  else throw new Error("Usa npm run dev:local oppure npm run dev:stop.");
} catch (error) {
  console.error(`Errore: ${error.message}`);
  process.exitCode = 1;
}
