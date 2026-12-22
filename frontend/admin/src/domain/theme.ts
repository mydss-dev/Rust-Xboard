import { isRecord, type RecordData, type XboardApi } from '@/api/client'
import { canonical, ReadbackError } from '@/domain/records'
import { configObject, dynamicChanges, schemaSignature } from '@/domain/dynamic'
import { verifiedMutation } from '@/domain/mutation'
import { requestValue } from '@/domain/request-text'

export const themeId = (value: unknown) => {
  if (typeof value !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(value))
    throw Error('主题目录名无效')
  return value
}
export interface ThemeRow {
  id: string
  name: string
  description: string
  version: string
  isSystem: boolean
  canDelete: boolean
  schema: RecordData
}
export function parseThemeList(value: unknown) {
  if (!isRecord(value) || typeof value.active !== 'string') throw Error('主题列表响应格式不匹配')
  const themes = configObject(value.themes),
    rows: ThemeRow[] = Object.entries(themes).map(([id, raw]) => {
      themeId(id)
      if (
        !isRecord(raw) ||
        !Array.isArray(raw.configs) ||
        typeof raw.is_system !== 'boolean' ||
        typeof raw.can_delete !== 'boolean'
      )
        throw Error('主题定义格式不匹配')
      const schema: RecordData = {}
      for (const f of raw.configs) {
        if (
          !isRecord(f) ||
          typeof f.field_name !== 'string' ||
          !f.field_name ||
          Object.hasOwn(schema, f.field_name)
        )
          throw Error('主题配置字段无效或重复')
        schema[f.field_name] = {
          type: f.field_type ?? 'input',
          label: f.label ?? f.field_name,
          description: f.placeholder ?? f.description,
          options: f.select_options ?? f.options,
          value: f.default_value ?? '',
          default_value: f.default_value ?? '',
          required: f.required === true,
        }
      }
      return {
        id,
        name: typeof raw.name === 'string' ? raw.name : id,
        description: typeof raw.description === 'string' ? raw.description : '',
        version: typeof raw.version === 'string' ? raw.version : '—',
        isSystem: raw.is_system,
        canDelete: raw.can_delete,
        schema,
      }
    })
  return { active: value.active, rows }
}
export async function themeList(api: XboardApi, signal?: AbortSignal) {
  return parseThemeList(await api.admin('theme/getThemes', undefined, { signal }))
}
export function themeSummaries(list: Awaited<ReturnType<typeof themeList>>) {
  return {
    active: list.active,
    rows: list.rows.map(({ schema, ...row }) => ({
      ...row,
      fieldCount: Object.keys(schema).length,
    })),
  }
}
export type ThemeSummary = ReturnType<typeof themeSummaries>['rows'][number]
export async function findTheme(api: XboardApi, summary: ThemeSummary) {
  const list = await themeList(api),
    row = list.rows.find((r) => r.id === summary.id)
  if (
    !row ||
    row.version !== summary.version ||
    row.isSystem !== summary.isSystem ||
    row.canDelete !== summary.canDelete
  )
    throw Error('主题版本或保护状态已变化，请刷新')
  return { list, row }
}
export function themeSchema(row: ThemeRow, values: RecordData) {
  return Object.fromEntries(
    Object.entries(row.schema).map(([key, meta]) => [
      key,
      {
        ...(meta as RecordData),
        value: Object.hasOwn(values, key) ? values[key] : (meta as RecordData).value,
      },
    ]),
  )
}
export async function themeConfig(api: XboardApi, id: string, signal?: AbortSignal) {
  // The backend can initialize missing defaults here: this is deliberately NOT mutating:false.
  return configObject(await api.admin('theme/getThemeConfig', { name: themeId(id) }, { signal }))
}
function sameTheme(a: ThemeRow, b: ThemeRow) {
  return (
    a.id === b.id &&
    a.version === b.version &&
    a.isSystem === b.isSystem &&
    a.canDelete === b.canDelete &&
    schemaSignature(a.schema) === schemaSignature(b.schema)
  )
}
async function freshTheme(api: XboardApi, source: ThemeRow) {
  const list = await themeList(api),
    found = list.rows.find((r) => r.id === source.id)
  if (!found || !sameTheme(source, found)) throw Error('主题版本、定义或保护状态已变化，请刷新')
  return { list, row: found }
}
export async function saveTheme(
  api: XboardApi,
  row: ThemeRow,
  source: RecordData,
  draft: RecordData,
) {
  const changes = dynamicChanges(themeSchema(row, source), source, draft)
  if (!Object.keys(changes).length) throw Error('没有修改项')
  await freshTheme(api, row)
  const latest = await themeConfig(api, row.id)
  if (canonical(source) !== canonical(latest)) throw Error('主题配置已被其他操作修改，请重新加载')
  return verifiedMutation({
    write: () => api.admin('theme/saveThemeConfig', { name: row.id, config: changes }),
    read: () => themeConfig(api, row.id),
    verify: (saved) => {
      const expected = { ...latest, ...changes }
      const normalized = { ...latest, ...(requestValue(changes) as RecordData) }
      if (canonical(expected) !== canonical(saved) && canonical(normalized) !== canonical(saved))
        throw new ReadbackError(['主题完整配置（含未展示字段）'])
    },
  })
}
export function assertThemeRemovable(row: ThemeRow, active: string) {
  if (
    row.isSystem ||
    !row.canDelete ||
    row.id === active ||
    ['xboard', 'v2board'].includes(row.id.toLowerCase())
  )
    throw Error('系统主题、当前主题或受保护主题不能删除')
}
export async function removeTheme(api: XboardApi, row: ThemeRow) {
  const { list } = await freshTheme(api, row)
  assertThemeRemovable(row, list.active)
  return verifiedMutation({
    write: () => api.admin('theme/delete', { name: row.id }),
    read: () => themeList(api),
    verify: (saved) => {
      if (saved.active !== list.active || saved.rows.some((r) => r.id === row.id))
        throw new ReadbackError(['主题删除/当前主题'])
      for (const before of list.rows.filter((r) => r.id !== row.id)) {
        const after = saved.rows.find((r) => r.id === before.id)
        if (!after || !sameTheme(before, after)) throw new ReadbackError(['其他主题'])
      }
    },
  })
}
export async function switchTheme(api: XboardApi, row: ThemeRow, active: string) {
  const { list } = await freshTheme(api, row)
  if (list.active !== active) throw Error('当前主题已被其他操作切换，请刷新')
  if (active === row.id) throw Error('已经是当前主题')
  const cfg = await api.admin('config/fetch')
  if (!isRecord(cfg) || !isRecord(cfg.frontend) || cfg.frontend.frontend_theme !== active)
    throw Error('主题与系统配置状态不一致，请先核对')
  return verifiedMutation({
    write: () => api.admin('config/save', { frontend_theme: row.id }),
    read: async () => ({ list: await themeList(api), config: await api.admin('config/fetch') }),
    verify: (result) => {
      if (
        result.list.active !== row.id ||
        !isRecord(result.config) ||
        !isRecord(result.config.frontend) ||
        result.config.frontend.frontend_theme !== row.id
      )
        throw new ReadbackError(['用户端主题配置'])
      const target = result.list.rows.find((r) => r.id === row.id)
      if (
        !target ||
        target.version !== row.version ||
        schemaSignature(target.schema) !== schemaSignature(row.schema)
      )
        throw new ReadbackError(['目标主题版本/定义'])
      const before = structuredClone(cfg),
        after = structuredClone(result.config)
      delete (before.frontend as RecordData).frontend_theme
      delete (after.frontend as RecordData).frontend_theme
      if (canonical(before) !== canonical(after)) throw new ReadbackError(['其他系统配置'])
    },
  })
}
export interface ThemePackage {
  name: string
  version: string
  entryCount: number
  expandedBytes: number
  schema: RecordData
}
export async function uploadTheme(api: XboardApi, file: File, pack: ThemePackage) {
  const before = await themeList(api)
  const existing = before.rows.find((r) => r.id.toLowerCase() === pack.name.toLowerCase())
  if (['xboard', 'v2board'].includes(pack.name.toLowerCase()) || existing?.isSystem)
    throw Error('不能覆盖系统主题')
  if (existing && existing.id !== pack.name) throw Error('主题目录名大小写与已有主题不一致')
  const previous = existing ? await themeConfig(api, existing.id) : null
  const data = new FormData()
  data.append('file', file)
  const result = await verifiedMutation({
    write: () => api.admin('theme/upload', data),
    read: async () => ({
      list: await themeList(api),
      config: existing ? await themeConfig(api, pack.name) : null,
    }),
    verify: ({ list: saved, config }) => {
      const added = saved.rows.find((r) => r.id === pack.name)
      if (
        !added ||
        added.version !== pack.version ||
        added.isSystem ||
        schemaSignature(added.schema) !== schemaSignature(pack.schema) ||
        saved.active !== before.active
      )
        throw new ReadbackError(['上传主题/当前主题'])
      for (const r of before.rows) {
        if (r.id === pack.name) continue
        const found = saved.rows.find((a) => a.id === r.id)
        if (!found || !sameTheme(r, found)) throw new ReadbackError(['已有主题'])
      }
      if (previous) {
        const defaults = Object.fromEntries(
          Object.entries(pack.schema).map(([key, meta]) => [
            key,
            (meta as RecordData).default_value,
          ]),
        )
        if (canonical({ ...defaults, ...previous }) !== canonical(config))
          throw new ReadbackError(['升级后的主题配置'])
      }
    },
  })
  return result.list
}
