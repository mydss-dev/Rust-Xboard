import { isRecord, records, type RecordData, type XboardApi } from '@/api/client'
import { configObject, dynamicChanges, dynamicDraft, dynamicSpecs } from '@/domain/dynamic'
import { canonical, equivalent, pick, ReadbackError } from '@/domain/records'
import { verifiedMutation } from '@/domain/mutation'
import { parseDraft } from '@/domain/forms'
import { requestValue } from '@/domain/request-text'

const key = (v: unknown) => {
  if (
    typeof v !== 'string' ||
    !/^[a-zA-Z_][a-zA-Z0-9_]{0,63}$/.test(v) ||
    ['__proto__', 'constructor', 'prototype'].includes(v)
  )
    throw Error('字段名称无效')
  return v
}
export function pluginCode(v: unknown) {
  if (typeof v !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(v))
    throw Error('插件标识无效')
  return v
}
export function extensionPath(v: unknown) {
  if (typeof v !== 'string') throw Error('扩展路径无效')
  const p = v.replace(/^\/+|\/+$/g, '')
  if (!/^[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/.test(p) || p.length > 160 || p === 'settings')
    throw Error('扩展路径不支持')
  return p
}
export function extensionEndpoint(code: string, v: unknown) {
  pluginCode(code)
  if (
    typeof v !== 'string' ||
    !v.startsWith(`/plugin/${code}/`) ||
    !/^\/plugin\/[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)+$/.test(v)
  )
    throw Error('扩展API必须在此插件的管理命名空间内')
  return v.slice(1)
}
async function writeExtension(api: XboardApi, path: string, payload: RecordData) {
  const result = await api.admin(path, payload, { envelope: true })
  return isRecord(result) && result.data === false ? false : true
}
export interface ExtensionColumn {
  key: string
  title: string
  type: string
  sortable: boolean
  searchable: boolean
  options: { value: string; label: string }[]
  sensitive: boolean
}
export interface ExtensionSchema {
  version: 1
  title: string
  description: string
  idField: string
  api: { list: string; save?: string; delete?: string }
  columns: ExtensionColumn[]
  form: RecordData
  actions: { create: boolean; edit: boolean; delete: boolean }
}
export function extensionSchema(code: string, value: unknown): ExtensionSchema {
  if (
    !isRecord(value) ||
    value.version !== 1 ||
    !isRecord(value.api) ||
    !Array.isArray(value.columns) ||
    value.columns.length < 1 ||
    value.columns.length > 40 ||
    !isRecord(value.actions)
  )
    throw Error('仅支持version 1的列/表单/API声明')
  const form = configObject(value.form ?? {})
  if (Object.keys(form).length > 60) throw Error('表单字段过多')
  Object.keys(form).forEach(key)
  const specs = dynamicSpecs(form),
    idField = key(value.id_field)
  if (Object.hasOwn(form, idField)) throw Error('ID字段不能同时作为可编辑表单项')
  const actions = {
    create: value.actions.create === true,
    edit: value.actions.edit === true,
    delete: value.actions.delete === true,
  }
  if ((actions.create || actions.edit) && specs.some((s) => !s.supported))
    throw Error('可写表单包含尚未支持的控件类型')
  const columns = value.columns.map((c) => {
    if (
      !isRecord(c) ||
      !['string', 'number', 'boolean', 'tag', 'datetime'].includes(String(c.type ?? 'string'))
    )
      throw Error('列定义或显示类型不支持')
    const k = key(c.key)
    return {
      key: k,
      title: typeof c.title === 'string' ? c.title : k,
      type: String(c.type ?? 'string'),
      sortable: c.sortable === true,
      searchable: c.searchable === true,
      options: Array.isArray(c.options)
        ? c.options.map((o) => {
            if (!isRecord(o) || typeof o.value !== 'string' || typeof o.label !== 'string')
              throw Error('列选项无效')
            return { value: o.value, label: o.label }
          })
        : [],
      sensitive:
        dynamicSpecs({ [k]: { type: 'string', label: c.title ?? k } })[0].sensitive ||
        specs.some((f) => f.key === k && f.sensitive),
    }
  })
  if (new Set(columns.map((c) => c.key)).size !== columns.length) throw Error('列字段重复')
  const api = {
    list: extensionEndpoint(code, value.api.list),
    save: actions.create || actions.edit ? extensionEndpoint(code, value.api.save) : undefined,
    delete: actions.delete ? extensionEndpoint(code, value.api.delete) : undefined,
  }
  if (
    [api.save, api.delete].filter(Boolean).includes(api.list) ||
    (api.save && api.save === api.delete)
  )
    throw Error('查询和写入端点必须明确区分')
  return {
    version: 1,
    title: typeof value.title === 'string' ? value.title : '插件记录',
    description: typeof value.description === 'string' ? value.description : '',
    idField,
    api,
    columns,
    form,
    actions,
  }
}
export interface ExtensionEntry {
  code: string
  pluginName: string
  path: string
  title: string
  description: string
  installed: boolean
  enabled: boolean
  version: string
  kind: 'crud' | 'menu' | 'unsupported'
  reason?: string
}
export function extensionEntries(rows: RecordData[]): ExtensionEntry[] {
  const entries: ExtensionEntry[] = []
  for (const p of rows) {
    let code: string
    try {
      code = pluginCode(p.code)
    } catch {
      continue
    }
    const menus = Array.isArray(p.admin_menus) ? p.admin_menus : [],
      cruds = isRecord(p.admin_crud) ? p.admin_crud : {},
      paths = new Set<string>()
    for (const m of menus) {
      try {
        if (isRecord(m)) paths.add(extensionPath(m.path))
      } catch {}
    }
    for (const path of Object.keys(cruds)) {
      try {
        paths.add(extensionPath(path))
      } catch {}
    }
    for (const path of paths) {
      const m = menus.find(
          (m) =>
            isRecord(m) && typeof m.path === 'string' && m.path.replace(/^\/+|\/+$/g, '') === path,
        ),
        raw = Object.hasOwn(cruds, path) ? cruds[path] : undefined
      let kind: ExtensionEntry['kind'] = 'menu',
        reason: string | undefined,
        title = isRecord(m) && typeof m.title === 'string' ? m.title : path,
        description = isRecord(m) && typeof m.description === 'string' ? m.description : ''
      if (raw !== undefined) {
        try {
          const s = extensionSchema(code, raw)
          kind = 'crud'
          title = s.title
          description = s.description
        } catch (e) {
          kind = 'unsupported'
          reason = e instanceof Error ? e.message : '声明无法解析'
        }
      }
      entries.push({
        code,
        pluginName: typeof p.name === 'string' ? p.name : code,
        path,
        title,
        description,
        installed: p.is_installed === true,
        enabled: p.is_enabled === true,
        version: String(p.version ?? ''),
        kind,
        reason,
      })
    }
  }
  return entries
}
export async function extensionCatalog(api: XboardApi) {
  return extensionEntries(await api.list('plugin/getPlugins'))
}
export interface ExtensionContext {
  entry: ExtensionEntry
  schema: ExtensionSchema
}
export async function loadExtension(
  api: XboardApi,
  code: string,
  path: string,
  expected?: ExtensionContext,
): Promise<ExtensionContext> {
  pluginCode(code)
  extensionPath(path)
  const plugins = await api.list('plugin/getPlugins'),
    plugin = plugins.find((p) => p.code === code),
    entry = extensionEntries(plugins).find((e) => e.code === code && e.path === path)
  if (!plugin || !entry) throw Error('扩展页已不存在，请刷新目录')
  if (!entry.installed || !entry.enabled) throw Error('插件未安装或未启用，扩展页停止访问')
  if (entry.kind !== 'crud') throw Error(entry.reason ?? '此菜单没有标准CRUD声明，需要专用页面适配')
  const schema = extensionSchema(code, (plugin.admin_crud as RecordData)[path]),
    context = { entry, schema }
  if (expected && canonical(context) !== canonical(expected))
    throw Error('插件状态、版本或页面定义已变化，请重新加载')
  return context
}
export interface ExtensionQuery {
  page: number
  size: number
  search: string
  sort: string
  order: 'asc' | 'desc'
}
function listParams(schema: ExtensionSchema, q: ExtensionQuery) {
  if (
    !Number.isSafeInteger(q.page) ||
    q.page < 1 ||
    ![10, 20, 50, 100].includes(q.size) ||
    q.search.length > 200
  )
    throw Error('扩展查询参数无效')
  if (q.sort && !schema.columns.some((c) => c.key === q.sort && c.sortable))
    throw Error('排序字段未声明')
  if (!['asc', 'desc'].includes(q.order)) throw Error('排序方向无效')
  const p = new URLSearchParams({ current: String(q.page), pageSize: String(q.size) })
  if (q.search) {
    if (!schema.columns.some((c) => c.searchable)) throw Error('此扩展未声明搜索字段')
    p.set('search', q.search)
  }
  if (q.sort) {
    p.set('sort_field', q.sort)
    p.set('sort_order', q.order)
  }
  return p.toString()
}
const identity = (row: RecordData, schema: ExtensionSchema) => {
  const v = row[schema.idField]
  if (
    (typeof v !== 'number' || !Number.isSafeInteger(v)) &&
    (typeof v !== 'string' || !v || v.length > 160)
  )
    throw Error('插件记录缺少有效唯一ID')
  return v as string | number
}
async function rawPage(
  api: XboardApi,
  schema: ExtensionSchema,
  q: ExtensionQuery,
  signal?: AbortSignal,
) {
  const b = await api.admin(schema.api.list + '?' + listParams(schema, q), undefined, {
      signal,
      envelope: true,
    }),
    body = isRecord(b) && isRecord(b.data) && Array.isArray(b.data.data) ? b.data : b
  if (!isRecord(body) || !Number.isSafeInteger(body.total) || Number(body.total) < 0)
    throw Error('插件列表需返回{data,total}分页')
  const data = records(body.data)
  if (data.length > q.size || data.length > Number(body.total)) throw Error('插件分页数量不匹配')
  const ids = data.map((r) => identity(r, schema))
  if (new Set(ids.map(String)).size !== ids.length) throw Error('插件ID重复')
  return { data, total: Number(body.total) }
}
function summary(row: RecordData, s: ExtensionSchema) {
  const values = Object.fromEntries(
    s.columns.map((c) => {
      const v = row[c.key]
      return [
        c.key,
        c.sensitive
          ? '[已隐藏]'
          : v === null || ['string', 'number', 'boolean'].includes(typeof v)
            ? v
            : v === undefined
              ? null
              : '[结构数据已隐藏]',
      ]
    }),
  )
  return { id: identity(row, s), values }
}
export async function extensionPage(
  api: XboardApi,
  context: ExtensionContext,
  q: ExtensionQuery,
  signal?: AbortSignal,
) {
  const fresh = await loadExtension(api, context.entry.code, context.entry.path, context),
    data = await rawPage(api, fresh.schema, q, signal)
  return {
    rows: data.data.map((r) => summary(r, fresh.schema)),
    total: data.total,
    lastPage: Math.max(1, Math.ceil(data.total / q.size)),
  }
}
export async function extensionAll(api: XboardApi, context: ExtensionContext) {
  const rows: RecordData[] = [],
    ids = new Set<string>()
  let total: number | undefined
  for (let page = 1; page <= 10; page++) {
    const part = await rawPage(api, context.schema, {
      page,
      size: 100,
      search: '',
      sort: '',
      order: 'asc',
    })
    if (total === undefined) {
      total = part.total
      if (total > 1000) throw Error('全量核对超过1000条，需插件专用详情/核对接口')
    }
    if (part.total !== total) throw Error('分页总数变化，请重新加载')
    for (const r of part.data) {
      const id = String(identity(r, context.schema))
      if (ids.has(id)) throw Error('跨页重复，无法可靠核对')
      ids.add(id)
      rows.push(r)
    }
    if (rows.length === total) return rows
    if (part.data.length < 100) throw Error('插件分页不完整，停止核对')
  }
  throw Error('插件分页超过核对上限')
}
export async function extensionRecord(
  api: XboardApi,
  context: ExtensionContext,
  id: string | number,
) {
  await loadExtension(api, context.entry.code, context.entry.path, context)
  const rows = await extensionAll(api, context),
    row = rows.find((r) => String(identity(r, context.schema)) === String(id))
  if (!row) throw Error('记录已不存在，请刷新')
  return row
}
export function extensionDraft(schema: ExtensionSchema, row?: RecordData) {
  return dynamicDraft(
    schema.form,
    row ??
      Object.fromEntries(
        Object.entries(schema.form).map(([k, v]) => [k, isRecord(v) ? v.value : undefined]),
      ),
  )
}
export function extensionPayload(
  schema: ExtensionSchema,
  source: RecordData | null,
  draft: RecordData,
) {
  const defaults = Object.fromEntries(
      Object.entries(schema.form).map(([k, v]) => [k, isRecord(v) ? v.value : undefined]),
    ),
    baseline = source ?? defaults,
    changes = dynamicChanges(schema.form, baseline, draft)
  if (source) {
    return {
      [schema.idField]: identity(source, schema),
      ...Object.fromEntries(
        Object.keys(schema.form)
          .filter((k) => Object.hasOwn(source, k))
          .map((k) => [k, source[k]]),
      ),
      ...changes,
    }
  }
  const fields = dynamicSpecs(schema.form)
  const payload: RecordData = {}
  for (const field of fields) {
    const value = draft[field.key]
    if (field.required && (value === null || value === undefined || value === ''))
      throw Error(field.label + '不能为空')
    let parsed = parseDraft(draft, [field])[field.key]
    if (field.options) {
      const index = field.options.findIndex(([v]) => v === String(value))
      if (index < 0) throw Error('请选择有效的 ' + field.label)
      parsed = field.choiceValues![index]
    }
    payload[field.key] = parsed
  }
  return payload
}
function comparePayload(expected: RecordData, actual: RecordData) {
  return (
    equivalent(expected, actual).length === 0 ||
    equivalent(requestValue(expected) as RecordData, actual).length === 0
  )
}
export async function saveExtension(
  api: XboardApi,
  context: ExtensionContext,
  source: RecordData | null,
  draft: RecordData,
) {
  const schema = context.schema
  if (!schema.api.save || !(source ? schema.actions.edit : schema.actions.create))
    throw Error('此页面未声明该保存操作')
  const payload = extensionPayload(schema, source, draft)
  await loadExtension(api, context.entry.code, context.entry.path, context)
  const before = await extensionAll(api, context),
    old = source
      ? before.find((r) => String(identity(r, schema)) === String(identity(source, schema)))
      : null
  if (source && (!old || canonical(old) !== canonical(source)))
    throw Error('记录已变化，请重新加载后保存')
  return verifiedMutation({
    write: () => writeExtension(api, schema.api.save!, payload),
    read: async () => {
      await loadExtension(api, context.entry.code, context.entry.path, context)
      return extensionAll(api, context)
    },
    verify: (rows) => {
      let found: RecordData | undefined
      if (source)
        found = rows.find((r) => String(identity(r, schema)) === String(identity(source, schema)))
      else {
        const oldIds = new Set(before.map((r) => String(identity(r, schema)))),
          added = rows.filter((r) => !oldIds.has(String(identity(r, schema))))
        if (added.length === 1) found = added[0]
      }
      if (!found || !comparePayload(payload, found))
        throw new ReadbackError(['插件保存记录/唯一新增匹配'])
      if (old) {
        const preserved = Object.keys(old).filter(
          (k) => !Object.hasOwn(payload, k) && !['created_at', 'updated_at'].includes(k),
        )
        if (canonical(pick(old, preserved)) !== canonical(pick(found, preserved)))
          throw new ReadbackError(['未展示高级字段'])
      }
    },
  })
}
export async function deleteExtension(
  api: XboardApi,
  context: ExtensionContext,
  source: RecordData,
) {
  if (!context.schema.actions.delete || !context.schema.api.delete) throw Error('页面未声明删除')
  await loadExtension(api, context.entry.code, context.entry.path, context)
  const id = identity(source, context.schema),
    fresh = await extensionRecord(api, context, id)
  if (canonical(fresh) !== canonical(source)) throw Error('记录已变化，停止删除')
  return verifiedMutation({
    write: () => writeExtension(api, context.schema.api.delete!, { [context.schema.idField]: id }),
    read: async () => {
      await loadExtension(api, context.entry.code, context.entry.path, context)
      return extensionAll(api, context)
    },
    verify: (rows) => {
      if (rows.some((r) => String(identity(r, context.schema)) === String(id)))
        throw new ReadbackError(['插件记录删除'])
    },
  })
}
