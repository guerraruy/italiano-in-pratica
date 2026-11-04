import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { Results } from "@/components/results";
import { Practice } from "@/components/practice";
import { resultsAttempt as attempt, resultsResponse as result } from "../fixtures/results";
import { genericSubjects } from "../fixtures/practice-setup";
import { practiceIt as t } from "@/lib/strings/practice-it";
import type { AttemptPersistence } from "@/lib/attempts/result";
vi.mock("next/navigation",()=>({useRouter:()=>({push:vi.fn()})}));
afterEach(()=>vi.unstubAllGlobals());
it.each(["saved","ineligible","failed","conflict"] as const)("announces accurate %s persistence separately from corrections",state=>{
  render(<Results attempt={attempt} result={{...result,persistence:state}} busy={false} error="" onRetry={vi.fn()} onSaveAgain={vi.fn()} />);
  expect(screen.getByText(t.persistence[state])).toHaveAttribute("role","status");
  expect(screen.getByRole("heading",{name:"Correzioni"})).toBeVisible();
  expect(screen.queryByText(t.resultsLimits)).toEqual(state==="saved"?null:expect.anything());
  expect(screen.queryByRole("button",{name:t.saveAgain})).toEqual(state==="failed"?expect.anything():null);
});
it.each([undefined,"not-saved"])("never claims guest/legacy result %s was saved",state=>{
  render(<Results attempt={attempt} result={{...result,persistence:state as AttemptPersistence|undefined}} busy={false} error="" onRetry={vi.fn()} />);
  expect(screen.queryByText(t.persistence.saved)).toBeNull(); expect(screen.getByText(t.resultsLimits)).toBeVisible();
});
it("retries uncertain persistence with the identical envelope/answers, retaining corrections through network errors",async()=>{
  const json=(data:unknown)=>new Response(JSON.stringify(data));
  const fetcher=vi.fn().mockResolvedValueOnce(json(attempt)).mockResolvedValueOnce(json({...result,persistence:"failed"})).mockRejectedValueOnce(new Error("private" )).mockResolvedValueOnce(json({...result,persistence:"saved"}));
  vi.stubGlobal("fetch",fetcher); const user=userEvent.setup(); render(<Practice editionId="edition" subject={genericSubjects[0]} />);
  await user.click(screen.getByRole("button",{name:t.start})); await user.click(screen.getByRole("radio",{name:"gli"}));
  await user.click(screen.getByRole("button",{name:t.next})); await user.type(screen.getByLabelText(t.answerLabel(2)),"Sono andata");
  await user.click(screen.getByRole("button",{name:t.review})); await user.click(screen.getByRole("button",{name:t.submit}));
  await user.click(await screen.findByRole("button",{name:t.saveAgain}));
  expect(screen.getByRole("heading",{name:t.corrections})).toBeVisible(); expect(screen.queryByText("private")).toBeNull();
  await user.click(screen.getByRole("button",{name:t.saveAgain})); expect(await screen.findByText(t.persistence.saved)).toBeVisible();
  expect(fetcher.mock.calls[1][1].body).toBe(fetcher.mock.calls[2][1].body); expect(fetcher.mock.calls[1][1].body).toBe(fetcher.mock.calls[3][1].body);
});
it("announces saving separately from preparing a new attempt", () => {
  render(<Results attempt={attempt} result={{ ...result, persistence: "failed" }} busy={true} savingAgain={true} error="" onRetry={vi.fn()} onSaveAgain={vi.fn()} />);
  expect(screen.getByRole("button", { name: t.saving })).toBeDisabled();
  expect(screen.getByRole("button", { name: t.retry })).toBeDisabled();
  expect(screen.getAllByRole("status").some(node => node.textContent === t.saving)).toBe(true);
  expect(screen.queryByText(t.starting)).not.toBeInTheDocument();
});
it("expired saving retry retains corrections and makes no additional request", async () => {
  const json = (data: unknown) => new Response(JSON.stringify(data));
  const fetcher = vi.fn().mockResolvedValueOnce(json(attempt)).mockResolvedValueOnce(json({ ...result, persistence: "failed" }));
  vi.stubGlobal("fetch", fetcher);
  const user = userEvent.setup();
  render(<Practice editionId="edition" subject={genericSubjects[0]} />);
  await user.click(screen.getByRole("button", { name: t.start }));
  await user.click(screen.getByRole("radio", { name: "gli" }));
  await user.click(screen.getByRole("button", { name: t.next }));
  await user.type(screen.getByLabelText(t.answerLabel(2)), "Sono andata");
  await user.click(screen.getByRole("button", { name: t.review }));
  await user.click(screen.getByRole("button", { name: t.submit }));
  await screen.findByRole("button", { name: t.saveAgain });
  const now = vi.spyOn(Date, "now").mockReturnValue(attempt.expiresAt * 1000);
  try {
    await user.click(screen.getByRole("button", { name: t.saveAgain }));
    expect(screen.getByRole("alert")).toHaveTextContent(t.saveExpired);
    expect(screen.getByRole("heading", { name: t.corrections })).toBeVisible();
    expect(fetcher).toHaveBeenCalledTimes(2);
  } finally { now.mockRestore(); }
});
