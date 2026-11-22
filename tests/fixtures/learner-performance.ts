import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { requireTestEnvironment } from "./test-environment";

// The owner CLI helper uses import.meta and cannot be loaded by Playwright's
// CommonJS transform. Keep its same preconnection endpoint/ownership boundary.
export function verifyPerformanceOwnership() {
  requireTestEnvironment(true);
  const project = process.env.SQS08F2_PROJECT;
  if (!/^iip-tests-[a-f0-9]{12}$/.test(project ?? "")) throw Error("Exact performance project required");
  const ids = execFileSync("docker", ["ps", "-q", "--filter", "publish=55422"], { encoding: "utf8" }).trim().split(/\s+/).filter(Boolean);
  if (ids.length !== 1) throw Error("One owned database required");
  const [container] = JSON.parse(execFileSync("docker", ["inspect", ids[0]], { encoding: "utf8" }));
  if (container.Config.Labels["com.supabase.cli.project"] !== project ||
    JSON.stringify(container.NetworkSettings.Ports["5432/tcp"]) !== JSON.stringify([{ HostIp: "127.0.0.1", HostPort: "55422" }])) throw Error("Owned loopback binding required");
}

export const group = "30000000-0000-4000-8000-000000000001";
export const filters = { verb: ["andare"], tense: ["presente"] };
export const reportPath = (kind: string) => join(tmpdir(), `iip-sqs08f2-${process.env.SQS08F2_PROJECT}-${kind}.json`);
export function saveReport(kind: string, value: unknown) {
  writeFileSync(reportPath(kind), JSON.stringify(value, null, 2), { mode: 0o600 });
}
export function distribution(ms: number[]) {
  if (ms.length !== 30 || ms.some(n => !Number.isFinite(n) || n < 0)) throw Error("Thirty valid samples required");
  const sorted = [...ms].sort((a, b) => a - b);
  return { n: ms.length, min: sorted[0], p50: sorted[14], p95: sorted[28], max: sorted[29], rawMs: ms };
}
