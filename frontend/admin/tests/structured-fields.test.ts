import { expect, it } from 'vitest'
import {
  changeStructuredKey,
  moveStructuredItem,
  readStructured,
  storedStructuredNumber,
  structuredDefault,
} from '../src/domain/structured-fields'
import { fieldsToDraft, parseDraft, changedFields, type FieldSpec } from '../src/domain/forms'
import { giftConfigFields } from '../src/domain/gift-form-fields'
import { giftTemplatePayload, newGiftTemplate } from '../src/domain/gift'
import { configField, configValue, validateConfigValue } from '../src/domain/config-fields'

it('preserves null, empty lists, empty objects, zero, false and unrecognized nested values on open/save', () => {
  const fields: FieldSpec[] = ['nullable', 'list', 'object', 'extension'].map((key) => ({
    key,
    label: key,
    kind: 'json',
  }))
  const original = {
    nullable: null,
    list: [],
    object: {},
    extension: { zero: 0, off: false, empty: null, nested: { future: [0, false, null, ''] } },
  }
  const draft = fieldsToDraft(original, fields)
  expect(parseDraft(draft, fields)).toEqual(original)
  expect(changedFields(original, draft, fields)).toEqual({})
  for (const field of fields)
    expect(readStructured(draft[field.key])).toEqual(original[field.key as keyof typeof original])
})
it('changes only the selected object key without normalizing siblings or mutating the original', () => {
  const original = {
    balance: 123,
    extra: { unknown: 0, off: false, empty: null },
    list: ['7', 8],
    legacy: [],
  }
  const next = changeStructuredKey(original, 'balance', 999)
  expect(next).toEqual({ ...original, balance: 999 })
  expect(original.balance).toBe(123)
  expect(changeStructuredKey(next, 'balance', undefined)).toEqual({
    extra: original.extra,
    list: original.list,
    legacy: [],
  })
  expect(changeStructuredKey(null, 'balance', 0)).toEqual({ balance: 0 })
  expect(changeStructuredKey([], 'enabled', false)).toEqual({ enabled: false })
})
it('preserves dangerous-looking property names as ordinary data without prototype mutation', () => {
  const source = JSON.parse('{"__proto__":{"canary":true},"constructor":"kept","x":0}')
  const result = changeStructuredKey(source, 'x', 1)
  expect(Object.hasOwn(result, '__proto__')).toBe(true)
  expect(JSON.parse(JSON.stringify(result))).toEqual({ ...source, x: 1 })
  expect(({} as Record<string, unknown>).canary).toBeUndefined()
})
it('preserves list order, duplicates and item types during moves and object edits', () => {
  const input = [
    { start: '01:00', end: '05:00', rate: 0, extension: { off: false } },
    '7',
    7,
    7,
    null,
  ]
  const moved = moveStructuredItem(input, 1, 1)
  expect(moved).toEqual([input[0], 7, '7', 7, null])
  expect(input[1]).toBe('7')
  expect(moveStructuredItem(input, 0, -1)).toBe(input)
  expect(moveStructuredItem(input, 4, 1)).toBe(input)
  expect(changeStructuredKey(input[0], 'rate', 2)).toEqual({ ...(input[0] as object), rate: 2 })
})
it('converts ordinary money, traffic and percentages without treating zero or cleared values as defaults', () => {
  const schema = giftConfigFields([]).rewards
  const balance = schema.find((f) => f.key === 'balance'),
    traffic = schema.find((f) => f.key === 'transfer_enable'),
    rate = schema.find((f) => f.key === 'invite_reward_rate')
  expect(storedStructuredNumber('0.29', balance)).toBe(29)
  expect(storedStructuredNumber('1.5', traffic)).toBe(1610612736)
  expect(storedStructuredNumber('20', rate)).toBe(0.2)
  expect(storedStructuredNumber('0', balance)).toBe(0)
  expect(storedStructuredNumber('', balance)).toBeNull()
  expect(() => storedStructuredNumber('0.001', balance)).toThrow()
  expect(() => storedStructuredNumber('Infinity')).toThrow()
  expect(() => storedStructuredNumber('9007199254740994')).toThrow()
})
it('keeps gift reward and condition extensions through a structured edit and a simulated reopen', () => {
  const original = {
    ...newGiftTemplate(),
    name: 'fixture',
    rewards: { balance: 29, extra: { flag: false, zero: 0, empty: null } },
    conditions: { allowed_plans: [], new_user_only: false, extension: [] },
    limits: null,
    special_config: null,
  }
  const fields: FieldSpec[] = ['rewards', 'conditions', 'limits', 'special_config'].map((key) => ({
    key,
    label: key,
    kind: 'json',
    jsonShape: 'object',
  }))
  const draft = fieldsToDraft(original, fields)
  draft.rewards = JSON.stringify(changeStructuredKey(readStructured(draft.rewards), 'balance', 123))
  const saved = giftTemplatePayload(original, changedFields(original, draft, fields))
  const reopened = fieldsToDraft(saved, fields)
  expect(readStructured(reopened.rewards)).toEqual({
    balance: 123,
    extra: { flag: false, zero: 0, empty: null },
  })
  expect(readStructured(reopened.conditions)).toEqual(original.conditions)
  expect(readStructured(reopened.limits)).toBeNull()
  expect(readStructured(reopened.special_config)).toBeNull()
})
it('round-trips interactive registration and withdrawal lists through existing settings validation', () => {
  for (const [key, values] of [
    ['email_whitelist_suffix', ['example.com', 'other.test']],
    ['commission_withdraw_method', ['支付宝', 'USDT']],
  ] as [string, string[]][]) {
    expect(configField(key, values).itemKind).toBe('text')
    expect(validateConfigValue(key, configValue(key, values), null)).toEqual(values)
    expect(configValue(key, null)).toBe('null')
  }
})
it('clones new object defaults instead of sharing mutable nested values', () => {
  const spec: FieldSpec = { key: 'x', label: 'x', defaultValue: { flag: false, list: [0] } }
  const first = structuredDefault(spec) as { list: number[] }
  first.list.push(1)
  expect(structuredDefault(spec)).toEqual({ flag: false, list: [0] })
  expect(() => readStructured('invalid')).toThrow()
})

it('keeps withdrawal methods ordered without modeling the email whitelist as a ranked list', () => {
  const methods = ['支付宝', 'USDT', 'Paypal']
  const domains = ['qq.com', 'gmail.com']
  expect(configField('commission_withdraw_method', methods)).toMatchObject({
    itemKind: 'text',
    orderedTextItems: true,
  })
  expect(configField('email_whitelist_suffix', domains).orderedTextItems).toBeUndefined()
  expect(
    validateConfigValue(
      'commission_withdraw_method',
      JSON.stringify(moveStructuredItem(methods, 1, -1)),
      methods,
    ),
  ).toEqual(['USDT', '支付宝', 'Paypal'])
  expect(validateConfigValue('email_whitelist_suffix', JSON.stringify(domains), domains)).toEqual(
    domains,
  )
})
