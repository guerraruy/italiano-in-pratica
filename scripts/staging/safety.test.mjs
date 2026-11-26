import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import test from 'node:test';
import { applyStagingContent, rehearseContent } from './content-transfer.mjs';

const ref='yphlaxjfmxznplaagmxf';
const admin={verifiedAdminId:'11111111-1111-4111-8111-111111111111',verifiedAdminEmail:'operator@example.invalid'};
for(const url of [
  'postgresql://postgres@127.0.0.1:55322/postgres',
  'postgresql://postgres@127.0.0.1:55422/postgres',
  'postgresql://postgres@db.otherproject.supabase.co/postgres',
  `postgresql://postgres.otherproject@aws-0-eu-west-1.pooler.supabase.com/postgres`,
  `postgresql://postgres@db.${ref}.supabase.co/postgres?sslmode=disable`,
  `postgresql://postgres@db.${ref}.supabase.co/another_database`,
  `postgresql://postgres@db.${ref}.supabase.co/postgres#unexpected`,
  `postgres://postgres@db.${ref}.supabase.co/postgres`,
]) test(`refuses unbound staging connection: ${url}`,async()=>{
  await assert.rejects(applyStagingContent({...admin,status:{DB_URL:url}}),/target binding required/);
});
test('requires an independently identified real staging administrator',async()=>{
  await assert.rejects(applyStagingContent({status:{DB_URL:`postgresql://postgres@db.${ref}.supabase.co/postgres`}}),/target binding required/);
});
test('rehearsal can never select the hosted target',async()=>{
  await assert.rejects(rehearseContent({...admin,project:ref,status:{DB_URL:`postgresql://postgres@db.${ref}.supabase.co/postgres`}}),/target binding required/);
});
test('rehearsal can never select everyday LOCAL',async()=>{
  await assert.rejects(rehearseContent({project:'iip-staging-rehearsal-123456abcdef',status:{DB_URL:'postgresql://postgres@127.0.0.1:55322/postgres'}}),/target binding required/);
});
test('rehearsal cannot send Auth writes to a hosted API alongside a local DB',async()=>{
  await assert.rejects(rehearseContent({project:'iip-staging-rehearsal-123456abcdef',status:{DB_URL:'postgresql://postgres@127.0.0.1:55422/postgres',API_URL:`https://${ref}.supabase.co`}}),/target binding required/);
});
test('executor refuses absent owner write approval before any CLI/DB action',()=>{
  const cwd=mkdtempSync(resolve(tmpdir(),'iip-staging-approval-test-'));
  mkdirSync(resolve(cwd,'.vercel/staging-migration'),{recursive:true});
  writeFileSync(resolve(cwd,'.vercel/staging-migration/target.json'),JSON.stringify({projectRef:ref,region:'eu-west-1',databaseWritesAuthorized:false}),{mode:0o600});
  const result=spawnSync(process.execPath,[resolve('scripts/staging/execute.mjs'),'prefix'],{cwd,encoding:'utf8'});
  assert.equal(result.status,1);
  assert.match(result.stderr,/Explicit owner write approval is absent. No hosted write attempted/);
});
