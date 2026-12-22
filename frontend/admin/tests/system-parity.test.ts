import { it, expect, vi } from 'vitest'
import { configField } from '../src/domain/config-fields'
import { configPayload } from '../src/domain/config'
import { pluginDirectory } from '../src/domain/plugin-package'
import { changePluginState } from '../src/domain/plugin'
import { XboardApi } from '../src/api/client'

it('retains the real settings contracts for trial plans, SMTP password and visible credentials', () => {
  const source = {
    site: { try_out_plan_id: 1, try_out_hour: 1 },
    email: { email_password: 'saved', email_username: 'admin' },
    server: { server_token: 'fixture-server-token' },
    telegram: { telegram_bot_token: 'fixture-token' },
  }
  expect(configPayload(source, { try_out_plan_id: '0' })).toEqual({ try_out_plan_id: 0 })
  expect(configPayload(source, { try_out_plan_id: '2' })).toEqual({ try_out_plan_id: 2 })
  expect(configField('email_password', '').kind).toBe('password')
  for (const key of ['email_username', 'server_token', 'telegram_bot_token'])
    expect(configField(key, '').kind).toBe('text')
  expect(pluginDirectory('1_qa__demo')).toBe('1QaDemo')
})
it('keeps the backend rule requiring enabled plugins to be disabled before uninstall', async () => {
  const plugin = {
    code: 'qa',
    version: '1.0.0',
    is_enabled: true,
    is_installed: true,
    is_protected: false,
  }
  const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: [plugin] })))
  const api = new XboardApi(
    { apiOrigin: 'https://preview.invalid', securePath: 'test' },
    '',
    fetcher,
  )
  await expect(changePluginState(api, plugin, 'uninstall')).rejects.toThrow('先关闭')
  expect(fetcher).toHaveBeenCalledOnce()
})
