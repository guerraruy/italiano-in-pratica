import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { expect, it, vi } from "vitest";
import { VerbMultiSelector } from "@/components/verb-multi-selector";
import type { PracticeControl } from "@/lib/attempts/public-attempt";

const control: PracticeControl = { key: "verb", label: "Verbo", multiple: true,
  options: ["essere", "andare", "accendere", "avere"].map(value => ({ value, label: value })) };
function Harness({ options = control.options, initial = ["andare"] }: { options?: PracticeControl["options"]; initial?: string[] }) {
  const [values, setValues] = useState(initial);
  return <VerbMultiSelector control={{ ...control, options }} values={values} onChange={setValues} />;
}
const open = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(screen.getByRole("button", { name: "Verbo" }));
  return screen.getByRole("dialog");
};
it("renders a compact summary and opens, focuses, cancels and returns focus without applying changes", async () => {
  const user = userEvent.setup(); render(<Harness />);
  const trigger = screen.getByRole("button", { name: "Verbo" });
  expect(trigger).toHaveTextContent("1 verbo selezionato su 4"); expect(screen.queryByRole("checkbox")).toBeNull();
  const dialog = await open(user); expect(screen.getByRole("searchbox")).toHaveFocus();
  await user.click(screen.getByRole("checkbox", { name: "essere" }));
  await user.click(screen.getByRole("button", { name: "Annulla" }));
  expect(trigger).toHaveFocus(); expect(trigger).toHaveTextContent("1 verbo selezionato");
  await open(user); expect(screen.getByRole("checkbox", { name: "essere" })).not.toBeChecked();
  fireEvent(dialog, new Event("cancel", { cancelable: true })); expect(trigger).toHaveFocus();
  expect(screen.queryByRole("dialog")).toBeNull();
});
it("sorts Italian names and searches the full name case-insensitively without losing hidden selections", async () => {
  const user = userEvent.setup(); render(<Harness />); await open(user);
  expect(screen.getAllByRole("checkbox").map(el => el.parentElement?.textContent)).toEqual(["accendere", "andare", "avere", "essere"]);
  await user.type(screen.getByRole("searchbox"), "CEN");
  expect(screen.getAllByRole("checkbox")).toHaveLength(1);
  await user.click(screen.getByRole("checkbox", { name: "accendere" }));
  await user.click(screen.getByRole("button", { name: "Cancella ricerca" }));
  expect(screen.getByRole("checkbox", { name: "andare" })).toBeChecked();
  expect(screen.getByRole("checkbox", { name: "accendere" })).toBeChecked();
  await user.type(screen.getByRole("searchbox"), "inesistente");
  expect(screen.getByText(/Nessun verbo trovato/)).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Conferma selezione (2)" }));
  expect(screen.getByRole("button", { name: "Verbo" })).toHaveTextContent("2 verbi selezionati su 4");
  await open(user); expect(screen.getByRole("searchbox")).toHaveValue("");
  expect(screen.getByRole("checkbox", { name: "accendere" })).toBeChecked();
});
it("bulk actions affect the entire list during search and selected-only view, including zero", async () => {
  const user = userEvent.setup(); render(<Harness />); await open(user);
  await user.type(screen.getByRole("searchbox"), "acc");
  await user.click(screen.getByRole("button", { name: "Seleziona tutti" }));
  expect(screen.getByRole("button", { name: "Conferma selezione (4)" })).toBeEnabled();
  await user.click(screen.getByRole("button", { name: "Solo selezionati" }));
  await user.click(screen.getByRole("button", { name: "Cancella ricerca" }));
  expect(screen.getAllByRole("checkbox")).toHaveLength(4);
  await user.click(screen.getByRole("checkbox", { name: "essere" }));
  expect(screen.queryByRole("checkbox", { name: "essere" })).toBeNull();
  expect(screen.getByRole("button", { name: "Solo selezionati" })).toHaveFocus();
  await user.click(screen.getByRole("button", { name: "Solo selezionati" }));
  expect(screen.getByRole("checkbox", { name: "essere" })).not.toBeChecked();
  await user.type(screen.getByRole("searchbox"), "acc");
  await user.click(screen.getByRole("button", { name: "Deseleziona tutti" }));
  expect(screen.getByText("Seleziona almeno un verbo per iniziare il test.")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Conferma selezione (0)" }));
  expect(screen.getByRole("button", { name: "Verbo" })).toHaveTextContent("0 verbi selezionati su 4");
});
it("contains keyboard focus and Enter in search never submits the outer form", async () => {
  const user = userEvent.setup(), submit = vi.fn();
  render(<form onSubmit={event => { event.preventDefault(); submit(); }}><Harness /></form>);
  const dialog = await open(user);
  await user.type(screen.getByRole("searchbox"), "and{Enter}"); expect(submit).not.toHaveBeenCalled();
  const first = within(dialog).getByRole("button", { name: "Chiudi senza confermare" });
  first.focus(); await user.tab({ shift: true });
  expect(screen.getByRole("button", { name: "Conferma selezione (1)" })).toHaveFocus();
  await user.tab(); expect(first).toHaveFocus();
});
it("preserves valid draft selections and excludes removed options when options change while open", async () => {
  const user = userEvent.setup(), changed = vi.fn();
  const { rerender } = render(<VerbMultiSelector control={control} values={["andare", "essere"]} onChange={changed} />);
  await open(user); await user.click(screen.getByRole("checkbox", { name: "avere" }));
  rerender(<VerbMultiSelector control={{ ...control, options: control.options.filter(o => o.value !== "essere").concat({ value: "fare", label: "fare" }) }} values={["andare", "essere"]} onChange={changed} />);
  expect(screen.getByRole("checkbox", { name: "fare" })).not.toBeChecked();
  await user.click(screen.getByRole("button", { name: "Conferma selezione (2)" }));
  expect(changed).toHaveBeenCalledExactlyOnceWith(["andare", "avere"]);
});
it.each([1, 39, 100, 300])("keeps %i available verbs compact and filters/selects without a network request", async count => {
  const options = Array.from({ length: count }, (_, i) => ({ value: `verbo-${i}`, label: `verbo-${i}` }));
  const user = userEvent.setup(); const started = performance.now();
  render(<Harness options={options} initial={options.map(o => o.value)} />);
  expect(screen.getByRole("button", { name: "Verbo" }).textContent!.length).toBeLessThan(45);
  await open(user); expect(screen.getAllByRole("checkbox")).toHaveLength(count);
  await user.type(screen.getByRole("searchbox"), "verbo-0");
  expect(screen.getAllByRole("checkbox")).toHaveLength(1);
  await user.click(screen.getByRole("checkbox"));
  await user.click(screen.getByRole("button", { name: `Conferma selezione (${count - 1})` }));
  expect(screen.getByRole("button", { name: "Verbo" })).toHaveTextContent(`${count - 1} `);
  expect(performance.now() - started).toBeLessThan(2500);
});
