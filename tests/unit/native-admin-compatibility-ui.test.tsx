import { afterEach, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
vi.mock("next/navigation",()=>({useRouter:()=>({push:vi.fn(),refresh:vi.fn()})}));
import { AdminPagedQuestions } from "@/components/admin-paged-questions";
import type { ScalableContext } from "@/lib/admin/scalable-import-model";
import { basicQuiz } from "../fixtures/import-schema";
const context:ScalableContext={revisionId:"40000000-0000-4000-8000-000000000002",groupId:"30000000-0000-4000-8000-000000000001",activeRevisionId:null,generation:4,backend:"legacy",title:"Bozza conservata",status:"draft",settings:basicQuiz().edition.settings,number:1,quiz:basicQuiz().quiz,copyState:null,step:null,processed:null,total:null,operationId:null,questionCount:null,transportEnabled:true};
afterEach(()=>vi.unstubAllGlobals());
it("requires an explicit adoption and preserves the exact operation across uncertain responses",async()=>{
 const fetcher=vi.fn<(url: string, init: RequestInit) => Promise<never>>(async()=>{throw Error("PRIVATE_DETAIL");});vi.stubGlobal("fetch",fetcher);
 render(<AdminPagedQuestions initial={context}/>);expect(fetcher).not.toHaveBeenCalled();
 expect(screen.queryByRole("button",{name:"Verifica la pagina successiva"})).not.toBeInTheDocument();
 const user=userEvent.setup();await user.click(screen.getByRole("button",{name:"Prepara la bozza"}));
 expect(await screen.findByRole("alert")).not.toHaveTextContent("PRIVATE_DETAIL");
 await waitFor(()=>expect(screen.getByRole("alert")).toHaveFocus());
 await user.click(screen.getByRole("button",{name:"Prepara la bozza"}));
 const first=JSON.parse(String(fetcher.mock.calls[0][1].body)),second=JSON.parse(String(fetcher.mock.calls[1][1].body));
 expect(first).toEqual({revisionId:context.revisionId,generation:4,activeRevisionId:null,operationId:expect.any(String)});expect(second).toEqual(first);
});
it("keeps adoption disabled when the native transport is unavailable",()=>{
 const fetcher=vi.fn();vi.stubGlobal("fetch",fetcher);render(<AdminPagedQuestions initial={{...context,transportEnabled:false}}/>);
 expect(screen.getByRole("button",{name:"Prepara la bozza"})).toBeDisabled();expect(fetcher).not.toHaveBeenCalled();
});
