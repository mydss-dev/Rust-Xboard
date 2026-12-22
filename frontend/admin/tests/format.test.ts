import { it, expect } from 'vitest'
import { money, traffic } from '../src/domain/format'
it('distinguishes user balances (yuan) from order totals (cent)', () => {
  expect(money(12345, 'cent')).toBe('123.45')
  expect(money(123.45, 'yuan')).toBe('123.45')
  expect(money(0, 'cent')).toBe('0.00')
  expect(money(null, 'yuan')).toBe('—')
})
it('formats exact byte units without mutating quotas', () => {
  expect(traffic(1073741824)).toBe('1.00 GiB')
  expect(traffic(0)).toBe('0 B')
  expect(traffic(null)).toBe('—')
})
