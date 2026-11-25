import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { JsonFileInput } from "@/components/json-file-input";

it("uses an Italian keyboard button and retains the native file and selection on cancel", async () => {
  const user = userEvent.setup(), changed = vi.fn();
  render(<form><label htmlFor="json">File JSON</label><JsonFileInput id="json" name="file" onChange={changed} /></form>);
  const input = screen.getByLabelText<HTMLInputElement>("File JSON");
  const button = screen.getByRole("button", { name: "Scegli file JSON" });
  const picker = vi.spyOn(input, "click");
  await user.tab(); expect(button).toHaveFocus(); await user.keyboard("{Enter}"); expect(picker).toHaveBeenCalledOnce();
  expect(input).not.toBeVisible(); expect(screen.getByText("Nessun file selezionato")).toBeVisible();
  const file = new File(['{"schemaVersion":1}'], "esercizi.json", { type: "application/json" });
  await user.upload(input, file);
  expect(input.files?.[0]).toBe(file); expect(changed).toHaveBeenCalledOnce();
  expect(input).toHaveAttribute("name", "file");
  expect(screen.getByText("esercizi.json")).toBeVisible(); await waitFor(() => expect(button).toHaveFocus());
  fireEvent(input, new Event("cancel", { bubbles: true }));
  expect(input.files?.[0]).toBe(file); expect(screen.getByText("esercizi.json")).toBeVisible(); expect(changed).toHaveBeenCalledOnce();
});

it("announces required-file validation in Italian without a browser validation bubble", async () => {
  const user = userEvent.setup(), submit = vi.fn();
  render(<form onSubmit={event => { event.preventDefault(); submit(); }}><label htmlFor="required">File JSON</label><JsonFileInput id="required" required /><button>Salva</button></form>);
  await user.click(screen.getByRole("button", { name: "Salva" }));
  expect(submit).not.toHaveBeenCalled(); expect(screen.getByRole("alert")).toHaveTextContent("Seleziona un file JSON.");
  expect(screen.getByRole("button", { name: "Scegli file JSON" })).toHaveFocus();
});

it("keeps native and visible controls disabled and restores selection focus after reading", async () => {
  const user = userEvent.setup();
  const view = render(<JsonFileInput id="disabled" disabled />);
  expect(screen.getByRole("button")).toBeDisabled(); expect(view.container.querySelector("input")).toBeDisabled();
  view.rerender(<JsonFileInput id="disabled" />);
  await user.upload(view.container.querySelector("input")!, new File(["{}"], "lotto.json", { type: "application/json" }));
  await waitFor(() => expect(screen.getByRole("button")).toHaveFocus());
  expect(screen.getByText("lotto.json")).toBeVisible();
});
