import { it, expect, vi } from 'vitest'
import { XboardApi, type RecordData } from '../src/api/client'
import { saveUser, userView, userPayload } from '../src/domain/user'
import { userConditionsQuery, checkedUserFilters } from '../src/domain/user-filters'
import { requiresReview } from '../src/domain/mutation'

function fixture() {
  const users: RecordData[] = [
    {
      id: 1,
      email: 'child@example.test',
      invite_user_id: 2,
      invite_user: { id: 2, email: 'old@example.test' },
      remarks: 'old',
      u: 1073741825,
      d: 2048,
    },
    { id: 2, email: 'old@example.test', invite_user_id: null },
    { id: 3, email: 'new@example.test', invite_user_id: null },
  ]
  let mode = 'normal'
  const writes: RecordData[] = []
  const fetcher = vi.fn<typeof fetch>(async (input, init) => {
    const url = new URL(String(input)),
      body = init?.body ? JSON.parse(String(init.body)) : {}
    const json = (data: unknown) => new Response(JSON.stringify({ data }))
    if (url.pathname.endsWith('/getUserInfoById'))
      return json(users.find((r) => r.id === Number(url.searchParams.get('id'))))
    if (url.pathname.endsWith('/fetch')) {
      const email = body.filter[0].value.slice(3),
        data = users.filter((r) => r.email === email)
      return new Response(
        JSON.stringify({ data: { data, total: data.length, current_page: 1, per_page: 10, last_page: 1 } }),
      )
    }
    if (url.pathname.endsWith('/update')) {
      if (mode === '422') return new Response('{}', { status: 422 })
      writes.push(body)
      if (mode !== 'wrong-readback' && body.invite_user_email != null) {
        const target = users.find((r) => r.email === body.invite_user_email)
        Object.assign(users[0], body, {
          invite_user_id: target?.id ?? null,
          invite_user: target ? { id: target.id, email: target.email } : null,
        })
      }
      if (mode === 'lost-response') throw Error('lost-response')
      return json(true)
    }
    throw Error('unknown API')
  })
  return {
    users,
    writes,
    api: new XboardApi({ apiOrigin: 'https://fixture.invalid', securePath: 'test' }, '', fetcher),
    mode: (v: string) => {
      mode = v
    },
  }
}
it('online count and device limit are separate backend filters', () => {
  const filters = userConditionsQuery([
    { field: 'online_count', operator: 'gt', value: '0', logic: 'and' },
    { field: 'device_limit', operator: 'eq', value: '2', logic: 'and' },
  ])
  expect(checkedUserFilters(filters)).toEqual([
    { id: 'online_count', value: 'gt:0', logic: 'and' },
    { id: 'device_limit', value: 'eq:2', logic: 'and' },
  ])
})
it('inviter email is part of the draft, while ordinary saves preserve the relationship', () => {
  const f = fixture()
  expect(userView(f.users[0]).invite_user_email).toBe('old@example.test')
  expect(userPayload(f.users[0], { remarks: 'changed' }).invite_user_email).toBe('old@example.test')
})
it.each(['new@example.test', ''])(
  'saves inviter %s and the other edits with one original update request',
  async (email) => {
    const f = fixture(),
      saved = await saveUser(
        f.api,
        { ...f.users[0] },
        { invite_user_email: email, remarks: 'new note' },
      )
    expect(f.writes).toEqual([{ id: 1, remarks: 'new note', invite_user_email: email }])
    expect(saved.invite_user_id).toBe(email ? 3 : null)
    expect(saved.u).toBe(1073741825)
    expect(saved.d).toBe(2048)
  },
)
it.each(['missing@example.test', 'child@example.test'])(
  'invalid inviter %s cannot save any other fields',
  async (email) => {
    const f = fixture()
    await expect(
      saveUser(f.api, { ...f.users[0] }, { invite_user_email: email, remarks: 'new' }),
    ).rejects.toThrow()
    expect(f.writes).toHaveLength(0)
  },
)
it('rejects an inviter descendant cycle without writing', async () => {
  const f = fixture()
  f.users[2].invite_user_id = 1
  await expect(
    saveUser(f.api, { ...f.users[0] }, { invite_user_email: 'new@example.test' }),
  ).rejects.toThrow('循环')
  expect(f.writes).toHaveLength(0)
})
it.each(['wrong-readback', 'lost-response'])(
  'inviter %s stays uncertain and writes only once',
  async (mode) => {
    const f = fixture()
    f.mode(mode)
    const error = await saveUser(
      f.api,
      { ...f.users[0] },
      { invite_user_email: 'new@example.test', remarks: 'keep' },
    ).catch((e) => e)
    expect(requiresReview(error)).toBe(true)
    expect(f.writes).toHaveLength(1)
  },
)
it('a known update rejection leaves both inviter and remarks unchanged', async () => {
  const f = fixture()
  f.mode('422')
  await expect(
    saveUser(f.api, { ...f.users[0] }, { invite_user_email: 'new@example.test', remarks: 'keep' }),
  ).rejects.toThrow()
  expect(f.users[0].invite_user_id).toBe(2)
  expect(f.users[0].remarks).toBe('old')
})
it('an unchanged parent email rename cannot clear the relationship when saving another field', async () => {
  const f = fixture(),
    original = structuredClone(f.users[0])
  f.users[1].email = 'renamed@example.test'
  f.users[0].invite_user = { id: 2, email: 'renamed@example.test' }
  const saved = await saveUser(f.api, original, { remarks: 'new note' })
  expect(f.writes).toEqual([
    { id: 1, remarks: 'new note', invite_user_email: 'renamed@example.test' },
  ])
  expect(saved.invite_user_id).toBe(2)
})
