import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { AdminCorrection } from "@/components/admin-correction";
const { push, refresh } = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh }) }));
beforeEach(() => { push.mockReset(); refresh.mockReset(); });
const id = "40000000-0000-4000-8000-000000000001";
it("requires confirmation and locks duplicate creation, submitting no document or target edition",async()=>{
  const fetcher=vi.fn().mockReturnValue(new Promise(()=>{})); vi.stubGlobal("fetch",fetcher);
  const user=userEvent.setup(); render(<AdminCorrection id={id}/>); const button=screen.getByRole("button"); expect(button).toBeDisabled();
  await user.click(screen.getByRole("checkbox")); await user.dblClick(button); expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher).toHaveBeenCalledWith(`/api/admin/revisions/${id}/correction`,expect.objectContaining({method:"POST",body:"{}"})); expect(screen.getByRole("status")).toHaveTextContent("Creazione della bozza");
});
it("announces and focuses Italian conflicts while keeping the administrator on the source revision",async()=>{
  vi.stubGlobal("fetch",vi.fn().mockResolvedValue({ok:false,status:409,json:async()=>({errors:[{path:"$",message:"La revisione attuale è cambiata. Riapri la cronologia."}]})}));
  const user=userEvent.setup(); render(<AdminCorrection id={id}/>); await user.click(screen.getByRole("checkbox")); await user.click(screen.getByRole("button"));
  expect(await screen.findByRole("alert")).toHaveTextContent("Riapri la cronologia"); await waitFor(()=>expect(screen.getByRole("alert")).toHaveFocus()); expect(push).not.toHaveBeenCalled();
});
it("translates uncertain network failures and opens a refreshed saved draft after success",async()=>{
  vi.stubGlobal("fetch",vi.fn().mockRejectedValueOnce(new Error("sensitive internals")).mockResolvedValue({ok:true,json:async()=>({success:true,id})}));
  const user=userEvent.setup(); render(<AdminCorrection id={id}/>); await user.click(screen.getByRole("checkbox")); await user.click(screen.getByRole("button"));
  expect(await screen.findByRole("alert")).toHaveTextContent("Controlla la cronologia prima di riprovare"); expect(screen.getByRole("alert")).not.toHaveTextContent("sensitive internals");
  await user.click(screen.getByRole("button")); await waitFor(()=>expect(push).toHaveBeenCalledWith(`/admin/bozze/${id}`)); expect(refresh).toHaveBeenCalled();
});
