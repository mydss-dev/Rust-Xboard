import { expect, it, vi } from 'vitest'
import { XboardApi, type RecordData } from '../src/api/client'
import { generateUsers } from '../src/domain/user'
import { userConditionsQuery, type UserCondition } from '../src/domain/user-filters'
import { userExportPayload } from '../src/domain/user-operations'
import { updateCommission } from '../src/domain/order'
import { bulkMailScope } from '../src/domain/admin-actions'
const json = (data: unknown) => Response.json({ data }),
  paged = (data: RecordData[]) =>
    Response.json({ data: { data, total: data.length, current_page: 1, per_page: 100, last_page: 1 } })
const api = (fetcher: typeof fetch) =>
  new XboardApi({ apiOrigin: 'https://fixture.invalid', securePath: 'fixture' }, '', fetcher)
it('preserves advanced filter relations and converts entered GiB into backend bytes', () => {
  const conditions: UserCondition[] = [
    { field: 'transfer_enable', operator: 'gte', value: '1.5', logic: 'or' },
    { field: 'invite_user.email', operator: 'like', value: 'parent@fixture.invalid', logic: 'or' },
  ]
  const filters = userConditionsQuery(conditions)
  expect(filters).toEqual([
    { id: 'transfer_enable', value: 'gte:1610612736', logic: 'and' },
    { id: 'invite_user.email', value: 'like:parent@fixture.invalid', logic: 'or' },
  ])
  expect(userExportPayload('filtered', filters)).toEqual({ scope: 'filtered', filter: filters })
  expect(conditions[0].value).toBe('1.5')
})
it.each([
  { field: 'unsafe.column', operator: 'eq', value: '1', logic: 'and' },
  { field: 'id', operator: 'sql', value: '1', logic: 'and' },
  { field: 'id', operator: 'eq', value: '', logic: 'and' },
  { field: 'transfer_enable', operator: 'eq', value: '9007199254740991', logic: 'and' },
  { field: 'expired_at', operator: 'lt', value: 'not-a-date', logic: 'and' },
])('rejects invalid advanced conditions before changing the applied query: %j', (c) =>
  expect(() => userConditionsQuery([c as UserCondition])).toThrow(),
)
it('supports null dates and exact plan filters without changing their meaning', () => {
  expect(
    userConditionsQuery([
      { field: 'expired_at', operator: 'null', value: '', logic: 'and' },
      { field: 'plan_id', operator: 'eq', value: '4', logic: 'and' },
    ]),
  ).toEqual([
    { id: 'expired_at', value: 'null:', logic: 'and' },
    { id: 'plan_id', value: 'eq:4', logic: 'and' },
  ])
})
it('generates prefixed users in one original request and discards returned credentials', async () => {
  const rows = [1, 2].map((i) => ({
      id: 100 + i,
      email: `batch_${i}@fixture.invalid`,
      plan_id: 4,
      expired_at: 1797000000,
    })),
    f = vi
      .fn()
      .mockResolvedValueOnce(
        json(
          rows.map((r) => ({
            ...r,
            password: 'fixture-secret',
            subscribe_url: 'https://fixture.invalid/secret',
          })),
        ),
      )
      .mockResolvedValueOnce(paged(rows))
  expect(
    await generateUsers(api(f), {
      email_prefix: 'batch',
      email_suffix: 'fixture.invalid',
      generate_count: 2,
      password: '',
      plan_id: 4,
      expired_at: 1797000000,
    }),
  ).toEqual(rows)
  expect(JSON.parse(f.mock.calls[0][1].body)).toEqual({
    email_prefix: 'batch',
    email_suffix: 'fixture.invalid',
    generate_count: 2,
    password: null,
    plan_id: 4,
    expired_at: 1797000000,
  })
  expect(JSON.parse(f.mock.calls[1][1].body).filter).toEqual([
    { id: 'email', value: rows.map((r) => r.email) },
  ])
  expect(f.mock.calls).toHaveLength(2)
})
it('generates a random single user through the original count branch when the prefix is blank', async () => {
  const row = { id: 100, email: 'random@fixture.invalid', plan_id: null, expired_at: null },
    f = vi
      .fn()
      .mockResolvedValueOnce(json([row]))
      .mockResolvedValueOnce(paged([row]))
  expect(
    await generateUsers(api(f), {
      email_prefix: '',
      email_suffix: 'fixture.invalid',
      generate_count: 1,
    }),
  ).toEqual([row])
  expect(JSON.parse(f.mock.calls[0][1].body)).toMatchObject({
    generate_count: 1,
    email_prefix: null,
    password: null,
  })
})
it.each([0, 501, 1.1])('invalid user count %s makes no requests', async (count) => {
  const f = vi.fn()
  await expect(
    generateUsers(api(f), { email_suffix: 'fixture.invalid', generate_count: count }),
  ).rejects.toThrow('数量')
  expect(f).not.toHaveBeenCalled()
})
it.each([1, 3])('original completed pending commission permits action %s', async (status) => {
  const row = {
      id: 7,
      trade_no: 'fixture-order',
      status: 3,
      commission_status: 0,
      commission_balance: 100,
    },
    f = vi
      .fn()
      .mockResolvedValueOnce(json(row))
      .mockResolvedValueOnce(json(true))
      .mockResolvedValueOnce(json({ ...row, commission_status: status }))
  await updateCommission(api(f), row, status)
  expect(JSON.parse(f.mock.calls[1][1].body)).toEqual({
    trade_no: row.trade_no,
    commission_status: status,
  })
})
it.each([1, 2, 3])(
  'cannot repeatedly process commission already at state %s',
  async (commission_status) => {
    const row = {
        id: 7,
        trade_no: 'fixture-order',
        status: 3,
        commission_status,
        commission_balance: 100,
      },
      f = vi.fn().mockResolvedValueOnce(json(row))
    await expect(updateCommission(api(f), row, 3)).rejects.toThrow('待确认')
    expect(f).toHaveBeenCalledOnce()
  },
)
it('does not restore a processed commission to pending and allows the existing 53-user selection for mail', async () => {
  const f = vi.fn()
  await expect(updateCommission(api(f), { id: 7 }, 0)).rejects.toThrow('佣金状态')
  expect(f).not.toHaveBeenCalled()
  expect(
    bulkMailScope('selected', [], Array.from({ length: 53 }, (_, i) => i + 1).join(','))
      .user_ids as number[],
  ).toHaveLength(53)
})
