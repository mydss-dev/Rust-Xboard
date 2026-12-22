import { isRecord, type RecordData, XboardApi } from '@/api/client'
import { canonical, ReadbackError } from '@/domain/records'
import { verifiedMutation, ReviewRequiredError } from '@/domain/mutation'
import { schemaSignature } from '@/domain/dynamic'
import { pick } from '@/domain/records'
import { requestValue } from '@/domain/request-text'
export async function pluginSummaries(api: XboardApi) {
  return (await api.list('plugin/getPlugins')).map((p) =>
    pick(p, [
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
    ]),
  )
}
export function pluginValues(config: RecordData): RecordData {
  return Object.fromEntries(
    Object.entries(config)
      .filter(([, v]) => isRecord(v))
      .map(([key, v]) => [key, (v as RecordData).value]),
  )
}
export function pluginPayload(source: RecordData, changes: RecordData): RecordData {
  const values = pluginValues(source)
  for (const key of Object.keys(changes))
    if (!Object.hasOwn(values, key)) throw Error('未知插件配置项：' + key)
  return { ...values, ...changes }
}
export async function pluginConfig(api: XboardApi, code: string): Promise<RecordData> {
  const result = await api.admin('plugin/config?code=' + encodeURIComponent(code))
  if (Array.isArray(result) && result.length === 0) return {}
  if (!isRecord(result)) throw Error('插件配置格式不匹配')
  return result
}
export async function savePluginConfig(
  api: XboardApi,
  code: string,
  source: RecordData,
  changes: RecordData,
) {
  const plugin = (await pluginSummaries(api)).find((p) => p.code === code)
  if (!plugin?.is_installed) throw Error('插件已未安装，请刷新列表')
  const fresh = await pluginConfig(api, code)
  if (
    canonical(pluginValues(fresh)) !== canonical(pluginValues(source)) ||
    schemaSignature(fresh) !== schemaSignature(source)
  )
    throw Error('插件配置已变化，请重新加载后保存')
  const payload = pluginPayload(source, changes)
  return verifiedMutation({
    write: () => api.admin('plugin/config', { code, config: payload }, { envelope: true }),
    read: () => pluginConfig(api, code),
    verify: (saved) => {
      const after = pluginValues(saved)
      if (
        canonical(after) !== canonical(payload) &&
        canonical(after) !== canonical(requestValue(payload))
      )
        throw new ReadbackError(['插件配置'])
    },
  })
}
export async function changePluginState(
  api: XboardApi,
  original: RecordData,
  kind: 'enable' | 'disable' | 'install' | 'uninstall',
) {
  const code = original.code,
    fresh = (await pluginSummaries(api)).find((p) => p.code === code)
  if (!fresh) throw Error('插件已不存在，请刷新')
  for (const key of ['is_installed', 'is_enabled', 'is_protected', 'version'])
    if (canonical(fresh[key]) !== canonical(original[key]))
      throw Error('插件状态或版本已变化，请刷新')
  if (kind === 'install' && fresh.is_installed) throw Error('插件已安装')
  if (kind !== 'install' && !fresh.is_installed) throw Error('插件未安装')
  if (kind === 'uninstall' && fresh.is_enabled) throw Error('请先关闭插件后再卸载')
  if ((kind === 'enable' && fresh.is_enabled) || (kind === 'disable' && !fresh.is_enabled))
    throw Error('插件已处于目标状态')
  return verifiedMutation({
    write: async () => {
      try {
        const result = await api.admin('plugin/' + kind, { code }, { envelope: true })
        if (isRecord(result) && result.data === false) throw Error('后端未确认成功')
        return result
      } catch (error) {
        // PluginManager may have run hooks/migrations before a controller HTTP400.
        throw new ReviewRequiredError(error)
      }
    },
    read: () => pluginSummaries(api),
    verify: (rows) => {
      const row = rows.find((p) => p.code === code)
      if (!row) throw new ReadbackError(['未找到插件'])
      const key = kind === 'enable' || kind === 'disable' ? 'is_enabled' : 'is_installed',
        expected = kind === 'enable' || kind === 'install'
      if (row[key] !== expected) throw new ReadbackError(['插件状态'])
    },
  })
}
