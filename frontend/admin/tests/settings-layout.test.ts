import { describe, expect, it } from 'vitest'
import { settingsSections, settingVisible, settingsGroupChanges, settingsPairedSwitches } from '@/domain/settings-layout'

describe('settings layout', () => {
  it('keeps switches next to related settings without changing values', () => {
    const entries: [string, unknown][] = [
      ['commission_auto_check_enable', false],
      ['invite_commission', 0],
      ['withdraw_close_enable', true],
      ['commission_withdraw_limit', 120],
    ]
    expect(settingsSections('invite', entries)).toEqual([
      {
        title: '佣金规则',
        fields: [
          ['invite_commission', 0],
          ['commission_auto_check_enable', false],
        ],
      },
      {
        title: '提现规则',
        fields: [
          ['withdraw_close_enable', true],
          ['commission_withdraw_limit', 120],
        ],
      },
    ])
  })

  it('keeps unmapped fields in their original category and skips empty sections', () => {
    expect(settingsSections('site', [['new_field', null]])).toEqual([
      { title: '其他设置', fields: [['new_field', null]] },
    ])
    expect(settingsSections('new_category', [['field', 'abc']])).toEqual([
      { title: '其他设置', fields: [['field', 'abc']] },
    ])
    expect(settingsSections('email', [])).toEqual([])
  })
})

it('aligns switches only when a labeled field shares their desktop row', () => {
  const field = (key: string, toggle = false, fullWidth = false) => ({ key, toggle, fullWidth })
  expect([...settingsPairedSwitches([
    field('left-toggle', true), field('right-input'),
    field('standalone-toggle', true), field('wide', false, true),
    field('left-input'), field('right-toggle', true),
    field('toggle-one', true), field('toggle-two', true),
  ])]).toEqual(['left-toggle', 'right-toggle'])
})

describe('settings visibility and drafts', () => {
  it('shows only the selected captcha provider while enabled', () => {
    const values = { captcha_enable: 0, captcha_type: 'recaptcha-v3' }
    expect(settingVisible('captcha_enable', values, {})).toBe(true)
    expect(settingVisible('captcha_type', values, {})).toBe(false)
    expect(settingVisible('recaptcha_v3_secret_key', values, {})).toBe(false)
    const enabled = { captcha_enable: true }
    expect(settingVisible('captcha_type', values, enabled)).toBe(true)
    expect(settingVisible('recaptcha_v3_secret_key', values, enabled)).toBe(true)
    expect(settingVisible('turnstile_secret_key', values, enabled)).toBe(false)
    const switched = { ...enabled, captcha_type: 'turnstile' }
    expect(settingVisible('recaptcha_v3_score_threshold', values, switched)).toBe(false)
    expect(settingVisible('turnstile_secret_key', values, switched)).toBe(true)
    expect(
      settingVisible('recaptcha_key', values, { ...enabled, captcha_type: 'constructor' }),
    ).toBe(false)
  })

  it('retains hidden and unrelated drafts, and respects a false draft over an enabled setting', () => {
    const values = { server_ws_enable: '1', server_ws_url: 'wss://existing.example.com' }
    const changes = {
      server_ws_enable: false,
      server_ws_url: 'wss://draft.example.com',
      invite_commission: 0,
    }
    expect(settingVisible('server_ws_url', values, {})).toBe(true)
    expect(settingVisible('server_ws_url', values, changes)).toBe(false)
    expect(settingVisible('server_ws_enable', values, changes)).toBe(true)
    expect(settingsGroupChanges(values, changes)).toEqual({
      server_ws_enable: false,
      server_ws_url: 'wss://draft.example.com',
    })
    expect(settingsGroupChanges({ invite_commission: 10 }, changes)).toEqual({
      invite_commission: 0,
    })
    expect(
      settingVisible('commission_distribution_l3', { commission_distribution_enable: 1 }, {}),
    ).toBe(true)
    expect(
      settingVisible('commission_distribution_l1', {}, { commission_distribution_enable: false }),
    ).toBe(false)
  })
})
