import { ApiError, pagination, type RecordData, type XboardApi } from '@/api/client'
import { couponPayload, newCoupon, saveCoupon, couponRecord } from '@/domain/coupon'
import { ReviewRequiredError } from '@/domain/mutation'
import { equivalent, ReadbackError } from '@/domain/records'
export function couponBatchSeeds(
  template: RecordData,
  count: number,
  batchId = crypto.randomUUID().replaceAll('-', ''),
) {
  if (!Number.isInteger(count) || count < 1 || count > 500) throw Error('单批生成数量须为1–500')
  if (!/^[A-Za-z0-9_-]{8,36}$/.test(batchId)) throw Error('批次标识无效')
  const base = couponPayload(newCoupon(), template)
  return Array.from({ length: count }, (_, i) => ({
    ...base,
    code: 'CPN_' + batchId + '_' + String(i + 1).padStart(3, '0'),
  }))
}
export function couponGenerationSeeds(template: RecordData, count: number, batchId?: string) {
  if (!Number.isInteger(count) || count < 1 || count > 500) throw Error('生成数量须为1–500')
  if (count === 1) {
    const defaults = newCoupon()
    const code =
      template.code == null || (typeof template.code === 'string' && !template.code.trim())
        ? defaults.code
        : template.code
    return [couponPayload(defaults, { ...template, code })]
  }
  return couponBatchSeeds({ ...template, code: newCoupon().code }, count, batchId)
}
export async function createCouponBatch(
  api: XboardApi,
  seeds: RecordData[],
  onVerified: (row: RecordData) => void,
) {
  if (
    !seeds.length ||
    seeds.length > 500 ||
    new Set(seeds.map((s) => s.code)).size !== seeds.length
  )
    throw Error('批次清单无效')
  // Validate the entire proposed batch before its first write.
  for (const seed of seeds) {
    if (seed.id != null) throw Error('生成清单只能包含新优惠券')
    couponPayload(seed, {})
  }
  const rule = couponPayload(seeds[0], {})
  delete rule.code
  if (seeds.some((seed) => equivalent(rule, seed).length)) throw Error('同批优惠券规则不一致')
  const refs = [
    ...new Set(
      seeds.flatMap((s) => (Array.isArray(s.limit_plan_ids) ? s.limit_plan_ids.map(Number) : [])),
    ),
  ]
  if (refs.length) {
    const plans = await api.list('plan/fetch')
    if (refs.some((id) => !plans.some((p) => p.id === id)))
      throw Error('所选套餐已不存在，尚未创建任何券')
  }
  if (seeds.length === 1) {
    onVerified(await saveCoupon(api, seeds[0], {}))
    return
  }
  let acknowledged = false
  try {
    // The original bulk endpoint creates distinct random codes and enables them.
    // It returns CSV instead of JSON. Send one request and verify those actual codes.
    const receipt = await api.admin(
      'coupon/generate',
      { ...rule, generate_count: seeds.length },
      { response: 'text' },
    )
    acknowledged = true
    if (typeof receipt !== 'string') throw new ReadbackError(['批量生成未返回优惠码清单'])
    const csv = receipt,
      codes = [
        ...csv.matchAll(/,([A-Za-z0-9_-]{4,64}),\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\r?$/gm),
      ].map((m) => m[1])
    if (codes.length !== seeds.length || new Set(codes).size !== codes.length)
      throw new ReadbackError(['返回的优惠码数量或格式不完整'])
    for (let start = 0; start < codes.length; start += 100) {
      const chunk = codes.slice(start, start + 100),
        result = pagination(
          await api.admin(
            'coupon/fetch',
            { current: 1, pageSize: 100, filter: [{ id: 'code', value: chunk }] },
            { mutating: false },
          ),
        ),
        rows = result.data.map(couponRecord)
      if (
        result.total !== chunk.length ||
        rows.length !== chunk.length ||
        new Set(rows.map((r) => r.code)).size !== chunk.length ||
        rows.some((r) => !chunk.includes(String(r.code)))
      )
        throw new ReadbackError(['新优惠券回读不完整'])
      for (const code of chunk) {
        const row = rows.find((r) => r.code === code)!,
          expected = {
            ...rule,
            show: true,
            ...(rule.limit_period == null ? { limit_period: [] } : {}),
          }
        const diff = equivalent(expected, row)
        if (diff.length) throw new ReadbackError(diff)
        onVerified(row)
      }
    }
  } catch (error) {
    // A rejected initial POST has created no batch. A failed read after the
    // receipt, or an uncertain POST, must still prevent repeated generation.
    if (
      !acknowledged &&
      error instanceof ApiError &&
      error.status >= 400 &&
      error.status < 500 &&
      !error.uncertain
    )
      throw error
    throw new ReviewRequiredError(
      Error('生成结果尚未完整确认，请在列表按名称和创建时间核对，勿重复生成'),
    )
  }
}
export function couponBatchCsv(seeds: RecordData[], verified: RecordData[], recovery = false) {
  const rows: (string | number)[][] = [
    [
      '状态',
      '名称',
      '优惠类型',
      '金额或减免比例',
      '开始时间戳',
      '结束时间戳',
      '剩余总次数',
      '每用户次数',
      '套餐ID',
      '周期',
      '优惠码',
      '开启状态',
    ],
  ]
  const output: RecordData[] = recovery
    ? [
        ...verified,
        ...seeds.slice(verified.length).map((seed) => ({
          ...seed,
          code: seeds.length === 1 ? seed.code : '未返回，请在列表核对',
        })),
      ]
    : verified
  for (const row of output) {
    const known = verified.some((r) => r.code === row.code)
    rows.push([
      known ? '已回读确认' : '未确认，请查询',
      String(row.name),
      Number(row.type) === 1 ? '金额（元）' : '减免比例（%）',
      Number(row.type) === 1 ? (Number(row.value) / 100).toFixed(2) : String(row.value),
      String(row.started_at),
      String(row.ended_at),
      row.limit_use == null ? '不限' : String(row.limit_use),
      row.limit_use_with_user == null ? '不限' : String(row.limit_use_with_user),
      JSON.stringify(row.limit_plan_ids),
      JSON.stringify(row.limit_period),
      String(row.code),
      known
        ? row.show === true || row.show === 1 || row.show === '1'
          ? '已开启'
          : '已关闭'
        : '以查询结果为准',
    ])
  }
  const text =
    rows
      .map((row) =>
        row
          .map((cell) => {
            const value = String(cell)
            return (
              '"' +
              (/^[\s\uFEFF]*[=+\-@]/.test(value) ? "'" + value : value).replaceAll('"', '""') +
              '"'
            )
          })
          .join(','),
      )
      .join('\r\n') + '\r\n'
  return new Blob(['\uFEFF', text], { type: 'text/csv;charset=utf-8' })
}
