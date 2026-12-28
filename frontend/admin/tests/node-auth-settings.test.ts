import { expect, it } from 'vitest'
import { XboardApi } from '../src/api/client'
import { configPayload, saveConfig } from '../src/domain/config'
import { maskedSecret } from '../src/domain/config-fields'
import { settingsSections } from '../src/domain/settings-layout'
import {
  revealServerToken,
  rotateServerToken,
  setNodeAuthRequireMachineToken,
} from '../src/domain/node-auth-settings'

const source = {
  server: {
    server_token: maskedSecret,
    node_auth_require_machine_token: false,
    fast_cutoff_enable: true,
    real_ip_resolve_enable: true,
  },
  safe: { login_with_mail_link_enable: false },
}
const token = 'ab'.repeat(16)
const enabled = { ...source, server: { ...source.server, node_auth_require_machine_token: true } }
const json = (data: unknown) => new Response(JSON.stringify({ data }))
const rejectedPassword = () =>
  new Response(JSON.stringify({ status: 'fail', message: '管理员密码错误' }), { status: 400 })
const api = (responses: Response[], calls: unknown[] = []) =>
  new XboardApi(
    { apiOrigin: 'https://fixture.invalid', securePath: 'fixture' },
    '',
    async (url, opts) => {
      calls.push([
        new URL(String(url)).pathname,
        opts?.method,
        opts?.body ? JSON.parse(String(opts.body)) : undefined,
      ])
      if (!responses.length) throw Error('unexpected request')
      return responses.shift()!
    },
  )
it('reveals only by intentional dedicated GET and rejects a masked response', async () => {
  const calls: unknown[] = []
  expect(await revealServerToken(api([json({ server_token: token })], calls))).toBe(token)
  expect(calls).toEqual([['/api/v2/fixture/config/serverToken/reveal', 'GET', undefined]])
  expect(await revealServerToken(api([json({ server_token: null })]))).toBeNull()
  await expect(revealServerToken(api([json({ server_token: maskedSecret })]))).rejects.toThrow(
    '真实节点通信密钥',
  )
  await expect(revealServerToken(api([json({})]))).rejects.toThrow()
})
it('rotates via POST and validates generated secret and masked readback without re-revealing', async () => {
  const calls: unknown[] = []
  expect(
    await rotateServerToken(
      api([json(source), json({ server_token: token }), json(source)], calls),
      source,
    ),
  ).toEqual({ token, saved: source })
  expect(calls).toEqual([
    ['/api/v2/fixture/config/fetch', 'GET', undefined],
    ['/api/v2/fixture/config/serverToken/rotate', 'POST', {}],
    ['/api/v2/fixture/config/fetch', 'GET', undefined],
  ])
  await expect(
    rotateServerToken(
      api([json(source), json({ server_token: maskedSecret }), json(source)]),
      source,
    ),
  ).rejects.toThrow('server_token')
  await expect(
    rotateServerToken(
      api([
        json(source),
        json({ server_token: token }),
        json({ ...source, server: { ...source.server, server_token: null } }),
      ]),
      source,
    ),
  ).rejects.toThrow('server_token')
})
it('uses current password only in protected endpoint, verifies actual true/false new state and rejects wrong password', async () => {
  const calls: unknown[] = []
  expect(
    await setNodeAuthRequireMachineToken(
      api([json(source), json(true), json(enabled)], calls),
      source,
      true,
      'fixture-password',
    ),
  ).toEqual(enabled)
  expect(
    await setNodeAuthRequireMachineToken(
      api([json(enabled), json(false), json(source)], calls),
      enabled,
      false,
      'fixture-password',
    ),
  ).toEqual(source)
  expect(calls.filter((c) => Array.isArray(c) && c[1] === 'POST')).toEqual([
    [
      '/api/v2/fixture/config/nodeAuthRequireMachineToken',
      'POST',
      { enabled: true, password: 'fixture-password' },
    ],
    [
      '/api/v2/fixture/config/nodeAuthRequireMachineToken',
      'POST',
      { enabled: false, password: 'fixture-password' },
    ],
  ])
  await expect(
    setNodeAuthRequireMachineToken(api([json(source), rejectedPassword()]), source, true, 'bad'),
  ).rejects.toThrow('管理员密码错误')
  await expect(
    setNodeAuthRequireMachineToken(
      api([json(source), json(false)]),
      source,
      true,
      'fixture-password',
    ),
  ).rejects.toThrow('node_auth_require_machine_token')
  await expect(
    setNodeAuthRequireMachineToken(
      api([json(source), json(true), json(source)]),
      source,
      true,
      'fixture-password',
    ),
  ).rejects.toThrow('node_auth_require_machine_token')
  await expect(
    setNodeAuthRequireMachineToken(api([json(enabled)]), source, true, 'fixture-password'),
  ).rejects.toThrow('配置已被其他操作更新')
  expect(() => configPayload(source, { node_auth_require_machine_token: true })).toThrow(
    '仅支持读取',
  )
})
it('ordinary switches save on their real keys in the existing security and server categories', async () => {
  const changes = {
    login_with_mail_link_enable: true,
    fast_cutoff_enable: false,
    real_ip_resolve_enable: false,
  }
  const saved = {
    server: { ...source.server, fast_cutoff_enable: false, real_ip_resolve_enable: false },
    safe: { login_with_mail_link_enable: true },
  }
  expect(configPayload(source, changes)).toEqual(changes)
  expect(await saveConfig(api([json(source), json(true), json(saved)]), source, changes)).toEqual(
    saved,
  )
  expect(settingsSections('server', Object.entries(source.server))).toContainEqual({
    title: '认证与连接控制',
    fields: [
      ['node_auth_require_machine_token', false],
      ['fast_cutoff_enable', true],
      ['real_ip_resolve_enable', true],
    ],
  })
  expect(settingsSections('safe', Object.entries(source.safe))).toEqual([
    { title: '用户登录', fields: [['login_with_mail_link_enable', false]] },
  ])
})
