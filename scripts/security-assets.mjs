import { readFileSync, readdirSync, existsSync } from "node:fs";
import { resolve, relative } from "node:path";

export function browserArtifacts(root = process.cwd()) {
  const files = [];
  function walk(directory, accept) {
    if (!existsSync(directory)) return;
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = resolve(directory, entry.name);
      if (entry.isDirectory()) walk(path, accept);
      else if (accept(path)) files.push(path);
    }
  }
  walk(resolve(root, ".next/static"), () => true);
  walk(resolve(root, "public"), () => true);
  // Only prerendered HTML/RSC are serving artifacts here, never server JS/maps.
  walk(resolve(root, ".next/server/app"), p => /\.(html|rsc)$/.test(p));
  if (!files.some(p => p.includes("/.next/static/") && p.endsWith(".js"))) throw new Error("Production browser build missing.");
  return files;
}

export function inspectBrowserArtifacts(markers = [], root = process.cwd()) {
  const secrets = Object.entries(process.env).filter(([name, value]) => value && value.length >= 8 &&
    !name.startsWith("NEXT_PUBLIC_") && /(?:SECRET|PASSWORD|SERVICE_ROLE_KEY|DATABASE_URL|REFRESH_TOKEN|VERIFICATION_TOKEN)/.test(name)).map(([, value]) => value);
  const buildMarkers = JSON.parse(process.env.IIP_SECURITY_BUILD_MARKERS ?? "[]");
  if (!Array.isArray(buildMarkers) || buildMarkers.some(value => typeof value !== "string" || !value)) throw new Error("Invalid security build markers.");
  const forbidden = [...markers, ...buildMarkers, ...secrets, "SUPABASE_SERVICE_ROLE_KEY", "ATTEMPT_SIGNING_SECRET", "revision_answer_keys", "begin_account_erasure", "save_graded_attempt"];
  const files = browserArtifacts(root);
  for (const path of files) {
    const bytes = readFileSync(path), body = bytes.toString("utf8");
    for (const value of forbidden) {
      for (const encoded of [value, JSON.stringify(value).slice(1, -1), encodeURIComponent(value), Buffer.from(value).toString("base64")]) {
        if (body.includes(encoded)) throw new Error(`Protected value in browser artifact: ${relative(root, path)}`);
      }
    }
    for (const token of body.match(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g) ?? []) {
      try {
        if (JSON.parse(Buffer.from(token.split(".")[1], "base64url")).role === "service_role") throw new Error(`Privileged JWT in browser artifact: ${relative(root, path)}`);
      } catch (error) { if (error.message.startsWith("Privileged JWT")) throw error; }
    }
  }
  return { files: files.length };
}

// Playwright's CommonJS test loader also imports this helper; avoid import.meta
// so the same scanner runs in both installed test runtimes and native Node ESM.
if (process.argv[1] && /(?:^|[/\\])security-assets\.mjs$/.test(process.argv[1])) {
  console.log(`Security scan passed: ${inspectBrowserArtifacts().files} browser-accessible artifacts; no checked private values.`);
}
