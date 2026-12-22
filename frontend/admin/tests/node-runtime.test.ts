import { describe, expect, it } from 'vitest'
import { nodeRuntime } from '../src/domain/node-runtime'

const node = {
  enabled: true,
  machine_id: 7,
  available_status: 1,
  updated_at: 1100,
  last_check_at: 1102,
}
describe('node runtime feedback', () => {
  it('confirms runtime without requiring users or traffic', () => {
    expect(
      nodeRuntime({ ...node, metrics: { kernel_status: true, updated_at: 1103 }, online: 0 }, 1104),
    ).toBe('running')
  })
  it('never treats a previous binding, a parent report, or missing data as start proof', () => {
    expect(nodeRuntime({ ...node, metrics: { kernel_status: true, updated_at: 1100 } }, 1104)).toBe(
      'pending',
    )
    expect(
      nodeRuntime(
        { ...node, parent_id: 3, metrics: { kernel_status: true, updated_at: 1105 } },
        1106,
      ),
    ).toBe('pending')
    expect(
      nodeRuntime({ ...node, metrics: { kernel_status: false, updated_at: 1103 } }, 1104),
    ).toBe('pending')
  })
  it('distinguishes a new saved association from a previously contacted offline node', () => {
    expect(nodeRuntime({ ...node, available_status: 0, last_check_at: 1000 }, 1104)).toBe('pending')
    expect(nodeRuntime({ ...node, available_status: 0, last_check_at: 1000 }, 1450)).toBe('offline')
  })
  it('does not infer runtime from connectivity, old API flags or a failed refresh', () => {
    expect(nodeRuntime({ ...node, machine_id: null }, 1104)).toBe('connected')
    expect(nodeRuntime({ ...node, enabled: 0 }, 1104)).toBe('disabled')
    expect(nodeRuntime({ ...node, available_status: null }, 1104)).toBe('unknown')
    expect(nodeRuntime(node, 1104, true)).toBe('unknown')
  })
})
