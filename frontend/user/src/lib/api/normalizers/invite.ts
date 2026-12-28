import type { InviteStat } from '@/lib/api/types'
export type RawInviteCode = {
  code: string
  pv?: number
  status: boolean | number
  created_at: number
}

type RawCommissionRecord = {
  id?: string | number
  trade_no?: string
  title?: string
  type?: string | number
  status?: string | number | boolean
  amount?: number
  get_amount?: number
  created_at?: number
  updated_at?: number
}

export type RawInviteFetchData = {
  codes?: RawInviteCode[]
  stat?: [number?, number?, number?, number?, number?]
  records?: RawCommissionRecord[]
  commission_logs?: RawCommissionRecord[]
  commission_log?: RawCommissionRecord[]
}

export function normalizeInviteCode(item: RawInviteCode) {
  return {
    code: item.code,
    pv: Number.isSafeInteger(item.pv) && item.pv! >= 0 ? item.pv! : null,
    status: typeof item.status === 'boolean' ? (item.status ? 1 : 0) : Number(item.status ?? 0),
    created_at: Number(item.created_at ?? 0),
  }
}

function normalizeRecordStatus(status: RawCommissionRecord['status']) {
  if(status==null)return null
  if (status === true || status === 1 || status === '1' || status === 'success' || status === 'paid') return 'success' as const
  return 'pending' as const
}

function normalizeRecordType(type: RawCommissionRecord['type']) {
  if (type === 'withdraw' || type === 1 || type === '1') return 'withdraw' as const
  if (type === 'transfer' || type === 2 || type === '2') return 'transfer' as const
  return 'commission' as const
}

function normalizeCommissionRecord(item: RawCommissionRecord, index: number) {
  const type = normalizeRecordType(item.type)
  const amount = Number(item.get_amount ?? item.amount ?? 0)
  const createdAt = Number(item.created_at ?? item.updated_at ?? 0)
  const id = item.id ?? item.trade_no ?? `${type}-${createdAt || index}`

  return {
    id: String(id),
    title: item.title || (item.trade_no ? `订单 ${item.trade_no} 返佣` : '推广佣金记录'),
    amount,
    created_at: createdAt,
    type,
    status: normalizeRecordStatus(item.status),
  }
}

export function sortInviteCodes<T extends { created_at: number }>(codes: T[]) {
  return [...codes].sort((a, b) => b.created_at - a.created_at)
}

function sortRecords<T extends { created_at: number }>(records: T[]) {
  return [...records].sort((a, b) => b.created_at - a.created_at)
}

export function normalizeInviteStat(data: RawInviteFetchData): InviteStat {
  const rawStat = Array.isArray(data.stat) ? data.stat : []
  const sourceRecords = [data.records,data.commission_logs,data.commission_log].find(Array.isArray)
  const rawRecords = sourceRecords ?? []

  return {
    codes: sortInviteCodes((data.codes ?? []).map(normalizeInviteCode)),
    stat: {
      invite_count: Number(rawStat[0] ?? 0),
      commission_balance: Number(rawStat[4] ?? 0),
      commission_total: Number(rawStat[1] ?? 0),
      commission_rate: Number(rawStat[3] ?? 0),
      commission_pending: Number(rawStat[2] ?? 0),
    },
    records: sortRecords(rawRecords.map(normalizeCommissionRecord)),
    recordsAvailable: Array.isArray(sourceRecords),
  }
}

export function normalizeCommissionDetails(payload: {data?:unknown;total?:unknown}, page=1, size=10){
  if(!Array.isArray(payload.data))throw new Error('佣金记录暂不可用')
  const items=payload.data.filter(item=>item&&typeof item==='object').map((item,index)=>normalizeCommissionRecord(item as RawCommissionRecord,index))
  const total=Math.max(items.length,Number(payload.total)||0)
  return {items,total,page,pages:Math.max(1,Math.ceil(total/size))}
}
