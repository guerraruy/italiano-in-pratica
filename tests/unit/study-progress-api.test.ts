import { beforeEach, describe, it, expect, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET, POST } from "@/app/api/studio/progressi/route";
import { studyTables } from "@/lib/study/conjugations";
import { studyQuestions } from "@/tests/fixtures/conjugation-study";
import { slotKey } from "@/lib/study/progress";

const { auth, rpc, read } = vi.hoisted(() => ({ auth: vi.fn(), rpc: vi.fn(), read: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/authorization", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/auth/authorization")>(), getCurrentAccount: auth,
}));
vi.mock("@/lib/supabase/grading", () => ({ createGradingClient: () => ({ rpc }) }));
vi.mock("@/lib/study/read-conjugations", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/study/read-conjugations")>(), readConjugationStudy: read,
}));

const origin = "http://localhost:3000";
const url = origin + "/api/studio/progressi";
const account = { client: {}, user: { id: "owner", email_confirmed_at: "verified" },
  status: { approval_status: "approved", email_verified: true, role: "student" } };
const example = { verb: "andare", tense: "imperativo", person: "tu", polarity: "affirmative" as const, answer: " Vai " };
const code = slotKey(example);
const version = "20b2357a-111a-42e5-a720-c1dd7f84b95f";
const fetchSnapshot = () => GET(new NextRequest(url));
const send = (body: unknown, from = origin) => POST(new NextRequest(url, {
  method: "POST", headers: { origin: from, "content-type": "application/json" }, body: JSON.stringify(body),
}));
const fresh = { data: { version: null, history: {} } };

beforeEach(() => {
  auth.mockReset().mockResolvedValue(account);
  rpc.mockReset().mockResolvedValue(fresh);
  const study = studyQuestions(["andare"], ["imperativo"]);
  read.mockResolvedValue({ tables: studyTables(study.questions, ["imperativo"], study.keys) });
});

describe("private study progress", () => {
  it.each(["guest", "pending", "suspended", "rejected", "unverified"])("rejects %s before touching protected state", async state => {
    auth.mockResolvedValue(state === "guest" ? null : { ...account, status: {
      ...account.status, email_verified: state !== "unverified", approval_status: state === "unverified" ? "approved" : state } });
    expect((await fetchSnapshot()).status).toBe(state === "guest" ? 401 : 403);
    expect((await send({})).status).toBe(state === "guest" ? 401 : 403);
    expect(rpc).not.toHaveBeenCalled();
  });
  it("only writes server-verified outcomes for the authenticated account", async () => {
    const snapshot = await fetchSnapshot();
    expect(snapshot.headers.get("cache-control")).toContain("no-store");
    const { token } = await snapshot.json();
    rpc.mockResolvedValueOnce(fresh).mockResolvedValueOnce({ data: { version } });
    const res = await send({ token, action: { kind: "verify", rows: [example, { ...example, polarity: "negative", answer: "WRONG_SECRET" }] } });
    expect(res.status).toBe(200);
    const history = { [code]: "1", [slotKey({ ...example, polarity: "negative" })]: "0" };
    expect(rpc).toHaveBeenLastCalledWith("study_progress", { target: "owner", expected: null, replacement: history });
    const text = await res.text();
    expect(text + JSON.stringify(rpc.mock.calls)).not.toMatch(/WRONG_SECRET| Vai |acceptedAnswers/);
    expect(JSON.parse(text).history).toEqual(history);
    expect(JSON.parse(text).token).not.toBe(token);
  });
  it("rejects forged fields, incorrect origin, empty answers and person-only clearing", async () => {
    const { token } = await (await fetchSnapshot()).json();
    const action = { kind: "verify", rows: [example] };
    expect((await send({ token, action }, "https://other.invalid")).status).toBe(400);
    expect((await send({ token, action, userId: "other" })).status).toBe(400);
    for (const bad of [{ ...example, correct: true }, { ...example, answer: "\u00a0 " }]) {
      expect((await send({ token, action: { ...action, rows: [bad] } })).status).toBe(400);
    }
    expect((await send({ token, action: { kind: "clear", scope: { verb: "andare", tense: "imperativo", person: "tu" } } })).status).toBe(400);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect((await send({ token, action: { ...action, rows: [{ ...example, person: "io" }] } })).status).toBe(400);
    expect(rpc.mock.calls.every(([, args]) => !args.replacement)).toBe(true);
  });
  it("rejects a stale clear after a device or account change", async () => {
    const { token } = await (await fetchSnapshot()).json();
    const clear = { token, action: { kind: "clear", scope: null } };
    auth.mockResolvedValueOnce({ ...account, user: { ...account.user, id: "other" } });
    expect((await send(clear)).status).toBe(409);
    rpc.mockResolvedValueOnce({ data: { version, history: { [code]: "101" } } });
    expect((await send(clear)).status).toBe(409);
    expect(rpc.mock.calls.every(([, args]) => args.replacement === null)).toBe(true);
  });
  it("clears the requested scope only, and reports write conflicts", async () => {
    const before = { data: { version, history: { [code]: "11", [slotKey({ ...example, polarity: "negative" })]: "0" } } };
    rpc.mockResolvedValue(before);
    const { token } = await (await fetchSnapshot()).json();
    rpc.mockResolvedValueOnce(before).mockResolvedValueOnce({ error: { code: "40001" } });
    expect((await send({ token, action: { kind: "clear", scope: { verb: "andare", tense: "imperativo" } } })).status).toBe(409);
    expect(rpc).toHaveBeenLastCalledWith("study_progress", { target: "owner", expected: version, replacement: {} });
    expect(read).not.toHaveBeenCalled();
  });
});
