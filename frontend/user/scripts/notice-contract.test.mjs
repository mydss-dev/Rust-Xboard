import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import ts from 'typescript'
const code = ts.transpileModule(fs.readFileSync(new URL('../src/lib/api/notice-contract.ts',import.meta.url),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText
const { collectNotices, parsePopupNotice } = await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'))
const records = Array.from({length:12},(_,i)=>({id:i+1,title:'公告 '+(i+1),content:'正文 '+(i+1)}))
test('reads every fixed-size Rust page and retains all searchable content', async()=>{
  const calls=[]
  const result=await collectNotices(async current=>{
    calls.push(current)
    return {data:records.slice((current-1)*5,current*5),total:records.length}
  })
  assert.deepEqual(calls,[1,2,3])
  assert.deepEqual(result,records)
  assert.deepEqual(await collectNotices(async()=>({data:[],total:0})),[])
})
test('rejects missing pages, duplicate rows, malformed totals and changing counts', async()=>{
  await assert.rejects(()=>collectNotices(async page=>page===1?{data:records.slice(0,5),total:12}:Promise.reject(Error('offline'))),/offline/)
  await assert.rejects(()=>collectNotices(async()=>({data:records.slice(0,5),total:12})),/列表已变化/)
  await assert.rejects(()=>collectNotices(async page=>({data:records.slice(0,5),total:page===1?12:11})),/列表已变化/)
  await assert.rejects(()=>collectNotices(async()=>({data:[],total:1})),/不完整/)
  await assert.rejects(()=>collectNotices(async()=>({data:[]})),/格式错误/)
})
test('login popup distinguishes disabled response from malformed or real notice',()=>{
  assert.equal(parsePopupNotice({data:null}),null)
  assert.deepEqual(parsePopupNotice({data:records[6]}),records[6])
  assert.throws(()=>parsePopupNotice({}),/格式错误/)
  assert.throws(()=>parsePopupNotice({data:{id:1,title:'missing content'}}),/格式错误/)
})
