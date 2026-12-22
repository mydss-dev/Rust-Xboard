import { it, expect, vi } from 'vitest'
import { XboardApi } from '../src/api/client'
import { requiresReview } from '../src/domain/mutation'
import {
  pluginPayload,
  pluginValues,
  savePluginConfig,
  pluginSummaries,
  changePluginState,
} from '../src/domain/plugin'
const source = {
  key: { type: 'password', value: 'fixture-only' },
  optional: { type: 'text', value: null },
  advanced: { type: 'json', value: { nested: [0, false, null] } },
}
it('preserves untouched null and advanced values in a replacing plugin save', () => {
  expect(pluginPayload(source, { key: 'updated' })).toEqual({
    key: 'updated',
    optional: null,
    advanced: { nested: [0, false, null] },
  })
  expect(() => pluginPayload(source, { unlisted: 1 })).toThrow('未知')
})
const plugin = {
    code: 'fixture',
    version: '1.0',
    is_installed: true,
    is_enabled: false,
    is_protected: false,
  },
  response = (data: unknown) => new Response(JSON.stringify({ data })),
  makeApi = (f: typeof fetch) =>
    new XboardApi({ apiOrigin: 'https://backend.example', securePath: 'x' }, '', f)
it('strips global config values from the cached plugin list', async () => {
  const f = vi
    .fn()
    .mockResolvedValue(response([{ ...plugin, config: source, readme: 'private metadata' }]))
  expect((await pluginSummaries(makeApi(f)))[0]).not.toHaveProperty('config')
})
it('refuses a stale plugin lifecycle action before writing', async () => {
  const f = vi.fn().mockResolvedValue(response([{ ...plugin, is_enabled: true }]))
  await expect(changePluginState(makeApi(f), plugin, 'enable')).rejects.toThrow('状态或版本已变化')
  expect(f).toHaveBeenCalledOnce()
})
it('allows disabled core-plugin uninstall through the original API and refuses saving after uninstall', async () => {
  const core = { ...plugin, is_protected: true },
    f = vi
      .fn()
      .mockResolvedValueOnce(response([core]))
      .mockResolvedValueOnce(new Response(JSON.stringify({ message: 'uninstalled' })))
      .mockResolvedValueOnce(response([{ ...core, is_installed: false }]))
  expect((await changePluginState(makeApi(f), core, 'uninstall'))[0].is_installed).toBe(false)
  expect(JSON.parse(f.mock.calls[1][1].body)).toEqual({ code: core.code })
  const removed = vi.fn().mockResolvedValue(response([{ ...plugin, is_installed: false }]))
  await expect(
    savePluginConfig(makeApi(removed), 'fixture', source, { key: 'changed' }),
  ).rejects.toThrow('未安装')
  expect(removed).toHaveBeenCalledOnce()
})
it('compares configuration schema types before an replacing save', async () => {
  const f = vi
    .fn()
    .mockResolvedValueOnce(response([plugin]))
    .mockResolvedValueOnce(response({ ...source, key: { ...source.key, type: 'number' } }))
  await expect(savePluginConfig(makeApi(f), 'fixture', source, { key: 'changed' })).rejects.toThrow(
    '配置已变化',
  )
  expect(f).toHaveBeenCalledTimes(2)
})
it('confirms a message-only enable action with a fresh sanitized state readback', async () => {
  const f = vi
    .fn()
    .mockResolvedValueOnce(response([plugin]))
    .mockResolvedValueOnce(new Response(JSON.stringify({ message: 'enabled' })))
    .mockResolvedValueOnce(response([{ ...plugin, is_enabled: true, config: source }]))
  const rows = await changePluginState(makeApi(f), plugin, 'enable')
  expect(rows[0].is_enabled).toBe(true)
  expect(rows[0]).not.toHaveProperty('config')
  expect(JSON.parse(f.mock.calls[1][1].body)).toEqual({ code: 'fixture' })
})
it('treats plugin lifecycle controller400 as potentially partial and never repeats the write', async () => {
  const f = vi
    .fn()
    .mockResolvedValueOnce(response([plugin]))
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ message: 'partial rollback' }), { status: 400 }),
    )
  expect(
    requiresReview(await changePluginState(makeApi(f), plugin, 'uninstall').catch((e) => e)),
  ).toBe(true)
  expect(f).toHaveBeenCalledTimes(2)
})
it('accepts normalized nested request strings without losing false, zero, null or internal text', async () => {
  const changes = {
      key: ' fixture-key ',
      advanced: { nested: [0, false, null, ' spaced '], text: 'first\n  indent\nlast' },
    },
    saved = {
      ...source,
      key: { ...source.key, value: 'fixture-key' },
      advanced: {
        ...source.advanced,
        value: { nested: [0, false, null, 'spaced'], text: 'first\n  indent\nlast' },
      },
    },
    f = vi
      .fn()
      .mockResolvedValueOnce(response([plugin]))
      .mockResolvedValueOnce(response(source))
      .mockResolvedValueOnce(new Response(JSON.stringify({ message: 'success' })))
      .mockResolvedValueOnce(response(saved))
  expect(
    pluginValues(await savePluginConfig(makeApi(f), 'fixture', source, changes)).advanced,
  ).toEqual(saved.advanced.value)
  expect(JSON.parse(f.mock.calls[2][1].body).config.key).toBe(' fixture-key ')
})
it('verifies a message-only write receipt by loading the complete configuration again', async () => {
  const next = { ...source, key: { ...source.key, value: 'updated' } }
  const f = vi
    .fn()
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ data: [{ code: 'fixture', is_installed: true }] })),
    )
    .mockResolvedValueOnce(new Response(JSON.stringify({ data: source })))
    .mockResolvedValueOnce(new Response(JSON.stringify({ message: 'success' })))
    .mockResolvedValueOnce(new Response(JSON.stringify({ data: next })))
  const api = new XboardApi({ apiOrigin: 'https://backend.example', securePath: 'x' }, '', f)
  expect(pluginValues(await savePluginConfig(api, 'fixture', source, { key: 'updated' }))).toEqual(
    pluginPayload(source, { key: 'updated' }),
  )
  expect(JSON.parse(f.mock.calls[2][1].body).config.optional).toBeNull()
})
