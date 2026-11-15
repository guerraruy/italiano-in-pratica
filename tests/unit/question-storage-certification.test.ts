import { describe,it,expect } from 'vitest';
import { canonical,hash,requireEndpoint,summary,writeReport } from '../../scripts/question-storage/tool';
import { mkdtempSync,readFileSync,statSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
describe('independent canonical comparison and operator safety',()=>{
  it('has independently authored exact UTF-8/escape/array golden vectors',()=>{
    expect(canonical({z:['è',"l’amica",'e\u0300'],a:{'😀':'x','\uE000':'y'},empty:[]}))
      .toBe('{"a":{"":"y","😀":"x"},"empty":[],"z":["è","l’amica","è"]}');
    expect(hash({})).toBe('44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a');
    expect(canonical({a:'"\\\n'})).toBe('{"a":"\\"\\\\\\n"}');
  });
  it.each([[{}, {a:[]}],[{}, {a:null}],[['a','b'],['b','a']],['è','e\u0300'],[' a ','a'],[['a','a'],['a']]])('preserves meaningful distinctions %j', (a,b)=>expect(hash(a)).not.toBe(hash(b)));
  it('rejects every non-disposable endpoint before connection',()=>{
    const good='postgresql://postgres:synthetic@127.0.0.1:55422/postgres';
    expect(()=>requireEndpoint(good,'iip-tests-0123456789ab')).not.toThrow();
    for(const bad of [good.replace('55422','55322'),good.replace('127.0.0.1','localhost'),good+'?sslmode=disable',good.replace('/postgres','/other'),''])
      expect(()=>requireEndpoint(bad,'iip-tests-0123456789ab')).toThrow();
    expect(()=>requireEndpoint(good,'italiano-in-pratica')).toThrow();
  });
  it('writes private non-overwriting reports and a concise Italian summary',()=>{
    const dir=mkdtempSync(join(tmpdir(),'sqs03-report-'));
    try {
      const file=join(dir,'report.json');writeReport(file,{complete:false,code:'23514'});
      expect(statSync(file).mode&0o777).toBe(0o600);expect(JSON.parse(readFileSync(file,'utf8')).complete).toBe(false);
      expect(()=>writeReport(file,{})).toThrow();
      expect(summary({complete:false,equivalent:false,revisions:1,questions:2,mismatchCount:1} as Parameters<typeof summary>[0])).toContain('non riuscita');
    } finally {rmSync(dir,{recursive:true});}
  });
});
