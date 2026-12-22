import { it, expect, vi } from 'vitest'
import { XboardApi } from '../src/api/client'
import {
  parseThemeList,
  themeSummaries,
  themeSchema,
  themeConfig,
  saveTheme,
  switchTheme,
  removeTheme,
  assertThemeRemovable,
  themeId,
} from '../src/domain/theme'
import { dynamicDraft } from '../src/domain/dynamic'
import { requiresReview } from '../src/domain/mutation'
const meta = {
    name: 'Fixture',
    description: 'fixture',
    version: '1.0.0',
    is_system: false,
    can_delete: true,
    configs: [
      {
        field_name: 'color',
        label: '颜色',
        field_type: 'select',
        select_options: { black: '黑', white: '白' },
        default_value: 'black',
      },
      { field_name: 'enabled', label: '启用', field_type: 'switch', default_value: false },
      { field_name: 'text', label: '正文', field_type: 'textarea' },
      { field_name: 'api_key', field_type: 'password' },
    ],
  },
  list = { active: 'Xboard', themes: [meta] },
  row = parseThemeList(list).rows[0],
  values = {
    color: 'black',
    enabled: false,
    text: '<!--keep-->{{marker}}',
    api_key: 'fixture-secret',
    advanced: { zero: 0, off: false, unset: null },
  },
  cfg = {
    frontend: { frontend_theme: 'Xboard' },
    site: { subscribe_url: 'https://preserve.invalid' },
  },
  json = (d: unknown) => new Response(JSON.stringify({ data: d })),
  api = (f: typeof fetch) =>
    new XboardApi(
      { apiOrigin: 'https://fixture.invalid', securePath: 'test' },
      'Bearer fixture-only',
      f,
    )
it('represents empty available directories without pretending the configured theme is installed', () => {
  expect(parseThemeList({ active: 'v2board', themes: [] })).toEqual({ active: 'v2board', rows: [] })
  expect(() => themeId('../escape')).toThrow()
})
it('keeps schemas/default values out of list cache summaries and rejects malformed fields', () => {
  const s = themeSummaries(parseThemeList(list))
  expect(s.rows[0].fieldCount).toBe(4)
  expect(JSON.stringify(s)).not.toMatch(/schema|default_value|api_key/)
  expect(() =>
    parseThemeList({
      active: 'x',
      themes: [{ ...meta, configs: [{ field_name: 'a' }, { field_name: 'a' }] }],
    }),
  ).toThrow()
})
it('reads configuration as a potentially mutating POST, including uncertain failures', async () => {
  const f = vi.fn(async () => json(values))
  expect(await themeConfig(api(f), 'Fixture')).toEqual(values)
  const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit]
  expect(url).toContain('getThemeConfig')
  expect(init.method).toBe('POST')
  const err = await themeConfig(
    api(async () => new Response('{}', { status: 500 })),
    'Fixture',
  ).catch((e) => e)
  expect(requiresReview(err)).toBe(true)
})
it('saves only touched definition keys and preserves full advanced/secret/null state', async () => {
  const draft = { ...dynamicDraft(themeSchema(row, values), values), color: 'white' },
    seq = [list, values, true, { ...values, color: 'white' }],
    calls: RequestInit[] = [],
    f = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      calls.push(init!)
      return json(seq.shift())
    })
  const saved = await saveTheme(api(f), row, values, draft)
  expect(saved.advanced).toEqual(values.advanced)
  expect(JSON.parse(String(calls[2].body))).toEqual({ name: 'Fixture', config: { color: 'white' } })
})
it('blocks changed versions, schema defaults and simultaneous config edits before writing', async () => {
  for (const latest of [
    { ...meta, version: '2.0.0' },
    { ...meta, configs: [{ ...meta.configs[0], default_value: 'white' }] },
  ]) {
    const f = vi.fn(async () => json({ active: 'Xboard', themes: [latest] }))
    await expect(
      saveTheme(api(f), row, values, {
        ...dynamicDraft(themeSchema(row, values), values),
        color: 'white',
      }),
    ).rejects.toThrow('变化')
    expect(f).toHaveBeenCalledTimes(1)
  }
  const seq = [list, { ...values, text: 'new concurrent value' }]
  await expect(
    saveTheme(
      api(async () => json(seq.shift())),
      row,
      values,
      { color: 'white' },
    ),
  ).rejects.toThrow('其他操作')
})
it('detects dropped advanced data after an acknowledged save', async () => {
  const seq = [list, values, true, { ...values, color: 'white', advanced: {} }],
    err = await saveTheme(
      api(async () => json(seq.shift())),
      row,
      values,
      { ...dynamicDraft(themeSchema(row, values), values), color: 'white' },
    ).catch((e) => e)
  expect(requiresReview(err)).toBe(true)
})
it('protects system, current and backend-protected themes from deletion', () => {
  for (const r of [
    { ...row, isSystem: true },
    { ...row, canDelete: false },
    { ...row, id: 'v2board' },
    row,
  ])
    expect(() => assertThemeRemovable(r, r === row ? 'Fixture' : 'Xboard')).toThrow()
})
it('deletes by name only and confirms absence while preserving the active theme', async () => {
  const seq = [list, true, { active: 'Xboard', themes: [] }],
    calls: RequestInit[] = [],
    f = vi.fn(async (_u: RequestInfo | URL, init?: RequestInit) => {
      calls.push(init!)
      return json(seq.shift())
    })
  expect((await removeTheme(api(f), row)).rows).toHaveLength(0)
  expect(JSON.parse(String(calls[1].body))).toEqual({ name: 'Fixture' })
})
it('switches via theme/switchTheme and checks both active/config state without changing subscription fields', async () => {
  const seq = [
      list,
      cfg,
      true,
      { ...list, active: 'Fixture' },
      { ...cfg, frontend: { frontend_theme: 'Fixture' } },
    ],
    paths: string[] = [],
    bodies: unknown[] = [],
    f = vi.fn(async (u: RequestInfo | URL, init?: RequestInit) => {
      paths.push(String(u))
      if (init?.body) bodies.push(JSON.parse(String(init.body)))
      return json(seq.shift())
    })
  const r = await switchTheme(api(f), row, 'Xboard')
  expect(r.list.active).toBe('Fixture')
  expect(bodies).toEqual([{ name: 'Fixture' }])
  expect(paths.some((p) => p.includes('switchTheme'))).toBe(true)
})
it('rejects stale active state and incomplete switch readback', async () => {
  await expect(
    switchTheme(
      api(async () => json({ ...list, active: 'other' })),
      row,
      'Xboard',
    ),
  ).rejects.toThrow('切换')
  const seq = [list, cfg, true, list, cfg],
    err = await switchTheme(
      api(async () => json(seq.shift())),
      row,
      'Xboard',
    ).catch((e) => e)
  expect(requiresReview(err)).toBe(true)
})
