import { it, expect } from 'vitest'
import { fieldsToDraft, parseDraft, type FieldSpec } from '../src/domain/forms'
const fields: FieldSpec[] = [
  { key: 'machine_id', label: '机器 ID', kind: 'number' },
  { key: 'parent_id', label: '父节点', kind: 'number' },
  { key: 'rate', label: '倍率', kind: 'number', required: true },
  { key: 'enabled', label: '启用', kind: 'boolean' },
]
it('preserves nullable IDs instead of coercing empty values to zero', () => {
  const original = { machine_id: null, parent_id: null, rate: '0.00', enabled: false }
  expect(fieldsToDraft(original, fields).machine_id).toBeNull()
  expect(parseDraft(fieldsToDraft(original, fields), fields)).toEqual({ ...original, rate: 0 })
  expect(parseDraft({ ...original, machine_id: '' }, fields).machine_id).toBeNull()
})
