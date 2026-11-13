import { expect,it,vi } from "vitest";
import { render,screen } from "@testing-library/react";
import { historyGroupName,formatPercentage,percentage,progressSchema } from "@/lib/history/model";
import { decodeCursor,encodeCursor,getHistoryDetail,listHistory,getProgress } from "@/lib/history/queries";
import { HistoryFamilyContext,HistoryEmpty,ProgressSummary,HistoryFailure } from "@/components/history";
import { AuthorizationError } from "@/lib/auth/authorization";
vi.mock("server-only",()=>({}));
const mocks=vi.hoisted(()=>({guard:vi.fn(),rpc:vi.fn()}));
vi.mock("@/lib/auth/authorization",async importOriginal=>({...await importOriginal<typeof import("@/lib/auth/authorization")>(),requireApprovedLearner:mocks.guard}));
const id="50000000-0000-4000-8000-000000000001",edition="30000000-0000-4000-8000-000000000001";
const row={id,edition_id:edition,submitted_at:"2026-10-01T10:00:00.123456+00:00",item_count:2,correct_count:1,title:"Articoli",group_number:1,family_title:"Articoli",revision_number:1};
it("preserves exact microseconds in bounded validated cursors",()=>{
  expect(decodeCursor(encodeCursor(row))).toEqual({time:row.submitted_at,id});
  for(const cursor of [Buffer.from(JSON.stringify({time:"2026-02-30T10:00:00Z",id})).toString("base64url"), "!", "a".repeat(257),[],Buffer.from('{"time":"yesterday","id":"x"}').toString("base64url")])expect(()=>decodeCursor(cursor)).toThrow("pagina");
});
it.each([[1,3,"33,3%"],[2,3,"66,7%"],[0,2,"0%"],[2,2,"100%"],[0,0,"—"]])("formats %i/%i consistently as %s",(correct,total,expected)=>expect(formatPercentage(correct,total)).toBe(expected));
it("uses weighted totals, not average attempt percentages",()=>{expect(percentage(2,5)).toBe(40);expect(percentage(0,0)).toBeNull();});
it("renders two distinct empty states without invented scores",()=>{const {rerender}=render(<HistoryEmpty/>);expect(screen.getByText(/Non hai ancora/)).toBeVisible();expect(screen.getByRole("link",{name:"Vai al catalogo"})).toHaveAttribute("href","/catalogo");rerender(<HistoryEmpty progress/>);expect(screen.getByText(/dopo il primo esercizio/)).toBeVisible();expect(screen.queryByText("0%" )).toBeNull();rerender(<HistoryEmpty olderPage/>);expect(screen.getByText("Non ci sono tentativi da mostrare in questa pagina.")).toBeVisible();expect(screen.queryByText(/Non hai ancora/)).toBeNull();});
it("validates group aggregate consistency and presents repeated sessions",()=>{
  const p={attempts:2,total:5,correct:2,latest:row.submitted_at,groups:[{edition_id:edition,title:"Articoli",group_number:1,family_title:"Articoli",attempts:2,total:5,correct:2,latest:row.submitted_at}]};
  expect(progressSchema.safeParse(p).success).toBe(true);expect(progressSchema.safeParse({...p,correct:3}).success).toBe(false);
  render(<ProgressSummary progress={p}/>);expect(screen.getAllByText("2 / 5 · 40%")).toHaveLength(2);expect(screen.getByText(/sessione di pratica separata/)).toBeVisible();
});
it("authorizes every list/detail/progress request including invalid IDs",async()=>{
  mocks.guard.mockRejectedValue(new AuthorizationError(403));
  for(const call of [()=>listHistory(),()=>getHistoryDetail("bad"),()=>getProgress()])await expect(call()).rejects.toMatchObject({status:403});
});
it("bounds the list to 20 and takes its cursor from last displayed item",async()=>{
  mocks.guard.mockResolvedValue({client:{rpc:mocks.rpc}});mocks.rpc.mockResolvedValue({data:Array.from({length:21},(_,i)=>({...row,id:`50000000-0000-4000-8000-${String(i).padStart(12,"0")}`})),error:null});
  const p=await listHistory();expect(p.rows).toHaveLength(20);expect(decodeCursor(p.next! )?.id).toBe(p.rows[19].id);
});
it("fails safely on incomplete historical answers and provider errors",async()=>{
  mocks.guard.mockResolvedValue({client:{rpc:mocks.rpc}});mocks.rpc.mockResolvedValue({data:{...row,items:[]},error:null});await expect(getHistoryDetail(id)).rejects.toThrow("dati originali");
  mocks.rpc.mockResolvedValue({data:null,error:{code:"secret SQL"}});await expect(getProgress()).rejects.toThrow("Non è stato possibile");
});
it("announces Italian failure without raw SQL",()=>{render(<HistoryFailure error={new Error("SQL secret")} title="Le mie attività"/>);expect(screen.getByRole("alert")).toHaveTextContent("Non è stato possibile");expect(screen.queryByText(/SQL/)).toBeNull();});

it("reuses group terminology for generic old titles without changing original metadata",()=>{const group={title:"Versione 9",group_number:2,family_title:"Articoli"};expect(historyGroupName(group)).toBe("Gruppo 2");expect(group.title).toBe("Versione 9");expect(historyGroupName({...group,title:"Articoli originali"})).toBe("Articoli originali");});

it("labels mutable family names as current context while keeping historical identity stable",()=>{
  const group={title:"Versione 9",group_number:2,family_title:"Famiglia precedente"};
  const {rerender}=render(<HistoryFamilyContext group={group}/>);
  expect(screen.getByText("Famiglia attuale: Famiglia precedente")).toBeVisible();
  const renamed={...group,family_title:"Famiglia rinominata"};
  rerender(<HistoryFamilyContext group={renamed}/>);
  expect(screen.getByText("Famiglia attuale: Famiglia rinominata")).toBeVisible();
  expect(historyGroupName(renamed)).toBe(historyGroupName(group));
  rerender(<HistoryFamilyContext group={{...renamed,title:"Titolo storico significativo"}}/>);
  expect(screen.queryByText(/Famiglia attuale/)).toBeNull();
});

it.each([[], [0], [1], [0,1]].map(missing=>({missing})))("reconstructs answered/unanswered history $missing without losing order or raw strings",async({missing})=>{
  const items=[
    {id:"choice",type:"multiple-choice",prompt:"Scegli.",position:0,options:[{id:"a",text:"lo"},{id:"b",text:"gli"}],option_order:["b","a"],answer:"a",correct:true,correct_answers:["a"],explanation:"Spiegazione scelta."},
    {id:"typed",type:"text-input",prompt:"Scrivi.",position:1,options:null,option_order:null,answer:"È",correct:true,correct_answers:["è"],explanation:"Spiegazione scritta."},
  ].map((item,i)=>missing.includes(i)?{...item,answer:i===0?"":" \t\u00a0\ufeff ",correct:false}:item);
  const data={...row,correct_count:2-missing.length,items}; const original=structuredClone(data);
  mocks.guard.mockResolvedValue({client:{rpc:mocks.rpc}});mocks.rpc.mockResolvedValue({data,error:null});
  const detail=(await getHistoryDetail(id))!;
  expect(detail.result).toMatchObject({total:2,attempted:2-missing.length,correct:2-missing.length,percentage:(2-missing.length)/2*100});
  expect(detail.result.items.map(item=>item.answer)).toEqual(items.map(item=>item.answer));
  expect(detail.questions.map(q=>q.id)).toEqual(["choice","typed"]);
  expect(detail.questions[0]).toMatchObject({options:[{id:"b",text:"gli"},{id:"a",text:"lo"}]});expect(data).toEqual(original);
});
it.each(["blank-correct","foreign-answer","foreign-key","duplicate-order"])("rejects inconsistent saved history %s",async(kind)=>{
  const item={id:"choice",type:"multiple-choice",prompt:"Scegli.",position:0,options:[{id:"a",text:"lo"},{id:"b",text:"gli"}],option_order:["a","b"],answer:"",correct:false,correct_answers:["a"],explanation:null};
  if(kind==="blank-correct")item.correct=true;
  if(kind==="foreign-answer")item.answer="foreign";
  if(kind==="foreign-key")item.correct_answers=["foreign"];
  if(kind==="duplicate-order")item.option_order=["a","a"];
  mocks.guard.mockResolvedValue({client:{rpc:mocks.rpc}});mocks.rpc.mockResolvedValue({data:{...row,item_count:1,correct_count:item.correct?1:0,items:[item]},error:null});
  await expect(getHistoryDetail(id)).rejects.toThrow("dati originali");
});
