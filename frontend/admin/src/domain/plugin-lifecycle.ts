import { type RecordData, type XboardApi } from '@/api/client'
import { canonical, pick, ReadbackError } from '@/domain/records'
import { pluginValues } from '@/domain/plugin'
import { ReviewRequiredError } from '@/domain/mutation'
import { lifecycleCode, pluginDirectory } from '@/domain/plugin-package'

const keys = [
  'code',
  'name',
  'version',
  'description',
  'author',
  'type',
  'is_installed',
  'is_enabled',
  'is_protected',
  'can_be_deleted',
  'need_upgrade',
]
const summary = (p: RecordData) => pick(p, keys)
async function snapshot(api: XboardApi) {
  const rows = await api.list('plugin/getPlugins'),
    codes = new Set<string>(),
    dirs = new Set<string>()
  for (const p of rows) {
    const code = lifecycleCode(p.code),
      dir = pluginDirectory(code).toLowerCase()
    if (codes.has(code) || dirs.has(dir)) throw Error('插件标识或目录重复，停止操作')
    codes.add(code)
    dirs.add(dir)
    if (
      typeof p.version !== 'string' ||
      !p.version ||
      ['is_installed', 'is_enabled', 'is_protected', 'can_be_deleted', 'need_upgrade'].some(
        (k) => typeof p[k] !== 'boolean',
      ) ||
      (p.is_enabled && !p.is_installed)
    )
      throw Error('插件状态信息不完整，请刷新核对')
  }
  return rows.sort((a, b) => String(a.code).localeCompare(String(b.code)))
}
function target(rows: RecordData[], original: RecordData) {
  const p = rows.find((r) => r.code === lifecycleCode(original.code))
  if (!p || canonical(summary(p)) !== canonical(summary(original)))
    throw Error('插件状态、版本或权限已变化，请刷新')
  return p
}
function others(before: RecordData[], after: RecordData[], code: string) {
  if (
    canonical(before.filter((p) => p.code !== code)) !==
    canonical(after.filter((p) => p.code !== code))
  )
    throw new ReadbackError(['其他插件完整数据'])
}
function preservedConfig(before: RecordData, after: RecordData) {
  const a = before.config,
    b = after.config
  if (a === undefined || (Array.isArray(a) && a.length === 0)) return
  if (
    !a ||
    typeof a !== 'object' ||
    Array.isArray(a) ||
    !b ||
    typeof b !== 'object' ||
    Array.isArray(b)
  )
    throw new ReadbackError(['插件配置结构'])
  const old = pluginValues(a as RecordData),
    current = pluginValues(b as RecordData)
  if (canonical(old) !== canonical(pick(current, Object.keys(old))))
    throw new ReadbackError(['原插件配置值'])
}
// Controller catches post-migration/file-copy failures as HTTP400 too. Once dispatched,
// ANY failed response requires manual readback; never infer that nothing happened.
async function mutate(
  api: XboardApi,
  path: string,
  payload: RecordData,
  verify: (rows: RecordData[]) => void,
) {
  try {
    const ack = await api.admin(path, payload, { envelope: true })
    if (ack && typeof ack === 'object' && (ack as RecordData).data === false)
      throw Error('后端未确认成功')
    const rows = await snapshot(api)
    verify(rows)
    return rows.map(summary)
  } catch (e) {
    throw e instanceof ReadbackError ? e : new ReviewRequiredError(e)
  }
}
export async function upgradePlugin(api: XboardApi, original: RecordData) {
  const before = await snapshot(api),
    p = target(before, original)
  if (!p.is_installed || !p.need_upgrade) throw Error('插件未安装或没有待升级版本')
  // API exposes local file version and need_upgrade, never the database version.
  return mutate(api, 'plugin/upgrade', { code: p.code }, (rows) => {
    const saved = rows.find((r) => r.code === p.code)
    if (
      !saved ||
      saved.version !== p.version ||
      saved.type !== p.type ||
      !saved.is_installed ||
      !saved.is_enabled ||
      saved.need_upgrade ||
      saved.is_protected !== p.is_protected ||
      saved.can_be_deleted !== p.can_be_deleted
    )
      throw new ReadbackError(['升级版本、待升级标记和启用状态'])
    preservedConfig(p, saved)
    others(before, rows, String(p.code))
  })
}
