// Project-local CLI launcher. Never change Docker's global configuration.
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync, chmodSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const project = "italiano-in-pratica";
const network = `${project}-local`;
const dockerPath = spawnSync("which", ["docker"], { encoding: "utf8" }).stdout?.trim();
if (!dockerPath || dockerPath === resolve(root, "scripts/local-docker/docker")) {
  throw new Error("A real Docker CLI on PATH is required.");
}
function docker(args) {
  const result = spawnSync(dockerPath, args, { encoding: "utf8" });
  if (result.status !== 0) throw new Error(`Docker check failed: ${args[0]}`);
  return result.stdout;
}
function checkBindings() {
  const ids = docker(["ps", "-aq", "--filter", `label=com.supabase.cli.project=${project}`]).trim().split(/\s+/).filter(Boolean);
  if (!ids.length) return;
  const containers = JSON.parse(docker(["inspect", ...ids]));
  for (const c of containers) {
    if (c.HostConfig.NetworkMode === "host" || c.HostConfig.PublishAllPorts) throw new Error("Unsafe container network mode.");
    for (const bindings of Object.values(c.HostConfig.PortBindings ?? {})) {
      if (bindings.some((b) => b.HostIp !== "127.0.0.1")) throw new Error(`Unsafe configured port binding: ${c.Name}`);
    }
    for (const bindings of Object.values(c.NetworkSettings.Ports ?? {})) {
      if (bindings?.some((b) => b.HostIp !== "127.0.0.1")) throw new Error(`Unsafe effective port binding: ${c.Name}`);
    }
  }
  console.log(`Verified explicit IPv4 loopback bindings on ${containers.length} project containers; no IPv6 publications.`);
}
const operation = process.argv[2];
if (!["start", "reset", "stop", "check"].includes(operation)) throw new Error("Use start, reset, stop or check.");
if (!/^project_id = "italiano-in-pratica"$/m.test(readFileSync(resolve(root, "supabase/config.toml"), "utf8"))) {
  throw new Error("Refusing an unexpected Supabase project.");
}
const commands = {
  start: ["start", "--network-id", network],
  reset: ["db", "reset", "--local", "--network-id", network],
  stop: ["stop"],
};
function cli(args) {
  // Suppress CLI status output: it includes local privileged keys. Failures are
  // reported by exit code; use local CLI diagnostics privately if needed.
  const result = spawnSync(resolve(root, "node_modules/.bin/supabase"), args, {
    cwd: root,
    env: { ...process.env, IIP_REAL_DOCKER: dockerPath, PATH: `${resolve(root, "scripts/local-docker")}:${process.env.PATH}` },
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 16 * 1024 * 1024,
  });
  if (result.status !== 0) {
    const log = resolve(root, "supabase/.temp/local-cli.log");
    mkdirSync(dirname(log), { recursive: true });
    writeFileSync(log, `${result.stdout ?? ""}\n${result.stderr ?? ""}`, { mode: 0o600 });
    chmodSync(log, 0o600);
    console.error("Private CLI diagnostics: supabase/.temp/local-cli.log (may contain credentials; never share or commit).");
  }
  return result;
}
if (operation !== "stop") {
  const [n] = JSON.parse(docker(["network", "inspect", network]));
  if (n.Driver !== "bridge" || n.EnableIPv6 || n.Options?.["com.docker.network.bridge.host_binding_ipv4"] !== "127.0.0.1") {
    throw new Error("Expected the documented IPv4 loopback bridge network.");
  }
  checkBindings(); // Never restart pre-existing containers with unsafe mappings.
}
if (operation !== "check") {
  console.log(`Local Supabase ${operation}...`);
  const result = cli(commands[operation]);
  if (result.status !== 0) {
    if (operation !== "stop") cli(commands.stop);
    console.error(`Local Supabase ${operation} failed (exit ${result.status ?? "unknown"}); stack stop requested. CLI output withheld because it may contain credentials.`);
    process.exitCode = 1;
  } else {
    try { checkBindings(); console.log(`Local Supabase ${operation} completed.`); }
    catch (error) { cli(commands.stop); throw error; }
  }
}
