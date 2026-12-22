import { describe, expect, it } from 'vitest'
import { couponAvailability, couponUsageStatus } from '../src/domain/coupon'
import { giftCodeControl, giftCodeUsageStatus } from '../src/domain/gift'

describe('management switch is independent of usage facts', () => {
  it('does not hide expiry or exhaustion for a disabled coupon', () => {
    const row = { show: false, started_at: 10, ended_at: 30, limit_use: 0 }
    expect(couponAvailability(row, 20)).toBe('已关闭')
    expect(couponUsageStatus(row, 20)).toBe('已用完')
    expect(couponUsageStatus(row, 31)).toBe('已过期')
    expect(couponUsageStatus({ ...row, show: true }, 31)).toBe('已过期')
    expect(couponUsageStatus({ ...row, limit_use: null }, 20)).toBe('有效期内')
  })
  const code = { status: 3, usage_count: 1, max_usage: 2, expires_at: 40 }
  it('retains redemption history after toggling a reusable code', () => {
    expect(giftCodeControl(code, 30)).toEqual({ enabled: false, canToggle: true, usage: '已使用' })
    expect(giftCodeControl({ ...code, status: 0 }, 30)).toEqual({
      enabled: true,
      canToggle: true,
      usage: '已使用',
    })
  })
  it('preserves terminal labels and does not expose unsafe toggles', () => {
    expect(giftCodeControl({ ...code, status: 1, usage_count: 2 }, 30)).toMatchObject({
      canToggle: false,
      usage: '已用完',
    })
    expect(giftCodeControl({ ...code, status: 2 }, 30)).toEqual({
      enabled: null,
      canToggle: false,
      usage: '已过期',
    })
    expect(giftCodeControl(code, 41)).toEqual({ enabled: false, canToggle: false, usage: '已过期' })
    expect(giftCodeUsageStatus({ ...code, usage_count: null }, 30)).toBe('未知')
  })
})
