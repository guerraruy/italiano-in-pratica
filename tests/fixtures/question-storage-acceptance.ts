import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { basicQuiz } from "./import-schema";
import { CONJUGATION_PERSONS } from "@/lib/quiz/metadata";
import type { QuizImportV1 } from "@/lib/validation/import-schema";

export const personalTenses = Array.from({ length: 9 }, (_, i) => `tempo sintetico ${i + 1}`);
export const tenses = [...personalTenses, "gerundio", "participio passato", "imperativo"];
export const verb = (index: number) => `verbo sintetico ${String(index).padStart(4, "0")}`;
/** Exactly 64 slots/verb; generate only one bounded incoming batch at a time. */
export function collectionPart(first: number, end: number): QuizImportV1 {
  const result = basicQuiz();
  result.edition.settings.shuffleOptions = false;
  result.questions = [];
  for (let v = first; v < end; v++) {
    let slot = 0;
    const add = (tense: string, person?: NonNullable<QuizImportV1["questions"][number]["metadata"]>["person"], polarity?: "affirmative" | "negative") => {
      result.questions.push({ id: `v${v}-q${slot++}`, type: "text-input", prompt: "Scrivi la forma sintetica richiesta.",
        metadata: { verb: verb(v), tense, ...(person ? { person } : {}), ...(polarity ? { polarity } : {}) },
        acceptedAnswers: ["forma sintetica", "altra forma sintetica"], explanation: "Esempio artificiale per verificare l’archivio." });
    };
    for (const tense of personalTenses) for (const person of CONJUGATION_PERSONS) add(tense, person);
    add("gerundio"); add("participio passato");
    for (const polarity of ["affirmative", "negative"] as const) for (const person of ["tu", "Lei", "noi", "voi"] as const) add("imperativo", person, polarity);
  }
  result.filters = [{ key: "verb", label: "Verbo", values: Array.from({ length: end - first }, (_, i) => verb(first + i)) },
    { key: "tense", label: "Tempo verbale", values: tenses }];
  return result;
}

export function percentiles(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  if (!sorted.length) throw new Error("Nessuna misura.");
  return { n: sorted.length, p50: sorted[Math.ceil(sorted.length * .5) - 1], p95: sorted[Math.ceil(sorted.length * .95) - 1], max: sorted.at(-1)! };
}

export function openReport() {
  const directory = mkdtempSync(join(tmpdir(), "iip-sqs08-"));
  const path = join(directory, "acceptance.json");
  const started = performance.now();
  const report = { version: 1, state: "running", startedAt: new Date().toISOString(), elapsedMs: 0,
    operations: [] as Record<string, unknown>[], resources: [] as Record<string, number>[],
    plans: [] as Record<string, unknown>[], checks: [] as string[], stop: "" };
  const save = () => { report.elapsedMs = performance.now() - started; writeFileSync(path, JSON.stringify(report, null, 2), { mode: 0o600 }); };
  save();
  return { report, save, path, started };
}

/** No everyday exec: require the runner's fresh project on the exclusive DB port. */
export function resourceReader() {
  const ids = execFileSync("docker", ["ps", "-q", "--filter", "publish=55422"], { encoding: "utf8" }).trim().split(/\s+/);
  if (ids.length !== 1 || !/^[a-f0-9]+$/.test(ids[0])) throw new Error("Contenitore isolato non identificato.");
  const [container] = JSON.parse(execFileSync("docker", ["inspect", ids[0]], { encoding: "utf8" }));
  const project = container.Config.Labels["com.supabase.cli.project"];
  if (!/^iip-tests-[a-f0-9]{12}$/.test(project) || container.HostConfig.PortBindings["5432/tcp"]?.[0]?.HostPort !== "55422" ||
    container.HostConfig.PortBindings["5432/tcp"]?.[0]?.HostIp !== "127.0.0.1") throw new Error("Identità isolata non valida.");
  return () => {
    const output = execFileSync("docker", ["exec", ids[0], "sh", "-c",
      "cat /proc/meminfo /proc/vmstat /sys/fs/cgroup/memory.events; cat /proc/pressure/memory; df -Pk /"], { encoding: "utf8", timeout: 5000 });
    const number = (key: string) => Number(new RegExp(`^${key}:?\\s+(\\d+)`, "m").exec(output)?.[1] ?? NaN);
    const disk = output.trim().split("\n").at(-1)!.trim().split(/\s+/);
    return { availableKiB: number("MemAvailable"), totalKiB: number("MemTotal"), swapUsedKiB: number("SwapTotal") - number("SwapFree"),
      swapIn: number("pswpin"), swapOut: number("pswpout"), oom: number("oom_kill"),
      psi10: Number(/^some avg10=([\d.]+)/m.exec(output)?.[1]), diskFreeKiB: Number(disk[3]), diskUsedPercent: Number(disk[4].replace("%", "")),
      rss: process.memoryUsage().rss, heap: process.memoryUsage().heapUsed };
  };
}
