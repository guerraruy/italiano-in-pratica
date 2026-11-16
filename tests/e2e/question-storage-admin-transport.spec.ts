import { execFileSync, spawn } from "node:child_process";
import { createServer } from "node:net";
import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { openTransportFixture } from "../fixtures/question-storage-admin-transport";
import { basicQuiz } from "../fixtures/import-schema";

test('native administration uses real HTTP, bounded pages and explicit certification/publication',async({page,request,playwright},info)=>{
 test.setTimeout(120000);
 if(info.project.name==='desktop-1280' && process.env.SQS08B_SQL_CHECKS==='1')execFileSync(process.execPath,['node_modules/vitest/vitest.mjs','run','--project','integration','tests/integration/question-storage-admin-transport.test.ts','tests/integration/question-storage-admin-transport-security.test.ts','tests/integration/question-storage-admin-transport-forward.test.ts'],{env:process.env,stdio:'inherit',timeout:60000});
 const f=await openTransportFixture();
 const origin='http://127.0.0.1:3100';
 const post=(operation:string,input:unknown)=>page.request.post('/api/admin/scalable',{headers:{origin,'x-admin-operation':operation},data:input});
 const success=async(operation:string,input:unknown)=>{
  const result=await post(operation,input);expect(result.status(),operation).toBe(200);return result.json();
 };
 try{
  await f.gate(false);const group=await f.empty();
  expect((await request.post('/api/admin/scalable',{headers:{origin,'x-admin-operation':'begin'},data:{}})).status()).toBe(401);
  await page.goto('/accedi');await page.getByLabel('Indirizzo email').fill(f.actor.email);await page.getByLabel('Password',{exact:true}).fill(f.actor.password);
  await page.getByRole('button',{name:'Accedi',exact:true}).click();await expect(page).toHaveURL('/admin');
  const begin={groupId:group.groupId,sourceId:null,activeRevisionId:null,operationId:randomUUID(),title:'Trasporto operativo sintetico',settings:basicQuiz().edition.settings};
  expect((await post('begin',begin)).status()).toBe(409);await f.gate(true);
  if(info.project.name==='desktop-1280') {
   // Same reviewed build, same isolated credentials; a second runtime proves
   // the server gate is independently closed while the database gate is open.
   await new Promise<void>((resolve,reject)=>{const server=createServer();server.once('error',reject);server.listen(3101,'127.0.0.1',()=>server.close(()=>resolve()));});
   const child=spawn(process.execPath,['node_modules/next/dist/bin/next','start','--hostname','127.0.0.1','--port','3101'],{env:{...process.env,SCALABLE_ADMIN_TRANSPORT_ENABLED:'0'},stdio:'ignore'});
   const off=await playwright.request.newContext({baseURL:'http://127.0.0.1:3101'});
   try {
    await expect.poll(async()=>{try{return (await off.get('/accedi')).status();}catch{return 0;}},{timeout:15000}).toBe(200);
    const headers={origin:'http://127.0.0.1:3101'};
    expect((await off.post('/api/auth/login',{headers,data:{email:f.actor.email,password:f.actor.password}})).status()).toBe(200);
    expect((await off.post('/api/admin/scalable',{headers:{...headers,'x-admin-operation':'begin'},data:begin})).status()).toBe(409);
   }finally{await off.dispose();child.kill('SIGTERM');await new Promise<void>(resolve=>{if(child.exitCode!==null)resolve();else child.once('exit',()=>resolve());});}
  }
  const draft=await success('begin',begin);
  const raw=JSON.stringify(basicQuiz());const intent={groupId:group.groupId,revisionId:draft.revisionId,generation:draft.generation,activeRevisionId:null,operationId:randomUUID(),origin:'paste',raw};
  expect((await post('confirm',{intent:{...intent,actorId:f.actor.id},token:'forged'})).status()).toBe(400);
  expect((await post('cert-attest',{})).status()).toBe(400);
  const preview=await success('preview',intent);
  const saved=await success('confirm',{intent,token:preview.token});
  expect(await success('confirm',{intent,token:preview.token})).toMatchObject({generation:saved.generation,replayed:true});
  const items=await success('page',{revisionId:draft.revisionId,generation:saved.generation});expect(items.items).toHaveLength(2);
  const editIntent={groupId:group.groupId,revisionId:draft.revisionId,generation:saved.generation,activeRevisionId:null,token:items.items[0].token,question:{...items.items[0].question,prompt:'Completa la frase sintetica: ___.'}};
  const concurrent=await Promise.all([post('edit',{...editIntent,operationId:randomUUID()}),post('edit',{...editIntent,operationId:randomUUID(),question:{...editIntent.question,prompt:'Completa il testo sintetico: ___.'}})]);
  expect(concurrent.map(r=>r.status()).sort()).toEqual([200,409]);
  const edited=await concurrent.find(r=>r.status()===200)!.json();
  const header=await success('settings',{groupId:group.groupId,revisionId:draft.revisionId,generation:edited.generation,activeRevisionId:null,operationId:randomUUID(),title:'Trasporto operativo sintetico',settings:basicQuiz().edition.settings,filters:[{key:'category',label:'Categoria',values:['articoli']}]});
  const target={revisionId:draft.revisionId,generation:header.generation,activeRevisionId:null};
  const premature=await page.request.post(`/api/admin/drafts/${draft.revisionId}/publish`,{headers:{origin},data:{generation:target.generation,activeRevisionId:null}});expect(premature.status()).toBe(409);
  expect((await post('certify',{...target,actor_id:f.actor.id})).status()).toBe(400);
  await page.goto(`/admin/bozze/${draft.revisionId}`);
  await expect(page.getByRole('heading',{name:'Validazione e pubblicazione'})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await expect(page.getByRole('button',{name:'Pubblica',exact:true})).toHaveCount(0);
  for(let i=0;i<8;i++){
   const next=page.getByRole('button',{name:'Verifica la pagina successiva'});
   await next.click();await expect(next).toBeEnabled();
   if(await page.getByText(/Validazione completata · Passo/).count())break;
  }
  await expect(page.getByText(/Validazione completata · Passo/)).toBeVisible();
  await page.getByLabel('Confermo la pubblicazione della revisione verificata').check();
  const publishResponse=page.waitForResponse(`**/api/admin/drafts/${draft.revisionId}/publish`);
  await page.getByRole('button',{name:'Pubblica',exact:true}).click();expect((await publishResponse).status()).toBe(200);
  await expect(page.getByRole('button',{name:'Prepara bozza di correzione'})).toBeVisible();
  const history=await page.request.get(`/api/admin/editions/${group.groupId}/revisions`);expect(history.status()).toBe(200);expect(await history.json()).toMatchObject({backend:'versions',cursor:null});
  const publicStart=await request.post('/api/attempts/start',{headers:{origin},data:{editionId:group.groupId,filters:{},attemptSize:'all'}});
  expect(publicStart.status()).toBe(201);
  expect(await publicStart.text()).not.toMatch(/acceptedAnswers|correctOptionId|question_version_keys|pageHash/);
  const guestAttempt=await publicStart.json();
  const publicPage=await request.get(`/catalogo/${group.family ? `transport-${group.family}` : ''}/1`);expect(publicPage.status()).toBe(200);
  expect(await publicPage.text()).not.toContain('sono andata');
  const versions=await f.db.query('select active_revision_id from public.quiz_editions where id=$1',[group.groupId]);expect(versions.rows[0].active_revision_id).toBe(draft.revisionId);
  const groupRow=(await f.db.query(`select to_char(updated_at at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') version from public.quiz_editions where id=$1`,[group.groupId])).rows[0];
  const copyIntent={operation:'copy',version:groupRow.version,activeRevisionId:draft.revisionId,operationId:randomUUID(),number:2,title:'Copia operativa sintetica'};
  const allocation=await page.request.post(`/api/admin/editions/${group.groupId}/lifecycle`,{headers:{origin},data:copyIntent});expect(allocation.status()).toBe(200);
  const allocated=await success('allocation-status',{groupId:group.groupId,operationId:copyIntent.operationId});
  expect((await allocation.json()).id).toBe(allocated.revisionId);
  let copyStep=allocated.step;
  for(let i=0;i<8;i++){const p=await success('copy',{revisionId:allocated.revisionId,step:copyStep});copyStep=p.step;if(p.state==='complete')break;}
  const correction=await page.request.post(`/api/admin/revisions/${draft.revisionId}/correction`,{headers:{origin},data:{operationId:randomUUID()}});expect(correction.status()).toBe(201);
  const correctionId=(await correction.json()).id;
  let correctionStep=0,correctionGeneration=0;
  for(let i=0;i<8;i++){const p=await success('copy',{revisionId:correctionId,step:correctionStep});correctionStep=p.step;correctionGeneration=p.generation;if(p.state==='complete')break;}
  for(let i=0;i<8;i++){const p=await success('certify',{revisionId:correctionId,generation:correctionGeneration,activeRevisionId:draft.revisionId});if(p.status==='complete')break;}
  expect((await page.request.post(`/api/admin/drafts/${correctionId}/publish`,{headers:{origin},data:{generation:correctionGeneration,activeRevisionId:draft.revisionId}})).status()).toBe(200);
  const recovered=await success('recover',{groupId:group.groupId,sourceId:draft.revisionId,activeRevisionId:correctionId,operationId:randomUUID()});
  let recoveryStep=recovered.step;
  for(let i=0;i<8;i++){const p=await success('copy',{revisionId:recovered.revisionId,step:recoveryStep});recoveryStep=p.step;if(p.state==='complete')break;}
  const live=(await f.db.query(`select to_char(updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') version from public.quiz_editions where id=$1`,[group.groupId])).rows[0];
  const lifecycle=await page.request.post(`/api/admin/editions/${group.groupId}/lifecycle`,{headers:{origin},data:{operation:'unpublish',version:live.version,activeRevisionId:correctionId}});expect(lifecycle.status()).toBe(200);
  const updated=(await f.db.query(`select to_char(updated_at at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') version from public.quiz_editions where id=$1`,[group.groupId])).rows[0];
  expect((await page.request.post(`/api/admin/editions/${group.groupId}/lifecycle`,{headers:{origin},data:{operation:'archive',version:updated.version,activeRevisionId:correctionId}})).status()).toBe(200);
  const graded=await request.post('/api/attempts/submit',{headers:{origin},data:{envelope:guestAttempt.envelope,answers:guestAttempt.questions.map((q:{id:string})=>({questionId:q.id,answer:''}))}});
  expect(graded.status()).toBe(200);expect(await graded.text()).toContain('sono andata');
  const impact=await page.request.get(`/api/admin/editions/${group.groupId}/deletion`);expect(impact.status()).toBe(200);const fingerprint=(await impact.json()).fingerprint;
  expect((await page.request.post(`/api/admin/editions/${group.groupId}/deletion`,{headers:{origin},data:{fingerprint,confirmation:'elimina'}})).status()).toBe(400);
  expect((await page.request.post(`/api/admin/editions/${group.groupId}/deletion`,{headers:{origin},data:{fingerprint,confirmation:'ELIMINA'}})).status()).toBe(200);
  expect(Number((await f.db.query('select count(*) from private.question_versions where edition_id=$1',[allocated.groupId])).rows[0].count)).toBe(2);
  // Revoked session must fail even though its Auth token remains valid.
  await f.db.query("update public.profiles set approval_status='suspended' where id=$1",[f.actor.id]);
  expect((await post('allocation-status',{groupId:group.groupId,operationId:copyIntent.operationId})).status()).toBe(403);
  await f.db.query("update public.profiles set approval_status='approved' where id=$1",[f.actor.id]);
  if(info.project.name==='desktop-1280') {
   await f.gate(false);
   const legacy=basicQuiz();legacy.quiz.slug=`legacy-transport-${randomUUID()}`;
   const created=await page.request.post('/api/admin/import',{headers:{origin,'content-type':'application/json','x-import-action':'new-edition','x-import-source':'paste'},data:JSON.stringify(legacy)});
   expect(created.status()).toBe(201);const legacyId=(await created.json()).id;
   const legacyGroup=(await f.db.query('select r.edition_id,e.quiz_id from public.edition_revisions r join public.quiz_editions e on e.id=r.edition_id where r.id=$1',[legacyId])).rows[0];f.trackFamily(legacyGroup.quiz_id);
   const before=await (await page.request.get(`/api/admin/drafts/${legacyId}`)).json();legacy.questions[0].prompt='Completa il testo precedente: ___.';
   expect((await page.request.put(`/api/admin/drafts/${legacyId}`,{headers:{origin,'content-type':'application/json','x-draft-version':before.version},data:JSON.stringify(legacy)})).status()).toBe(200);
   const ready=await (await page.request.get(`/api/admin/drafts/${legacyId}`)).json();
   expect((await page.request.post(`/api/admin/drafts/${legacyId}/publish`,{headers:{origin},data:{version:ready.version,activeRevisionId:null}})).status()).toBe(200);
   expect((await page.request.post(`/api/admin/revisions/${legacyId}/correction`,{headers:{origin},data:{}})).status()).toBe(201);
   const incoming={...legacy,questions:legacy.questions.map(q=>({...q,id:`${q.id}-aggiunta`}))};
   const headers={origin,'content-type':'application/json','x-import-source':'paste'};
   const preview=await page.request.post(`/api/admin/editions/${legacyGroup.edition_id}/incremental`,{headers:{...headers,'x-import-operation':'preview'},data:JSON.stringify(incoming)});expect(preview.status()).toBe(200);
   expect((await page.request.post(`/api/admin/editions/${legacyGroup.edition_id}/incremental`,{headers:{...headers,'x-import-operation':'confirm','x-import-token':(await preview.json()).token},data:JSON.stringify(incoming)})).status()).toBe(201);
   const version=(await f.db.query(`select to_char(updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') version from public.quiz_editions where id=$1`,[legacyGroup.edition_id])).rows[0].version;
   expect((await page.request.post(`/api/admin/editions/${legacyGroup.edition_id}/lifecycle`,{headers:{origin},data:{operation:'copy',version,activeRevisionId:legacyId,number:2,title:'Copia del gruppo precedente'}})).status()).toBe(200);
   expect(Number((await f.db.query('select count(*) from private.revision_storage s join public.quiz_editions e on e.id=s.edition_id where e.quiz_id=$1',[legacyGroup.quiz_id])).rows[0].count)).toBe(0);
   await f.gate(true);
  }
  await page.goto(`/admin/bozze/${allocated.revisionId}`);
  await expect(page.getByText('Pagina caricata: 2 domande.',{exact:true})).toBeVisible();
  for(const control of await page.locator('main button:visible,main input:visible,main select:visible').all()){
   const box=await control.evaluate(element=>{
    const target=element instanceof HTMLInputElement && ['radio','checkbox'].includes(element.type) ? element.closest('label') ?? element : element;
    const r=target.getBoundingClientRect();return {height:r.height,width:r.width,x:r.x};
   });
   expect(box.height).toBeGreaterThanOrEqual(44);expect(box.width).toBeGreaterThanOrEqual(44);expect(box.x).toBeGreaterThanOrEqual(0);expect(box.x+box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  }
  const search=page.getByLabel('Cerca per identificatore');await search.focus();await expect(search).toBeFocused();expect(await search.evaluate(e=>getComputedStyle(e).fontSize)).toBe('16px');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.screenshot({path:info.outputPath('native-admin.png'),fullPage:false});
 }finally{await f.close();}
});
