import { afterEach, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
vi.mock("next/navigation",()=>({useRouter:()=>({push:vi.fn(),refresh:vi.fn()})}));
import { AdminNativePublication } from "@/components/admin-native-publication";
import { basicQuiz } from "../fixtures/import-schema";
import { scalableImportsIt } from "@/lib/strings/scalable-imports-it";
import type { ScalableContext } from "@/lib/admin/scalable-import-model";
const id='30000000-0000-4000-8000-000000000001';
const context:ScalableContext={revisionId:id,groupId:id,activeRevisionId:null,generation:4,backend:'versions',title:'Bozza',status:'draft',settings:basicQuiz().edition.settings,number:1,quiz:basicQuiz().quiz,copyState:'complete',step:3,processed:2,total:2,operationId:id,questionCount:2,transportEnabled:true};
afterEach(()=>vi.unstubAllGlobals());
it('hides unavailable native controls and blocks publication work during unsaved item edits',()=>{
 const view=render(<AdminNativePublication context={{...context,transportEnabled:false}}/>);
 expect(screen.queryByRole('button')).not.toBeInTheDocument();
 view.rerender(<AdminNativePublication context={context} disabled/>);
 expect(screen.getByRole('button',{name:'Valida la bozza'})).toBeDisabled();
 expect(screen.queryByRole('button',{name:/^Pubblica$/})).not.toBeInTheDocument();
});
it.each(['network','invalid JSON'])('sanitizes %s failures and focuses Italian feedback',async(kind)=>{
 vi.stubGlobal('fetch',vi.fn(async()=>{if(kind==='network')throw Error('PRIVATE_PROVIDER_DETAIL');return new Response('<html>PRIVATE_PROVIDER_DETAIL</html>');}));
 render(<AdminNativePublication context={context}/>);
 await userEvent.click(screen.getByRole('button',{name:'Valida la bozza'}));
 expect(await screen.findByRole('alert')).toHaveTextContent(scalableImportsIt.failed);
 expect(screen.getByRole('alert')).not.toHaveTextContent('PRIVATE_PROVIDER_DETAIL');
 await waitFor(()=>expect(screen.getByRole('alert')).toHaveFocus());
});
it('requires separate confirmation and sends only pinned publication intent',async()=>{
 const fetcher=vi.fn(async()=>new Response(JSON.stringify({revisionId:id,generation:4,status:'complete',phase:'complete',step:4,checkedCount:2,errorCount:0,errors:[],cursor:null,publishedAt:null})));vi.stubGlobal('fetch',fetcher);
 render(<AdminNativePublication context={context}/>);const user=userEvent.setup();
 await user.click(screen.getByRole('button',{name:'Valida la bozza'}));
 expect(await screen.findByRole('button',{name:/^Pubblica$/})).toBeDisabled();
 await user.click(screen.getByLabelText('Confermo la pubblicazione della revisione verificata'));
 await user.click(screen.getByRole('button',{name:/^Pubblica$/}));
 expect(fetcher.mock.calls[1]).toEqual([`/api/admin/drafts/${id}/publish`,expect.objectContaining({body:JSON.stringify({generation:4,activeRevisionId:null})})]);
});
