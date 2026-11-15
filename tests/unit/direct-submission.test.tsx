import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Practice } from "@/components/practice";
import { resultsAttempt, resultsResponse } from "../fixtures/results";
import { genericSubjects } from "../fixtures/practice-setup";
import { practiceIt as t } from "@/lib/strings/practice-it";
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function (value = "") { this.returnValue = value; this.removeAttribute("open"); this.dispatchEvent(new Event("close")); };
});
afterEach(() => vi.unstubAllGlobals());
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
async function begin() {
  const a = { ...resultsAttempt, expiresAt: Date.now() / 1000 + 7200 };
  const fetcher = vi.fn().mockResolvedValueOnce(json(a));
  vi.stubGlobal("fetch", fetcher);
  const user = userEvent.setup();
  render(<Practice editionId="edition" subject={genericSubjects[0]} />);
  await user.click(screen.getByRole("button", { name: t.start }));
  await screen.findByRole("heading", { name: t.question(1, 2) });
  return { user, fetcher, a };
}
const next = () => screen.getByRole("button", { name: t.next });
const correction = () => screen.getByRole("button", { name: t.submit });
const dialog = () => screen.getByRole("dialog", { name: /domand[ae] senza risposta/ });
it("shows Successiva only before the final question, then explicit correction without review or automatic submission", async () => {
  const { user, fetcher } = await begin();
  expect(next()).toBeVisible(); expect(screen.queryByRole("button", { name: t.submit })).toBeNull();
  expect(screen.queryByRole("button", { name: "Vai al riepilogo" })).toBeNull();
  await user.click(next()); expect(correction()).toBeEnabled();
  await user.type(screen.getByRole("textbox"), "È{Enter}");
  expect(correction()).toHaveFocus(); expect(fetcher).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("heading", { name: "Controlla prima di inviare" })).toBeNull();
});
it.each(["", "  ", " \t\n"])("counts missing radio and typed %j without changing bytes on confirmed submission", async blank => {
  const { user, fetcher, a } = await begin();
  await user.click(next()); fireEvent.change(screen.getByRole("textbox"), { target: { value: blank } });
  const raw = (screen.getByRole("textbox") as HTMLInputElement).value;
  await user.click(correction());
  expect(dialog()).toHaveAccessibleName(t.missingAnswers(2));
  expect(dialog()).toHaveAccessibleDescription(t.missingDescription);
  expect(fetcher).toHaveBeenCalledTimes(1);
  fetcher.mockResolvedValueOnce(json(resultsResponse));
  await user.click(within(dialog()).getByRole("button", { name: t.submitAnyway }));
  await screen.findByRole("heading", { name: t.completed });
  expect(JSON.parse(fetcher.mock.calls[1][1].body)).toEqual({ envelope: a.envelope, answers: a.questions.map(q => ({ questionId: q.id, answer: q.type === "multiple-choice" ? "" : raw })) });
});
it.each(["È l'amica", "  E\u0300   l'amica  ", "0", "constructor"])("recognizes a valid typed answer %j and directly submits once all answered", async answer => {
  const { user, fetcher } = await begin();
  await user.click(screen.getByRole("radio", { name: "gli" })); await user.click(next());
  await user.type(screen.getByRole("textbox"), answer);
  fetcher.mockResolvedValueOnce(json(resultsResponse));
  await user.click(correction());
  await screen.findByRole("heading", { name: t.completed });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(JSON.parse(fetcher.mock.calls[1][1].body).answers[1].answer).toBe(answer);
  expect(fetcher).toHaveBeenCalledTimes(2);
});
it("continues to first unanswered radio, preserves typed answer, traps focus and restores correction focus on Escape", async () => {
  const { user, fetcher } = await begin(); await user.click(next()); await user.type(screen.getByRole("textbox"), "È");
  await user.click(correction()); expect(dialog()).toHaveAccessibleName(t.missingAnswers(1));
  const cancel = within(dialog()).getByRole("button", { name: t.continueTest });
  const confirm = within(dialog()).getByRole("button", { name: t.submitAnyway });
  expect(cancel).toHaveFocus(); await user.tab({ shift: true }); expect(confirm).toHaveFocus(); await user.tab(); expect(cancel).toHaveFocus();
  fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" }); expect(cancel).toHaveFocus();
  await user.click(cancel); expect(screen.getByRole("heading", { name: t.question(1, 2) })).toHaveFocus();
  await user.click(next()); expect(screen.getByRole("textbox")).toHaveValue("È");
  await user.click(correction()); const modal = dialog() as HTMLDialogElement;
  fireEvent(modal, new Event("cancel", { cancelable: true })); act(() => modal.close()); expect(correction()).toHaveFocus();
  expect(fetcher).toHaveBeenCalledTimes(1);
});
it("continues at the same final missing typed question with input focus and preserves the selected radio", async () => {
  const { user } = await begin(); await user.click(screen.getByRole("radio", { name: "gli" })); await user.click(next()); await user.click(correction());
  expect(dialog()).toHaveAccessibleName(t.missingAnswers(1));
  await user.click(within(dialog()).getByRole("button", { name: t.continueTest }));
  expect(screen.getByRole("textbox")).toHaveFocus();
  await user.click(screen.getByRole("button", { name: t.previous })); expect(screen.getByRole("radio", { name: "gli" })).toBeChecked();
});
it.each([false, true])("locks rapid clicks, navigation, answers and keyboard while in flight (missing=%s); failure retains retry payload", async missing => {
  const { user, fetcher } = await begin();
  if (!missing) await user.click(screen.getByRole("radio", { name: "gli" }));
  await user.click(next()); await user.type(screen.getByRole("textbox"), "Sono andata");
  let reject!: (error: Error) => void;
  fetcher.mockImplementationOnce(() => new Promise((_, fail) => { reject = fail; }));
  if (missing) { await user.click(correction()); await user.dblClick(within(dialog()).getByRole("button", { name: t.submitAnyway })); }
  else await user.dblClick(correction());
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(screen.getByRole("button", { name: t.submitting })).toBeDisabled();
  expect(screen.getByRole("textbox")).toBeDisabled(); expect(screen.getByRole("button", { name: t.previous })).toBeDisabled();
  expect(screen.getByRole("button", { name: t.abandon })).toBeDisabled();
  expect(screen.getAllByRole("status").some(el => el.textContent === t.submitting)).toBe(true);
  fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" }); expect(fetcher).toHaveBeenCalledTimes(2);
  await act(async () => reject(new Error("offline-private")));
  expect(await screen.findByRole("alert")).toHaveTextContent(t.submitError); expect(screen.queryByText("offline-private")).toBeNull();
  expect(screen.getByRole("textbox")).toHaveValue("Sono andata");
  fetcher.mockResolvedValueOnce(json(resultsResponse)); await user.click(correction());
  if (missing) await user.click(within(dialog()).getByRole("button", { name: t.submitAnyway }));
  await screen.findByRole("heading", { name: t.completed });
  expect(fetcher.mock.calls[1][1].body).toBe(fetcher.mock.calls[2][1].body);
});
it("retry creates clean answers and repeats the direct flow with the new signed envelope", async () => {
  const { user, fetcher, a } = await begin();
  await user.click(screen.getByRole("radio", { name: "gli" })); await user.click(next()); await user.type(screen.getByRole("textbox"), "Sono andata");
  fetcher.mockResolvedValueOnce(json(resultsResponse)); await user.click(correction());
  await screen.findByRole("heading", { name: t.completed });
  const retry = { ...a, attemptId: "fresh", envelope: "fresh-signed" };
  fetcher.mockResolvedValueOnce(json(retry)); await user.click(screen.getByRole("button", { name: t.retry }));
  expect(JSON.parse(fetcher.mock.calls[2][1].body).previousEnvelope).toBe(a.envelope);
  expect(screen.getByRole("progressbar")).toHaveAttribute("value", "0"); expect(screen.getByRole("radio", { name: "gli" })).not.toBeChecked();
  await user.click(screen.getByRole("radio", { name: "gli" })); await user.click(next()); expect(screen.getByRole("textbox")).toHaveValue("");
  await user.type(screen.getByRole("textbox"), "Sono andata"); fetcher.mockResolvedValueOnce(json(resultsResponse)); await user.click(correction());
  await screen.findByRole("heading", { name: t.completed }); expect(JSON.parse(fetcher.mock.calls[3][1].body).envelope).toBe(retry.envelope);
});

it("keeps incomplete corrections available and accurately reports a transient persistence failure and successful save retry", async () => {
  const { user, fetcher } = await begin();
  await user.click(next()); await user.type(screen.getByRole("textbox"), "Sono andata");
  const partial = { ...resultsResponse, attempted: 1, persistence: "failed", items: resultsResponse.items.map(item => item.type === "multiple-choice" ? { ...item, answer: "", correct: false } : item) };
  fetcher.mockResolvedValueOnce(json(partial)); await user.click(correction());
  await user.click(within(dialog()).getByRole("button", { name: t.submitAnyway }));
  expect(await screen.findByText(t.persistence.failed)).toBeVisible();
  expect(screen.getByRole("heading", { name: t.corrections })).toBeVisible(); expect(screen.getByText(t.badgeUnanswered)).toBeVisible();
  expect(screen.queryByText(t.persistence.saved)).toBeNull();
  fetcher.mockResolvedValueOnce(json({...partial,persistence:"saved"})); await user.click(screen.getByRole("button", { name: t.saveAgain }));
  expect(await screen.findByText(t.persistence.saved)).toBeVisible();
  expect(screen.queryByText(t.persistence.failed)).toBeNull();
  expect(screen.getByRole("heading", { name: t.corrections })).toBeVisible();
  expect(fetcher.mock.calls[1][1].body).toBe(fetcher.mock.calls[2][1].body);
});
