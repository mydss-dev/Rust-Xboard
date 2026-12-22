import { it, expect } from 'vitest'
import { XboardApi } from '../src/api/client'
import { previewUserBan, banUsers, banPreviewRows } from '../src/domain/user-ban'
import { requiresReview } from '../src/domain/mutation'
function fixture(count = 3) {
  let rows = Array.from({ length: count }, (_, i) => ({
      id: i + 1,
      email: 'member' + (i + 1) + '@fixture.invalid',
      is_admin: false,
      is_staff: false,
      banned: false,
    })),
    mode = 'normal'
  const calls: { path: string; body: any }[] = []
  const api = new XboardApi(
    { apiOrigin: 'http://fixture.invalid', securePath: 'fixture' },
    'Bearer fixture',
    async (url, init) => {
      const path = String(url).split('/').pop()!,
        body = JSON.parse(String(init?.body ?? '{}'))
      calls.push({ path, body })
      if (path === 'ban') {
        if (mode === '422') return new Response('{}', { status: 422 })
        rows = rows.map((r) =>
          body.user_ids.includes(r.id) ? { ...r, banned: mode !== 'no-effect' } : r,
        )
        if (mode === '500') return new Response('{}', { status: 500 })
        return Response.json({ data: mode !== 'false' })
      }
      let selected = rows.filter(
        (r) =>
          !body.filter?.length ||
          body.filter.every((f: any) =>
            f.id === 'id'
              ? f.value.includes(r.id)
              : String((r as any)[f.id]).includes(f.value.replace(/^like:/, '')),
          ),
      )
      if (mode === 'duplicate') selected = [rows[0], rows[0], ...rows.slice(2)]
      const page = body.current ?? 1,
        size = body.pageSize ?? 100
      return Response.json({ data: {
        data: selected.slice((page - 1) * size, page * size),
        total: selected.length,
        current_page: page,
        per_page: size,
        last_page: Math.max(1, Math.ceil(selected.length / size)),
      } })
    },
  )
  return {
    api,
    calls,
    setMode: (v: string) => (mode = v),
    change: (f: (r: typeof rows) => typeof rows) => (rows = f(rows)),
    getRows: () => rows,
  }
}
it('freezes selected IDs, shows full preview emails and reads back all statuses', async () => {
  const f = fixture(),
    p = await previewUserBan(f.api, 'selected', [], [3, 1], 'admin@fixture.invalid')
  expect(banPreviewRows(p)[0].email).toBe('member1@fixture.invalid')
  expect(await banUsers(f.api, p, 'admin@fixture.invalid')).toBe(2)
  expect(f.calls.filter((c) => c.path === 'ban').map((c) => c.body)).toEqual([
    { scope: 'selected', user_ids: [1, 3] },
  ])
  expect(f.getRows()[1].banned).toBe(false)
})
it('an empty queried scope has zero eligible users and cannot write', async () => {
  const f = fixture(0),
    p = await previewUserBan(f.api, 'all', [], [], 'admin@fixture.invalid')
  expect(p.count).toBe(0)
  expect(p.eligible).toBe(0)
  await expect(banUsers(f.api, p, 'admin@fixture.invalid')).rejects.toThrow('无需')
  expect(f.calls.some((c) => c.path === 'ban')).toBe(false)
})
it('reads all five pages at the 500 limit and refuses 501', async () => {
  const f = fixture(500),
    p = await previewUserBan(f.api, 'all', [], [], 'admin@fixture.invalid')
  expect(p.count).toBe(500)
  expect(f.calls).toHaveLength(5)
  await expect(
    previewUserBan(fixture(501).api, 'all', [], [], 'admin@fixture.invalid'),
  ).rejects.toThrow('500')
})
it.each(['missing-role'])(
  'rejects protected or incomplete cohort %s without writing',
  async (mode) => {
    const f = fixture()
    f.change((rows) =>
      rows.map((r, i) =>
        i
          ? r
          : ({
              ...r,
              ...(mode === 'admin'
                ? { is_admin: true }
                : mode === 'staff'
                  ? { is_staff: true }
                  : mode === 'self'
                    ? { email: 'admin@fixture.invalid' }
                    : { is_admin: undefined }),
            } as any),
      ),
    )
    await expect(previewUserBan(f.api, 'all', [], [], 'admin@fixture.invalid')).rejects.toThrow()
    expect(f.calls.some((c) => c.path === 'ban')).toBe(false)
  },
)
it.each([[], [1, 1], [0], [1, 4]])(
  'invalid or disappeared selection never falls back to all: %j',
  async (ids) => {
    const f = fixture()
    await expect(
      previewUserBan(f.api, 'selected', [], ids, 'admin@fixture.invalid'),
    ).rejects.toThrow()
    expect(f.calls.some((c) => c.path === 'ban')).toBe(false)
  },
)
it('rejects state or permission change between preview and submit', async () => {
  const f = fixture(),
    p = await previewUserBan(f.api, 'all', [], [], 'admin@fixture.invalid')
  f.change((rows) => rows.map((r, i) => (i ? r : { ...r, banned: true })))
  await expect(banUsers(f.api, p, 'admin@fixture.invalid')).rejects.toThrow('变化')
  expect(f.calls.some((c) => c.path === 'ban')).toBe(false)
})
it.each(['admin', 'staff', 'self'])(
  'retains the exact selected %s cohort allowed by the original endpoint',
  async (mode) => {
    const f = fixture()
    f.change((rows) =>
      rows.map((row, index) =>
        index
          ? row
          : {
              ...row,
              ...(mode === 'admin'
                ? { is_admin: true }
                : mode === 'staff'
                  ? { is_staff: true }
                  : { email: 'admin@fixture.invalid' }),
            },
      ),
    )
    const preview = await previewUserBan(f.api, 'selected', [], [1], 'admin@fixture.invalid')
    expect(preview.rows.map((row) => row.id)).toEqual([1])
    await banUsers(f.api, preview, 'admin@fixture.invalid')
    expect(f.calls.filter((call) => call.path === 'ban').map((call) => call.body)).toEqual([
      { scope: 'selected', user_ids: [1] },
    ])
  },
)
it('filters before preview, but submits exact reviewed IDs', async () => {
  const f = fixture(),
    p = await previewUserBan(
      f.api,
      'filtered',
      [{ id: 'email', value: 'like:member2' }],
      [],
      'admin@fixture.invalid',
    )
  await banUsers(f.api, p, 'admin@fixture.invalid')
  expect(f.calls.find((c) => c.path === 'ban')?.body.user_ids).toEqual([2])
})
it.each(['500', 'false', 'no-effect'])(
  'unknown/failed write %s locks without retry',
  async (mode) => {
    const f = fixture(),
      p = await previewUserBan(f.api, 'all', [], [], 'admin@fixture.invalid')
    f.setMode(mode)
    let error
    try {
      await banUsers(f.api, p, 'admin@fixture.invalid')
    } catch (e) {
      error = e
    }
    expect(requiresReview(error)).toBe(true)
    expect(f.calls.filter((c) => c.path === 'ban')).toHaveLength(1)
  },
)
it('definite 422 rejects without claiming success', async () => {
  const f = fixture(),
    p = await previewUserBan(f.api, 'all', [], [], 'admin@fixture.invalid')
  f.setMode('422')
  await expect(banUsers(f.api, p, 'admin@fixture.invalid')).rejects.toMatchObject({ status: 422 })
  expect(f.getRows().some((r) => r.banned)).toBe(false)
})
it('duplicate pages and all-already-banned cohorts cannot submit', async () => {
  const f = fixture()
  f.setMode('duplicate')
  await expect(previewUserBan(f.api, 'all', [], [], 'admin@fixture.invalid')).rejects.toThrow(
    '重复',
  )
  f.setMode('normal')
  f.change((rows) => rows.map((r) => ({ ...r, banned: true })))
  const p = await previewUserBan(f.api, 'all', [], [], 'admin@fixture.invalid')
  await expect(banUsers(f.api, p, 'admin@fixture.invalid')).rejects.toThrow('无需')
  expect(f.calls.some((c) => c.path === 'ban')).toBe(false)
})
