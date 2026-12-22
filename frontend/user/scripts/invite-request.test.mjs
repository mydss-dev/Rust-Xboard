import fs from 'node:fs';
import ts from 'typescript';
import test from 'node:test';
import assert from 'node:assert/strict';
const source=fs.readFileSync(new URL('../src/lib/api/services/invite.ts',import.meta.url),'utf8').replace(/^import .*\r?\n/gm,'').replace(/^export \{.*\r?\n/gm,'');
const code=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText.replace(/export /g,'');
function create(client){return new Function('apiClient','appConfig','mockInvite','axios',code+';return generateInviteCode;')(client,{enableMock:false},{},{isAxiosError:e=>!!e?.response})}
test('server invite limit 400 is reported without retrying a mutation using POST',async()=>{let gets=0,posts=0;const run=create({get:async()=>{gets++;throw {response:{status:400,data:{message:'邀请码已达到数量限制'}}}},post:async()=>{posts++}});await assert.rejects(run(),/邀请码已达到数量限制/);assert.equal(gets,1);assert.equal(posts,0)});
test('a method mismatch does not trigger a second write',async()=>{let posts=0;const run=create({get:async()=>{throw {response:{status:405}}},post:async()=>{posts++;return {data:{status:'success',data:true}}}});await assert.rejects(run(),/405/);assert.equal(posts,0)});
test('an uncertain network failure is never retried as another mutation',async()=>{let posts=0;const run=create({get:async()=>{throw new Error('timeout')},post:async()=>{posts++}});await assert.rejects(run(),/timeout/);assert.equal(posts,0)});
