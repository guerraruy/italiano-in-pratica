import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import { getCurrentAccount } from "@/lib/auth/authorization";
import { createGradingClient } from "@/lib/supabase/grading";
import { clearProgress, recordProgress, studyRows, validProgress, maxVerbsPerRequest, type Progress } from "./progress";
import { readConjugationStudy, StudyError } from "./read-conjugations";
import { normalizeAnswer } from "@/lib/quiz/normalization";

const label = z.string().min(1).max(200);
const scope = z.strictObject({ verb: label, tense: label });
const row = scope.extend({
  polarity: z.enum(["affirmative", "negative"]).nullable(),
  person: label.nullable(),
  answer: z.string().max(10000).refine(a => !!normalizeAnswer(a)),
});
export const actionSchema = z.strictObject({
  token: z.string().regex(/^[0-9a-f]{64}$/u),
  action: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("clear"), scope: scope.nullable() }),
    z.strictObject({ kind: z.literal("verify"), rows: z.array(row).min(1).max(24 * 8 * maxVerbsPerRequest) }),
  ]),
});
type Account = NonNullable<Awaited<ReturnType<typeof getCurrentAccount>>>;
export function canSync(account: Account) {
  return account.status.email_verified && !!account.user.email_confirmed_at && account.status.approval_status === "approved";
}
const token = (owner: string, version: string | null) =>
  createHash("sha256").update(JSON.stringify(["study-v1", owner, version])).digest("hex");

// Pin an open page to its original account even if another tab changes cookies.
export const studyOwner = (id: string) => createHash("sha256").update("study-page:" + id).digest("hex");

async function access(account: Account, expected: string | null, replacement: Progress | null) {
  if (!canSync(account)) throw new StudyError(undefined, 403);
  const { data, error } = await createGradingClient().rpc("study_progress", {
    target: account.user.id, expected, replacement,
  });
  if (error || !data || (data.version !== null && !z.uuid().safeParse(data.version).success)) {
    throw new StudyError(undefined, error?.code === "40001" ? 409 : error?.code === "42501" ? 403 : 503);
  }
  return { version: data.version as string | null, history: data.history as unknown };
}

export async function accountProgress(account: Account, input?: z.infer<typeof actionSchema>) {
  const snapshot = await access(account, null, null);
  const { history, version } = snapshot;
  if (!validProgress(history)) throw new StudyError();
  const current = token(account.user.id, version);
  if (!input) return { token: current, history };
  if (input.token !== current) throw new StudyError(undefined, 409);
  const { action } = input;
  let next: Progress;
  if (action.kind === "clear") {
    next = clearProgress(history, action.scope);
  } else {
    const selections = new Map<string, Set<string>>();
    for (const { verb, tense } of action.rows) {
      const tenses = selections.get(verb) ?? new Set<string>();
      selections.set(verb, tenses.add(tense));
      if (selections.size > maxVerbsPerRequest || tenses.size > 24) throw new StudyError(undefined, 400);
    }
    const entries = Array.from(selections);
    const groups = [];
    for (let i = 0; i < entries.length; i += 4) {
      groups.push(...await Promise.all(entries.slice(i, i + 4).map(async ([verb, tenses]) => {
        const { tables } = await readConjugationStudy(account.client, { verb, tenses: [...tenses] });
        return { verb, tables };
      })));
    }
    try { next = recordProgress(history, action.rows, studyRows(groups)); }
    catch { throw new StudyError(undefined, 400); }
  }
  const saved = await access(account, version, next);
  if (!saved.version) throw new StudyError();
  return { token: token(account.user.id, saved.version), history: next };
}
