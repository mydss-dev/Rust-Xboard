import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import ts from 'typescript'
const code = ts.transpileModule(fs.readFileSync(new URL('../src/lib/api/ticket-images.ts',import.meta.url),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText
const { validateTicketImage, validateUploadedImage, ticketImageUrls, ticketLinkedUrls, ticketImageUploadEnabled, isWaitingTicket } = await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'))
test('ticket image upload and render follow Rust allowlist and bounds',()=>{
 const path='/uploads/ticket/'+'a'.repeat(32)+'.jpg'
 assert.equal(validateUploadedImage({url:path,size:123}),path)
 assert.deepEqual(ticketImageUrls([path,'https://wrong.test/image.jpg','/uploads/ticket/evil.svg']),[path])
 assert.deepEqual(ticketLinkedUrls([path,'javascript:alert(1)','https://images.test/a.png']),[path,'https://images.test/a.png'])
 validateTicketImage({size:5*1024*1024,type:'image/webp'})
 assert.throws(()=>validateTicketImage({size:5*1024*1024+1,type:'image/webp'}))
 assert.throws(()=>validateTicketImage({size:10,type:'image/svg+xml'}))
 assert.throws(()=>validateUploadedImage({url:'/uploads/ticket/other'}))
 assert.equal(ticketImageUploadEnabled({ticket_image_upload_enable:false}),false)
 assert.equal(ticketImageUploadEnabled({ticket_image_upload_enable:true}),true)
 assert.throws(()=>ticketImageUploadEnabled({}))
})

test('only open tickets waiting for staff count as pending',()=>{
 assert.equal(isWaitingTicket({status:0,reply_status:0}),true)
 assert.equal(isWaitingTicket({status:0,reply_status:1}),false)
 assert.equal(isWaitingTicket({status:1,reply_status:0}),false)
})
