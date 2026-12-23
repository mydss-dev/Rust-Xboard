import { expect, it, vi } from 'vitest'
import { XboardApi } from '../src/api/client'
import { saveResource } from '../src/domain/resource'
import { parseThemeList, saveTheme, themeSchema } from '../src/domain/theme'
import { dynamicDraft } from '../src/domain/dynamic'
import { exportResetLogs, resetHistory, type ResetFilters } from '../src/domain/traffic-records'
import { requiresReview } from '../src/domain/mutation'
import { removeGroup } from '../src/domain/group'

const json = (data: unknown) => new Response(JSON.stringify({ data }))
const api = (fetcher: typeof fetch) =>
  new XboardApi({ apiOrigin: 'https://fixture.invalid', securePath: 'test' }, '', fetcher)
const contract = { path: 'server/group/fetch', save: 'server/group/save' }
it.each([
  ['node', '节点引用'],
  ['plan', '套餐引用'],
  ['user', '用户引用'],
])(
  'refuses deletion of a group referenced by %s before sending drop',
  async (reference, message) => {
    const f = vi.fn(async (url: RequestInfo | URL) => {
      const path = new URL(String(url)).pathname
      if (path.endsWith('server/group/fetch')) return json([{ id: 7, name: '分组' }])
      if (path.endsWith('server/manage/getNodes'))
        return json(reference === 'node' ? [{ group_ids: ['7'] }] : [])
      if (path.endsWith('plan/fetch')) return json(reference === 'plan' ? [{ group_id: 7, prices: {} }] : [])
      if (path.endsWith('user/fetch'))
        return new Response(
          JSON.stringify({ data: {
            data: reference === 'user' ? [{ id: 1, group_id: 7 }] : [],
            total: reference === 'user' ? 1 : 0,
            current_page: 1,
            per_page: 1,
            last_page: 1,
          } }),
        )
      throw Error('Unexpected endpoint: ' + path)
    })
    await expect(removeGroup(api(f), { id: 7, name: '分组' })).rejects.toThrow(message)
    expect(f.mock.calls.some(([url]) => String(url).includes('/drop'))).toBe(false)
  },
)
it('accepts group-name boundary trimming without changing submitted text or advanced fields', async () => {
  const original = { id: 7, name: '原名', users_count: 3, advanced: false }
  const submitted = '\u200b 新名 \u3000'
  const sequence = [[original], true, [{ ...original, name: '新名' }]]
  const f = vi.fn(async () => json(sequence.shift()))
  expect((await saveResource(api(f), contract, original, { name: submitted })).name).toBe('新名')
  expect(JSON.parse(String((f.mock.calls[1] as unknown as [string, RequestInit])[1].body))).toEqual(
    { id: 7, name: submitted },
  )
})
it('still rejects changed names and stale group snapshots', async () => {
  const original = { id: 7, name: '原名' }
  const sequence = [[original], true, [{ id: 7, name: '其 他' }]]
  const error = await saveResource(
    api(async () => json(sequence.shift())),
    contract,
    original,
    { name: ' 其他 ' },
  ).catch((e) => e)
  expect(requiresReview(error)).toBe(true)
  const f = vi.fn(async () => json([{ id: 7, name: '并发改名' }]))
  await expect(saveResource(api(f), contract, original, { name: '新名' })).rejects.toThrow('已变更')
  expect(f).toHaveBeenCalledTimes(1)
})
const list = {
  active: 'Demo',
  themes: [
    {
      name: 'Demo',
      version: '1',
      is_system: false,
      can_delete: false,
      configs: [
        { field_name: 'title', field_type: 'input' },
        { field_name: 'body', field_type: 'textarea' },
      ],
    },
  ],
}
const row = parseThemeList(list).rows[0]
const source = {
  title: '原名',
  body: '保留内部\n  缩进',
  advanced: { spaced: ' 保留边界 ', zero: 0, off: false, unset: null },
}
it('accepts normalization only for submitted theme patch keys and retains the raw request', async () => {
  const sequence = [list, source, true, { ...source, title: '新名' }]
  const f = vi.fn(async () => json(sequence.shift()))
  const saved = await saveTheme(api(f), row, source, {
    ...dynamicDraft(themeSchema(row, source), source),
    title: ' 新名 ',
  })
  expect(saved.advanced).toEqual(source.advanced)
  expect(JSON.parse(String((f.mock.calls[2] as unknown as [string, RequestInit])[1].body))).toEqual(
    { name: 'Demo', config: { title: ' 新名 ' } },
  )
})
it.each([
  { ...source, title: '新名', advanced: { ...source.advanced, spaced: '保留边界' } },
  { ...source, title: '新 名' },
  { ...source, title: '新名', body: '保留内部\n缩进' },
])(
  'rejects unrelated theme changes or changed internal text after acknowledgement',
  async (saved) => {
    const sequence = [list, source, true, saved]
    const error = await saveTheme(
      api(async () => json(sequence.shift())),
      row,
      source,
      { ...dynamicDraft(themeSchema(row, source), source), title: ' 新名 ' },
    ).catch((e) => e)
    expect(requiresReview(error)).toBe(true)
  },
)
it.each([8, null, 'bad'])(
  'rejects history belonging to a different or invalid user (%s)',
  async (id) => {
    await expect(
      resetHistory(
        api(async () => json({ user: { id, email: 'other@example.test' }, history: [] })),
        '7',
        10,
      ),
    ).rejects.toThrow(/不一致|格式/)
  },
)
it('accepts the requested history and explains deleted-user history without writing', async () => {
  const f = vi.fn(async () => json({ user: { id: 7, email: 'owner@example.test' }, history: [] }))
  expect((await resetHistory(api(f), '7', 10)).user.id).toBe(7)
  expect((f.mock.calls[0] as unknown as [string, RequestInit])[1].method).toBe('GET')
  await expect(
    resetHistory(
      api(async () => new Response('{}', { status: 404 })),
      '7',
      10,
    ),
  ).rejects.toThrow('不存在或已删除')
})
const filters: ResetFilters = {
  page: 2,
  size: 20,
  userId: '',
  email: '',
  type: '',
  source: '',
  start: '',
  end: '',
}
it.each([' =1+1', '\uFEFF@SUM(1)', '\t+1', '\n-1', '\rtext'])(
  'protects a CSV cell with leading whitespace (%j)',
  async (email) => {
    const f = vi.fn(
      async () =>
        new Response(
          JSON.stringify({ data: {
            data: [{ id: 1, user_id: 7, user_email: email }],
            pagination: { current_page: 1, last_page: 1, per_page: 10000, total: 1 },
          } }),
        ),
    )
    const result = await exportResetLogs(api(f), filters)
    expect(await result.blob.text()).toContain('"\'' + email + '"')
  },
)
