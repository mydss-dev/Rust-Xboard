import { couponCopy } from '@/domain/business-copy'
import { pagination, type RecordData, type XboardApi } from '@/api/client'
import {
  couponRecord,
  couponKeys,
  couponEnabled,
  toggleCoupon,
  removeCoupon,
} from '@/domain/coupon'
import { canonical, pick } from '@/domain/records'

export type CouponBulkAction = 'enable' | 'disable' | 'delete'
export const couponBulkLabels = {
  enable: couponCopy.allow,
  disable: couponCopy.pause,
  delete: '删除',
} as const
export function couponSelectionIds(ids: readonly number[]) {
  if (
    !ids.length ||
    ids.length > 500 ||
    new Set(ids).size !== ids.length ||
    ids.some((id) => !Number.isSafeInteger(id) || id < 1)
  )
    throw Error('请选择1至500张不同的优惠券')
  return [...ids].sort((a, b) => a - b)
}
export async function selectedCoupons(
  api: XboardApi,
  ids: readonly number[],
  signal?: AbortSignal,
) {
  const keys = couponSelectionIds(ids),
    rows: RecordData[] = []
  for (let start = 0; start < keys.length; start += 100) {
    const chunk = keys.slice(start, start + 100)
    const result = pagination(
      await api.admin(
        'coupon/fetch',
        {
          current: 1,
          pageSize: 100,
          filter: [{ id: 'id', value: chunk }],
        },
        { mutating: false, signal },
      ),
    )
    const found = result.data.map(couponRecord)
    if (
      result.total !== chunk.length ||
      found.length !== chunk.length ||
      new Set(found.map((r) => r.id)).size !== chunk.length ||
      found.some((r) => !chunk.includes(Number(r.id)))
    )
      throw Error('所选优惠券已不存在或读取不完整，请刷新后重新选择')
    rows.push(...found)
  }
  return rows.sort((a, b) => Number(a.id) - Number(b.id))
}
export async function previewCouponBulk(
  api: XboardApi,
  ids: readonly number[],
  action: CouponBulkAction,
  signal?: AbortSignal,
) {
  if (!Object.hasOwn(couponBulkLabels, action)) throw Error('批量操作无效')
  const rows = await selectedCoupons(api, ids, signal),
    eligible: RecordData[] = []
  const skipped = { unchanged: 0 }
  for (const row of rows) {
    if (action !== 'delete' && couponEnabled(row) === (action === 'enable')) skipped.unchanged++
    else eligible.push(row)
  }
  return { action, rows, eligible, skipped }
}
export type CouponBulkPreview = Awaited<ReturnType<typeof previewCouponBulk>>
const snapshot = (rows: RecordData[]) =>
  rows.map((row) => pick(row, ['id', ...couponKeys, 'show', 'updated_at']))
export async function applyCouponBulk(
  api: XboardApi,
  preview: CouponBulkPreview,
  onConfirmed: (id: number) => void,
) {
  if (!preview.eligible.length) throw Error('所选优惠券没有需要操作的记录')
  const fresh = await selectedCoupons(
    api,
    preview.rows.map((row) => Number(row.id)),
  )
  if (canonical(snapshot(fresh)) !== canonical(snapshot(preview.rows)))
    throw Error('优惠券规则、状态或次数已变化，请重新选择确认')
  for (const row of preview.eligible) {
    if (preview.action === 'delete') await removeCoupon(api, row)
    else await toggleCoupon(api, row)
    onConfirmed(Number(row.id))
  }
}
