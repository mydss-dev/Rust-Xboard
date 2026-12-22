import { describe, expect, it, vi } from 'vitest'
import { ApiError, XboardApi } from '../src/api/client'
import { mailTestEmail, sendMailTest } from '../src/domain/mail-test'
import { requiresReview } from '../src/domain/mutation'

const email = 'admin@fixture.invalid',
  privateValue = 'smtp-private-canary'
function fixture(body: unknown, status = 200) {
  const expired = vi.fn()
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValue(new Response(JSON.stringify(body), { status }))
  const api = new XboardApi(
    { apiOrigin: 'https://fixture.invalid', securePath: 'fixture' },
    'Bearer fixture',
    fetcher,
    expired,
  )
  return { api, fetcher, expired }
}
async function failure(promise: Promise<void>, review: boolean) {
  const error = await promise.catch((e) => e)
  expect(error).toBeInstanceOf(Error)
  expect(requiresReview(error)).toBe(review)
  expect(error.message + JSON.stringify(error)).not.toContain(privateValue)
  return error
}
it('SMTP sends an empty POST and only accepts the authenticated recipient with a null error', async () => {
  const { api, fetcher } = fixture({
    data: { email, error: null, config: { password: privateValue } },
  })
  expect(await sendMailTest(api, { kind: 'smtp', email })).toBeUndefined()
  expect(fetcher).toHaveBeenCalledTimes(1)
  const [url, options] = fetcher.mock.calls[0]
  expect(url).toBe('https://fixture.invalid/api/v2/fixture/config/testSendMail')
  expect(options?.method).toBe('POST')
  expect(JSON.parse(String(options?.body))).toEqual({})
})
it.each(['verify', 'notify', 'remindExpire', 'remindTraffic', 'mailLogin'])(
  'template %s sends only saved template name and a trimmed recipient',
  async (name) => {
    const { api, fetcher } = fixture({ data: true })
    await sendMailTest(api, { kind: 'template', name, email: ' ' + email + ' ' })
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(fetcher.mock.calls[0][0]).toMatch(/\/mail\/template\/test$/)
    expect(JSON.parse(String(fetcher.mock.calls[0][1]?.body))).toEqual({ name, email })
  },
)
it('uses the original authenticated-account default when a template recipient is blank', async () => {
  const { api, fetcher } = fixture({ data: true })
  await sendMailTest(api, { kind: 'template', name: 'verify', email: '  ' })
  expect(JSON.parse(String(fetcher.mock.calls[0][1]?.body))).toEqual({ name: 'verify' })
  expect(() => mailTestEmail('')).toThrow('邮箱')
})
it.each([
  'bad',
  'a@b',
  'a@b.test,c@d.test',
  'a@b.test;c@d.test',
  '<a@b.test>',
  'a @b.test',
  'a'.repeat(250) + '@b.test',
])('invalid recipient %s is rejected before any request', async (value) => {
  const { api, fetcher } = fixture({ data: true })
  expect(() => mailTestEmail(value)).toThrow('邮箱')
  await expect(
    sendMailTest(api, { kind: 'template', name: 'notify', email: value }),
  ).rejects.toThrow('邮箱')
  expect(fetcher).not.toHaveBeenCalled()
})
it('rejects unknown template names without sending', async () => {
  const { api, fetcher } = fixture({ data: true })
  await expect(sendMailTest(api, { kind: 'template', name: '../other', email })).rejects.toThrow(
    '名称',
  )
  expect(fetcher).not.toHaveBeenCalled()
})
describe('uncertain acknowledgements never trigger retries or retain SMTP secrets', () => {
  it.each([
    { email, error: privateValue, config: privateValue },
    { email, config: privateValue },
    { email, error: '' },
    { email, error: false },
    { email: 'other@fixture.invalid', error: null },
    true,
    null,
    [],
  ])('SMTP unexpected log %#', async (data) => {
    const { api, fetcher } = fixture({ data })
    await failure(sendMailTest(api, { kind: 'smtp', email }), true)
    expect(fetcher).toHaveBeenCalledTimes(1)
  })
  it.each([false, null, {}, { success: true }, 'true', []])(
    'template unexpected data %#',
    async (data) => {
      const { api, fetcher } = fixture({ data })
      await failure(sendMailTest(api, { kind: 'template', name: 'notify', email }), true)
      expect(fetcher).toHaveBeenCalledTimes(1)
    },
  )
  it.each([{}, [], { status: 'fail', message: privateValue }])(
    'malformed envelope %#',
    async (body) => {
      const { api, fetcher } = fixture(body)
      await failure(sendMailTest(api, { kind: 'smtp', email }), true)
      expect(fetcher).toHaveBeenCalledTimes(1)
    },
  )
  it('network interruption is unknown', async () => {
    const { api, fetcher } = fixture({})
    fetcher.mockRejectedValue(Error(privateValue))
    await failure(sendMailTest(api, { kind: 'smtp', email }), true)
    expect(fetcher).toHaveBeenCalledTimes(1)
  })
  it('non JSON response is unknown', async () => {
    const { api, fetcher } = fixture({})
    fetcher.mockResolvedValue(new Response(privateValue))
    await failure(sendMailTest(api, { kind: 'smtp', email }), true)
  })
})
it.each([400, 401, 403, 422, 500, 502])(
  'HTTP %s returns fixed feedback and retains normal auth expiry behavior',
  async (status) => {
    const { api, fetcher, expired } = fixture(
      { message: privateValue, errors: { config: [privateValue] } },
      status,
    )
    const error = await failure(
      sendMailTest(api, { kind: 'template', name: 'notify', email }),
      status >= 500,
    )
    if (status < 500) {
      expect(error).toBeInstanceOf(ApiError)
      expect(error.fields).toEqual({})
    }
    expect(expired).toHaveBeenCalledTimes([401, 403].includes(status) ? 1 : 0)
    expect(fetcher).toHaveBeenCalledTimes(1)
  },
)
