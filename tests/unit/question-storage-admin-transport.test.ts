import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { z } from "zod";
vi.mock("server-only",()=>({}));
const mocks=vi.hoisted(()=>({auth:vi.fn(),rpc:vi.fn(),read:vi.fn()}));
vi.mock("@/lib/auth/authorization",()=>({requireAdmin:mocks.auth,AuthorizationError:class extends Error{status=403;}}));
vi.mock("@/lib/supabase/grading",()=>({createGradingClient:()=>({rpc:(...args:unknown[])=>({abortSignal:()=>mocks.rpc(...args)})})}));
vi.mock("@/lib/abuse/limits",()=>({guardAbuse:async()=>null}));
import { nativeAdminRpc,nativeAdminAvailable,transportFailure,boundedAdminResponse } from "@/lib/admin/scalable-transport";
import { basicQuiz } from "../fixtures/import-schema";
import { scalableImport, scalableAdminOperation } from "@/lib/admin/scalable-imports";
import { POST } from "@/app/api/admin/scalable/route";
import { NextRequest } from "next/server";
const actor="10000000-0000-4000-8000-000000000001";
beforeEach(()=>{mocks.auth.mockResolvedValue({user:{id:actor},client:{rpc:mocks.read}});mocks.rpc.mockReset();mocks.read.mockReset();});
afterEach(()=>{vi.unstubAllEnvs();});
it.each([undefined,"0","true",""])('keeps server flag disabled for %s',async(value)=>{
 vi.stubEnv('SCALABLE_ADMIN_TRANSPORT_ENABLED',value);
 await expect(nativeAdminRpc('capability',{},z.unknown())).rejects.toMatchObject({status:409});
 expect(mocks.rpc).not.toHaveBeenCalled();expect(await nativeAdminAvailable()).toBe(false);
});
it('uses verified actor exclusively and validates returned data',async()=>{
 vi.stubEnv('SCALABLE_ADMIN_TRANSPORT_ENABLED','1');mocks.rpc.mockResolvedValue({data:{enabled:true},error:null});
 expect(await nativeAdminAvailable()).toBe(true);
 expect(mocks.rpc).toHaveBeenCalledWith('qs_admin_transport',{actor_id:actor,operation:'capability',input:{}});
 mocks.rpc.mockResolvedValue({data:{enabled:'true',secret:'PRIVATE'},error:null});
 await expect(nativeAdminRpc('capability',{},z.strictObject({enabled:z.boolean()}))).rejects.toMatchObject({status:503});
});
it('requires fresh session authorization before creating service work',async()=>{
 vi.stubEnv('SCALABLE_ADMIN_TRANSPORT_ENABLED','1');mocks.auth.mockRejectedValueOnce(Object.assign(new Error('Non autorizzato'),{status:403}));
 await expect(nativeAdminRpc('capability',{},z.unknown())).rejects.toMatchObject({status:403});expect(mocks.rpc).not.toHaveBeenCalled();
});
it.each([['42501',403],['55000',409],['55006',409],['40001',409],['23505',409],['40P01',409],['55P03',409],['22023',422],['23514',422],['54000',413],['UNKNOWN',503]])('sanitizes SQL failure %s',async(code,status)=>{
 expect(()=>transportFailure(code)).toThrow(expect.objectContaining({status}));
});
it('measures final serialized UTF-8 bytes without returning partial protected responses',()=>{
 expect(boundedAdminResponse({text:'è'},13)).toBe('{"text":"è"}');
 expect(()=>boundedAdminResponse({text:'è'},12)).toThrow(expect.objectContaining({status:413}));
});
const request=(operation:string,input:unknown,origin='http://localhost')=>new NextRequest('http://localhost/api/admin/scalable',{method:'POST',headers:{origin,'content-type':'application/json','x-admin-operation':operation},body:JSON.stringify(input)});
it.each(['cert-attest','cert-page','cert-begin','private.qs_publish','sql','__proto__'])('does not expose HTTP operation %s',async(operation)=>{
 expect((await POST(request(operation,{}))).status).toBe(400);expect(mocks.rpc).not.toHaveBeenCalled();
});
it('rejects caller identities, roles and certificates before service dispatch',async()=>{
 vi.stubEnv('SCALABLE_ADMIN_TRANSPORT_ENABLED','1');
 const target={revisionId:actor,generation:0,activeRevisionId:null};
 for(const field of ['actor_id','actorId','role','admin','claims','pageHash','errors','certificate']){
  expect((await POST(request('certify',{...target,[field]:actor}))).status).toBe(400);
 }
 expect(mocks.rpc).not.toHaveBeenCalled();
});
it('enforces the small-operation envelope and origin before native work',async()=>{
 expect((await POST(request('certify',{value:'x'.repeat(16385)}))).status).toBe(413);
 expect((await POST(request('certify',{},'https://unrelated.invalid'))).status).toBe(403);
 expect(mocks.rpc).not.toHaveBeenCalled();
});
it('returns 422 for rejected semantic content instead of a successful confirmation',async()=>{
 const input={groupId:actor,revisionId:actor,generation:0,activeRevisionId:null,operationId:actor,origin:'paste',raw:'{}'};
 expect((await POST(request('preview',input))).status).toBe(422);expect(mocks.rpc).not.toHaveBeenCalled();
});

it('denies confirmation of an old committed receipt when the server gate is off',async()=>{
 vi.stubEnv('SCALABLE_ADMIN_TRANSPORT_ENABLED','0');vi.stubEnv('ATTEMPT_SIGNING_SECRET','ab'.repeat(32));
 const input={groupId:actor,revisionId:actor,generation:0,activeRevisionId:null,operationId:actor,origin:'paste',raw:JSON.stringify(basicQuiz())};
 mocks.read.mockResolvedValue({data:{errors:[],warnings:[]},error:null});
 const preview=await scalableImport(input);if(!('token' in preview))throw Error('Preview required');
 mocks.read.mockResolvedValue({data:{revisionId:actor,generation:1,inserted:2,replayed:true},error:null});
 expect((await POST(request('confirm',{intent:input,token:preview.token}))).status).toBe(409);
 expect(mocks.rpc).not.toHaveBeenCalled();
});

it('validates bounded declaration unions before forwarding a header edit',async()=>{
 vi.stubEnv('SCALABLE_ADMIN_TRANSPORT_ENABLED','1');
 const result={revisionId:actor,generation:2,inserted:0,replayed:false};
 mocks.read.mockResolvedValue({data:null,error:null});mocks.rpc.mockResolvedValue({data:result,error:null});
 const input={revisionId:actor,groupId:actor,generation:0,activeRevisionId:null,operationId:actor,title:'Titolo',settings:basicQuiz().edition.settings,filters:[{key:'category',label:'Categoria',values:['articoli']}]};
 expect(await scalableAdminOperation('settings',input)).toEqual(result);
 expect(mocks.rpc.mock.calls[0][1].input).toMatchObject({filters:input.filters,action:'edit',questions:[]});
 await expect(scalableAdminOperation('settings',{...input,filters:[{key:'category',label:'Categoria',values:Array.from({length:100},(_,i)=>`categoria-${i}`)}]})).rejects.toThrow();
 expect(mocks.rpc).toHaveBeenCalledTimes(1);
});
