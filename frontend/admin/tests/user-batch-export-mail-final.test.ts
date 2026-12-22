import { expect, it, vi } from 'vitest'
import { XboardApi } from '../src/api/client'
import { exportUserCsv, userCsvHeaders } from '../src/domain/user-operations'
import { bulkMailPreview, queueBulkMail } from '../src/domain/admin-actions'
const api = (fetcher: typeof fetch) =>
  new XboardApi({ apiOrigin: 'https://fixture.invalid', securePath: 'test' }, '', fetcher)
const page = (data: unknown[], total = data.length, current = 1) =>
  new Response(
    JSON.stringify({ data: {
      data,
      total,
      current_page: current,
      per_page: 20,
      last_page: Math.max(1, Math.ceil(total / 20)),
    } }),
  )
const csv = (emails: string[]) =>
  new Response(
    [
      userCsvHeaders,
      ...emails.map((email) => [
        email,
        '0',
        '0',
        '1 GB',
        '0 B',
        '长期有效',
        '测试套餐',
        'https://subscription.test/fixture',
      ]),
    ]
      .map((row) => row.map((c) => '"' + c.replaceAll('"', '""') + '"').join(','))
      .join('\r\n'),
    { headers: { 'Content-Type': 'text/csv' } },
  )
it.each(['all', 'filtered'] as const)(
  'rejects duplicate CSV identities even when %s counts match',
  async (scope) => {
    const f = vi
      .fn()
      .mockResolvedValueOnce(page([{ id: 1 }], 2))
      .mockResolvedValueOnce(csv(['same@example.test', 'same@example.test']))
    await expect(exportUserCsv(api(f), scope, [])).rejects.toThrow('邮箱缺失或重复')
  },
)
it.each(['all', 'filtered'] as const)(
  'rejects missing CSV identities even when %s counts match',
  async (scope) => {
    const f = vi
      .fn()
      .mockResolvedValueOnce(page([{ id: 1 }], 1))
      .mockResolvedValueOnce(csv(['']))
    await expect(exportUserCsv(api(f), scope, [])).rejects.toThrow('邮箱缺失或重复')
  },
)
const mailPreview = (rows: unknown[], count = rows.length, signature = 'a'.repeat(64)) =>
  new Response(JSON.stringify({ data: { rows, count, signature } }))
const a = { id: 1, email: 'one@example.test' },
  b = { id: 2, email: 'two@example.test' }
it.each([
  { rows: [a], total: 2 },
  { rows: [a, a], total: 2 },
  { rows: [b, a], total: 2 },
])('rejects incomplete or non-deterministic mail preview (%j)', async ({ rows, total }) => {
  await expect(
    bulkMailPreview(
      api(async () => mailPreview(rows, total)),
      { scope: 'all' },
    ),
  ).rejects.toThrow('收件范围返回不完整或顺序不匹配')
})
it('accepts a full twenty-user sample of a larger range and an empty range', async () => {
  const rows = Array.from({ length: 20 }, (_, i) => ({
    id: i + 1,
    email: 'qa' + i + '@example.test',
    token: 'never-retain',
  }))
  const preview = await bulkMailPreview(
    api(async () => mailPreview(rows, 27)),
    { scope: 'filtered', filter: [] },
  )
  expect(preview.count).toBe(27)
  expect(preview.rows).toHaveLength(20)
  expect(JSON.stringify(preview)).not.toContain('never-retain')
  expect(
    (
      await bulkMailPreview(
        api(async () => mailPreview([], 0)),
        { scope: 'all' },
      )
    ).count,
  ).toBe(0)
})
it('never sends if the preview becomes incomplete during final recheck', async () => {
  const f = vi
    .fn()
    .mockResolvedValueOnce(mailPreview([a, b]))
    .mockResolvedValueOnce(mailPreview([a], 2))
  const instance = api(f),
    scope = { scope: 'all' },
    preview = await bulkMailPreview(instance, scope)
  await expect(queueBulkMail(instance, scope, preview, '主题', '正文')).rejects.toThrow(
    '收件范围返回不完整',
  )
  expect(f.mock.calls.every(([, req]) => JSON.parse(String(req.body)).preview)).toBe(true)
})

it('refuses a changed full-cohort signature even if the displayed sample is identical', async () => {
  const f = vi
    .fn()
    .mockResolvedValueOnce(mailPreview([a, b]))
    .mockResolvedValueOnce(mailPreview([a, b], 2, 'b'.repeat(64)))
  const instance = api(f),
    scope = { scope: 'all' }
  const preview = await bulkMailPreview(instance, scope)
  await expect(queueBulkMail(instance, scope, preview, '主题', '正文')).rejects.toThrow(
    '范围已变化',
  )
  expect(f.mock.calls.every(([, req]) => JSON.parse(String(req.body)).preview)).toBe(true)
})
it('shows a normal retryable confirmation error when final verification rejects the cohort', async () => {
  const f = vi
    .fn()
    .mockResolvedValueOnce(mailPreview([a, b]))
    .mockResolvedValueOnce(mailPreview([a, b]))
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ message: 'synthetic conflict' }), { status: 409 }),
    )
  const instance = api(f),
    scope = { scope: 'all' }
  const preview = await bulkMailPreview(instance, scope)
  await expect(queueBulkMail(instance, scope, preview, '主题', '正文')).rejects.toThrow(
    '范围已变化',
  )
  expect(JSON.parse(String(f.mock.calls[2][1].body)).recipient_signature).toBe(preview.signature)
})
