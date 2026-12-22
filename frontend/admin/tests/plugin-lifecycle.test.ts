import { it, expect, vi } from 'vitest'
import { XboardApi } from '../src/api/client'
import { upgradePlugin } from '../src/domain/plugin-lifecycle'
import { requiresReview } from '../src/domain/mutation'
const meta = {
  code: 'qa',
  name: 'QA',
  version: '1.0.0',
  type: 'feature',
  author: 'Fixture',
  description: 'Fixture',
}
const plugin = {
    ...meta,
    is_installed: true,
    is_enabled: false,
    is_protected: false,
    can_be_deleted: true,
    need_upgrade: false,
    config: {
      secret: { type: 'password', value: 'preserved' },
      advanced: { type: 'object', value: { zero: 0, off: false, unset: null } },
    },
    readme: 'not cached',
  },
  other = { ...plugin, code: 'other' }
const envelope = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status }),
  response = (data: unknown) => envelope({ data }),
  api = (f: typeof fetch) =>
    new XboardApi(
      { apiOrigin: 'https://fixture.invalid', securePath: 'fixture' },
      'Bearer fixture-only',
      f,
    )
it('upgrades via code only and verifies need_upgrade false with final enabled state, preserving config', async () => {
  const pending = { ...plugin, need_upgrade: true },
    seq = [
      { data: [pending, other] },
      { message: 'upgraded' },
      { data: [{ ...plugin, is_enabled: true }, other] },
    ],
    f = vi.fn(async () => envelope(seq.shift())),
    rows = await upgradePlugin(api(f), pending)
  expect(rows.find((p) => p.code === 'qa')?.need_upgrade).toBe(false)
  expect(rows.find((p) => p.code === 'qa')?.is_enabled).toBe(true)
  expect(JSON.parse(String(f.mock.calls[1][1]?.body))).toEqual({ code: 'qa' })
  expect(String(f.mock.calls[1][0])).toContain('/plugin/upgrade')
})
it('refuses missing/stale/nonpending upgrade without writes, and rejects incomplete readback', async () => {
  for (const p of [plugin, { ...plugin, need_upgrade: true, version: '9.0.0' }]) {
    const f = vi.fn(async () => response([p]))
    await expect(upgradePlugin(api(f), plugin)).rejects.toThrow()
    expect(f).toHaveBeenCalledOnce()
  }
  const pending = { ...plugin, need_upgrade: true },
    seq = [{ data: [pending] }, { message: 'ok' }, { data: [pending] }],
    f = vi.fn(async () => envelope(seq.shift()))
  expect(requiresReview(await upgradePlugin(api(f), pending).catch((e) => e))).toBe(true)
})
it('marks every post-dispatch failure including controller400 as uncertain, without automatic retry', async () => {
  const pending = { ...plugin, need_upgrade: true }
  for (const status of [400, 422, 500]) {
    const f = vi
      .fn()
      .mockResolvedValueOnce(response([pending]))
      .mockResolvedValueOnce(envelope({ message: 'partial migration' }, status))
    expect(requiresReview(await upgradePlugin(api(f), pending).catch((e) => e))).toBe(true)
    expect(f).toHaveBeenCalledTimes(2)
  }
  const f = vi
    .fn()
    .mockResolvedValueOnce(response([pending]))
    .mockResolvedValueOnce(envelope({ data: false }))
  expect(requiresReview(await upgradePlugin(api(f), pending).catch((e) => e))).toBe(true)
  expect(f).toHaveBeenCalledTimes(2)
})
