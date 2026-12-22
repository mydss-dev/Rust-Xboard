import { ApiError, type RecordData, type XboardApi } from '@/api/client'
import { canonical } from '@/domain/records'
import { ReviewRequiredError } from '@/domain/mutation'
import { userExportPayload, type UserExportScope } from '@/domain/user-operations'

type BanRow = { id: number; email: string; banned: boolean; admin: boolean; staff: boolean }
const flag = (value: unknown) => {
  if (![true, false, 0, 1, '0', '1'].includes(value as never))
    throw Error('账号权限或状态不完整，无法封禁')
  return value === true || value === 1 || value === '1'
}
async function readScope(api: XboardApi, scope: RecordData, actorEmail: string) {
  if (!actorEmail) throw Error('当前管理员身份未读取，请重新登录')
  const filter =
    scope.scope === 'selected' ? [{ id: 'id', value: scope.user_ids }] : (scope.filter ?? [])
  const rows: BanRow[] = []
  let total = -1
  for (let page = 1; ; page++) {
    const result = await api.paged('user', {
      current: page,
      pageSize: 100,
      filter,
      sort: [{ id: 'id', desc: false }],
    })
    if (result.total > 500) throw Error('批量封禁最多500位，请缩小筛选或选择用户')
    if (total !== -1 && result.total !== total) throw Error('用户范围已变化，请重新读取范围')
    total = result.total
    for (const r of result.data) {
      const id = Number(r.id)
      if (
        !Number.isSafeInteger(id) ||
        id < 1 ||
        typeof r.email !== 'string' ||
        rows.some((row) => row.id === id)
      )
        throw Error('用户清单不完整或重复，请重新读取范围')
      const row = {
        id,
        email: r.email,
        banned: flag(r.banned),
        admin: flag(r.is_admin),
        staff: flag(r.is_staff),
      }
      rows.push(row)
    }
    if (rows.length === total) break
    if (!result.data.length || page >= 5) throw Error('用户清单读取不完整，请重新读取范围')
  }
  if (
    scope.scope === 'selected' &&
    canonical(rows.map((r) => r.id).sort((a, b) => a - b)) !== canonical(scope.user_ids)
  )
    throw Error('部分选中用户已不存在，请重新选择')
  return rows.sort((a, b) => a.id - b.id)
}
export async function previewUserBan(
  api: XboardApi,
  scope: UserExportScope,
  filters: RecordData[],
  ids: number[],
  actorEmail: string,
) {
  const request = userExportPayload(scope, filters, ids)
  const rows = await readScope(api, request, actorEmail)
  // Raw email and permission snapshot stays within the dialog, never Query/storage.
  return {
    scope: request,
    rows,
    count: rows.length,
    eligible: rows.filter((r) => !r.banned).length,
  }
}
export type BanPreview = Awaited<ReturnType<typeof previewUserBan>>
export const banPreviewRows = (preview: BanPreview) =>
  preview.rows.map((r) => ({ id: r.id, email: r.email, banned: r.banned }))
export async function banUsers(api: XboardApi, preview: BanPreview, actorEmail: string) {
  const fresh = await readScope(api, preview.scope, actorEmail)
  if (canonical(fresh) !== canonical(preview.rows))
    throw Error('账号范围、权限或状态已变化，请核对更新后的范围')
  if (!preview.eligible) throw Error('范围内用户均已封禁，无需重复提交')
  // Freeze the reviewed cohort. New users matching a filter are never silently added.
  const ids = fresh.map((r) => r.id)
  try {
    if ((await api.admin('user/ban', { scope: 'selected', user_ids: ids })) !== true)
      throw Error('ack')
    const after = await readScope(api, { scope: 'selected', user_ids: ids }, actorEmail)
    if (
      after.length !== fresh.length ||
      after.some((r, i) => !r.banned || r.id !== fresh[i].id || r.email !== fresh[i].email)
    )
      throw Error('readback')
    return after.length
  } catch (error) {
    // Backend failures may happen after a write; never auto-retry a bulk operation.
    if (error instanceof ApiError && error.status >= 400 && error.status < 500 && !error.uncertain)
      throw new ApiError('后端拒绝封禁，请检查权限和输入', error.status)
    throw new ReviewRequiredError(
      Error('封禁结果未完整核对，请按已选ID查询实际状态，勿重复整批提交'),
    )
  }
}
