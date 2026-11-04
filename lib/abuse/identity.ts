import "server-only";
import { isIP } from "node:net";
import { createHmac } from "node:crypto";

/** Only Vercel's own ingress is trusted; no arbitrary forwarding chain parsing. */
export function requestIdentity(headers: Headers, env: Record<string, string | undefined> = process.env): string {
  if (env.VERCEL !== "1") return "unresolved";
  const value = headers.get("x-vercel-forwarded-for")?.trim();
  if (!value || value.length > 45 || value.includes("%") || !isIP(value)) return "unresolved";
  // URL canonicalizes equivalent IPv6 spellings. Collapse IPv4-mapped addresses.
  if (isIP(value) === 4) return value;
  const canonical = new URL(`http://[${value}]/`).hostname.slice(1, -1);
  if (canonical.startsWith("::ffff:")) {
    const parts = canonical.slice(7).split(":");
    if (parts.length === 2) {
      const n = parseInt(parts[0], 16) * 65536 + parseInt(parts[1], 16);
      return [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join(".");
    }
  }
  // /64 keeps privacy-address rotation within the same household quota.
  const [left, right] = canonical.split("::");
  const a = left ? left.split(":") : [], b = right ? right.split(":") : [];
  const expanded = right === undefined ? a : [...a, ...Array(8 - a.length - b.length).fill("0"), ...b];
  return expanded.slice(0, 4).map(x => x.padStart(4, "0")).join(":") + "::/64";
}

export function localQuotaMode(env: Record<string, string | undefined> = process.env) {
  // Any hosting marker (including an unexpected value) disables this exception.
  // No request header, Host value or client address participates in this decision.
  if (["VERCEL", "VERCEL_ENV", "VERCEL_URL", "VERCEL_DEPLOYMENT_ID"].some(key => env[key] !== undefined)) return false;
  try {
    const backend = new URL(env.NEXT_PUBLIC_SUPABASE_URL ?? "");
    if (backend.protocol !== "http:" || !["127.0.0.1", "localhost", "[::1]"].includes(backend.hostname)
      || backend.pathname !== "/" || backend.username || backend.password || backend.search || backend.hash) return false;
    if (env.IIP_ABUSE_LOCAL_MODE === "development") return env.NODE_ENV === "development";
    // The production-build browser harness is a separate explicit test mode,
    // requiring the complete guarded disposable-stack tuple, never just localhost.
    if (env.IIP_ABUSE_LOCAL_MODE !== "isolated-test") return false;
    const database = new URL(env.TEST_DATABASE_URL ?? "");
    return backend.origin === "http://127.0.0.1:55421" && env.TEST_SUPABASE_URL === backend.origin
      && database.protocol === "postgresql:" && database.hostname === "127.0.0.1" && database.port === "55422"
      && database.pathname === "/postgres" && database.username === "postgres" && !database.search && !database.hash
      && !!env.TEST_SUPABASE_PUBLISHABLE_KEY && env.TEST_SUPABASE_PUBLISHABLE_KEY === env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
      && !!env.TEST_SUPABASE_SERVICE_ROLE_KEY && env.TEST_SUPABASE_SERVICE_ROLE_KEY === env.SUPABASE_SERVICE_ROLE_KEY
      && /^[a-f0-9]{64}$/i.test(env.ATTEMPT_SIGNING_SECRET ?? "");
  } catch { return false; }
}
export function bucketHash(category: string, identity: string) {
  const secret = process.env.ATTEMPT_SIGNING_SECRET;
  if (!/^[a-f0-9]{64}$/i.test(secret ?? "")) throw new Error("Abuse configuration unavailable");
  return createHmac("sha256", Buffer.from(secret!, "hex")).update(`iip-abuse-v1\0${category}\0${identity}`).digest("hex");
}
