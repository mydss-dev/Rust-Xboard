import { ApiError, pagination, type XboardApi } from '@/api/client'

export const reconciliationStatuses = {
  pending_refund: '待处理',
  refunded: '已标记退款',
  confirmed: '已确认收款',
} as const
export type ReconciliationStatus = keyof typeof reconciliationStatuses
export type ReconciliationTarget = Exclude<ReconciliationStatus, 'pending_refund'>
export interface ReconciliationRow {
  id: number
  order_id: number
  trade_no: string
  user_id: number
  payment_id: number
  callback_no: string
  paid_amount: number
  order_status: number
  reason: string
  status: ReconciliationStatus
  notes: string | null
  created_at: number
  updated_at: number
}

export async function fetchReconciliation(
  api: XboardApi,
  current: number,
  pageSize: number,
  status: ReconciliationStatus | '',
  signal?: AbortSignal,
) {
  const page = pagination(
    await api.admin(
      'order/reconciliation/fetch',
      {
        current,
        page_size: pageSize,
        status: status || null,
      },
      { signal, mutating: false },
    ),
  )
  const rows = page.data.map((row) => {
    if (
      ![
        'id',
        'order_id',
        'user_id',
        'payment_id',
        'paid_amount',
        'order_status',
        'created_at',
        'updated_at',
      ].every((key) => typeof row[key] === 'number' && Number.isSafeInteger(row[key])) ||
      !['trade_no', 'callback_no', 'reason', 'status'].every(
        (key) => typeof row[key] === 'string',
      ) ||
      !Object.hasOwn(reconciliationStatuses, row.status as string) ||
      !(row.notes === null || typeof row.notes === 'string')
    )
      throw new ApiError('对账记录格式异常，请核对接口响应')
    return row as unknown as ReconciliationRow
  })
  return { ...page, data: rows }
}

export async function updateReconciliation(
  api: XboardApi,
  row: ReconciliationRow,
  status: ReconciliationTarget,
) {
  if (
    !Number.isSafeInteger(row.id) ||
    row.id <= 0 ||
    row.status !== 'pending_refund' ||
    (status !== 'refunded' && status !== 'confirmed')
  ) {
    throw new ApiError('对账记录不可执行此操作，请刷新后核对')
  }
  const result = await api.admin('order/reconciliation/update', { id: row.id, status })
  if (result !== true) throw new ApiError('对账状态更新未确认，请刷新核对后再操作', 0, {}, true)
}
