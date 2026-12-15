import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useStudyProgress } from "@/components/use-study-progress";
import { slotKey, storageKey } from "@/lib/study/progress";

const row = { verb: "andare", tense: "imperativo", person: "tu", polarity: "affirmative" as const, acceptedAnswers: ["vai"] };
const other = { ...row, person: "Lei", acceptedAnswers: ["vada"] };
const key = slotKey(row);

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.removeItem(storageKey);
});

it("persists only outcomes in the guest browser and keeps a restricted session separate", () => {
  const request = vi.fn();
  vi.stubGlobal("fetch", request);
  const local = renderHook(() => useStudyProgress("guest"));
  act(() => local.result.current.verify([row, other], ["wrong-private-text", "  "]));
  expect(JSON.parse(localStorage.getItem(storageKey)!)).toEqual({ [key]: "0" });
  local.unmount();
  const temporary = renderHook(() => useStudyProgress("session"));
  expect(temporary.result.current.history).toEqual({});
  act(() => temporary.result.current.verify([row], ["vai"]));
  expect(temporary.result.current.history).toEqual({ [key]: "1" });
  const guest = renderHook(() => useStudyProgress("guest"));
  expect(guest.result.current.history).toEqual({ [key]: "0" });
  act(() => { void guest.result.current.clear(null); });
  expect(localStorage.getItem(storageKey)).toBeNull();
  expect(request).not.toHaveBeenCalled();
});

it("never mixes accounts with the guest store and sends no client grades, empty fields or answer keys", async () => {
  const mock = (token: string, bits: string) => ({ ok: true, json: async () => ({ token, history: bits ? { [key]: bits } : {} }) });
  localStorage.setItem(storageKey, JSON.stringify({ [key]: "000" }));
  const request = vi.fn().mockResolvedValueOnce(mock("v1", "1")).mockResolvedValueOnce(mock("v2", "10"))
    .mockResolvedValueOnce(mock("v3", ""));
  vi.stubGlobal("fetch", request);
  const { result } = renderHook(() => useStudyProgress("account"));
  await waitFor(() => expect(result.current.busy).toBe(false));
  expect(result.current.history).toEqual({ [key]: "1" });
  act(() => {
    result.current.verify([row, other], ["no", " "]);
    result.current.verify([row, other], ["no", " "]);
  });
  await waitFor(() => expect(result.current.history).toEqual({ [key]: "10" }));
  expect(request).toHaveBeenCalledTimes(2);
  expect(JSON.parse(request.mock.calls[1][1].body)).toEqual({
    token: "v1", action: { kind: "verify", rows: [
      { verb: "andare", tense: "imperativo", polarity: "affirmative", person: "tu", answer: "no" },
    ] },
  });
  await act(() => result.current.clear({ verb: "andare", tense: "imperativo" }));
  expect(result.current.history).toEqual({});
  expect(JSON.parse(localStorage.getItem(storageKey)!)).toEqual({ [key]: "000" });
});

it("keeps the existing study view usable if the guest storage is unavailable", () => {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("storage"); });
  const { result } = renderHook(() => useStudyProgress("guest"));
  expect(result.current.warning).toContain("browser");
  act(() => result.current.verify([row], ["vai"]));
  expect(result.current.history).toEqual({ [key]: "1" });
});
