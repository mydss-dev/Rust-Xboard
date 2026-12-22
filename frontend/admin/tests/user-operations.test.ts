import { expect, it, vi } from 'vitest'
import { XboardApi } from '../src/api/client'
import {
  changeUserPassword,
  exportUserCsv,
  parseUserCsv,
  userCsvHeaders,
  userExportPayload,
} from '../src/domain/user-operations'
import { ReviewRequiredError } from '../src/domain/mutation'
const original = {
  id: 7,
  email: 'child@example.invalid',
  invite_user_id: 2,
  invite_user: { id: 2, email: 'parent@example.invalid' },
  balance: 50,
}
const config = { apiOrigin: 'https://backend.example', securePath: 'admin' }
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify({ data }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
const csv = (rows: string[][], status = 200) =>
  new Response(
    '\uFEFF' +
      rows.map((r) => r.map((c) => '"' + c.replaceAll('"', '""') + '"').join(',')).join('\r\n') +
      '\r\n',
    { status, headers: { 'Content-Type': 'text/csv; charset=UTF-8' } },
  )
const row = [
  'child@example.invalid',
  '1,234.50',
  '0.00',
  '1GB',
  '0GB',
  '长期有效',
  '套餐,"一"\n续行',
  'https://subscription.example/fixture-token',
]
const page = (total: number) =>
  new Response(
    JSON.stringify({ data: {
      data: total ? [{ id: 7 }] : [],
      total,
      current_page: 1,
      per_page: 1,
      last_page: Math.max(1, total),
    } }),
  )

it('changes only the password, preserves invitation and does not claim plaintext readback', async () => {
  const f = vi.fn().mockResolvedValueOnce(json(original)).mockResolvedValueOnce(json(true))
  const api = new XboardApi(config, 'Bearer test', f)
  await expect(changeUserPassword(api, original, '  test-password  ')).resolves.toBeUndefined()
  expect(f).toHaveBeenCalledTimes(2)
  expect(JSON.parse(f.mock.calls[1][1].body)).toEqual({
    id: 7,
    invite_user_email: 'parent@example.invalid',
    password: '  test-password  ',
  })
})
it('keeps an absent inviter as null without sending unrelated profile fields', async () => {
  const user = { ...original, invite_user_id: null, invite_user: null }
  const f = vi.fn().mockResolvedValueOnce(json(user)).mockResolvedValueOnce(json(true))
  await changeUserPassword(new XboardApi(config, '', f), user, 'test-password')
  expect(JSON.parse(f.mock.calls[1][1].body)).toEqual({
    id: 7,
    invite_user_email: null,
    password: 'test-password',
  })
})
it.each(['short', '😀😀😀😀'])(
  'rejects short Unicode passwords before network activity (%s)',
  async (password) => {
    const f = vi.fn()
    await expect(
      changeUserPassword(new XboardApi(config, '', f), original, password),
    ).rejects.toThrow('至少 8')
    expect(f).not.toHaveBeenCalled()
  },
)
it.each([{ email: 'changed@example.invalid' }, { invite_user_id: 3 }])(
  'stops if identity or invitation changed (%j)',
  async (changes) => {
    const f = vi.fn(async () => json({ ...original, ...changes }))
    await expect(
      changeUserPassword(new XboardApi(config, '', f), original, 'test-password'),
    ).rejects.toThrow('已变化')
    expect(f).toHaveBeenCalledOnce()
  },
)
it('does not retain echoed password errors', async () => {
  const f = vi
    .fn()
    .mockResolvedValueOnce(json(original))
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({ message: 'test-password', errors: { password: ['test-password'] } }),
        { status: 422 },
      ),
    )
  await expect(
    changeUserPassword(new XboardApi(config, '', f), original, 'test-password'),
  ).rejects.toMatchObject({ message: '密码修改未通过校验，请检查后重新输入', fields: {} })
})
it.each([false, null, {}, 1])(
  'requires review when acknowledgement is not true (%j)',
  async (ack) => {
    const f = vi.fn().mockResolvedValueOnce(json(original)).mockResolvedValueOnce(json(ack))
    await expect(
      changeUserPassword(new XboardApi(config, '', f), original, 'test-password'),
    ).rejects.toBeInstanceOf(ReviewRequiredError)
    expect(f).toHaveBeenCalledTimes(2)
  },
)
it.each([
  new Response('{}'),
  new Response('broken'),
  new Response('{"message":"test-password"}', { status: 500 }),
  new Error('network'),
])('does not retry unknown password results', async (result) => {
  const f = vi.fn().mockResolvedValueOnce(json(original))
  if (result instanceof Error) f.mockRejectedValueOnce(result)
  else f.mockResolvedValueOnce(result)
  try {
    await changeUserPassword(new XboardApi(config, '', f), original, 'test-password')
    expect.fail()
  } catch (e) {
    expect(e).toBeInstanceOf(ReviewRequiredError)
    expect(JSON.stringify(e)).not.toContain('test-password')
  }
  expect(f).toHaveBeenCalledTimes(2)
})
it('snapshots only applied filters and explicitly omits them for all-user exports', () => {
  const filters = [
    { id: 'email', value: 'like:child' },
    { id: 'banned', value: 'eq:0' },
  ]
  const result = userExportPayload('filtered', filters)
  filters[0].value = 'changed'
  expect(result).toEqual({
    scope: 'filtered',
    filter: [
      { id: 'email', value: 'like:child' },
      { id: 'banned', value: 'eq:0' },
    ],
  })
  expect(userExportPayload('all', filters)).toEqual({ scope: 'all' })
})
it('reads CSV as an authenticated POST without uncertain mutation semantics and matches export count', async () => {
  const f = vi
    .fn()
    .mockResolvedValueOnce(page(1))
    .mockResolvedValueOnce(csv([userCsvHeaders, row]))
  const result = await exportUserCsv(new XboardApi(config, 'Bearer test', f), 'filtered', [
    { id: 'banned', value: 'eq:0' },
  ])
  expect(result.count).toBe(1)
  expect(parseUserCsv(await result.blob.text())[1]).toEqual(row)
  expect(f.mock.calls[1][0]).toBe('https://backend.example/api/v2/admin/user/dumpCSV')
  expect(f.mock.calls[1][1]).toMatchObject({
    method: 'POST',
    headers: { Authorization: 'Bearer test', Accept: 'text/csv, application/json' },
    credentials: 'omit',
  })
  expect(JSON.parse(f.mock.calls[1][1].body)).toEqual({
    scope: 'filtered',
    filter: [{ id: 'banned', value: 'eq:0' }],
  })
  expect([...new Uint8Array(await result.blob.arrayBuffer())].slice(0, 3)).toEqual([239, 187, 191])
})
it('exports all rows with no filter, pagination or selection in the CSV request', async () => {
  const f = vi
    .fn()
    .mockResolvedValueOnce(page(1))
    .mockResolvedValueOnce(csv([userCsvHeaders, row]))
  await exportUserCsv(new XboardApi(config, '', f), 'all', [{ id: 'email', value: 'like:nothing' }])
  expect(JSON.parse(f.mock.calls[0][1].body).filter).toEqual([])
  expect(JSON.parse(f.mock.calls[1][1].body)).toEqual({ scope: 'all' })
})
it('neutralizes formulas while preserving quoted commas, quotes, newlines and subscription text', async () => {
  const unsafe = [...row]
  unsafe[0] = '+formula@example.invalid'
  unsafe[6] = '  =HYPERLINK("https://evil.example")'
  const f = vi
    .fn()
    .mockResolvedValueOnce(page(1))
    .mockResolvedValueOnce(csv([userCsvHeaders, unsafe]))
  const result = await exportUserCsv(new XboardApi(config, '', f), 'all', [])
  const saved = parseUserCsv(await result.blob.text())[1]
  expect(saved[0]).toBe("'+formula@example.invalid")
  expect(saved[6]).toBe("'" + unsafe[6])
  expect(saved[7]).toBe(row[7])
})
it('accepts an empty export as a header-only CSV', async () => {
  const f = vi
    .fn()
    .mockResolvedValueOnce(page(0))
    .mockResolvedValueOnce(csv([userCsvHeaders]))
  expect((await exportUserCsv(new XboardApi(config, '', f), 'filtered', [])).count).toBe(0)
})
it('blocks skipped or truncated records rather than claiming a complete export', async () => {
  const f = vi
    .fn()
    .mockResolvedValueOnce(page(2))
    .mockResolvedValueOnce(csv([userCsvHeaders, row]))
  await expect(exportUserCsv(new XboardApi(config, '', f), 'all', [])).rejects.toThrow(
    '导出返回 1 条，查询为 2 条',
  )
})
it.each([
  '邮箱,余额\r\n',
  '<html>error</html>',
  userCsvHeaders.join(',') + '\r\n"unterminated',
  userCsvHeaders.join(',') + '\r\n"one"x,2,3,4,5,6,7,8',
  userCsvHeaders.join(',') + '\r\n1,2,3',
])('rejects malformed CSV (%s)', (raw) => {
  expect(() => parseUserCsv(raw)).toThrow()
})
it.each([200, 401, 403, 422, 500])(
  'rejects JSON masquerading as a download and handles auth expiry (%s)',
  async (status) => {
    const lost = vi.fn(),
      f = vi
        .fn()
        .mockResolvedValueOnce(page(1))
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ message: 'private-response', data: true }), {
            status,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
    await expect(
      exportUserCsv(new XboardApi(config, 'Bearer test', f, lost), 'all', []),
    ).rejects.toThrow('用户导出失败')
    expect(lost).toHaveBeenCalledTimes([401, 403].includes(status) ? 1 : 0)
  },
)
it('does not leak an interrupted export as an uncertain write or retry automatically', async () => {
  const f = vi.fn().mockResolvedValueOnce(page(1)).mockRejectedValueOnce(Error('network'))
  await expect(exportUserCsv(new XboardApi(config, '', f), 'all', [])).rejects.toMatchObject({
    uncertain: false,
  })
  expect(f).toHaveBeenCalledTimes(2)
})
it.each([401, 403])('expires a CSV session even if an auth error is HTML (%s)', async (status) => {
  const lost = vi.fn(),
    f = vi
      .fn()
      .mockResolvedValueOnce(page(1))
      .mockResolvedValueOnce(
        new Response('<html>Unauthorized</html>', {
          status,
          headers: { 'Content-Type': 'text/html' },
        }),
      )
  await expect(
    exportUserCsv(new XboardApi(config, 'Bearer test', f, lost), 'all', []),
  ).rejects.toThrow('用户导出失败')
  expect(lost).toHaveBeenCalledOnce()
})
