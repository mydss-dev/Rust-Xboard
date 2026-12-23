import fs from 'node:fs'
import ts from 'typescript'
import test from 'node:test'
import assert from 'node:assert/strict'

const source = fs.readFileSync(new URL('../src/lib/plan-order.ts', import.meta.url), 'utf8')
const code = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
}).outputText
const { planOrderPayload } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'))

test('trims an optional coupon and sends it with the selected plan and period', () => {
  assert.deepEqual(planOrderPayload(11, 'month_price', '  SAVE20  '), {
    plan_id: 11,
    period: 'month_price',
    coupon_code: 'SAVE20',
  })
})

test('omits a blank optional coupon and preserves reset orders', () => {
  assert.deepEqual(planOrderPayload(11, 'reset_price', '  '), {
    plan_id: 11,
    period: 'reset_price',
  })
})
