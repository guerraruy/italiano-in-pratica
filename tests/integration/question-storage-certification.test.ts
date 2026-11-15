import { afterAll,beforeAll,it,expect } from 'vitest';
import type { Client } from 'pg';
import { setup,fixture,copyRevision,certify,finish } from '../fixtures/question-storage-backfill';
import { canonical,hash } from '../../scripts/question-storage/tool';
let db:Client;
beforeAll(async()=>{db=await setup();});afterAll(async()=>{await db?.end();});
it('independently agrees with SQL golden vectors without using SQL as its oracle',async()=>{
  for(const value of [{},{z:['è','e\u0300','"\\\n'],a:{'😀':1,'\uE000':2}}, {acceptedAnswers:['due','uno'],metadata:{category:'articoli'}}]) {
    const result=(await db.query('select private.qs_canonical($1::jsonb) c,encode(private.qs_hash(private.qs_canonical($1::jsonb)),\'hex\') h',[JSON.stringify(value)])).rows[0];
    expect(result).toEqual({c:canonical(value),h:hash(value)});
  }
});
it.each([
  ["update private.revision_question_memberships set position=10 where revision_id=$1 and question_id='Text'",'position'],
  ["delete from private.revision_question_memberships where revision_id=$1 and question_id='Text'",'question'],
  ["update private.revision_filter_definitions set label='Altra etichetta' where revision_id=$1",'filters'],
  ["update public.revision_answer_keys set accepted_answers=ARRAY['diversa'] where revision_id=$1 and question_id='Text'",'acceptedAnswers'],
  ["update public.revision_questions set prompt='Alterazione' where revision_id=$1 and question_id='Text'",'prompt'],
  ["update public.revision_questions set options='[{\"id\":\"a\",\"text\":\"lo\"},{\"id\":\"b\",\"text\":\"gli\"}]' where revision_id=$1 and question_id='Choice'",'options'],
])('detects exact corruption/drift without count-only acceptance: %s',async(sql,path)=>{
  const f=await fixture(db,false);await copyRevision(db,f.revision);
  // Apply only legal draft edits outside a transaction: certifier owns its consistent snapshot.
  await db.query(sql,[f.revision]);
  const report=await certify(db,f.revision);expect(report.equivalent).toBe(false);
  expect(report.differences.some(d=>d.path===path)).toBe(true);
  expect(JSON.stringify(report)).not.toContain('Spiegazione protetta');
  await expect(finish(db,report)).rejects.toThrow();
});
it('fails on missing source, missing keys and added memberships',async()=>{
  expect((await certify(db,'00000000-0000-4000-8000-000000000001')).equivalent).toBe(false);
  const f=await fixture(db,false);await copyRevision(db,f.revision);
  await db.query("delete from public.revision_answer_keys where revision_id=$1 and question_id='Text'",[f.revision]);
  expect((await certify(db,f.revision)).differences.some(d=>d.code==='missing-or-extra')).toBe(true);
});
it('detects extra membership, metadata, explanations and accepted-alternative order independently',async()=>{
  const f=await fixture(db,false);await copyRevision(db,f.revision);
  const version=(await db.query(`select private.qs_put_question($1,'{"id":"extra","type":"text-input","prompt":"Extra","metadata":{"category":"articoli"},"acceptedAnswers":["lo"]}'::jsonb) id`,[f.edition])).rows[0].id;
  await db.query(`insert into private.revision_question_memberships(revision_id,edition_id,question_id,version_id,type,position,category)
    values($1,$2,'extra',$3,'text-input',20,'articoli')`,[f.revision,f.edition,version]);
  await db.query("update public.revision_questions set metadata=metadata||'{\"subtopic\":\"uno\"}' where revision_id=$1 and question_id='Text'",[f.revision]);
  await db.query("update public.revision_answer_keys set explanation='Nuova spiegazione',accepted_answers=ARRAY[accepted_answers[2],accepted_answers[1]] where revision_id=$1 and question_id='Text'",[f.revision]);
  const report=await certify(db,f.revision);
  for(const path of ['question','metadata','explanation','acceptedAnswers']) expect(report.differences.some(d=>d.path===path)).toBe(true);
});
