import { expect, it } from 'vitest'
import { XboardApi, type RecordData } from '../src/api/client'
import { saveUser } from '../src/domain/user'
import { resetContext, resetSingleUser, resetSnapshot } from '../src/domain/admin-actions'
import { requiresReview } from '../src/domain/mutation'

const config = { apiOrigin: 'https://fixture.invalid', securePath: 'test' }
const json = (data: unknown) => new Response(JSON.stringify({ data }))
it.each([' 新备注 ', '\u200b新备注\u3000', '   '])(
  'accepts only backend boundary normalization for submitted remarks (%j)',
  async (remarks) => {
    const original = {
      id: 1,
      email: 'child@example.test',
      invite_user_id: 2,
      invite_user: { id: 2, email: 'old@example.test' },
      remarks: '原备注',
    }
    const writes: RecordData[] = []
    const api = new XboardApi(config, '', async (url, init) => {
      if (String(url).includes('/update')) {
        writes.push(JSON.parse(String(init?.body)))
        return json(true)
      }
      return json(
        writes.length
          ? { ...original, remarks: remarks.includes('新') ? '新备注' : null }
          : original,
      )
    })
    const saved = await saveUser(api, original, { remarks })
    expect(saved.remarks).toBe(remarks.includes('新') ? '新备注' : null)
    expect(writes).toEqual([{ id: 1, remarks, invite_user_email: 'old@example.test' }])
  },
)
it('still rejects internal remark changes after acknowledgement', async () => {
  const original = { id: 1, invite_user_id: null, remarks: '原备注' }
  const seq = [original, true, { ...original, remarks: '新备注' }]
  const error = await saveUser(new XboardApi(config, '', async () => json(seq.shift())), original, {
    remarks: ' 新 备注 ',
  }).catch((e) => e)
  expect(requiresReview(error)).toBe(true)
})
function resetFixture() {
  const user: RecordData = {
    id: 1,
    email: 'owner@example.test',
    u: 100,
    d: 200,
    transfer_enable: 1024,
    reset_count: 1,
    banned: false,
    plan_id: 1,
    expired_at: null,
    last_reset_at: 10,
    next_reset_at: null,
  }
  let history: RecordData[] = [
    {
      id: 1,
      reset_type: 'monthly',
      trigger_source: 'auto',
      old_traffic: { upload: 1, download: 2, total: 3 },
    },
  ]
  let badAfter = false
  const writes: RecordData[] = []
  const api = new XboardApi(config, '', async (url, init) => {
    if (String(url).includes('getUserInfoById')) return json(user)
    if (String(url).includes('plan/fetch')) return json([{ id: 1, prices: {} }])
    if (String(url).includes('/history')) return json({ user, history })
    if (String(url).includes('reset-user')) {
      writes.push(JSON.parse(String(init?.body)))
      const row = {
        id: 2,
        trigger_source: 'manual',
        old_traffic: { upload: user.u, download: user.d },
      }
      Object.assign(user, { u: 0, d: 0, reset_count: 2, last_reset_at: 20 })
      history = badAfter ? [row, history[0], history[0]] : [row, history[0]]
      return json({ user_id: 1, email: user.email, next_reset_at: null })
    }
    throw Error('Unexpected API')
  })
  return {
    api,
    writes,
    setHistory: (rows: RecordData[]) => {
      history = rows
    },
    setBadAfter: () => {
      badAfter = true
    },
  }
}
it.each(['duplicate', 'oversize'])(
  'rejects unreliable reset history before writing (%s)',
  async (mode) => {
    const f = resetFixture()
    f.setHistory(
      mode === 'duplicate'
        ? [{ id: 1 }, { id: '1' }]
        : Array.from({ length: 51 }, (_, i) => ({ id: i + 1 })),
    )
    await expect(resetContext(f.api, '1')).rejects.toThrow(/重复|范围/)
    expect(f.writes).toHaveLength(0)
  },
)
it('requires review when acknowledged reset returns duplicate old history rows', async () => {
  const f = resetFixture(),
    before = await resetSnapshot(f.api, '1')
  f.setBadAfter()
  const error = await resetSingleUser(f.api, before).catch((e) => e)
  expect(requiresReview(error)).toBe(true)
  expect(f.writes).toEqual([{ user_id: 1 }])
})
it('accepts a valid reset with unique history and preserves quota', async () => {
  const f = resetFixture(),
    before = await resetSnapshot(f.api, '1'),
    saved = await resetSingleUser(f.api, before)
  expect(saved).toMatchObject({ u: 0, d: 0, reset_count: 2, transfer_enable: 1024 })
  expect(f.writes).toEqual([{ user_id: 1 }])
})
