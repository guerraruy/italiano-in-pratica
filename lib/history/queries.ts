import "server-only";
import { normalizeAnswer } from "@/lib/quiz/normalization";
import { z } from "zod";
import { requireApprovedLearner, AuthorizationError } from "@/lib/auth/authorization";
import { PAGE_SIZE, summarySchema, progressSchema, timestamp } from "./model";
import { historyIt as t } from "@/lib/strings/history-it";
import type { PublicQuestion } from "@/lib/quiz/public-question";
import type { AttemptResult } from "@/lib/attempts/result";
export class HistoryError extends Error {}
const cursorSchema=z.object({time:timestamp,id:z.uuid()}).strict();
export function encodeCursor(row: {submitted_at:string;id:string}) { return Buffer.from(JSON.stringify({time:row.submitted_at,id:row.id})).toString("base64url"); }
export function decodeCursor(value?: string | string[]) {
  if(value===undefined)return null;
  if(typeof value!=="string" || value.length>256 || !/^[A-Za-z0-9_-]+$/.test(value))throw new HistoryError(t.invalidPage);
  try { return cursorSchema.parse(JSON.parse(Buffer.from(value,"base64url").toString("utf8"))); }
  catch { throw new HistoryError(t.invalidPage); }
}
async function rpc(name:string,args?:Record<string,unknown>) {
  const {client}=await requireApprovedLearner();
  try {
    const {data,error}=await client.rpc(name,args);
    if(error) { if(error.code==="42501")throw new AuthorizationError(403); throw new HistoryError(t.unavailable); }
    return data;
  } catch(error) { if(error instanceof AuthorizationError || error instanceof HistoryError)throw error; throw new HistoryError(t.unavailable); }
}
export async function listHistory(after?:string|string[]) {
  // Authorization precedes parameter feedback even for malformed requests.
  const account=await requireApprovedLearner(); const cursor=decodeCursor(after);
  const {data,error}=await account.client.rpc("list_my_attempts",{before_time:cursor?.time??null,before_id:cursor?.id??null});
  if(error) { if(error.code==="42501")throw new AuthorizationError(403); throw new HistoryError(t.unavailable); }
  const parsed=z.array(summarySchema).max(PAGE_SIZE+1).safeParse(data);
  if(!parsed.success)throw new HistoryError(t.unavailable);
  const rows=parsed.data.slice(0,PAGE_SIZE);
  return {rows,next:parsed.data.length>PAGE_SIZE?encodeCursor(rows[rows.length-1]):null};
}
const itemSchema=z.object({id:z.string().min(1),type:z.enum(["multiple-choice","text-input"]),prompt:z.string().min(1),position:z.number().int().nonnegative(),options:z.array(z.object({id:z.string(),text:z.string()})).nullable(),option_order:z.array(z.string()).nullable(),answer:z.string(),correct:z.boolean(),correct_answers:z.array(z.string().min(1)).min(1),explanation:z.string().nullable()}).strict();
const detailSchema=z.object({...summarySchema.shape,items:z.array(itemSchema)}).strict();
export async function getHistoryDetail(id:string) {
  // Invalid and non-owned IDs share the same not-found behavior after authorization.
  const account=await requireApprovedLearner();
  if(!z.uuid().safeParse(id).success)return null;
  const {data,error}=await account.client.rpc("get_my_attempt",{target_id:id});
  if(error) { if(error.code==="42501")throw new AuthorizationError(403); throw new HistoryError(t.unavailable); }
  if(data===null)return null;
  const parsed=detailSchema.safeParse(data);
  if(!parsed.success)throw new HistoryError(t.inconsistent);
  const a=parsed.data;
  if(a.items.length!==a.item_count || a.correct_count>a.item_count || new Set(a.items.map(q=>q.id)).size!==a.items.length || a.items.filter(q=>q.correct).length!==a.correct_count)throw new HistoryError(t.inconsistent);
  const questions:PublicQuestion[]=a.items.map((q,i)=>{
    if(q.position!==i || (normalizeAnswer(q.answer)==="" && q.correct))throw new HistoryError(t.inconsistent);
    if(q.type==="text-input") { if(q.options!==null || q.option_order!==null)throw new HistoryError(t.inconsistent); return {id:q.id,type:q.type,prompt:q.prompt}; }
    const order=q.option_order;
    if(!q.options || !order || new Set(order).size!==order.length || order.length!==q.options.length || new Set(q.options.map(o=>o.id)).size!==order.length || [...order,...q.correct_answers,...(normalizeAnswer(q.answer)===""?[]:[q.answer])].some(id=>!q.options!.some(o=>o.id===id)))throw new HistoryError(t.inconsistent);
    return {id:q.id,type:q.type,prompt:q.prompt,options:order.map(id=>q.options!.find(o=>o.id===id)!)};
  });
  const result:AttemptResult={total:a.item_count,attempted:a.items.filter(q=>normalizeAnswer(q.answer)!=="").length,correct:a.correct_count,percentage:a.correct_count/a.item_count*100,items:a.items.map(q=>({questionId:q.id,type:q.type,answer:q.answer,correct:q.correct,correctAnswers:q.correct_answers,...(q.explanation?{explanation:q.explanation}:{})}))};
  return {summary:summarySchema.parse(aWithoutItems(a)),questions,result};
}
function aWithoutItems(a:z.infer<typeof detailSchema>) { const {items: _items,...summary}=a; void _items; return summary; }
export async function getProgress() {
  const parsed=progressSchema.safeParse(await rpc("get_my_progress"));
  if(!parsed.success)throw new HistoryError(t.unavailable);
  return parsed.data;
}
