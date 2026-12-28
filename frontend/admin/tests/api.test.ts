import { describe, it, expect, vi } from 'vitest'
import { XboardApi, ApiError, connection, pagination } from '../src/api/client'
const config = { apiOrigin: 'https://backend.example', securePath: 'admin-test' }
const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } })
describe('XBoard API contract', () => {
  it('keeps the Bearer token verbatim and posts pagination/filter/sort as JSON', async () => {
    const f = vi.fn(async () =>
      json({ data: { total: 3, current_page: 2, per_page: 1, last_page: 3, data: [{ id: 2 }] } }),
    )
    const api = new XboardApi(config, 'Bearer secret', f)
    const body = {
      current: 2,
      pageSize: 1,
      filter: [{ id: 'email', value: 'like:a+b@x.example' }],
      sort: [{ id: 'id', desc: true }],
    }
    expect((await api.paged('user', body)).current_page).toBe(2)
    expect(f).toHaveBeenCalledOnce()
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://backend.example/api/v2/admin-test/user/fetch')
    expect(init.headers).toMatchObject({ Authorization: 'Bearer secret' })
    expect(JSON.parse(String(init.body))).toEqual(body)
    expect(init.credentials).toBe('omit')
  })
  it('supports legacy data arrays and status envelopes', async () => {
    const api = new XboardApi(
      config,
      '',
      vi
        .fn()
        .mockResolvedValueOnce(json({ data: [{ id: 1 }] }))
        .mockResolvedValueOnce(json({ status: 'success', data: [] })),
    )
    expect(await api.list('server/route/fetch')).toEqual([{ id: 1 }])
    expect(await api.list('server/group/fetch')).toEqual([])
  })
  it('does not accept HTML returned with HTTP 200', async () => {
    const api = new XboardApi(config, '', async () => new Response('<html>user app</html>'))
    await expect(api.list('server/manage/getNodes')).rejects.toThrow('非 JSON')
  })
  it('does not interpret a business failure as success', async () => {
    const api = new XboardApi(config, '', async () =>
      json({ status: 'fail', message: '保存失败', data: false }),
    )
    await expect(api.admin('server/manage/save', {})).rejects.toThrow('保存失败')
  })
  it('retains field validation errors', async () => {
    const api = new XboardApi(config, '', async () =>
      json({ message: '参数有误', errors: { 'protocol_settings.tls': ['必须是整数'] } }, 422),
    )
    try {
      await api.admin('server/manage/save', {})
      expect.fail()
    } catch (e) {
      expect(e).toBeInstanceOf(ApiError)
      expect((e as ApiError).fields).toEqual({ 'protocol_settings.tls': ['必须是整数'] })
    }
  })
  it.each([401, 403])('expires a rejected session once without retries (%s)', async (status) => {
    const lost = vi.fn(),
      f = vi.fn(async () => json({ message: 'Unauthorized' }, status))
    const api = new XboardApi(config, 'Bearer expired', f, lost)
    await expect(api.list('server/group/fetch')).rejects.toThrow()
    expect(f).toHaveBeenCalledOnce()
    expect(lost).toHaveBeenCalledOnce()
  })
  it('checks an actual admin endpoint after login, not a client role', async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce(json({ data: { auth_data: 'Bearer test', is_admin: true } }))
      .mockResolvedValueOnce(json({ data: { email: 'user@example.test' } }))
      .mockResolvedValueOnce(json({ message: 'Unauthorized' }, 403))
    const api = new XboardApi(config, '', f)
    await expect(api.login('user@example.test', 'example-password')).rejects.toThrow('Unauthorized')
    expect(f.mock.calls.map((c) => c[0])).toEqual([
      'https://backend.example/api/v2/passport/auth/login',
      'https://backend.example/api/v2/user/info',
      'https://backend.example/api/v2/admin-test/server/group/fetch',
    ])
  })
  it('flags an interrupted write as uncertain rather than retrying it', async () => {
    const f = vi.fn(async () => {
      throw Error('network')
    })
    const api = new XboardApi(config, '', f)
    await expect(api.admin('server/manage/save', {})).rejects.toMatchObject({ uncertain: true })
    expect(f).toHaveBeenCalledOnce()
  })
  it('fails closed on malformed pagination', () => {
    expect(() => pagination({ data: [], total: 0 })).toThrow()
    expect(
      pagination({ data: [], total: 0, current_page: 1, per_page: 10, last_page: 1 }).total,
    ).toBe(0)
  })
  it.each([
    'https://example.com/api',
    'https://u:p@example.com',
    'http://example.com',
    'https://example.com?x=1',
  ])('rejects unsafe or ambiguous origins %s', (apiOrigin) => {
    expect(() => connection({ apiOrigin, securePath: 'abc' })).toThrow()
  })
})

it('reports the server Date for a successful machine list without changing the payload', async () => {
  const serverDate = 'Thu, 10 Dec 2026 11:22:28 GMT'
  const readHeaders = vi.fn()
  const api = new XboardApi(
    config,
    '',
    vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ data: [{ id: 1 }] }), { headers: { date: serverDate } }),
      ),
  )
  await expect(
    api.admin('server/machine/fetch', undefined, { onResponseHeaders: readHeaders }),
  ).resolves.toEqual([{ id: 1 }])
  expect(readHeaders).toHaveBeenCalledOnce()
  expect(readHeaders.mock.calls[0][0].get('date')).toBe(serverDate)
})

describe('administrator double factor',()=>{
  it('stores no session on challenge, forwards captcha, then authorizes completed 2FA',async()=>{
    const f=vi.fn()
      .mockResolvedValueOnce(json({data:{requires_two_factor:true,two_factor_token:'challenge',auth_data:''}}))
      .mockResolvedValueOnce(json({data:{auth_data:'Bearer second-factor-session'}}))
      .mockResolvedValueOnce(json({data:{email:'user@example.test'}}))
      .mockResolvedValueOnce(json({data:[]}))
    const api=new XboardApi(config,'',f)
    await expect(api.login('user@example.test','password',{turnstile_token:'proof'})).rejects.toMatchObject({challenge:'challenge'})
    expect(f).toHaveBeenCalledTimes(1)
    expect(JSON.parse(f.mock.calls[0][1].body)).toEqual({email:'user@example.test',password:'password',turnstile_token:'proof'})
    await expect(api.loginTwoFactor('challenge','recovery-code')).resolves.toBe('Bearer second-factor-session')
    expect(f.mock.calls[1][0]).toBe('https://backend.example/api/v2/passport/auth/loginTwoFactor')
    expect(JSON.parse(f.mock.calls[1][1].body)).toEqual({two_factor_token:'challenge',code:'recovery-code'})
    expect(f.mock.calls[3][1].headers.Authorization).toBe('Bearer second-factor-session')
  })
  it('does not authorize a malformed challenge or wrong second factor',async()=>{
    const f=vi.fn()
      .mockResolvedValueOnce(json({data:{requires_two_factor:true,two_factor_token:'',auth_data:'Bearer invalid'}}))
      .mockResolvedValueOnce(json({message:'Wrong code'},400))
    const api=new XboardApi(config,'',f)
    await expect(api.login('user@example.test','password')).rejects.toThrow()
    await expect(api.loginTwoFactor('challenge','wrong')).rejects.toThrow('Wrong code')
    expect(f).toHaveBeenCalledTimes(2)
  })
})
