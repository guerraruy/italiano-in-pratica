import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
vi.mock("server-only",()=>({}));
vi.mock("@/lib/auth/authorization",()=>({requireAdmin:vi.fn(async()=>({}))}));
vi.mock("next/navigation",()=>({useRouter:()=>({push:vi.fn(),refresh:vi.fn()})}));
import { allocateIndependentGroup, manageScalableGroup } from "@/lib/admin/scalable-lifecycle";
import { AdminGroupDeletion } from "@/components/admin-group-deletion";
const groupId="30000000-0000-4000-8000-000000000099",revisionId="40000000-0000-4000-8000-000000000099";
it('keeps native operational writes inactive and validates the bounded allocator composition',async()=>{
 const input={groupId,activeRevisionId:revisionId,operation:'copy',operationId:groupId,number:2,title:'Copia',version:'2026-11-16T12:00:00.000000Z'};
 await expect(manageScalableGroup(input)).rejects.toMatchObject({status:409,message:expect.stringContaining('non è ancora abilitata')});
 const allocate=vi.fn(async()=>({groupId,revisionId,step:0,state:'copying',replayed:false}));
 expect(await allocateIndependentGroup({allocate},input)).toMatchObject({groupId,revisionId,state:'copying'});
 await expect(allocateIndependentGroup({allocate},{...input,actorId:groupId})).rejects.toMatchObject({status:400});
 expect(allocate).toHaveBeenCalledTimes(1);
});
it('shows physical impact and blocks typed deletion while an external source copy is active',async()=>{
 HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','');};
 const fetcher=vi.fn(async()=>({ok:true,json:async()=>({id:groupId,number:1,quizTitle:'Articoli',slug:'articoli',category:'grammar:articoli',published:true,revisionCount:2,questionRecords:4,currentQuestions:2,attemptCount:0,answerCount:0,copyCount:1,physicalVersions:3,physicalKeys:3,activeCopies:1,fingerprint:'a'.repeat(64)})}));vi.stubGlobal('fetch',fetcher);
 const user=userEvent.setup();render(<AdminGroupDeletion id={groupId}/>);await user.click(screen.getByRole('button',{name:'Elimina definitivamente'}));
 const dialog=screen.getByRole('dialog');await within(dialog).findByText('Versioni fisiche delle domande da eliminare');
 expect(within(dialog).getByRole('status')).toHaveTextContent('Completa la copia');
 await user.type(within(dialog).getByLabelText('Per confermare, scrivi ELIMINA'),'ELIMINA');
 expect(within(dialog).getByRole('button',{name:'Elimina definitivamente'})).toBeDisabled();expect(fetcher).toHaveBeenCalledTimes(1);
});
