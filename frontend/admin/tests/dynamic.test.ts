import { it, expect } from 'vitest'
import {
  dynamicSpecs,
  dynamicDraft,
  dynamicChanges,
  schemaValues,
  schemaSignature,
} from '../src/domain/dynamic'
const schema = {
  enabled: { type: 'boolean', value: false },
  message: { type: 'text', value: 'first\nsecond' },
  secret: { type: 'string', value: 'fixture-only', label: '通信密钥' },
  amount: { type: 'number', value: null },
  choices: {
    type: 'select',
    value: 0,
    options: [
      { value: 0, label: 'Off' },
      { value: 1, label: 'On' },
    ],
  },
  advanced: { type: 'json', value: { zero: 0, off: false, unset: null } },
}
it('maps boolean and multiline metadata correctly, and recognizes secrets even when the backend says string', () => {
  const specs = dynamicSpecs(schema)
  expect(specs.find((s) => s.key === 'enabled')?.kind).toBe('boolean')
  expect(specs.find((s) => s.key === 'message')?.kind).toBe('textarea')
  expect(specs.find((s) => s.key === 'secret')?.sensitive).toBe(true)
})
it('preserves untouched null, false and complete advanced values in a partial typed edit', () => {
  const values = schemaValues(schema),
    draft = dynamicDraft(schema, values)
  expect(dynamicChanges(schema, values, { ...draft, message: 'changed' })).toEqual({
    message: 'changed',
  })
  expect(values.advanced).toEqual({ zero: 0, off: false, unset: null })
  expect(values.amount).toBeNull()
})
it('keeps numeric and boolean select option types when editing', () => {
  const values = schemaValues(schema),
    draft = dynamicDraft(schema, values)
  expect(dynamicChanges(schema, values, { ...draft, choices: '1' })).toEqual({ choices: 1 })
  const bool = {
    mode: {
      type: 'select',
      value: false,
      options: [
        { value: false, label: 'No' },
        { value: true, label: 'Yes' },
      ],
    },
  }
  expect(dynamicChanges(bool, schemaValues(bool), { mode: 'true' })).toEqual({ mode: true })
  const object = { mode: { type: 'select', value: 0, options: { '0': 'No', '1': 'Yes' } } }
  expect(dynamicChanges(object, schemaValues(object), { mode: '1' })).toEqual({ mode: 1 })
})
it('rejects invalid select values and malformed JSON without touching known-good source data', () => {
  const values = schemaValues(schema),
    draft = dynamicDraft(schema, values)
  expect(() => dynamicChanges(schema, values, { ...draft, choices: 'unexpected' })).toThrow('有效')
  expect(() => dynamicChanges(schema, values, { ...draft, advanced: '{' })).toThrow('JSON')
})
it('retains unsupported field types as read-only and detects schema changes independently of values', () => {
  const unknown = { opaque: { type: 'custom_widget', value: { nested: 1 } } },
    draft = dynamicDraft(unknown, schemaValues(unknown))
  expect(dynamicSpecs(unknown)[0].supported).toBe(false)
  expect(dynamicChanges(unknown, schemaValues(unknown), draft)).toEqual({})
  expect(() => dynamicChanges(unknown, schemaValues(unknown), { opaque: 'new' })).toThrow('不支持')
  expect(schemaSignature(schema)).not.toBe(
    schemaSignature({ ...schema, message: { ...schema.message, type: 'number' } }),
  )
})
