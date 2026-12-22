import { type RecordData } from '@/api/client'
export const userFilterFields = [
  ['email', '邮箱', 'text'],
  ['id', '用户 ID', 'number'],
  ['plan_id', '套餐', 'plan'],
  ['transfer_enable', '总流量（GiB）', 'traffic'],
  ['total_used', '已用流量（GiB）', 'traffic'],
  ['device_limit', '设备数量限制', 'number'],
  ['online_count', '在线设备数', 'number'],
  ['expired_at', '到期时间', 'date'],
  ['uuid', 'UUID', 'text'],
  ['token', '订阅Token', 'text'],
  ['banned', '账号状态', 'flag'],
  ['remarks', '备注', 'text'],
  ['invite_user.email', '邀请人邮箱', 'text'],
  ['invite_user_id', '邀请人 ID', 'number'],
  ['is_admin', '管理员', 'flag'],
  ['is_staff', '员工', 'flag'],
] as const
export const filterOperators = [
  ['eq', '等于'],
  ['gt', '大于'],
  ['gte', '大于等于'],
  ['lt', '小于'],
  ['lte', '小于等于'],
  ['like', '包含'],
  ['notlike', '不包含'],
  ['null', '未设置'],
  ['notnull', '已设置'],
] as const
export interface UserCondition {
  field: string
  operator: string
  value: string
  logic: 'and' | 'or'
}
export function userConditionsQuery(conditions: UserCondition[]): RecordData[] {
  return conditions.map((c, index) => {
    const spec = userFilterFields.find(([field]) => field === c.field)
    if (
      !spec ||
      !filterOperators.some(([op]) => op === c.operator) ||
      !['and', 'or'].includes(c.logic)
    )
      throw Error('筛选条件无效')
    let value = c.value.trim()
    if (!['null', 'notnull'].includes(c.operator)) {
      if (!value) throw Error(spec[1] + '需要填写筛选值')
      if (['number', 'traffic', 'plan', 'flag'].includes(spec[2])) {
        if (!Number.isFinite(Number(value)) || Number(value) < 0)
          throw Error(spec[1] + '需要非负数')
        const n = spec[2] === 'traffic' ? Math.round(Number(value) * 1073741824) : Number(value)
        if (!Number.isSafeInteger(n)) throw Error(spec[1] + '超出整数范围')
        if (spec[2] === 'flag' && ![0, 1].includes(n)) throw Error('请选择有效状态')
        value = String(n)
      } else if (spec[2] === 'date') {
        const n = new Date(value).getTime() / 1000
        if (!Number.isSafeInteger(n)) throw Error('请选择有效日期')
        value = String(n)
      }
    } else value = ''
    return { id: c.field, value: c.operator + ':' + value, logic: index === 0 ? 'and' : c.logic }
  })
}
export function checkedUserFilters(filters: RecordData[]): RecordData[] {
  return filters.map((f) => {
    if (
      !userFilterFields.some(([key]) => key === f.id) ||
      (!Array.isArray(f.value) && typeof f.value !== 'string') ||
      (f.logic != null && !['and', 'or'].includes(String(f.logic)))
    )
      throw Error('用户筛选格式不匹配')
    return { id: f.id, value: f.value, ...(f.logic != null ? { logic: f.logic } : {}) }
  })
}
