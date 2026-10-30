// @vitest-environment node
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { mkdtempSync, mkdirSync, copyFileSync, writeFileSync, symlinkSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve, dirname } from "node:path";
import { createRequire } from "node:module";
import { createServer, type AddressInfo } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { afterEach, describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
// Give the fixture a private ephemeral port; never contend with a real dev app.
const reservation = createServer();
await new Promise<void>((accept) => reservation.listen(0, "127.0.0.1", accept));
const testPort = (reservation.address() as AddressInfo).port;
await new Promise<void>((accept) => reservation.close(() => accept()));
let fixture: string;
let child: ChildProcess | undefined;
let output = "";
let env: NodeJS.ProcessEnv;
function setup() {
  fixture = mkdtempSync(resolve(tmpdir(), "iip-dev-test-"));
  for (const folder of ["scripts", "bin", "node_modules/.bin", "node_modules/@next/env", "node_modules/next/dist/bin"]) {
    mkdirSync(resolve(fixture, folder), { recursive: true });
  }
  copyFileSync(resolve("scripts/dev-local.mjs"), resolve(fixture, "scripts/dev-local.mjs"));
  const script = resolve(fixture, "scripts/dev-local.mjs");
  writeFileSync(script, readFileSync(script, "utf8").replaceAll("3000", String(testPort)));
  symlinkSync("/bin/ps", resolve(fixture, "bin/ps"));
  symlinkSync(require.resolve("@next/env"), resolve(fixture, "node_modules/@next/env/index.js"));
  writeFileSync(resolve(fixture, "bin/docker"), `#!${process.execPath}\nconsole.log('test-runtime');`, { mode: 0o700 });
  writeFileSync(resolve(fixture, "scripts/local-supabase.mjs"), `import {appendFileSync} from 'node:fs'; appendFileSync('actions', process.argv[2]+'\\n');`);
  writeFileSync(resolve(fixture, "node_modules/.bin/supabase"), `#!${process.execPath}\nconsole.log(JSON.stringify({ANON_KEY:'local-public',SERVICE_ROLE_KEY:'local-private'}));`, { mode: 0o700 });
  writeFileSync(resolve(fixture, "node_modules/next/dist/bin/next"), `require('node:http').createServer((q,s)=>s.end('catalogo')).listen(${testPort},'127.0.0.1');`);
  env = { ...process.env, PATH: resolve(fixture, "bin"), NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:55321", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "local-public", SUPABASE_SERVICE_ROLE_KEY: "local-private", ATTEMPT_SIGNING_SECRET: "a".repeat(64) };
}
function command(action: string) {
  return spawnSync(process.execPath, [resolve(fixture, "scripts/dev-local.mjs"), action], { env, encoding: "utf8", timeout: 15000 });
}
async function launch() {
  output = "";
  child = spawn(process.execPath, [resolve(fixture, "scripts/dev-local.mjs"), "start"], { env });
  child.stdout!.on("data", (data) => { output += data; });
  child.stderr!.on("data", (data) => { output += data; });
  for (let wait = 0; wait < 100; wait++) {
    if (output.includes("Lascia aperto")) return;
    if (child.exitCode !== null) throw new Error(output);
    await delay(100);
  }
  throw new Error(`Startup timeout: ${output}`);
}
afterEach(async () => {
  if (child && child.exitCode === null) {
    child.kill("SIGTERM");
    for (let wait = 0; wait < 100 && child.exitCode === null; wait++) await delay(100);
  }
  child = undefined;
  const descendant = fixture && resolve(fixture, "descendant");
  if (descendant && existsSync(descendant)) {
    try { process.kill(Number(readFileSync(descendant, "utf8")), "SIGKILL"); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error; }
  }
  if (fixture) rmSync(fixture, { recursive: true, force: true });
});

describe("local development supervisor (isolated fake services)", () => {
  it("starts once, detects duplicates, stops only owned services and allows repeat stop", async () => {
    setup();
    await launch();
    const duplicate = command("start");
    expect(duplicate.status).toBe(0);
    expect(duplicate.stdout).toContain("già in avvio o attivo");
    expect(command("stop").status).toBe(0);
    expect(readFileSync(resolve(fixture, "actions"), "utf8")).toBe("check\nstart\nstop\n");
    expect(command("stop").status).toBe(0);
    expect(existsSync(resolve(fixture, "supabase/.temp/dev-local.lock"))).toBe(false);
  }, 20000);

  it("refuses an occupied port without stopping its listener or touching the database", async () => {
    setup();
    const listener = createServer();
    await new Promise<void>((accept) => listener.listen(testPort, "127.0.0.1", accept));
    try {
      const result = command("start");
      expect(result.status).toBe(1);
      expect(result.stderr).toContain(`Porta ${testPort} non disponibile`);
      expect(listener.listening).toBe(true);
      expect(existsSync(resolve(fixture, "actions"))).toBe(false);
    } finally { listener.close(); }
  });

  it("handles Ctrl-C by stopping both owned services and releasing ownership", async () => {
    setup();
    await launch();
    child!.kill("SIGINT");
    for (let wait = 0; wait < 100 && child!.exitCode === null; wait++) await delay(100);
    expect(child!.exitCode).toBe(0);
    expect(readFileSync(resolve(fixture, "actions"), "utf8")).toBe("check\nstart\nstop\n");
    expect(existsSync(resolve(fixture, "supabase/.temp/dev-local.lock"))).toBe(false);
  });

  it("reports missing Docker without database operations", () => {
    setup();
    rmSync(resolve(fixture, "bin/docker"));
    const result = command("start");
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("Docker non trovato");
    expect(existsSync(resolve(fixture, "actions"))).toBe(false);
  });

  it("cleans up a failed start and never runs reset or seed", () => {
    setup();
    writeFileSync(resolve(fixture, "node_modules/.bin/supabase"), `#!${process.execPath}\nprocess.exit(1);`, { mode: 0o700 });
    const result = command("start");
    expect(result.status).toBe(1);
    expect(readFileSync(resolve(fixture, "actions"), "utf8")).toBe("check\nstart\nstop\n");
    expect(existsSync(resolve(fixture, "supabase/.temp/dev-local.lock"))).toBe(false);
  });

  it("does not print credentials from a malformed private status response", () => {
    setup();
    writeFileSync(resolve(fixture, "node_modules/.bin/supabase"), `#!${process.execPath}\nconsole.log('PRIVATE_STATUS_CANARY invalid JSON');`, { mode: 0o700 });
    const result = command("start");
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("Stato Supabase non leggibile");
    expect(result.stdout + result.stderr).not.toContain("PRIVATE_STATUS_CANARY");
    expect(readFileSync(resolve(fixture, "actions"), "utf8")).toBe("check\nstart\nstop\n");
  });

  it("cleans up an owned descendant after the Next parent crashes", async () => {
    setup();
    const serverCode = `require('node:http').createServer((q,s)=>s.end('catalogo')).listen(${testPort},'127.0.0.1');`;
    writeFileSync(resolve(fixture, "node_modules/next/dist/bin/next"), `
      const descendant = require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(serverCode)}], {stdio:'ignore'});
      require('node:fs').writeFileSync('descendant', String(descendant.pid));
      setTimeout(() => process.exit(1), 300);
    `);
    // The descendant can briefly serve readiness before its parent crashes.
    try { await launch(); } catch { /* Expected crash during startup. */ }
    for (let wait = 0; wait < 150 && child!.exitCode === null; wait++) await delay(100);
    expect(child!.exitCode).toBe(1);
    expect(readFileSync(resolve(fixture, "actions"), "utf8")).toBe("check\nstart\nstop\n");
    const listener = createServer();
    await new Promise<void>((accept, reject) => {
      listener.once("error", reject);
      listener.listen(testPort, "127.0.0.1", accept);
    });
    await new Promise<void>((accept) => listener.close(() => accept()));
    expect(existsSync(resolve(fixture, "supabase/.temp/dev-local.lock"))).toBe(false);
  }, 20000);

  it("refuses automatic stale-lock recovery without touching services", () => {
    setup();
    const lock = resolve(fixture, "supabase/.temp/dev-local.lock/owner.json");
    mkdirSync(dirname(lock), { recursive: true });
    // Invalid PIDs are never signalled; this fixture represents an absent owner.
    writeFileSync(lock, JSON.stringify({ pid: -1, identity: "dead owner", root: fixture }));
    const result = command("start");
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("Blocco locale obsoleto");
    expect(existsSync(resolve(fixture, "actions"))).toBe(false);
    expect(existsSync(lock)).toBe(true);
  });

  it("refuses to signal a live PID whose start identity does not match", () => {
    setup();
    const lock = resolve(fixture, "supabase/.temp/dev-local.lock/owner.json");
    mkdirSync(dirname(lock), { recursive: true });
    writeFileSync(lock, JSON.stringify({ pid: process.pid, identity: "stale identity", root: fixture }));
    const result = command("stop");
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("Identità del processo diversa");
    expect(existsSync(resolve(fixture, "actions"))).toBe(false);
  });
});
