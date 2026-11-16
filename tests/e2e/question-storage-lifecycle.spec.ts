import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { openAdminAuthFixture } from "../fixtures/admin-auth";
import { basicQuiz } from "../fixtures/import-schema";

test('companion deletion impact is readable and an active external copy blocks typed confirmation',async({page},info)=>{
 if(info.project.name==='desktop-1280')execFileSync(process.execPath,['node_modules/vitest/vitest.mjs','run','--project','integration','tests/integration/question-storage-lifecycle.test.ts','-t','allocates exactly one|blocks deletion and visibility'],{env:process.env,stdio:'inherit',timeout:60000});
 const auth=await openAdminAuthFixture(); const groups:string[]=[]; let family:string|undefined;
 try{
  const actor=await auth.identity();await auth.db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:actor.id,role:'authenticated'})]);
  family=randomUUID();await auth.db.query("insert into public.quizzes(id,slug,title,primary_category) values($1,$2,'Impatto sintetico','grammar:articoli')",[family,`lifecycle-${family}`]);
  for(const number of [1,2])groups.push((await auth.db.query('insert into public.quiz_editions(quiz_id,number) values($1,$2) returning id',[family,number])).rows[0].id);
  const call=async(name:string,input:object)=>(await auth.db.query(`select private.${name}($1) result`,[input])).rows[0].result;
  const draft=await call('qs_import_begin',{groupId:groups[0],sourceId:null,activeRevisionId:null,operationId:randomUUID(),title:'Bozza sintetica',settings:basicQuiz().edition.settings});
  await call('qs_import_apply',{groupId:groups[0],revisionId:draft.revisionId,generation:0,activeRevisionId:null,operationId:randomUUID(),action:'append',rawSha256:'a'.repeat(64),origin:'paste',questions:basicQuiz().questions,filters:[]});
  await call('qs_import_begin',{groupId:groups[1],sourceId:draft.revisionId,activeRevisionId:null,operationId:randomUUID()});
  await page.goto('/admin');await page.getByLabel('Indirizzo email').fill(actor.email);await page.getByLabel('Password',{exact:true}).fill(actor.password);await page.getByRole('button',{name:'Accedi',exact:true}).click();await expect(page).toHaveURL('/admin');
  const preview=await page.request.get(`/api/admin/editions/${groups[1]}/deletion`);expect(preview.status()).toBe(200);
  const inactive=await page.request.post(`/api/admin/editions/${groups[1]}/deletion`,{headers:{origin:'http://127.0.0.1:3100'},data:{fingerprint:(await preview.json()).fingerprint,confirmation:'ELIMINA'}});
  expect(inactive.status()).toBe(409);expect(JSON.stringify(await inactive.json())).toContain('non è ancora abilitata');
  await page.goto(`/admin/versioni/${groups[0]}/gestione`);await page.getByRole('button',{name:'Elimina definitivamente',exact:true}).click();
  const dialog=page.getByRole('dialog');await expect(dialog.getByText('Versioni fisiche delle domande da eliminare')).toBeVisible();await expect(dialog.getByRole('status')).toContainText('Completa la copia');
  const input=dialog.getByLabel('Per confermare, scrivi ELIMINA');await input.fill('ELIMINA');await expect(dialog.getByRole('button',{name:'Elimina definitivamente',exact:true})).toBeDisabled();
  expect(await dialog.textContent()).not.toMatch(/acceptedAnswers|correctOptionId|explanation|version_id/);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  expect(await input.evaluate(e=>getComputedStyle(e).fontSize)).toBe('16px');
  for(const control of await dialog.locator('button:visible,input:visible').all()){
   const box=(await control.boundingBox())!;expect(box.width).toBeGreaterThanOrEqual(44);expect(box.height).toBeGreaterThanOrEqual(44);expect(box.x).toBeGreaterThanOrEqual(0);expect(box.x+box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  }
  await input.focus();await page.keyboard.press('Tab');await expect(dialog.getByRole('button',{name:'Annulla'})).toBeFocused();
  await page.screenshot({path:info.outputPath('companion-impact.png'),fullPage:false});
  await page.keyboard.press('Escape');await expect(dialog).not.toBeVisible();await expect(page.getByRole('button',{name:'Elimina definitivamente',exact:true})).toBeFocused();
 }finally{
  // Only owned synthetic fixture groups; remove the partial destination before its source.
  for(const id of groups.reverse()){
   const state=(await auth.db.query('select public.preview_quiz_group_deletion($1) result',[id])).rows[0].result;
   if(state)await auth.db.query("select private.qs_delete_group($1,$2,'ELIMINA')",[id,state.fingerprint]);
  }
  if(family)await auth.db.query('delete from public.quizzes where id=$1',[family]);await auth.close();
 }
});
