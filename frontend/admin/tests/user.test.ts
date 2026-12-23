import { it, expect, vi } from 'vitest'
import { XboardApi, type RecordData } from '../src/api/client'
import {
  userView,
  userPayload,
  saveUser,
  canonicalEmail,
  toCents,
  createUser,
  setUserInviter,
} from '../src/domain/user'
const original: RecordData = {
  id: 7,
  email: 'child@example.test',
  balance: 10.5,
  balance_cents: 1050,
  commission_balance: 2.05,
  commission_balance_cents: 205,
  transfer_enable: 1073741824,
  plan_id: null,
  expired_at: null,
  banned: false,
  is_admin: false,
  is_staff: false,
  invite_user_id: 2,
  invite_user: { id: 2, email: 'parent@example.test' },
  remarks: 'before',
  u: 0,
  d: 0,
}
const json = (data: unknown) => new Response(JSON.stringify({ data }))
const page = (rows: RecordData[]) =>
  new Response(
    JSON.stringify({ data: { total: rows.length, current_page: 1, per_page: 10, last_page: 1, data: rows } }),
  )
it('uses yuan in the detail form but sends yuan only once to Rust', () => {
  expect(userView(original)).toMatchObject({
    balance: 10.5,
    commission_balance: 2.05,
    transfer_gib: 1,
  })
  expect(userPayload(original, { balance: 12.34, remarks: 'after' })).toEqual({
    id: 7,
    balance: 12.34,
    remarks: 'after',
    invite_user_email: 'parent@example.test',
  })
  expect(original.balance).toBe(10.5)
})
it('preserves invitation without resending unseen limits, flags, or counters', () => {
  expect(userPayload(original, { remarks: 'changed' })).toEqual({
    id: 7,
    remarks: 'changed',
    invite_user_email: 'parent@example.test',
  })
  expect(() => userPayload({ ...original, invite_user: null }, { remarks: 'x' })).toThrow(
    '邀请关系',
  )
})
it('rounds fractional GiB to the nearest safe byte and preserves an empty invitation', () => {
  expect(userPayload({ ...original, invite_user_id: null }, { transfer_gib: 1.5 })).toMatchObject({
    transfer_enable: 1610612736,
    invite_user_email: null,
  })
  expect(userPayload(original, { transfer_gib: 1.1 })).toMatchObject({
    transfer_enable: 1181116006,
  })
  expect(() => userPayload(original, { transfer_gib: -1e-12 })).toThrow('非负')
  expect(() => userPayload(original, { transfer_gib: Number.MAX_SAFE_INTEGER })).toThrow('范围')
})
it('normalizes email identity and rejects lossy money values', () => {
  expect(canonicalEmail(' CHILD@EXAMPLE.TEST ')).toBe('child@example.test')
  expect(toCents('0')).toBe(0)
  expect(toCents('12.34')).toBe(1234)
  expect(toCents('-1.25')).toBe(-125)
  expect(() => toCents('1.005')).toThrow('两位')
  expect(() => canonicalEmail('bad')).toThrow()
})
it('checks cents on readback while allowing live traffic to change', async () => {
  const saved = { ...original, balance: 12.34, balance_cents: 1234, remarks: 'after', u: 9000 }
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(json({ ...original, u: 123 }))
    .mockResolvedValueOnce(json(true))
    .mockResolvedValueOnce(json(saved))
  const api = new XboardApi({ apiOrigin: 'https://backend.example', securePath: 'x' }, '', fetcher)
  expect((await saveUser(api, original, { balance: 12.34, remarks: 'after' })).balance).toBe(12.34)
  expect(JSON.parse(fetcher.mock.calls[1][1].body)).toMatchObject({
    balance: 12.34,
    invite_user_email: 'parent@example.test',
  })
  expect(fetcher).toHaveBeenCalledTimes(3)
})
it.each(['balance', 'commission_balance'])('verifies Rust yuan and cents together for %s', async (key) => {
  for (const [yuan, cents] of [[0, 0], [0.01, 1], [10.46, 1046], [100, 10000]]) {
    const saved = { ...original, [key]: yuan, [key + '_cents']: cents }
    const fetcher = vi.fn()
      .mockResolvedValueOnce(json(original))
      .mockResolvedValueOnce(json(true))
      .mockResolvedValueOnce(json(saved))
    const api = new XboardApi({ apiOrigin: 'https://fixture.invalid', securePath: 'test' }, '', fetcher)
    const result = await saveUser(api, original, { [key]: yuan })
    expect(userView(result)[key]).toBe(yuan)
    expect(JSON.parse(fetcher.mock.calls[1][1].body)).toEqual({
      id: 7, [key]: yuan, invite_user_email: 'parent@example.test',
    })
  }
})
it.each([{ balance: 1, balance_cents: 1046 }, { balance: 10.46, balance_cents: 1045 }])(
  'flags inconsistent readback for %o', async (amount) => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(json(original))
      .mockResolvedValueOnce(json(true))
      .mockResolvedValueOnce(json({ ...original, ...amount }))
    const api = new XboardApi({ apiOrigin: 'https://fixture.invalid', securePath: 'test' }, '', fetcher)
    await expect(saveUser(api, original, { balance: 10.46 })).rejects.toThrow('回读存在差异')
    expect(fetcher).toHaveBeenCalledTimes(3)
  },
)
it('stops a balance overwrite if that balance changed elsewhere', async () => {
  const fetcher = vi.fn(async () => json({ ...original, balance: 20, balance_cents: 2000 }))
  const api = new XboardApi({ apiOrigin: 'https://backend.example', securePath: 'x' }, '', fetcher)
  await expect(saveUser(api, original, { balance: 12.34 })).rejects.toThrow('其他操作更新')
  expect(fetcher).toHaveBeenCalledOnce()
})
it('creates exactly one explicit identity without a bulk generation count', async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(page([]))
    .mockResolvedValueOnce(json(true))
    .mockResolvedValueOnce(page([{ id: 7, email: original.email }]))
    .mockResolvedValueOnce(json(original))
  const api = new XboardApi({ apiOrigin: 'https://backend.example', securePath: 'x' }, '', fetcher)
  await createUser(api, { email: original.email, password: 'fixture-only-password', plan_id: null })
  const payload = JSON.parse(fetcher.mock.calls[1][1].body)
  expect(payload).toEqual({
    email_prefix: 'child',
    email_suffix: 'example.test',
    password: 'fixture-only-password',
    plan_id: null,
  })
  expect(payload).not.toHaveProperty('generate_count')
})
it('rejects a self inviter before any network mutation', async () => {
  const fetcher = vi.fn()
  const api = new XboardApi({ apiOrigin: 'https://backend.example', securePath: 'x' }, '', fetcher)
  await expect(setUserInviter(api, 7, 7)).rejects.toThrow('自己')
  expect(fetcher).not.toHaveBeenCalled()
})
it.each([
  { plan_id: null, expired_at: 1900000000, savedPlan: 2, savedExpiry: 1796400000, valid: false },
  { plan_id: null, expired_at: 1900000000, savedPlan: 2, savedExpiry: 1900000000, valid: true },
  { plan_id: null, expired_at: null, savedPlan: 2, savedExpiry: 1796400000, valid: true },
  { plan_id: 2, expired_at: null, savedPlan: 2, savedExpiry: null, valid: true },
  { plan_id: 2, expired_at: null, savedPlan: 2, savedExpiry: 1796400000, valid: false },
  { plan_id: null, expired_at: 1900000000, savedPlan: null, savedExpiry: 1796400000, valid: false },
])('creation expiry follows explicit plans or backend trial defaults %#', async (c) => {
  const saved = { ...original, plan_id: c.savedPlan, expired_at: c.savedExpiry }
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(page([]))
    .mockResolvedValueOnce(json(true))
    .mockResolvedValueOnce(page([saved]))
    .mockResolvedValueOnce(json(saved))
  const api = new XboardApi({ apiOrigin: 'https://backend.example', securePath: 'x' }, '', fetcher)
  const result = createUser(api, {
    email: original.email,
    plan_id: c.plan_id,
    expired_at: c.expired_at,
  })
  if (c.valid)
    expect(await result).toMatchObject({ plan_id: c.savedPlan, expired_at: c.savedExpiry })
  else await expect(result).rejects.toThrow()
})

it.each([true, false])('requires a detached plan to revoke its entitlements (%s)', async (revoked) => {
  const attached = { ...original, plan_id: 4, group_id: 2, speed_limit: 200, device_limit: 3 }
  const actual = {
    ...attached,
    plan_id: null,
    ...(revoked ? { group_id: null, transfer_enable: 0, speed_limit: null, device_limit: null } : {}),
  }
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(json(attached))
    .mockResolvedValueOnce(json(true))
    .mockResolvedValueOnce(json(actual))
  const api = new XboardApi({ apiOrigin: 'https://backend.example', securePath: 'x' }, '', fetcher)
  const result = saveUser(api, attached, { plan_id: null })
  if (revoked) {
    expect(await result).toMatchObject(actual)
    expect(JSON.parse(fetcher.mock.calls[1][1].body)).toMatchObject({ plan_id: null })
  } else await expect(result).rejects.toThrow('group_id')
})
