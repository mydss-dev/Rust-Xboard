import { expect, it, vi } from 'vitest'
import { XboardApi, type RecordData } from '../src/api/client'
import {
  userExportPayload,
  exportUserCsv,
  parseUserCsv,
  userCsvHeaders,
} from '../src/domain/user-operations'
import {
  couponBatchSeeds,
  couponGenerationSeeds,
  createCouponBatch,
  couponBatchCsv,
} from '../src/domain/coupon-batch'
import { couponPayload } from '../src/domain/coupon'
import { routeMatches, changeRouteMatch } from '../src/domain/route-match'
import { ReviewRequiredError } from '../src/domain/mutation'
const json = (data: unknown) => new Response(JSON.stringify({ data })),
  config = { apiOrigin: 'https://fixture.invalid', securePath: 'fixture' }
const page = (data: unknown[], total = data.length) =>
  new Response(JSON.stringify({ data: { data, total, current_page: 1, per_page: 500, last_page: 1 } }))
const row = (email: string) => [
  email,
  '0.00',
  '0.00',
  '1GB',
  '1GB',
  '长期有效',
  'Fixture',
  'https://subscription.fixture.invalid/token',
]
const csv = (rows: string[][]) =>
  new Response(
    '\uFEFF' +
      [userCsvHeaders, ...rows]
        .map((r) => r.map((v) => '"' + v.replaceAll('"', '""') + '"').join(','))
        .join('\r\n') +
      '\r\n',
    { headers: { 'Content-Type': 'text/csv' } },
  )
it('selected export is a sorted snapshot and never inherits filters', () => {
  const ids = [9, 1]
  expect(userExportPayload('selected', [{ id: 'email', value: 'like:other' }], ids)).toEqual({
    scope: 'selected',
    user_ids: [1, 9],
  })
  expect(ids).toEqual([9, 1])
})
it.each([
  [],
  [0],
  [1, 1],
  [Number.MAX_SAFE_INTEGER + 1],
  Array.from({ length: 501 }, (_, i) => i + 1),
])('invalid selection %# is rejected before fallback to all', (ids) =>
  expect(() => userExportPayload('selected', [], ids)).toThrow(),
)
it('selected CSV prechecks exact IDs and matches actual row identities', async () => {
  const f = vi
      .fn()
      .mockResolvedValueOnce(
        page([
          { id: 1, email: 'a@fixture.invalid' },
          { id: 9, email: 'z@fixture.invalid' },
        ]),
      )
      .mockResolvedValueOnce(csv([row('a@fixture.invalid'), row('z@fixture.invalid')])),
    result = await exportUserCsv(new XboardApi(config, '', f), 'selected', [], [9, 1])
  expect(result.count).toBe(2)
  expect(JSON.parse(f.mock.calls[0][1].body).filter).toEqual([{ id: 'id', value: [1, 9] }])
  expect(JSON.parse(f.mock.calls[1][1].body)).toEqual({ scope: 'selected', user_ids: [1, 9] })
  expect(parseUserCsv(await result.blob.text())).toHaveLength(3)
})
it.each([
  [{ id: 1, email: 'a@fixture.invalid' }],
  [{ id: 2, email: 'a@fixture.invalid' }],
  [{ id: 1 }],
])('deleted or wrong selected identity %# prevents CSV request', async (data) => {
  const f = vi.fn().mockResolvedValueOnce(page([data]))
  await expect(exportUserCsv(new XboardApi(config, '', f), 'selected', [], [1, 9])).rejects.toThrow(
    '选中用户',
  )
  expect(f).toHaveBeenCalledTimes(1)
})
it.each([
  ['other@fixture.invalid', 'z@fixture.invalid'],
  ['a@fixture.invalid', 'a@fixture.invalid'],
])('same count but wrong/duplicate email %# is rejected', async (first, second) => {
  const emails = [first, second]
  const f = vi
    .fn()
    .mockResolvedValueOnce(
      page([
        { id: 1, email: 'a@fixture.invalid' },
        { id: 9, email: 'z@fixture.invalid' },
      ]),
    )
    .mockResolvedValueOnce(csv(emails.map(row)))
  await expect(exportUserCsv(new XboardApi(config, '', f), 'selected', [], [1, 9])).rejects.toThrow(
    '邮箱与选中用户不一致',
  )
})
const template = {
  name: 'Fixture, "batch"\nline',
  discount_input: 1.23,
  type: 1,
  started_at: 1796300000,
  ended_at: 1796900000,
  limit_use: 0,
  limit_use_with_user: null,
  limit_plan_ids: null,
  limit_period: [],
}
it('coupon seeds preserve rules and integer cents with unique exact known codes', () => {
  const seeds = couponBatchSeeds(template, 3, 'fixture-batch')
  expect(seeds.map((s) => s.code)).toEqual([
    'CPN_fixture-batch_001',
    'CPN_fixture-batch_002',
    'CPN_fixture-batch_003',
  ])
  expect(seeds.every((s) => s.value === 123 && s.limit_use === 0)).toBe(true)
  expect(seeds.every((s) => !Object.hasOwn(s, 'generate_count') && !Object.hasOwn(s, 'show'))).toBe(
    true,
  )
})
it.each([0, -1, 501, 1.5, NaN])('invalid coupon batch count %s makes no seeds', (count) =>
  expect(() => couponBatchSeeds(template, count)).toThrow(),
)
it('accepts the 500-coupon boundary with distinct codes and the same preserved rules', () => {
  const seeds = couponBatchSeeds(template, 500, 'fixture-limit')
  expect(new Set(seeds.map((s) => s.code)).size).toBe(500)
  expect(seeds.every((s) => s.value === 123 && s.limit_use === 0)).toBe(true)
})
it.each([1, 2])(
  'coupon type %s uses the original bulk request and reads back distinct enabled codes',
  async (type) => {
    const records: RecordData[] = [],
      bodies: RecordData[] = []
    const f = vi.fn<typeof fetch>(async (url, opts) => {
      const p = new URL(String(url)).pathname,
        body = opts?.body ? JSON.parse(String(opts.body)) : {}
      if (p.endsWith('/coupon/fetch'))
        return page(records.filter((r) => (body.filter?.[0]?.value ?? []).includes(r.code)))
      if (p.endsWith('/coupon/generate')) {
        bodies.push(body)
        for (let i = 0; i < body.generate_count; i++)
          records.push({
            ...body,
            id: i + 1,
            code: 'FIX' + String(i + 1).padStart(5, '0'),
            show: true,
            created_at: 100,
          })
        return new Response(
          '名称,类型,金额或比例,开始时间,结束时间,可用次数,可用于订阅,券码,生成时间\r\n' +
            records
              .map(
                (r) =>
                  'test,金额,1,2026-12-03,2026-12-04,不限,不限,' +
                  r.code +
                  ',2026-12-03 12:00:00\r\n',
              )
              .join(''),
          { headers: { 'Content-Type': 'text/html; charset=UTF-8' } },
        )
      }
      throw Error('Unexpected request')
    })
    const seeds = couponBatchSeeds(
        { ...template, type, discount_input: type === 2 ? 25 : 1.23 },
        2,
        'fixture-batch',
      ),
      verified: RecordData[] = []
    await createCouponBatch(new XboardApi(config, '', f), seeds, (r) => verified.push(r))
    expect(verified.map((r) => r.code)).toEqual(['FIX00001', 'FIX00002'])
    expect(bodies).toHaveLength(1)
    expect(bodies[0]).toMatchObject({ generate_count: 2, type, value: type === 2 ? 25 : 123 })
    expect(bodies[0]).not.toHaveProperty('code')
    expect(verified.every((r) => r.show)).toBe(true)
  },
)
it('unified quantity one preserves a custom code and multi-quantity replaces it with unique system codes', () => {
  const single = couponGenerationSeeds(
    { ...template, code: 'CUSTOM_FIXTURE', type: 2, discount_input: 25 },
    1,
  )
  expect(single).toHaveLength(1)
  expect(single[0]).toMatchObject({ code: 'CUSTOM_FIXTURE', type: 2, value: 25, limit_use: 0 })
  const multiple = couponGenerationSeeds(
    { ...template, code: 'invalid single code!' },
    3,
    'unified-fixture',
  )
  expect(multiple.map((r) => r.code)).toEqual([
    'CPN_unified-fixture_001',
    'CPN_unified-fixture_002',
    'CPN_unified-fixture_003',
  ])
  expect(multiple.every((r) => r.value === 123)).toBe(true)
  expect(couponGenerationSeeds({ ...template, code: '中文优惠 A!' }, 1)[0].code).toBe('中文优惠 A!')
  for (const count of [0, 501, 1.5, NaN])
    expect(() => couponGenerationSeeds({ ...template, code: 'VALID_CODE' }, count)).toThrow('数量')
})
it('creates a random code only for a new single coupon left blank', () => {
  const make = (code: string) => couponGenerationSeeds({ ...template, code }, 1)[0].code
  expect(make('')).toMatch(/^CPN_[A-F0-9]{20}$/)
  expect(make('   ')).toMatch(/^CPN_[A-F0-9]{20}$/)
  expect(make('')).not.toBe(make(''))
  expect(() => couponPayload({ ...template, id: 14, code: 'EXISTING' }, { code: '' })).toThrow(
    '优惠码',
  )
})
it('creation rejects existing IDs and invalid later rules before any request', async () => {
  const f = vi.fn<typeof fetch>(),
    client = new XboardApi(config, '', f)
  const seeds = couponBatchSeeds(template, 2, 'validation-fixture')
  await expect(createCouponBatch(client, [{ ...seeds[0], id: 7 }], () => {})).rejects.toThrow(
    '新优惠券',
  )
  await expect(
    createCouponBatch(client, [seeds[0], { ...seeds[1], type: 2, value: 101 }], () => {}),
  ).rejects.toThrow('减免比例')
  expect(f).not.toHaveBeenCalled()
})
it('coupon batch stops after a write error without retrying or creating the remainder', async () => {
  const f = vi.fn<typeof fetch>(async (url) => {
    if (String(url).endsWith('coupon/fetch')) return page([])
    return new Response(JSON.stringify({ message: 'private-error' }), { status: 500 })
  })
  await expect(
    createCouponBatch(
      new XboardApi(config, '', f),
      couponBatchSeeds(template, 3, 'fixture-batch'),
      () => {},
    ),
  ).rejects.toBeInstanceOf(ReviewRequiredError)
  expect(f).toHaveBeenCalledTimes(1)
})
it.each([1, 3])(
  'an explicit coupon generation rejection of %s keeps a retryable draft',
  async (count) => {
    let posts = 0
    const f = vi.fn<typeof fetch>(async (url) => {
      if (String(url).endsWith('coupon/fetch')) return page([])
      posts++
      return new Response(JSON.stringify({ message: '输入未通过校验' }), { status: 422 })
    })
    const error = await createCouponBatch(
      new XboardApi(config, '', f),
      couponBatchSeeds(template, count, 'rejected-fixture'),
      () => {},
    ).catch((e) => e)
    expect(error).not.toBeInstanceOf(ReviewRequiredError)
    expect(error.status).toBe(422)
    expect(posts).toBe(1)
  },
)
it('a failed coupon read after a successful receipt stays uncertain even for 422', async () => {
  const f = vi.fn<typeof fetch>(async (url) =>
    String(url).endsWith('coupon/fetch')
      ? new Response('{}', { status: 422 })
      : new Response(
          'test,金额,FIX00001,2026-12-03 12:00:00\ntest,金额,FIX00002,2026-12-03 12:00:00\n',
        ),
  )
  await expect(
    createCouponBatch(
      new XboardApi(config, '', f),
      couponBatchSeeds(template, 2, 'readback-fixture'),
      () => {},
    ),
  ).rejects.toBeInstanceOf(ReviewRequiredError)
  expect(f.mock.calls.filter(([url]) => String(url).endsWith('coupon/generate'))).toHaveLength(1)
})
it('bulk readback failures preserve verified actual codes and never export locally proposed codes', async () => {
  const records: RecordData[] = [],
    verified: RecordData[] = [],
    writes: RecordData[] = []
  const f = vi.fn<typeof fetch>(async (url, options) => {
    const body = options?.body ? JSON.parse(String(options.body)) : {}
    if (String(url).endsWith('coupon/fetch')) return page(records)
    writes.push(body)
    records.push(
      { ...body, id: 1, code: 'FIX00001', show: true },
      { ...body, id: 2, code: 'FIX00002', show: true, value: 999 },
    )
    return new Response(
      '名称,类型,券码,生成时间\nrow,金额,FIX00001,2026-12-03 12:00:00\nrow,金额,FIX00002,2026-12-03 12:00:00\n',
    )
  })
  const seeds = couponBatchSeeds(template, 2, 'fixture-batch')
  await expect(
    createCouponBatch(new XboardApi(config, '', f), seeds, (r) => verified.push(r)),
  ).rejects.toBeInstanceOf(ReviewRequiredError)
  expect(verified.map((r) => r.code)).toEqual(['FIX00001'])
  expect(writes).toHaveLength(1)
  const recovery = await couponBatchCsv(seeds, verified, true).text(),
    completed = await couponBatchCsv(seeds, verified).text()
  expect(recovery).toContain('FIX00001')
  expect(recovery).toContain('未返回，请在列表核对')
  expect(recovery).not.toContain('CPN_fixture-batch')
  expect(completed).not.toContain('未返回')
})
it('batch rejects missing plan references before any coupon write', async () => {
  const f = vi.fn<typeof fetch>(async () => json([]))
  await expect(
    createCouponBatch(
      new XboardApi(config, '', f),
      couponBatchSeeds({ ...template, limit_plan_ids: [999] }, 1, 'fixture-batch'),
      () => {},
    ),
  ).rejects.toThrow('尚未创建')
  expect(f).toHaveBeenCalledTimes(1)
  expect(String(f.mock.calls[0][0])).toContain('plan/fetch')
})
it('coupon CSV preserves embedded commas, quotes and newlines', async () => {
  const seeds = couponBatchSeeds(template, 1, 'fixture-batch'),
    text = await couponBatchCsv(seeds, [{ ...seeds[0], id: 1, show: false }]).text()
  expect(text).toContain('"Fixture, ""batch""\nline"')
  expect(text).toContain('已关闭')
})
it('coupon CSV is escaped, formula-safe and distinguishes unconfirmed planned codes', async () => {
  const seeds = couponBatchSeeds({ ...template, name: '=formula' }, 2, 'fixture-batch'),
    blob = couponBatchCsv(seeds, [{ ...seeds[0], id: 1, show: false }], true),
    text = await blob.text()
  expect(text).toContain("'=formula")
  expect(text).toContain('未确认，请查询')
  expect(text).toContain('1.23')
  expect(text).toContain('未返回，请在列表核对')
  expect(text).not.toContain('CPN_fixture-batch_002')
  expect(text).toContain('以查询结果为准')
})
it('route row editor preserves unknown prefixes, duplicate entries and untouched originals', () => {
  const source = [' geosite:cn ', 'custom:leave\nraw', 'geoip:private', ' geosite:cn '],
    copy = routeMatches(source)
  expect(copy).toEqual(source)
  expect(changeRouteMatch(copy, 1, 'edit', 'example.com')).toEqual([
    source[0],
    'example.com',
    source[2],
    source[3],
  ])
  expect(source[1]).toBe('custom:leave\nraw')
  expect(changeRouteMatch(source, 2, 'up')).toEqual([source[0], source[2], source[1], source[3]])
})
it.each([null, {}, 'text', [1]])('route unknown format %# is not coerced to strings', (raw) =>
  expect(() => routeMatches(raw)).toThrow(),
)
it('route row remove and boundary moves do not reorder remaining entries', () => {
  expect(changeRouteMatch(['a', 'b', 'c'], 1, 'remove')).toEqual(['a', 'c'])
  expect(changeRouteMatch(['a'], 0, 'up')).toEqual(['a'])
  expect(() => changeRouteMatch(['a'], 2, 'edit', 'b')).toThrow()
})
