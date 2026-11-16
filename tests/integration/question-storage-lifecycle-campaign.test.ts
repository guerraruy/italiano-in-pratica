import { execFileSync } from "node:child_process";
import { expect, it } from "vitest";
import { requireTestEnvironment } from "../fixtures/test-environment";
// One owned runner stack: rerun the isolated allocator failure before the affected lifecycle cases.
// No URL/command input, owner credential injection, activation or production mutation.
it('reruns the isolated lifecycle failures first, then checks affected deletion behavior',()=>{
 requireTestEnvironment();
 const run=(args:string[])=>execFileSync(process.execPath,['node_modules/vitest/vitest.mjs','run','--project','integration',...args],{env:process.env,stdio:'inherit',timeout:180000});
 const failures='serializes copy progress|preserves populated native|rejects actual guest';
 const suites=['tests/integration/question-storage-lifecycle.test.ts','tests/integration/question-storage-lifecycle-security.test.ts','tests/integration/question-storage-lifecycle-forward.test.ts','tests/integration/question-storage-lifecycle-concurrency.test.ts','tests/integration/group-deletion.test.ts'];
 expect(()=>run([...suites,'-t',failures])).not.toThrow();
 expect(()=>run([...suites,'-t',`^(?!.*(${failures}))`])).not.toThrow();
},240000);
