import { isRecord, type RecordData, XboardApi } from '@/api/client'
import { canonical, equivalent, pick, ReadbackError } from '@/domain/records'
import { verifiedMutation } from '@/domain/mutation'
import { matchesRequestText, requestValue } from '@/domain/request-text'
interface ResourceContract {
  path: string
  save: string
  detail?: string
}
export async function saveResource(
  api: XboardApi,
  contract: ResourceContract,
  original: RecordData,
  values: RecordData,
) {
  const before = await api.list(contract.path)
  const detail = async (row: RecordData) => {
    if (!contract.detail) return row
    const data = await api.admin(contract.detail + '?id=' + encodeURIComponent(String(row.id)))
    if (!isRecord(data)) throw Error('详情响应格式不匹配')
    return data
  }
  if (original.id != null) {
    const row = before.find((r) => r.id === original.id)
    if (!row) throw Error('记录已不存在')
    const fresh = await detail(row)
    if (equivalent(pick(original, Object.keys(values)), fresh).length)
      throw Error('记录已变更，请重新加载后编辑')
  }
  return verifiedMutation({
    write: () =>
      api.admin(contract.save, { ...(original.id != null ? { id: original.id } : {}), ...values }),
    read: async () => {
      const rows = await api.list(contract.path)
      if (original.id != null) {
        const row = rows.find((r) => r.id === original.id)
        if (!row) throw new ReadbackError(['记录不存在'])
        return detail(row)
      }
      const candidates = rows.filter((r) => !before.some((b) => b.id === r.id))
      if (candidates.length !== 1) throw new ReadbackError(['无法唯一确认新增记录'])
      return detail(candidates[0])
    },
    verify: (saved) => {
      const expected = { ...values }
      if (
        contract.path === 'server/group/fetch' &&
        typeof values.name === 'string' &&
        matchesRequestText(values.name, saved.name)
      )
        expected.name = saved.name
      const diff = equivalent(expected, saved).filter(
        (key) =>
          contract.path !== 'server/route/fetch' ||
          !['remarks', 'match', 'action_value'].includes(key) ||
          canonical(requestValue(expected[key])) !== canonical(saved[key]),
      )
      if (diff.length) throw new ReadbackError(diff)
    },
  })
}
export async function removeResource(
  api: XboardApi,
  paths: { list: string; drop: string },
  id: unknown,
) {
  return verifiedMutation({
    write: () => api.admin(paths.drop, { id }),
    read: () => api.list(paths.list),
    verify: (rows) => {
      if (rows.some((r) => r.id === id)) throw new ReadbackError(['记录仍然存在'])
    },
  })
}
