import { it, expect, vi } from 'vitest'
import { XboardApi } from '../src/api/client'
import {
  extensionSchema,
  extensionEntries,
  extensionEndpoint,
  extensionCatalog,
  loadExtension,
  extensionPage,
  extensionAll,
  extensionDraft,
  extensionPayload,
  saveExtension,
  deleteExtension,
  type ExtensionContext,
} from '../src/domain/plugin-extensions'
import { requiresReview } from '../src/domain/mutation'
import { requestValue } from '../src/domain/request-text'
const schema = {
    version: 1,
    title: 'Records',
    id_field: 'id',
    api: {
      list: '/plugin/qa/records/fetch',
      save: '/plugin/qa/records/save',
      delete: '/plugin/qa/records/delete',
    },
    columns: [
      { key: 'id', title: 'ID', type: 'number', sortable: true },
      { key: 'name', title: '名称', type: 'string', searchable: true },
      { key: 'api_key', title: '密钥', type: 'string' },
    ],
    form: {
      name: { type: 'string', label: '名称', required: true },
      enabled: { type: 'boolean', label: '启用', value: false },
      count: { type: 'number', label: '次数', value: 0 },
      kind: {
        type: 'select',
        value: 1,
        options: [
          { value: 1, label: '一' },
          { value: 2, label: '二' },
        ],
      },
      extra: { type: 'object', value: { zero: 0, off: false, unset: null } },
      api_key: { type: 'password', value: 'fixture-secret' },
    },
    actions: { create: true, edit: true, delete: true },
  },
  plugin = {
    code: 'qa',
    name: 'QA',
    version: '1',
    is_installed: true,
    is_enabled: true,
    admin_menus: [
      { id: 'records', path: 'records', title: '记录' },
      { id: 'info', path: 'info', title: '说明' },
    ],
    admin_crud: { records: schema },
  },
  row = {
    id: 8,
    name: 'old',
    enabled: false,
    count: 0,
    kind: 1,
    extra: { zero: 0, off: false, unset: null },
    api_key: 'fixture-secret',
    advanced: { x: [0, false, null] },
    updated_at: 10,
  },
  context: ExtensionContext = {
    entry: extensionEntries([plugin])[0],
    schema: extensionSchema('qa', schema),
  },
  json = (d: unknown) => new Response(JSON.stringify({ data: d })),
  page = (rows: unknown[], total = rows.length) =>
    new Response(JSON.stringify({ data: rows, total })),
  api = (f: typeof fetch) =>
    new XboardApi(
      { apiOrigin: 'https://fixture.invalid', securePath: 'test' },
      'Bearer fixture',
      f,
    ),
  q = { page: 1, size: 10, search: '', sort: '', order: 'asc' as const }
it('builds entries only from real declarations and does not cache config or schema defaults', () => {
  const e = extensionEntries([
    plugin,
    { ...plugin, code: 'none', admin_menus: null, admin_crud: null },
  ])
  expect(e).toHaveLength(2)
  expect(e[0].kind).toBe('crud')
  expect(e[1].kind).toBe('menu')
  expect(JSON.stringify(e)).not.toMatch(/fixture-secret|admin_crud|api_key/)
  expect(extensionEntries([])).toEqual([])
})
it('keeps disabled entries as unavailable and reports unsupported schema versions', () => {
  const e = extensionEntries([
    { ...plugin, is_enabled: false, admin_crud: { records: { ...schema, version: 2 } } },
  ])
  expect(e[0].kind).toBe('unsupported')
  expect(e[0].enabled).toBe(false)
  expect(e[0].reason).toContain('version 1')
})
it('restricts authenticated API URLs to the selected plugin namespace', () => {
  for (const p of [
    'https://evil.invalid',
    '//evil.invalid',
    '/user/update',
    '/plugin/other/fetch',
    '/plugin/qa/../user/update',
    '/plugin/qa/fetch?token=x',
    '/plugin/qa/fetch#x',
    '/plugin/qa/%2e/fetch',
    '/plugin/qa\\evil',
  ])
    expect(() => extensionEndpoint('qa', p)).toThrow()
  expect(extensionEndpoint('qa', '/plugin/qa/records/fetch')).toBe('plugin/qa/records/fetch')
})
it('rejects duplicate/unsafe fields, unknown writable types and ambiguous endpoints', () => {
  for (const s of [
    { ...schema, version: 3 },
    { ...schema, columns: [schema.columns[0], schema.columns[0]] },
    { ...schema, form: { id: { type: 'number' } } },
    { ...schema, form: { name: { type: 'custom-html' } } },
    { ...schema, api: { ...schema.api, save: schema.api.list } },
  ])
    expect(() => extensionSchema('qa', s)).toThrow()
})
it('blocks nonexistent, disabled or schema-changed plugins before any business request', async () => {
  for (const p of [
    { ...plugin, is_enabled: false },
    { ...plugin, is_installed: false },
    { ...plugin, version: '2' },
  ]) {
    const f = vi.fn(async () => json([p]))
    await expect(loadExtension(api(f), 'qa', 'records', context)).rejects.toThrow()
    expect(f).toHaveBeenCalledTimes(1)
  }
})
it('normalizes list requests with GET current/pageSize/search/sort and caches declared masked columns only', async () => {
  const f = vi.fn(async (url: RequestInfo | URL) =>
    String(url).includes('getPlugins')
      ? json([plugin])
      : page([{ ...row, token: 'must-not-cache', config: { secret: 'must-not-cache' } }]),
  )
  const r = await extensionPage(api(f), context, {
    ...q,
    page: 2,
    search: 'a&b',
    sort: 'id',
    order: 'desc',
  })
  const args = f.mock.calls[1] as unknown as [string, RequestInit],
    url = new URL(args[0])
  expect(Object.fromEntries(url.searchParams)).toEqual({
    current: '2',
    pageSize: '10',
    search: 'a&b',
    sort_field: 'id',
    sort_order: 'desc',
  })
  expect(args[1].method).toBe('GET')
  expect(r.rows[0].values.api_key).toBe('[已隐藏]')
  expect(JSON.stringify(r)).not.toMatch(/fixture-secret|must-not-cache|advanced/)
  expect(r.rows[0].id).toBe(8)
})
it('accepts nested pagination envelopes but rejects duplicate or missing IDs and malformed totals', async () => {
  expect(
    (
      await extensionPage(
        api(async (u) =>
          String(u).includes('getPlugins') ? json([plugin]) : json({ data: [row], total: 1 }),
        ),
        context,
        q,
      )
    ).total,
  ).toBe(1)
  for (const body of [
    { data: [row, row], total: 2 },
    { data: [{ name: 'no-id' }], total: 1 },
    { data: [], total: '0' },
  ])
    await expect(
      extensionPage(
        api(async (u) =>
          String(u).includes('getPlugins') ? json([plugin]) : new Response(JSON.stringify(body)),
        ),
        context,
        q,
      ),
    ).rejects.toThrow()
})
it('stops all-record verification on excessive totals, incomplete pages or cross-page duplicates', async () => {
  await expect(
    extensionAll(
      api(async () => page([], 1001)),
      context,
    ),
  ).rejects.toThrow('1000')
  await expect(
    extensionAll(
      api(async () => page([row], 2)),
      context,
    ),
  ).rejects.toThrow('不完整')
  const hundred = Array.from({ length: 100 }, (_, i) => ({ ...row, id: i + 1 }))
  await expect(
    extensionAll(
      api(async () => page(hundred, 101)),
      context,
    ),
  ).rejects.toThrow('重复')
})
it('reads all ten full pages at the supported 1000-record boundary', async () => {
  const f = vi.fn<typeof fetch>(async (url) => {
    const current = Number(new URL(String(url)).searchParams.get('current'))
    return page(
      Array.from({ length: 100 }, (_, i) => ({ ...row, id: (current - 1) * 100 + i + 1 })),
      1000,
    )
  })
  const rows = await extensionAll(api(f), context)
  expect(rows).toHaveLength(1000)
  expect(rows[999].id).toBe(1000)
  expect(f).toHaveBeenCalledTimes(10)
})
it('validates create defaults and required fields while preserving numeric select types and JSON', () => {
  const draft = extensionDraft(context.schema)
  expect(() => extensionPayload(context.schema, null, draft)).toThrow('不能为空')
  const payload = extensionPayload(context.schema, null, {
    ...draft,
    name: 'new',
    kind: '2',
    count: 0,
  })
  expect(payload).toMatchObject({
    name: 'new',
    kind: 2,
    count: 0,
    enabled: false,
    extra: { zero: 0, off: false, unset: null },
  })
  expect(() =>
    extensionPayload(context.schema, null, { ...draft, name: 'new', extra: '{bad' }),
  ).toThrow('JSON')
})
it('edits full declared values while excluding unknown row fields and preserving untouched nulls/secrets', () => {
  const source = { ...row, extra: null },
    draft = extensionDraft(context.schema, source),
    payload = extensionPayload(context.schema, source, { ...draft, name: 'edited' })
  expect(payload).toEqual({
    id: 8,
    name: 'edited',
    enabled: false,
    count: 0,
    kind: 1,
    extra: null,
    api_key: 'fixture-secret',
  })
  expect(payload).not.toHaveProperty('advanced')
})
function fixture(
  options: {
    dropAdvanced?: boolean
    errorAfter?: boolean
    falseAck?: boolean
    duplicateCreate?: boolean
    normalize?: boolean
    alterText?: boolean
  } = {},
) {
  let rows = [structuredClone(row)],
    next = 9
  const writes: unknown[] = []
  const f = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    const p = String(url)
    if (p.includes('getPlugins')) return json([plugin])
    if (p.includes('/fetch')) return page(rows)
    const submitted = JSON.parse(String(init?.body))
    writes.push(submitted)
    const payload = options.normalize ? requestValue(submitted) : submitted
    if (options.alterText) payload.name = String(payload.name).replace('  ', ' ')
    if (p.endsWith('/save')) {
      if (payload.id) {
        rows = rows.map((r) =>
          r.id === payload.id
            ? { ...r, ...payload, ...(options.dropAdvanced ? { advanced: {} } : {}) }
            : r,
        )
      } else {
        rows.push({ ...payload, id: next++ })
        if (options.duplicateCreate) rows.push({ ...payload, id: next++ })
      }
    }
    if (p.endsWith('/delete')) rows = rows.filter((r) => r.id !== payload.id)
    if (options.errorAfter)
      return new Response(JSON.stringify({ message: 'write failed after commit' }), { status: 500 })
    if (options.falseAck) return json(false)
    return new Response(JSON.stringify({ message: 'saved' }))
  })
  return { api: api(f), f, writes, rows: () => rows }
}
it('creates and rereads a unique new ID with message-only save acknowledgement', async () => {
  const f = fixture(),
    draft = { ...extensionDraft(context.schema), name: 'created' }
  const rows = await saveExtension(f.api, context, null, draft)
  expect(rows).toHaveLength(2)
  expect(f.writes).toHaveLength(1)
  expect(f.writes[0]).not.toHaveProperty('id')
})
it('updates and confirms preserved advanced fields after message-only acknowledgement', async () => {
  const f = fixture()
  await saveExtension(f.api, context, row, {
    ...extensionDraft(context.schema, row),
    name: 'edited',
  })
  expect(f.rows()[0].advanced).toEqual(row.advanced)
  expect(f.writes).toHaveLength(1)
})
it('accepts backend boundary normalization without modifying the submitted text or advanced fields', async () => {
  const f = fixture({ normalize: true })
  await saveExtension(f.api, context, row, {
    ...extensionDraft(context.schema, row),
    name: '  two  words  ',
  })
  expect(f.writes[0]).toMatchObject({ name: '  two  words  ' })
  expect(f.rows()[0].name).toBe('two  words')
  expect(f.rows()[0].advanced).toEqual(row.advanced)
})
it('requires review when readback changes internal text despite boundary normalization', async () => {
  const f = fixture({ normalize: true, alterText: true })
  const error = await saveExtension(f.api, context, row, {
    ...extensionDraft(context.schema, row),
    name: '  two  words  ',
  }).catch((e) => e)
  expect(requiresReview(error)).toBe(true)
  expect(f.writes).toHaveLength(1)
})
it('blocks stale records before write and detects lost advanced config after write', async () => {
  const f = fixture()
  await expect(
    saveExtension(
      f.api,
      context,
      { ...row, name: 'stale' },
      { ...extensionDraft(context.schema, row), name: 'edited' },
    ),
  ).rejects.toThrow('记录已变化')
  expect(f.writes).toHaveLength(0)
  const lost = fixture({ dropAdvanced: true })
  const err = await saveExtension(lost.api, context, row, {
    ...extensionDraft(context.schema, row),
    name: 'edited',
  }).catch((e) => e)
  expect(requiresReview(err)).toBe(true)
})
it('requires review on ambiguous create, negative acknowledgement and post-commit failure without retry', async () => {
  for (const options of [{ duplicateCreate: true }, { falseAck: true }, { errorAfter: true }]) {
    const f = fixture(options),
      error = await saveExtension(f.api, context, null, {
        ...extensionDraft(context.schema),
        name: 'new',
      }).catch((e) => e)
    expect(requiresReview(error)).toBe(true)
    expect(f.writes).toHaveLength(1)
  }
})
it('deletes by configured ID only and reads authoritative absence', async () => {
  const f = fixture()
  await deleteExtension(f.api, context, row)
  expect(f.rows()).toHaveLength(0)
  expect(f.writes).toEqual([{ id: 8 }])
})
it('does not issue writes when actions are undeclared or sorting is not declared', async () => {
  const c = {
      ...context,
      schema: { ...context.schema, actions: { create: false, edit: false, delete: false } },
    },
    f = fixture()
  await expect(deleteExtension(f.api, c, row)).rejects.toThrow('未声明')
  await expect(saveExtension(f.api, c, null, {})).rejects.toThrow('未声明')
  expect(f.writes).toHaveLength(0)
  await expect(extensionPage(f.api, context, { ...q, sort: 'name' })).rejects.toThrow('排序字段')
})
it('catalog whitelist excludes raw plugin config and readme even with malicious credential fields', async () => {
  const out = await extensionCatalog(
    api(async () =>
      json([{ ...plugin, config: { token: 'must-not-cache' }, readme: 'must-not-cache' }]),
    ),
  )
  expect(JSON.stringify(out)).not.toContain('must-not-cache')
})
