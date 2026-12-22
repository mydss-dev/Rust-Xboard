import { ApiError, type RecordData, XboardApi } from '@/api/client'
import { ReviewRequiredError } from '@/domain/mutation'
import { equivalent } from '@/domain/records'
import { userDetail, userPayload } from '@/domain/user'
import { checkedUserFilters } from '@/domain/user-filters'

export async function changeUserPassword(api: XboardApi, original: RecordData, password: string) {
  if (Array.from(password).length < 8) throw Error('密码至少 8 位')
  const latest = await userDetail(api, original.id)
  if (equivalent({ email: original.email, invite_user_id: original.invite_user_id }, latest).length)
    throw Error('用户身份或邀请关系已变化，请重新打开详情')
  const payload = { ...userPayload(latest, {}), password }
  try {
    if ((await api.admin('user/update', payload)) !== true)
      throw new ReviewRequiredError(Error('后端未明确确认改密结果，请先验证新密码再操作'))
  } catch (error) {
    // A backend validation response can echo input; never retain it in form feedback.
    if (error instanceof ReviewRequiredError) throw error
    const status = error instanceof ApiError ? error.status : 0
    if (!(error instanceof ApiError) || error.uncertain || status < 400 || status >= 500)
      throw new ReviewRequiredError(Error('请求未完成，改密结果未知，请先验证新密码再操作'))
    throw new ApiError(
      status === 422 ? '密码修改未通过校验，请检查后重新输入' : '密码修改失败，请重新输入后再试',
      status,
    )
  }
}

export const userCsvHeaders = [
  '邮箱',
  '余额',
  '推广佣金',
  '总流量',
  '剩余流量',
  '套餐到期时间',
  '订阅计划',
  '订阅地址',
]
export type UserExportScope = 'filtered' | 'all' | 'selected'
export function userExportPayload(
  scope: UserExportScope,
  filters: RecordData[],
  selectedIds: number[] = [],
): RecordData {
  if (!['filtered', 'all', 'selected'].includes(scope)) throw Error('导出范围无效')
  if (scope === 'selected') {
    if (
      !selectedIds.length ||
      selectedIds.length > 500 ||
      new Set(selectedIds).size !== selectedIds.length ||
      selectedIds.some((id) => !Number.isSafeInteger(id) || id < 1)
    )
      throw Error('请选择1–500个不同的有效用户ID')
    return { scope: 'selected', user_ids: [...selectedIds].sort((a, b) => a - b) }
  }
  // Only applied list filters are allowed; never send pagination or selected IDs.
  const filter = checkedUserFilters(filters)
  return scope === 'all' ? { scope: 'all' } : { scope: 'filtered', filter }
}

export function parseUserCsv(input: string): string[][] {
  const text = input.replace(/^\uFEFF/, ''),
    rows: string[][] = []
  let row: string[] = [],
    cell = '',
    quoted = false,
    closed = false,
    touched = false
  function endCell() {
    row.push(cell)
    cell = ''
    closed = false
  }
  function endRow() {
    endCell()
    rows.push(row)
    row = []
    touched = false
  }
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"'
          i++
        } else {
          quoted = false
          closed = true
        }
      } else cell += ch
      continue
    }
    if (ch === ',') {
      endCell()
      touched = true
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      endRow()
    } else if (ch === '"' && cell === '' && !closed) {
      quoted = true
      touched = true
    } else {
      if (ch === '"' || closed) throw Error('CSV引号格式不完整，未下载文件')
      cell += ch
      touched = true
    }
  }
  if (quoted) throw Error('CSV文件不完整，未下载文件')
  if (touched || row.length || closed) endRow()
  if (!rows.length || rows[0].join('\0') !== userCsvHeaders.join('\0'))
    throw Error('CSV列名与用户导出契约不匹配，未下载文件')
  if (rows.some((r) => r.length !== userCsvHeaders.length)) throw Error('CSV列数不一致，未下载文件')
  return rows
}

export async function exportUserCsv(
  api: XboardApi,
  scope: UserExportScope,
  filters: RecordData[],
  selectedIds: number[] = [],
) {
  const payload = userExportPayload(scope, filters, selectedIds)
  // The controller can skip rows on conversion errors; compare actual returned count.
  const expected = await api.paged('user', {
    current: 1,
    pageSize: scope === 'selected' ? 500 : 1,
    filter: scope === 'selected' ? [{ id: 'id', value: payload.user_ids }] : (payload.filter ?? []),
  })
  if (
    scope === 'selected' &&
    (expected.total !== selectedIds.length ||
      expected.data.length !== selectedIds.length ||
      selectedIds.some((id) => !expected.data.some((r) => r.id === id)) ||
      expected.data.some((r) => typeof r.email !== 'string'))
  )
    throw Error('选中用户已不存在或读取不完整，请重新选择')
  let file: Blob
  try {
    file = await api.csv('user/dumpCSV', payload)
  } catch (error) {
    throw new ApiError(
      '用户导出失败，请检查连接或权限后重试',
      error instanceof ApiError ? error.status : 0,
    )
  }
  const rows = parseUserCsv(await file.text()),
    count = rows.length - 1
  if (count !== expected.total)
    throw Error(
      `导出返回 ${count} 条，查询为 ${expected.total} 条。数据可能变化或导出遗漏，请刷新后重试`,
    )
  const actual = rows.slice(1).map((r) => r[0])
  if (
    scope !== 'selected' &&
    (actual.some((email) => !email.trim()) || new Set(actual).size !== actual.length)
  )
    throw Error('导出邮箱缺失或重复，未下载文件，请重新查询后重试')
  if (scope === 'selected') {
    const emails = expected.data.map((r) => String(r.email))
    if (
      new Set(actual).size !== actual.length ||
      actual.some((email) => !emails.includes(email)) ||
      emails.some((email) => !actual.includes(email))
    )
      throw Error('导出邮箱与选中用户不一致，未下载文件')
  }
  const safe =
    rows
      .map((row) =>
        row
          .map((cell) => {
            const value =
              /^[\s\uFEFF]*[=+\-@]/.test(cell) || /^[\t\r]/.test(cell) ? "'" + cell : cell
            return '"' + value.replaceAll('"', '""') + '"'
          })
          .join(','),
      )
      .join('\r\n') + '\r\n'
  return { blob: new Blob(['\uFEFF', safe], { type: 'text/csv;charset=utf-8' }), count }
}
