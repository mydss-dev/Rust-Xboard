import { it, expect, vi } from 'vitest'
import { XboardApi } from '../src/api/client'
import {
  newGiftTemplate,
  giftQuery,
  giftList,
  giftAll,
  giftTemplatePayload,
  templateSummary,
  codeSummary,
  usageSummary,
  saveGiftTemplate,
  setGiftTemplateStatus,
  deleteGiftTemplate,
  giftGeneratePayload,
  generateGiftCodes,
  setGiftCodeStatus,
  saveGiftCode,
  deleteGiftCode,
  exportGiftBatch,
  giftTemplateCodeCounts,
  giftRedemptionSearch,
} from '../src/domain/gift'
import { requiresReview } from '../src/domain/mutation'
import { giftRewardSummary } from '../src/domain/gift-summary'

it('shows reward cents and bytes with explicit units without changing the original record', () => {
  const rewards = { balance: 123, transfer_enable: 1024, extra: { zero: 0 } }
  const before = structuredClone(rewards)
  expect(giftRewardSummary(rewards)).toBe('余额 ¥1.23 · 流量 1.00 KiB · 含其他项')
  expect(rewards).toEqual(before)
})
it('keeps zero and signed rewards visible and accepts integer strings', () => {
  expect(giftRewardSummary({ balance: 0, transfer_enable: '0' })).toBe('余额 ¥0.00 · 流量 0 B')
  expect(giftRewardSummary({ balance: -100 })).toBe('余额 ¥-1.00')
})
it.each([
  {},
  null,
  'unrecognized reward',
  { balance: '', transfer_enable: false },
  { balance: Number.MAX_SAFE_INTEGER + 1 },
])('never invents a monetary amount for unknown reward data: %j', (value) => {
  expect(giftRewardSummary(value)).toBe(typeof value === 'string' ? value : JSON.stringify(value))
})

it.each([10000, 10001])('gift batch readback never silently truncates %s codes', async (total) => {
  let requests = 0
  const client = new XboardApi(
    { apiOrigin: 'https://fixture.invalid', securePath: 'test' },
    '',
    async (url) => {
      requests++
      const current = Number(new URL(String(url)).searchParams.get('page'))
      return new Response(
        JSON.stringify({ data: {
          data: Array.from({ length: 500 }, (_, i) => ({ id: (current - 1) * 500 + i + 1 })),
          total,
          current_page: current,
          per_page: 500,
          last_page: Math.ceil(total / 500),
        } }),
      )
    },
  )
  if (total === 10000) {
    expect(await giftAll(client, 'codes', { batch_id: 'fixture-limit' })).toHaveLength(10000)
    expect(requests).toBe(20)
  } else {
    await expect(giftAll(client, 'codes', { batch_id: 'fixture-limit' })).rejects.toThrow('上限')
    expect(requests).toBe(1)
  }
})
const api = (f: typeof fetch) =>
    new XboardApi({ apiOrigin: 'https://backend.invalid', securePath: 'test' }, '', f),
  json = (data: unknown) => new Response(JSON.stringify({ data })),
  page = (rows: unknown[], total = rows.length, current = 1, per = 1000) =>
    new Response(
      JSON.stringify({ data: {
        data: rows,
        total,
        current_page: current,
        per_page: per,
        last_page: Math.max(1, Math.ceil(total / per)),
      } }),
    )
const template = {
    id: 8,
    name: 'fixture',
    description: null,
    type: 1,
    status: false,
    conditions: { new_user_only: false, extra: { zero: 0, unset: null } },
    rewards: { balance: 123, extra: { off: false } },
    limits: { max_use_per_user: 0 },
    special_config: null,
    icon: null,
    background_image: null,
    theme_color: '#6b7280',
    sort: 0,
    updated_at: 100,
  },
  code = {
    id: 9,
    template_id: 8,
    code: 'GCABCDEF123456',
    batch_id: 'batch_test',
    status: 3,
    user_id: null,
    used_at: null,
    expires_at: null,
    usage_count: 0,
    max_usage: 1,
    actual_rewards: null,
    metadata: { keep: [0, false, null] },
    updated_at: 100,
    template: { ...template },
    user: { token: 'private', email: 'test@invalid' },
  }
it('uses the gift-card page/per_page and exact optional zero status filters', () => {
  expect(
    giftQuery('codes', 2, 20, { status: '0', template_id: '8', batch_id: 'batch_test', junk: 1 }),
  ).toEqual({ page: 2, per_page: 20, status: 0, template_id: 8, batch_id: 'batch_test' })
  expect(() => giftQuery('codes', 0, 20)).toThrow('分页')
  expect(() => giftQuery('usages', 1, 1000)).toThrow('分页')
})
it('shows full admin redemption codes while excluding unrelated user secrets and reward configurations', async () => {
  expect(codeSummary(code).code).toBe(code.code)
  expect(JSON.stringify(codeSummary(code))).not.toContain('private')
  expect(codeSummary(code)).not.toHaveProperty('masked_code')
  expect(usageSummary({ code: code.code }).code).toBe(code.code)
  expect(usageSummary({ code: { code: code.code } }).code).toBe(code.code)
  expect(usageSummary({}).code).toBe('')
  expect(templateSummary(template)).not.toHaveProperty('rewards')
  const f = vi.fn().mockResolvedValue(page([code], 1, 1, 20))
  expect((await giftList(api(f), 'codes')).data[0]).not.toHaveProperty('metadata')
})
it('loads every page for identity/readback scans and refuses duplicate or drifting pages', async () => {
  const f = vi
    .fn()
    .mockResolvedValueOnce(page([template], 2, 1, 1))
    .mockResolvedValueOnce(page([{ ...template, id: 10 }], 2, 2, 1))
  expect((await giftAll(api(f), 'templates')).length).toBe(2)
  const g = vi
    .fn()
    .mockResolvedValueOnce(page([template], 2, 1, 1))
    .mockResolvedValueOnce(page([template], 2, 2, 1))
  await expect(giftAll(api(g), 'templates')).rejects.toThrow('重复')
})
it('preserves full advanced nested configs, 0/false/null and whitelists writable fields', () => {
  const p = giftTemplatePayload(template, { name: 'renamed', admin_id: 99, status: true })
  expect(p.rewards).toEqual(template.rewards)
  expect(p.conditions).toEqual(template.conditions)
  expect(p.special_config).toBeNull()
  expect(p.status).toBe(true)
  expect(p).not.toHaveProperty('admin_id')
  expect(p).not.toHaveProperty('id')
})
it('validates monetary cents, byte rewards, plan rewards, random weights and theme syntax', () => {
  expect(() => giftTemplatePayload(template, { rewards: { balance: 1.23 } })).toThrow('整数')
  expect(() =>
    giftTemplatePayload({ ...template, id: undefined }, { type: 2, rewards: { balance: 0 } }),
  ).toThrow('请选择奖励套餐')
  expect(() =>
    giftTemplatePayload(
      { ...template, id: undefined },
      { type: 3, rewards: { random_rewards: [{ balance: 1, weight: 0 }] } },
    ),
  ).toThrow('权重')
  expect(
    giftTemplatePayload(
      { ...template, id: undefined },
      {
        type: 3,
        rewards: {
          random_rewards: [
            { balance: 0, weight: 1 },
            { balance: 100, weight: 2 },
          ],
        },
      },
    ).type,
  ).toBe(3)
  expect(() => giftTemplatePayload(template, { theme_color: 'red' })).toThrow('#RRGGBB')
  expect(() => giftTemplatePayload(template, { background_image: 'javascript:alert(1)' })).toThrow(
    '地址',
  )
})
it('edits an enabled template directly and accepts original writable type/status fields', async () => {
  expect(giftTemplatePayload(template, { type: 2, rewards: { plan_id: 1 } }).type).toBe(2)
  const active = { ...template, status: true },
    f = vi
      .fn()
      .mockResolvedValueOnce(page([active]))
      .mockResolvedValueOnce(json({ ...active, name: 'renamed' }))
      .mockResolvedValueOnce(page([{ ...active, name: 'renamed' }]))
  expect((await saveGiftTemplate(api(f), active, { name: 'renamed' })).status).toBe(true)
  expect(JSON.parse(f.mock.calls[1][1].body)).toMatchObject({
    id: 8,
    status: true,
    name: 'renamed',
  })
  expect(newGiftTemplate()).toMatchObject({ status: true, limits: {} })
})

it('creates a disabled template and reads it back by returned ID rather than assuming a list position', async () => {
  const f = vi
    .fn()
    .mockResolvedValueOnce(json(template))
    .mockResolvedValueOnce(page([template]))
  expect((await saveGiftTemplate(api(f), { ...template, id: undefined }, {})).id).toBe(8)
  expect(JSON.parse(f.mock.calls[0][1].body).status).toBe(false)
  expect(f.mock.calls[0][0]).toContain('/create-template')
})
it('stops stale advanced-template saves before writing', async () => {
  const f = vi
    .fn()
    .mockResolvedValue(
      page([{ ...template, rewards: { ...template.rewards, extra: { off: true } } }]),
    )
  await expect(saveGiftTemplate(api(f), template, { name: 'renamed' })).rejects.toThrow('已变化')
  expect(f).toHaveBeenCalledOnce()
})
it('uses explicit template status without replacing reward payload and verifies other fields remain intact', async () => {
  const f = vi
    .fn()
    .mockResolvedValueOnce(page([template]))
    .mockResolvedValueOnce(json({ ...template, status: true }))
    .mockResolvedValueOnce(page([{ ...template, status: true }]))
  expect((await setGiftTemplateStatus(api(f), template)).status).toBe(true)
  expect(JSON.parse(f.mock.calls[1][1].body)).toEqual({ id: 8, status: true })
})
it('blocks template deletion with associated codes even when the API omitted codes_count', async () => {
  const f = vi
    .fn()
    .mockResolvedValueOnce(page([template]))
    .mockResolvedValueOnce(page([code], 1, 1, 10))
  await expect(deleteGiftTemplate(api(f), template)).rejects.toThrow('模板存在兑换码')
  expect(f).toHaveBeenCalledTimes(2)
})
it('validates generation count, uppercase prefix, max usage and omitted infinite expiry', () => {
  expect(
    giftGeneratePayload(8, { count: 2, prefix: 'GC', expires_hours: null, max_usage: 1 }),
  ).not.toHaveProperty('expires_hours')
  for (const input of [
    { count: 0, prefix: 'GC', expires_hours: 1, max_usage: 1 },
    { count: 1, prefix: 'lower', expires_hours: 1, max_usage: 1 },
    { count: 1, prefix: 'GC', expires_hours: 0, max_usage: 1 },
    { count: 1, prefix: 'GC', expires_hours: 1, max_usage: 1001 },
  ])
    expect(() => giftGeneratePayload(8, input)).toThrow()
})
it('generates only on an enabled unchanged template and verifies exact returned batch/count/usage', async () => {
  const active = { ...template, status: true },
    newCode = { ...code, status: 0, max_usage: 2 },
    f = vi
      .fn()
      .mockResolvedValueOnce(page([active]))
      .mockResolvedValueOnce(json({ batch_id: 'batch_test', count: 1 }))
      .mockResolvedValueOnce(page([newCode], 1, 1, 500))
  expect(
    (
      await generateGiftCodes(api(f), active, {
        count: 1,
        prefix: 'GC',
        expires_hours: null,
        max_usage: 2,
      })
    ).length,
  ).toBe(1)
  expect(JSON.parse(f.mock.calls[1][1].body)).not.toHaveProperty('download_csv')
  const inactive = vi.fn().mockResolvedValue(page([template]))
  await expect(
    generateGiftCodes(api(inactive), template, {
      count: 1,
      prefix: 'GC',
      expires_hours: null,
      max_usage: 1,
    }),
  ).rejects.toThrow('已关闭')
})
it('requires review if generation acknowledges but the batch returns fewer or wrong-template codes', async () => {
  for (const rows of [[], [{ ...code, status: 0, template_id: 99 }]]) {
    const f = vi
      .fn()
      .mockResolvedValueOnce(page([{ ...template, status: true }]))
      .mockResolvedValueOnce(json({ batch_id: 'batch_test', count: 1 }))
      .mockResolvedValueOnce(page(rows, rows.length, 1, 500))
    try {
      await generateGiftCodes(
        api(f),
        { ...template, status: true },
        { count: 1, prefix: 'GC', expires_hours: null, max_usage: 1 },
      )
      expect.fail()
    } catch (e) {
      expect(requiresReview(e)).toBe(true)
    }
  }
})
it('does not retry interrupted code generation or lose its uncertainty state', async () => {
  const f = vi
    .fn()
    .mockResolvedValueOnce(page([{ ...template, status: true }]))
    .mockRejectedValueOnce(Error('offline'))
  try {
    await generateGiftCodes(
      api(f),
      { ...template, status: true },
      { count: 1, prefix: 'GC', expires_hours: null, max_usage: 1 },
    )
    expect.fail()
  } catch (e) {
    expect(requiresReview(e)).toBe(true)
  }
  expect(f).toHaveBeenCalledTimes(2)
})
it('allows original enable action for a disabled code while preserving its usage history', async () => {
  const used = { ...code, usage_count: 1, user_id: 12, used_at: 100 },
    f = vi
      .fn()
      .mockResolvedValueOnce(page([used], 1, 1, 500))
      .mockResolvedValueOnce(json(true))
      .mockResolvedValueOnce(page([{ ...used, status: 0 }], 1, 1, 500))
  const saved = await setGiftCodeStatus(api(f), used)
  expect(saved).toMatchObject({ status: 0, usage_count: 1, user_id: 12, used_at: 100 })
  expect(JSON.parse(f.mock.calls[1][1].body)).toEqual({ id: 9, action: 'enable' })
})

it('uses action enable/disable and preserves usage counters, metadata and rewards on readback', async () => {
  const f = vi
    .fn()
    .mockResolvedValueOnce(page([code], 1, 1, 500))
    .mockResolvedValueOnce(json({ message: 'enabled' }))
    .mockResolvedValueOnce(page([{ ...code, status: 0 }], 1, 1, 500))
  expect((await setGiftCodeStatus(api(f), code)).status).toBe(0)
  expect(JSON.parse(f.mock.calls[1][1].body)).toEqual({ id: 9, action: 'enable' })
})
it('edits code expiry/limits without a disable-first gate and leaves advanced data untouched', async () => {
  const f = vi
    .fn()
    .mockResolvedValueOnce(page([code], 1, 1, 500))
    .mockResolvedValueOnce(json({ ...code, max_usage: 2 }))
    .mockResolvedValueOnce(page([{ ...code, max_usage: 2 }], 1, 1, 500))
  expect((await saveGiftCode(api(f), code, { max_usage: 2, status: 0 })).metadata).toEqual(
    code.metadata,
  )
  expect(JSON.parse(f.mock.calls[1][1].body)).toEqual({ id: 9, max_usage: 2 })
  const active = vi
    .fn()
    .mockResolvedValueOnce(page([{ ...code, status: 0 }], 1, 1, 500))
    .mockResolvedValueOnce(json(true))
    .mockResolvedValueOnce(page([{ ...code, status: 0, max_usage: 2 }], 1, 1, 500))
  expect((await saveGiftCode(api(active), { ...code, status: 0 }, { max_usage: 2 })).status).toBe(0)
})
it('refuses deletion for consumed codes and verifies absence after removing an unused disabled code', async () => {
  const used = { ...code, status: 1, usage_count: 1 },
    bad = vi.fn().mockResolvedValue(page([used], 1, 1, 500))
  await expect(deleteGiftCode(api(bad), used)).rejects.toThrow('兑换码已使用')
  const f = vi
    .fn()
    .mockResolvedValueOnce(page([code], 1, 1, 500))
    .mockResolvedValueOnce(json({ message: 'deleted' }))
    .mockResolvedValueOnce(page([], 0, 1, 500))
  expect(await deleteGiftCode(api(f), code)).toEqual([])
})
it('exports fresh complete batch codes as plain text without using a mutating generate/download endpoint', async () => {
  const f = vi
      .fn()
      .mockResolvedValue(page([code, { ...code, id: 10, code: 'GC123456ABCDEF' }], 2, 1, 500)),
    result = await exportGiftBatch(api(f), 'batch_test')
  expect(result.count).toBe(2)
  expect(result.text).toBe('GCABCDEF123456\nGC123456ABCDEF')
  expect(f.mock.calls[0][0]).toContain('/codes?')
  expect(f.mock.calls[0][1].method).toBe('GET')
  expect(f).toHaveBeenCalledOnce()
})
it('requires review when a successful create/generate response lacks an ID or batch receipt', async () => {
  const f = vi.fn().mockResolvedValueOnce(json(true))
  try {
    await saveGiftTemplate(api(f), { ...template, id: undefined }, {})
    expect.fail()
  } catch (e) {
    expect(requiresReview(e)).toBe(true)
  }
  expect(f).toHaveBeenCalledOnce()
  const g = vi
    .fn()
    .mockResolvedValueOnce(page([{ ...template, status: true }]))
    .mockResolvedValueOnce(json(true))
  try {
    await generateGiftCodes(
      api(g),
      { ...template, status: true },
      { count: 1, prefix: 'GC', expires_hours: null, max_usage: 1 },
    )
    expect.fail()
  } catch (e) {
    expect(requiresReview(e)).toBe(true)
  }
  expect(g).toHaveBeenCalledTimes(2)
})
it('checks newly referenced plan rewards and keeps existing references without silently deleting them', async () => {
  const f = vi.fn().mockResolvedValueOnce(json([]))
  await expect(
    saveGiftTemplate(
      api(f),
      { ...template, id: undefined },
      { rewards: { balance: 0, plan_id: 123 } },
    ),
  ).rejects.toThrow('套餐不存在')
  expect(f).toHaveBeenCalledOnce()
  const source = { ...template, rewards: { plan_id: 123, plan_validity_days: 30 } },
    g = vi
      .fn()
      .mockResolvedValueOnce(page([source]))
      .mockResolvedValueOnce(json({ ...source, name: 'renamed' }))
      .mockResolvedValueOnce(page([{ ...source, name: 'renamed' }]))
  expect((await saveGiftTemplate(api(g), source, { name: 'renamed' })).rewards).toEqual(
    source.rewards,
  )
})
it('counts codes, not redemption events, across pages and regardless of current status', async () => {
  const f = vi
    .fn()
    .mockResolvedValueOnce(page([{ ...code, usage_count: 4 }], 3, 1, 2))
    .mockResolvedValueOnce(
      page(
        [
          { ...code, id: 11, status: 0, usage_count: '2' },
          { ...code, id: 12 },
        ],
        3,
        2,
        2,
      ),
    )
  expect(await giftTemplateCodeCounts(api(f), 8)).toEqual({ redeemed: 2, generated: 3 })
  expect(f.mock.calls.map(([url]) => new URL(url).searchParams.get('template_id'))).toEqual([
    '8',
    '8',
  ])
  expect(await giftTemplateCodeCounts(api(vi.fn().mockResolvedValueOnce(page([]))), 8)).toEqual({
    redeemed: 0,
    generated: 0,
  })
})

it.each([{ template_id: 17 }, { usage_count: null }, { usage_count: false }, { usage_count: -1 }])(
  'fails visibly rather than displaying false counts for %j',
  async (change) => {
    const f = vi.fn().mockResolvedValueOnce(page([{ ...code, ...change }]))
    await expect(giftTemplateCodeCounts(api(f), 8)).rejects.toThrow('兑换码归属或已用次数无效')
  },
)

it('looks up redemption records in both directions without placing code or email in URL', async () => {
  const row = {
    id: 1,
    code: 'GCAAA123',
    user_id: 3,
    user_email: 'user@fixture.invalid',
    created_at: 100,
  }
  const f = vi
    .fn()
    .mockResolvedValueOnce(page([row]))
    .mockResolvedValueOnce(page([row]))
  expect((await giftList(api(f), 'usages', 1, 20, { code: ' GCAAA123 ' })).data[0]).toMatchObject(
    row,
  )
  expect(
    (await giftList(api(f), 'usages', 1, 20, { user_email: row.user_email })).data[0],
  ).toMatchObject(row)
  expect(f.mock.calls.map(([url]) => new URL(url).search)).toEqual(['', ''])
  expect(JSON.parse(f.mock.calls[0][1].body)).toEqual({ page: 1, per_page: 20, code: 'GCAAA123' })
  expect(JSON.parse(f.mock.calls[1][1].body)).toEqual({
    page: 1,
    per_page: 20,
    user_email: row.user_email,
  })
})

it('rejects a stale backend that ignores an exact redemption filter', async () => {
  const f = vi.fn().mockResolvedValueOnce(page([{ id: 1, code: 'GCDIFFERENT' }]))
  await expect(giftList(api(f), 'usages', 1, 20, { code: 'GCAAA123' })).rejects.toThrow(
    '查询条件不符',
  )
})

it.each([
  ['', {}],
  [' abc@fixture.test ', { user_email: 'abc@fixture.test' }],
  [' 123 ', { user_id: '123' }],
  ['#123456789012', { user_id: '123456789012' }],
  ['123456789012', { code: '123456789012' }],
  ['  GCABCDEF1234  ', { code: 'GCABCDEF1234' }],
])('routes the single redemption search for %j to the appropriate exact filter', (term, filter) => {
  expect(giftRedemptionSearch(term)).toEqual(filter)
})

it('posts gift template and code keywords without exposing them in request URLs', async () => {
  const f = vi.fn().mockResolvedValueOnce(page([])).mockResolvedValueOnce(page([]))
  const a = api(f)
  await giftList(a, 'templates', 1, 20, { keyword: ' 周年 ', type: '2' })
  await giftList(a, 'codes', 1, 20, { keyword: ' GC001 ', template_id: '8', status: '0' })
  expect(f.mock.calls.map(([url]) => new URL(url).search)).toEqual(['', ''])
  expect(JSON.parse(f.mock.calls[0][1].body)).toEqual({
    page: 1,
    per_page: 20,
    keyword: '周年',
    type: 2,
  })
  expect(JSON.parse(f.mock.calls[1][1].body)).toEqual({
    page: 1,
    per_page: 20,
    keyword: 'GC001',
    template_id: 8,
    status: 0,
  })
  expect(giftQuery('codes', 1, 20, { keyword: 'all' })).toMatchObject({ keyword: 'all' })
})
