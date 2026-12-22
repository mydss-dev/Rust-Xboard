import { it, expect, vi } from 'vitest'
import { deflateRawSync } from 'node:zlib'
import { XboardApi } from '../src/api/client'
import {
  parseThemeList,
  themeSummaries,
  themeSchema,
  themeConfig,
  saveTheme,
  switchTheme,
  removeTheme,
  uploadTheme,
  assertThemeRemovable,
  themeId,
} from '../src/domain/theme'
import { dynamicDraft } from '../src/domain/dynamic'
import { inspectThemePackage } from '../src/domain/theme-package'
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
  list = { active: 'Xboard', themes: { Fixture: meta } },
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
      themes: { x: { ...meta, configs: [{ field_name: 'a' }, { field_name: 'a' }] } },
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
    const f = vi.fn(async () => json({ active: 'Xboard', themes: { Fixture: latest } }))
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
  const seq = [list, true, { active: 'Xboard', themes: {} }],
    calls: RequestInit[] = [],
    f = vi.fn(async (_u: RequestInfo | URL, init?: RequestInit) => {
      calls.push(init!)
      return json(seq.shift())
    })
  expect((await removeTheme(api(f), row)).rows).toHaveLength(0)
  expect(JSON.parse(String(calls[1].body))).toEqual({ name: 'Fixture' })
})
it('switches via config/save and checks both active/config state without changing subscription fields', async () => {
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
  expect(bodies).toEqual([{ frontend_theme: 'Fixture' }])
  expect(paths.some((p) => p.includes('switchTheme'))).toBe(false)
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
const crc = (b: Uint8Array) => {
  let c = -1
  for (const n of b) {
    c ^= n
    for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0)
  }
  return (c ^ -1) >>> 0
}
function zip(
  entries: { name: string; text: string; method?: number; flags?: number; attrs?: number }[],
) {
  const locals: Buffer[] = [],
    centrals: Buffer[] = []
  let offset = 0
  for (const e of entries) {
    const name = Buffer.from(e.name),
      data = Buffer.from(e.text),
      packed = e.method === 8 ? deflateRawSync(data) : data,
      h = Buffer.alloc(30),
      c = Buffer.alloc(46)
    h.writeUInt32LE(0x04034b50)
    h.writeUInt16LE(e.flags ?? 0, 6)
    h.writeUInt16LE(e.method ?? 0, 8)
    h.writeUInt32LE(crc(data), 14)
    h.writeUInt32LE(packed.length, 18)
    h.writeUInt32LE(data.length, 22)
    h.writeUInt16LE(name.length, 26)
    c.writeUInt32LE(0x02014b50)
    c.writeUInt16LE(e.flags ?? 0, 8)
    c.writeUInt16LE(e.method ?? 0, 10)
    c.writeUInt32LE(crc(data), 16)
    c.writeUInt32LE(packed.length, 20)
    c.writeUInt32LE(data.length, 24)
    c.writeUInt16LE(name.length, 28)
    c.writeUInt32LE(e.attrs ?? 0, 38)
    c.writeUInt32LE(offset, 42)
    locals.push(h, name, packed)
    centrals.push(c, name)
    offset += h.length + name.length + packed.length
  }
  const central = Buffer.concat(centrals),
    end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50)
  end.writeUInt16LE(entries.length, 8)
  end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(central.length, 12)
  end.writeUInt32LE(offset, 16)
  return new File([Buffer.concat([...locals, central, end])], 'fixture.zip', {
    type: 'application/zip',
  })
}
const entries = (name = 'Fixture') => [
  { name: 'root/config.json', text: JSON.stringify({ ...meta, name }) },
  { name: 'root/dashboard.blade.php', text: '<p>{{ title }}</p>' },
]
it('inspects stored and raw-deflated theme archives without evaluating Blade or HTML', async () => {
  for (const method of [0, 8]) {
    const p = await inspectThemePackage(zip(entries().map((e) => ({ ...e, method }))))
    expect(p.name).toBe('Fixture')
    expect(p.version).toBe('1.0.0')
    expect(p.entryCount).toBe(2)
  }
})
it('rejects traversal, duplicate names, links, encryption and ambiguous config roots', async () => {
  for (const extra of [
    { name: '../escape', text: 'x' },
    { name: 'root/CONFIG.JSON', text: 'x' },
    { name: 'root/link', text: 'x', attrs: 0xa0000000 },
    { name: 'root/secret', text: 'x', flags: 1 },
    { name: 'other/config.json', text: '{}' },
    { name: 'root//empty', text: 'x' },
  ])
    await expect(inspectThemePackage(zip([...entries(), extra]))).rejects.toThrow()
})
it('rejects protected names, missing view/config, invalid JSON, bad CRC and size limits', async () => {
  await expect(inspectThemePackage(zip(entries('v2board')))).rejects.toThrow('系统')
  await expect(inspectThemePackage(zip(entries().slice(0, 1)))).rejects.toThrow('dashboard')
  await expect(
    inspectThemePackage(
      zip([
        { name: 'root/config.json', text: 'bad' },
        { name: 'root/dashboard.blade.php', text: 'x' },
      ]),
    ),
  ).rejects.toThrow('JSON')
  const good = zip(entries()),
    bytes = new Uint8Array(await good.arrayBuffer())
  bytes[55] ^= 1
  await expect(inspectThemePackage(new File([bytes], 'fixture.zip'))).rejects.toThrow()
  await expect(
    inspectThemePackage(new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'big.zip')),
  ).rejects.toThrow()
})
it('uploads multipart without manually setting boundary/JSON headers and verifies new metadata', async () => {
  const file = zip(entries()),
    pack = await inspectThemePackage(file),
    seq = [{ active: 'Xboard', themes: {} }, true, list],
    calls: RequestInit[] = [],
    f = vi.fn(async (_u: RequestInfo | URL, init?: RequestInit) => {
      calls.push(init!)
      return json(seq.shift())
    })
  await uploadTheme(api(f), file, pack)
  expect(calls[1].body).toBeInstanceOf(FormData)
  expect(calls[1].headers).not.toHaveProperty('Content-Type')
  expect(calls[1].headers).toMatchObject({ Authorization: 'Bearer fixture-only' })
  expect((calls[1].body as FormData).get('file')).toBeInstanceOf(File)
})
it('refuses system theme uploads before any installation request', async () => {
  const file = zip(entries()),
    pack = await inspectThemePackage(file),
    f = vi.fn(async () => json({ ...list, themes: { Fixture: { ...meta, is_system: true } } }))
  await expect(uploadTheme(api(f), file, pack)).rejects.toThrow('系统主题')
  expect(f).toHaveBeenCalledTimes(1)
})
it('uploads an existing active theme and verifies preserved config plus new defaults', async () => {
  const upgraded = {
    ...meta,
    version: '2.0.0',
    configs: [
      ...meta.configs,
      { field_name: 'new_option', field_type: 'switch', default_value: false },
    ],
  }
  const file = zip([
      { name: 'config.json', text: JSON.stringify(upgraded) },
      { name: 'dashboard.blade.php', text: '<p>v2</p>' },
    ]),
    pack = await inspectThemePackage(file)
  const seq = [
      { ...list, active: 'Fixture' },
      values,
      true,
      { active: 'Fixture', themes: { Fixture: upgraded } },
      { ...values, new_option: false },
    ],
    calls: RequestInit[] = []
  const f = vi.fn(async (_u: RequestInfo | URL, init?: RequestInit) => {
    calls.push(init!)
    return json(seq.shift())
  })
  const saved = await uploadTheme(api(f), file, pack)
  expect(saved.active).toBe('Fixture')
  expect(saved.rows[0].version).toBe('2.0.0')
  expect(calls[2].body).toBeInstanceOf(FormData)
  expect(f).toHaveBeenCalledTimes(5)
})
it('reports unknown upgrade outcome when old advanced config disappears', async () => {
  const upgraded = { ...meta, version: '2.0.0' },
    file = zip([
      { name: 'config.json', text: JSON.stringify(upgraded) },
      { name: 'dashboard.blade.php', text: 'v2' },
    ]),
    pack = await inspectThemePackage(file)
  const seq = [
    list,
    values,
    true,
    { ...list, themes: { Fixture: upgraded } },
    { ...values, advanced: null },
  ]
  const error = await uploadTheme(
    api(async () => json(seq.shift())),
    file,
    pack,
  ).catch((e) => e)
  expect(requiresReview(error)).toBe(true)
})
it('leaves same or older version rejection to the upload API without retrying', async () => {
  const file = zip(entries()),
    pack = await inspectThemePackage(file)
  const f = vi
    .fn()
    .mockResolvedValueOnce(json(list))
    .mockResolvedValueOnce(json(values))
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ message: 'Theme exists and not a newer version' }), {
        status: 422,
      }),
    )
  await expect(uploadTheme(api(f), file, pack)).rejects.toThrow('not a newer version')
  expect(f).toHaveBeenCalledTimes(3)
})
