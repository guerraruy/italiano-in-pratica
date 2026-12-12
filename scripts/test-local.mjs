// Full local acceptance against a fresh, separately owned synthetic Supabase stack.
// Never reads .env.local, invokes db reset, or stops the everyday project.
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { cpSync, existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "node:net";
import pg from "pg";
import { insertSecurityContent } from "../tests/fixtures/security-content.mjs";
const historyPhases = process.env.SQS08C_HISTORY === "1";
const twentyRevisions = process.argv[2] === "integration" && process.argv.length === 4
  && process.argv[3] === "tests/integration/question-storage-twenty-revisions.test.ts";
const phased = historyPhases ? await import("./question-storage/phased.ts") : null;

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const requestedMode = process.argv[2] ?? "all";
const preview = requestedMode === "preview";
const mode = preview ? "e2e" : requestedMode;
const previewArgs = process.argv.slice(3);
if (preview && (previewArgs[0] !== "subtopics" || previewArgs.length > 3 || (previewArgs.length > 1 && previewArgs[1] !== "--verify")))
  throw new Error("Use test:local preview subtopics [--verify [pattern]].");
const previewVerification = preview && previewArgs[1] === "--verify";
const previewPattern = previewVerification ? previewArgs[2] : undefined;
const selectors = preview ? ["subtopics.spec.ts", "--workers=1", "-g", "learner setup"] : process.argv.slice(3);
const learnerPerformance = mode === "e2e" && selectors.length === 3
  && selectors[0] === "question-storage-learner-performance" && selectors[1] === "--workers=1" && selectors[2] === "--project=phone-390";
const adminDeadlines = mode === "integration" && selectors.length === 1
  && selectors[0] === "tests/integration/question-storage-admin-deadlines.test.ts";
const nativeStudyFlow = (mode === "e2e" && selectors.length === 2 && selectors[0] === "question-storage-native-study-flow" && selectors[1] === "--workers=1")
  || (mode === "integration" && selectors.length === 1 && selectors[0] === "tests/integration/question-storage-native-study-flow.test.ts");
if (!["all", "integration", "e2e"].includes(mode) || (mode === "all" && selectors.length)) throw new Error("Use test:local [all|integration|e2e] [suite selectors for integration/e2e only].");
const project = `iip-tests-${randomBytes(6).toString("hex")}`;
const network = "italiano-in-pratica-local";
const dockerPath = spawnSync("which", ["docker"], { encoding: "utf8" }).stdout?.trim();
if (!dockerPath || dockerPath === resolve(root, "scripts/local-docker/docker")) throw new Error("Real Docker CLI required.");
function docker(args) {
  const result = spawnSync(dockerPath, args, { encoding: "utf8" });
  if (result.status !== 0) throw new Error(`Docker ${args[0]} failed.`);
  return result.stdout;
}
const [bridge] = JSON.parse(docker(["network", "inspect", network]));
if (bridge.Driver !== "bridge" || bridge.EnableIPv6 || bridge.Options?.["com.docker.network.bridge.host_binding_ipv4"] !== "127.0.0.1") throw new Error("Expected the documented IPv4 loopback bridge.");
for (const port of [3100, 55420, 55421, 55422, 55424, ...(learnerPerformance ? [19229] : [])]) {
  await new Promise((accept, reject) => {
    const server = createServer();
    server.once("error", () => reject(new Error(`Port ${port} is occupied; no service was stopped.`)));
    server.listen(port, "127.0.0.1", () => server.close(accept));
  });
}
// A test run owns only newly created resources; never adopt an older stack.
if (docker(["ps", "-aq", "--filter", `label=com.supabase.cli.project=${project}`]).trim() ||
    docker(["volume", "ls", "-q"]).split(/\s+/).some(name => name.endsWith(`_${project}`))) throw new Error("Test project already exists; refusing reuse.");
const workdir = mkdtempSync(resolve(tmpdir(), "iip-tests-"));
mkdirSync(resolve(workdir, "supabase"));
let config = readFileSync(resolve(root, "supabase/config.toml"), "utf8");
if (!/^project_id = "italiano-in-pratica"$/m.test(config)) throw new Error("Unexpected source configuration.");
config = config.replace('project_id = "italiano-in-pratica"', `project_id = "${project}"`).replaceAll("5532", "5542").replace('site_url = "http://127.0.0.1:3000"', 'site_url = "http://127.0.0.1:3100"');
writeFileSync(resolve(workdir, "supabase/config.toml"), config);
if (historyPhases) phased.stagePrefix(root, workdir, project);
else cpSync(resolve(root, "supabase/migrations"), resolve(workdir, "supabase/migrations"), { recursive: true });
cpSync(resolve(root, "supabase/templates"), resolve(workdir, "supabase/templates"), { recursive: true });
cpSync(resolve(root, "supabase/seed.sql"), resolve(workdir, "supabase/seed.sql"));
if (historyPhases) {
  const scoped = twentyRevisions || (mode === "integration" && selectors.length === 1 && selectors[0] === "tests/integration/question-storage-history-transition.test.ts")
    || (mode === "integration" && selectors.length === 3 && selectors[0] === "tests/integration/question-storage-history-transition.test.ts" && selectors[1] === "-t" && selectors[2] === "preserves default-deny")
    || (mode === "e2e" && selectors.length === 2 && selectors[0] === "question-storage-history-transition" && selectors[1] === "--workers=1");
  if (!scoped) throw new Error("S-QS-08C requires its exact focused selector.");
}
const cliEnv = { ...process.env, IIP_REAL_DOCKER: dockerPath, PATH: `${resolve(root, "scripts/local-docker")}:${process.env.PATH}` };
let child;
let interrupted = false;
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => { interrupted = true; child?.kill(signal); });
async function command(executable, args, env, capture = false) {
  if (interrupted) throw new Error("Test run interrupted.");
  return await new Promise((accept, reject) => {
    child = spawn(executable, args, { cwd: root, env, stdio: capture ? ["ignore", "pipe", "pipe"] : "inherit" });
    let output = "", errors = "";
    if (capture) { child.stdout.on("data", data => { output += data; }); child.stderr.on("data", data => { errors += data; }); }
    child.once("error", reject);
    child.once("exit", (code) => {
      child = undefined;
      if (code === 0) accept(output);
      else {
        if (capture) writeFileSync(resolve(workdir, "private-cli.log"), `${output}\n${errors}`, { mode: 0o600 });
        reject(new Error(`${executable === "npm" ? `npm ${args.join(" ")}` : "Isolated Supabase command"} failed (${code});${capture ? ` private diagnostics: ${workdir}/private-cli.log` : " see output above"}`));
      }
    });
  });
}
const cli = (args) => command(resolve(root, "node_modules/.bin/supabase"), [...args, "--workdir", workdir], cliEnv, true);
function checkBindings() {
  const ids = docker(["ps", "-aq", "--filter", `label=com.supabase.cli.project=${project}`]).trim().split(/\s+/).filter(Boolean);
  if (!ids.length) throw new Error("Isolated containers missing.");
  for (const container of JSON.parse(docker(["inspect", ...ids]))) {
    if (container.HostConfig.NetworkMode === "host" || container.HostConfig.PublishAllPorts) throw new Error("Unsafe isolated network mode.");
    for (const ports of [container.HostConfig.PortBindings, container.NetworkSettings.Ports]) {
      for (const bindings of Object.values(ports ?? {})) if (bindings?.some(binding => binding.HostIp !== "127.0.0.1")) throw new Error("Unsafe isolated publication.");
    }
  }
  console.log(`Verified ${ids.length} isolated containers: IPv4 loopback only.`);
}
let started = false, cleaned = false;
try {
  console.log(`Starting fresh synthetic test project ${project} (55421/55422); everyday data is excluded.`);
  started = true;
  await cli(["start", "--network-id", network]);
  checkBindings();
  const status = JSON.parse(await cli(["status", "-o", "json"]));
  if (status.API_URL !== "http://127.0.0.1:55421" || new URL(status.DB_URL).port !== "55422" || !status.ANON_KEY || !status.SERVICE_ROLE_KEY) throw new Error("Unexpected isolated endpoints/keys.");
  const env = { ...process.env, IIP_THEORY_FIXTURES: "1", IIP_ABUSE_LOCAL_MODE: "isolated-test", TEST_SUPABASE_URL: status.API_URL, TEST_DATABASE_URL: status.DB_URL,
    TEST_SUPABASE_PUBLISHABLE_KEY: status.ANON_KEY, TEST_SUPABASE_SERVICE_ROLE_KEY: status.SERVICE_ROLE_KEY,
    NEXT_PUBLIC_SUPABASE_URL: status.API_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: status.ANON_KEY,
    SUPABASE_SERVICE_ROLE_KEY: status.SERVICE_ROLE_KEY, ATTEMPT_SIGNING_SECRET: randomBytes(32).toString("hex"),
    // Never inherit this opt-in into ordinary discovery or unrelated selectors.
    SQS08E_PROJECT: nativeStudyFlow || learnerPerformance ? project : "",
    SQS08F2_PROJECT: learnerPerformance ? project : "",
    SQS08F1_PROJECT: adminDeadlines ? project : "",
    ...(historyPhases ? { SQS08C_PROJECT: project, SQS08C_WORKDIR: workdir } : {}) };
  const npm = (script, selection = selectors) => command("npm", ["run", script, ...(["test:integration", "test:e2e"].includes(script) && selection.length ? ["--", ...selection] : [])], env);
  if (mode === "all") { await npm("lint"); await npm("typecheck"); await npm("test:unit"); }
  if (historyPhases) {
    // Prefix checks perform real resumable backfill/certification, without suffix DDL.
    if (twentyRevisions || (mode === "integration" && selectors.length === 3)) {
      await phased.backfillPhase({ root, workdir, project, url: status.DB_URL });
    } else await npm("test:integration", ["tests/integration/question-storage-phased-runner.test.ts"]);
    const result = await phased.resumePhases({ root, workdir, project, url: status.DB_URL }, () => cli(["migration", "up", "--local"]));
    await phased.resumePhases({ root, workdir, project, url: status.DB_URL }, async () => { throw new Error("A completed ledger must not invoke migration again."); });
    console.log(`Verified phased forward installation: ${result.migrations} ledger entries / ${result.revisions} certified synthetic revisions / ${result.questions} questions.`);
  }
  // This focused opt-in owns one setup run. Fail before a build/browser matrix,
  // rather than rerunning broken SQL setup in every Playwright worker/project.
  if (mode === "e2e" && process.env.SQS08C_HISTORY === "1") {
    await npm("test:integration", ["tests/integration/question-storage-history-transition.test.ts"]);
  }
  // Build under the isolated public URL/key; never serve a main-dataset build.
  if (mode === "e2e" && (nativeStudyFlow || learnerPerformance)) {
    await npm("test:integration", ["tests/integration/question-storage-native-study-flow.test.ts"]);
  }
  if (learnerPerformance) {
    if (process.env.SQS08F2_HTTP_ONLY !== "1") await npm("test:integration", ["tests/integration/question-storage-learner-performance.test.ts"]);
    // One isolated production build; existing secrecy evidence remains valid.
    // Harness-only retries may reuse a completed build, but only with unchanged
    // production source and an exact compiled disposable public URL/key match.
    const productionDiff = spawnSync("git", ["diff", "--name-only", "HEAD", "--", "app", "components", "lib", "content", "supabase", "package.json", "package-lock.json", "next.config.ts"], { encoding: "utf8" });
    const chunks = resolve(root, ".next/server/chunks");
    const reusable = process.env.SQS08F2_REUSE_BUILD === "1" && productionDiff.status === 0 && !productionDiff.stdout.trim()
      && existsSync(resolve(root, ".next/BUILD_ID")) && existsSync(chunks)
      && readdirSync(chunks).filter(name => name.endsWith(".js")).some(name => {
        const bytes = readFileSync(resolve(chunks, name), "utf8");
        return bytes.includes(status.API_URL) && bytes.includes(status.ANON_KEY);
      });
    if (reusable) console.log("Reusing completed isolated build: unchanged production source and exact public binding match.");
    else try { await command("npm", ["run", "build"], env, true); }
    catch (error) {
      // The known advisory interrupts a completed build once and explicitly
      // requests one unchanged retry. Keep that retry in the same owned stack.
      const diagnostics = readFileSync(resolve(workdir, "private-cli.log"), "utf8");
      if (!diagnostics.includes("SecurityFatalError") || !diagnostics.includes("Retry the same command")) throw error;
      console.log("Known Next.js advisory interrupted the build; retrying once unchanged. No dependency upgrade.");
      await npm("build");
    }
  }
  if (mode !== "integration" && !learnerPerformance) {
    // Commit unique protected content before building: detect build-time data
    // inlining too, rather than scanning markers first created after compilation.
    const probeDb = new pg.Client({ connectionString: status.DB_URL });
    await probeDb.connect();
    try {
      const sentinel = await insertSecurityContent(probeDb);
      env.IIP_SECURITY_BUILD_MARKERS = JSON.stringify(sentinel.privateMarkers);
      await npm("build"); await npm("test:security:assets");
      // The entire stack is disposable. Remove only this build probe before
      // feature suites, whose exact published inventory must remain unchanged.
      await probeDb.query("begin");
      await probeDb.query("set local session_replication_role='replica'");
      for (const table of ["revision_answer_keys", "revision_questions"]) await probeDb.query(`delete from public.${table} where revision_id=any($1::uuid[])`, [[sentinel.revision, sentinel.draft]]);
      await probeDb.query("delete from public.edition_revisions where edition_id=$1", [sentinel.edition]);
      await probeDb.query("delete from public.quiz_editions where id=$1", [sentinel.edition]);
      await probeDb.query("delete from public.quizzes where id=$1", [sentinel.quiz]);
      await probeDb.query("commit");
    } finally { await probeDb.end(); }
  }
  if (mode !== "e2e") await npm("test:integration");
  if (mode !== "integration" && (!preview || (previewVerification && !previewPattern))) {
    // This reviewed campaign runs the failing desktop flow first, then its
    // remaining viewports, under one owned database/build/cleanup scope.
    if (mode === "e2e" && selectors.length === 2 && ["question-storage-admin-transport", "question-storage-native-study-flow"].includes(selectors[0]) && selectors[1] === "--workers=1") {
      await npm("test:e2e", [...selectors, "--project=desktop-1280"]);
      await npm("test:e2e", [...selectors, "--project=phone-360", "--project=phone-390", "--project=tablet-768", "--project=reduced-motion-390"]);
    } else await npm("test:e2e", learnerPerformance ? [...selectors, "--config=playwright.performance.config.ts"] : selectors);
  }
  if (preview) {
    if (previewVerification) {
      await npm("test:e2e", [...(previewPattern ? ["subtopics.spec.ts"] : []), "independent-size.spec.ts", "direct-submission.spec.ts",
        "--workers=1", "--project=desktop-1280", "-g", previewPattern ?? "independent size:|accessible confirmation and 12 with"]);
    }
    const { insertSubtopicPreview } = await import("../tests/fixtures/subtopic-preview.mjs");
    const db = new pg.Client({ connectionString: status.DB_URL });
    await db.connect();
    let path;
    try { path = await insertSubtopicPreview(db); } finally { await db.end(); }
    console.log(`Disposable preview: http://127.0.0.1:3100${path} (Ctrl-C to stop and remove the stack).`);
    await command(process.execPath, [resolve(root, "node_modules/next/dist/bin/next"), "start", "--hostname", "127.0.0.1", "--port", "3100"], env);
  }
} catch (error) { console.error(error.message); process.exitCode = 1; }
finally {
  if (started) {
    // Ignore the interrupted flag for cleanup, scoped to this exact fresh project.
    interrupted = false;
    try {
      await cli(["stop", "--no-backup"]);
      const containers = docker(["ps", "-aq", "--filter", `label=com.supabase.cli.project=${project}`]).trim();
      if (containers || docker(["volume", "ls", "-q"]).split(/\s+/).some(name => name.endsWith(`_${project}`))) throw new Error("Isolated resources remain.");
      cleaned = true;
      console.log("Removed only this run's isolated containers and data volumes.");
    } catch (error) { console.error(`Cleanup failed for ${project}: ${error.message}`); process.exitCode = 1; }
  }
  if (cleaned && !process.exitCode) rmSync(workdir, { recursive: true });
}
