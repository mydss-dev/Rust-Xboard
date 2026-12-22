import { couponCopy } from '@/domain/business-copy'
import { type XboardApi } from '@/api/client'
import { selectedCoupons } from '@/domain/coupon-selection'
import { couponEnabled, couponAvailability } from '@/domain/coupon'
import { date } from '@/domain/format'
import { planPeriods } from '@/domain/plan'

export async function exportSelectedCoupons(
  api: XboardApi,
  ids: readonly number[],
  signal?: AbortSignal,
) {
  const rows = await selectedCoupons(api, ids, signal)
  const cells: unknown[][] = [
    [
      'ID',
      '名称',
      '优惠码',
      '优惠类型',
      '减免金额（元）',
      '减免比例（%）',
      '开启状态',
      '可用状态',
      '剩余总次数',
      '每用户次数上限',
      '开始时间',
      '结束时间',
      '套餐限制（ID）',
      '周期限制',
    ],
    ...rows.map((row) => [
      row.id,
      row.name,
      row.code,
      row.type === 1 ? '固定金额' : '按比例减免',
      row.type === 1 ? (Number(row.value) / 100).toFixed(2) : '',
      row.type === 2 ? row.value : '',
      couponEnabled(row) ? couponCopy.active : couponCopy.inactive,
      couponAvailability(row),
      row.limit_use == null ? '不限' : row.limit_use,
      row.limit_use_with_user == null ? '不限' : row.limit_use_with_user,
      date(row.started_at),
      date(row.ended_at),
      Array.isArray(row.limit_plan_ids) && row.limit_plan_ids.length
        ? row.limit_plan_ids.join('; ')
        : '全部套餐',
      Array.isArray(row.limit_period) && row.limit_period.length
        ? row.limit_period
            .map((value) => planPeriods.find(([key]) => key === value)?.[1] ?? String(value))
            .join('; ')
        : '全部周期',
    ]),
  ]
  const csv =
    cells
      .map((row) =>
        row
          .map((cell) => {
            const value = String(cell ?? '')
            return (
              '"' +
              (/^[\s\uFEFF]*[=+\-@]/.test(value) ? "'" + value : value).replaceAll('"', '""') +
              '"'
            )
          })
          .join(','),
      )
      .join('\r\n') + '\r\n'
  return { count: rows.length, blob: new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }) }
}
