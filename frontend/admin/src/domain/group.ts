import { type RecordData, XboardApi } from '@/api/client'
import { removeResource } from '@/domain/resource'
export function sortGroups(rows: RecordData[]) {
  return [...rows].sort((a, b) => {
    if (a.id == null || b.id == null) return a.id == null ? (b.id == null ? 0 : 1) : -1
    return Number(b.id) - Number(a.id)
  })
}
export async function removeGroup(api: XboardApi, original: RecordData) {
  const groups = await api.list('server/group/fetch'),
    fresh = groups.find((g) => g.id === original.id)
  if (!fresh || fresh.name !== original.name) throw Error('权限组已变化，请刷新')
  const nodes = await api.list('server/manage/getNodes')
  if (
    nodes.some(
      (n) =>
        Array.isArray(n.group_ids) && n.group_ids.some((id) => String(id) === String(original.id)),
    )
  )
    throw Error('该组已被节点引用，无法删除')
  const plans = await api.list('plan/fetch')
  if (plans.some((p) => Number(p.group_id) === Number(original.id)))
    throw Error('该组已被套餐引用，无法删除')
  const users = await api.paged('user', {
    current: 1,
    pageSize: 1,
    filter: [{ id: 'group_id', value: 'eq:' + original.id }],
  })
  if (users.total) throw Error('该组已被用户引用，无法删除')
  return removeResource(api, { list: 'server/group/fetch', drop: 'server/group/drop' }, original.id)
}
