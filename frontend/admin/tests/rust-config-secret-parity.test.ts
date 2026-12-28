import { expect, it } from 'vitest'
import { XboardApi } from '../src/api/client'
import {
  saveConfig,
  configPayload,
  verifyConfig,
  verifyConfigPreserved,
} from '../src/domain/config'
import { maskedSecret, configKnown, validateConfigValue } from '../src/domain/config-fields'
import { savePayment } from '../src/domain/payment'
import { settingVisible, effectiveSettingValue } from '../src/domain/settings-layout'

const json = (data: unknown) => new Response(JSON.stringify({ data }))
const api = (responses: unknown[], writes: unknown[] = []) =>
  new XboardApi(
    { apiOrigin: 'https://backend.invalid', securePath: 'test' },
    '',
    async (_url, opts) => {
      if (opts?.method === 'POST') writes.push(JSON.parse(String(opts.body)))
      if (!responses.length) throw Error('unexpected API call')
      return json(responses.shift())
    },
  )

it('saves new or replacement secrets without real plaintext readback; rejected saves stay rejected', async () => {
  const before = { server: { server_token: null }, email: { email_password: maskedSecret } }
  const after = { server: { server_token: maskedSecret }, email: { email_password: maskedSecret } }
  const writes: unknown[] = []
  const changes = { server_token: 'new-token-123456789', email_password: 'smtp-secret' }
  expect(await saveConfig(api([before, true, after], writes), before, changes)).toEqual(after)
  expect(writes).toEqual([changes])
  await expect(saveConfig(api([before, false]), before, changes)).rejects.toThrow()
  await expect(saveConfig(api([before, null, after]), before, changes)).rejects.toThrow()
  await expect(saveConfig(api([before, true, before]), before, changes)).rejects.toThrow(
    'server_token',
  )
  expect(() => verifyConfig({ email_password: 'new' }, { email: {} })).toThrow('email_password')
})

it('distinguishes secret retention, clearing and public keys from the mask', () => {
  const existing = {
    email: { email_password: maskedSecret },
    server: { server_token: maskedSecret },
  }
  expect(configPayload(existing, { server_token: maskedSecret })).toEqual({
    server_token: maskedSecret,
  })
  expect(() =>
    configPayload({ server: { server_token: null } }, { server_token: maskedSecret }),
  ).toThrow()
  expect(configPayload(existing, { email_password: '' })).toEqual({ email_password: '' })
  expect(() =>
    verifyConfig({ email_password: '' }, { email: { email_password: null } }),
  ).not.toThrow()
  expect(() =>
    verifyConfig({ email_password: '' }, { email: { email_password: '' } }),
  ).not.toThrow()
  expect(() => verifyConfig({ email_password: '' }, existing)).toThrow('email_password')
  expect(() =>
    verifyConfig(
      { recaptcha_site_key: 'public-value' },
      { safe: { recaptcha_site_key: maskedSecret } },
    ),
  ).toThrow()
  expect(() =>
    verifyConfig({ turnstile_secret_key: 'new' }, { safe: { turnstile_secret_key: maskedSecret } }),
  ).not.toThrow()
})

const safe = {
  safe: {
    captcha_enable: false,
    recaptcha_enable: false,
    admin_captcha_enable: false,
    admin_captcha_enable_explicit: false,
  },
}
it('verifies inherited captcha changes rather than excluding them from readback', async () => {
  const saved = {
    safe: {
      ...safe.safe,
      captcha_enable: true,
      recaptcha_enable: true,
      admin_captcha_enable: true,
    },
  }
  const writes: unknown[] = []
  expect(
    await saveConfig(api([safe, true, saved], writes), safe, { captcha_enable: true }),
  ).toEqual(saved)
  expect(writes).toEqual([{ captcha_enable: true }])
  expect(() =>
    verifyConfigPreserved(safe, { safe: { ...saved.safe, admin_captcha_enable: false } }, [
      'captcha_enable',
    ]),
  ).toThrow('admin_captcha_enable')
  expect(() =>
    verifyConfigPreserved(safe, { safe: { ...saved.safe, recaptcha_enable: false } }, [
      'captcha_enable',
    ]),
  ).toThrow('recaptcha_enable')
  const explicit = {
    safe: { ...safe.safe, admin_captcha_enable: true, admin_captcha_enable_explicit: true },
  }
  expect(
    await saveConfig(api([safe, true, explicit]), safe, { admin_captcha_enable: true }),
  ).toEqual(explicit)
  expect(() =>
    verifyConfigPreserved(
      safe,
      { safe: { ...explicit.safe, admin_captcha_enable_explicit: false } },
      ['admin_captcha_enable'],
    ),
  ).toThrow('admin_captcha_enable_explicit')
  const fixed = { safe: { ...safe.safe, admin_captcha_enable_explicit: true } }
  expect(() =>
    verifyConfigPreserved(
      fixed,
      {
        safe: {
          ...fixed.safe,
          captcha_enable: true,
          recaptcha_enable: true,
          admin_captcha_enable: true,
        },
      },
      ['captcha_enable'],
    ),
  ).toThrow('admin_captcha_enable')
})

it('renders captcha provider configuration if either gate is enabled and supports ticket settings', () => {
  const values = { ...safe.safe, captcha_type: 'turnstile' }
  expect(effectiveSettingValue('admin_captcha_enable', values, { captcha_enable: true })).toBe(true)
  expect(settingVisible('turnstile_secret_key', values, { admin_captcha_enable: true })).toBe(true)
  expect(settingVisible('recaptcha_key', values, { admin_captcha_enable: true })).toBe(false)
  expect(settingVisible('turnstile_secret_key', values, {})).toBe(false)
  for (const key of [
    'admin_captcha_enable',
    'ticket_image_upload_enable',
    'ticket_image_retention_days',
  ])
    expect(configKnown(key)).toBe(true)
  expect(validateConfigValue('ticket_image_upload_enable', false, true)).toBe(false)
  expect(validateConfigValue('ticket_image_retention_days', 0, 180)).toBe(0)
  expect(() => validateConfigValue('ticket_image_retention_days', 3651, 180)).toThrow()
})

const payment = {
  id: 8,
  uuid: 'mock-id',
  name: 'fixture',
  payment: 'EPay',
  icon: null,
  notify_domain: null,
  handling_fee_fixed: 0,
  handling_fee_percent: 0,
  enable: false,
  config: { url: 'https://example.test', pid: '1', key: maskedSecret },
}
it('creates, rotates and preserves gateway secrets with actual masked fetch responses', async () => {
  const writes: unknown[] = []
  const submitted = { ...payment.config, key: 'new-pay-secret' }
  expect(
    await savePayment(
      api([[], true, [payment]], writes),
      { ...payment, id: undefined },
      {},
      submitted,
    ),
  ).toEqual(payment)
  expect(
    await savePayment(api([[payment], true, [payment]], writes), payment, {}, submitted),
  ).toEqual(payment)
  expect(
    await savePayment(api([[payment], true, [payment]], writes), payment, {}, payment.config),
  ).toEqual(payment)
  expect(writes).toEqual([
    expect.objectContaining({ config: submitted }),
    expect.objectContaining({ id: 8, config: submitted }),
    expect.objectContaining({ id: 8, config: payment.config }),
  ])
  await expect(
    savePayment(api([[], true]), { ...payment, id: undefined }, {}, payment.config),
  ).rejects.toThrow('key')
  await expect(savePayment(api([[payment], false]), payment, {}, submitted)).rejects.toThrow()
  await expect(
    savePayment(api([[payment], null, [payment]]), payment, {}, submitted),
  ).rejects.toThrow()
  await expect(
    savePayment(
      api([[payment], true, [{ ...payment, config: { ...payment.config, key: '' } }]]),
      payment,
      {},
      submitted,
    ),
  ).rejects.toThrow('config')
  await expect(
    savePayment(
      api([[payment], true, [{ ...payment, config: { ...payment.config, pid: 'different' } }]]),
      payment,
      {},
      submitted,
    ),
  ).rejects.toThrow('config')
})

it('preserves public keys and confirms an optional secret clear only when actually empty', async () => {
  const stripe = {
    ...payment,
    payment: 'Stripe',
    config: {
      stripe_pk_live: 'pk_old',
      stripe_sk_live: maskedSecret,
      stripe_webhook_key: maskedSecret,
    },
  }
  const changed = { ...stripe.config, stripe_pk_live: 'pk_new', stripe_webhook_key: '' }
  const saved = { ...stripe, config: { ...changed, stripe_sk_live: maskedSecret } }
  expect(await savePayment(api([[stripe], true, [saved]]), stripe, {}, changed)).toEqual(saved)
  await expect(savePayment(api([[stripe], true, [stripe]]), stripe, {}, changed)).rejects.toThrow(
    'config',
  )
  await expect(
    savePayment(
      api([
        [stripe],
        true,
        [{ ...saved, config: { ...saved.config, stripe_pk_live: maskedSecret } }],
      ]),
      stripe,
      {},
      changed,
    ),
  ).rejects.toThrow('config')
})

it('matches raw nested Rust payment config without masking public differences', async () => {
  const submitted = {
    ...payment.config,
    key: 'new-pay-secret',
    type: '',
    extra: { note: ' text ' },
  }
  const saved = { ...payment, config: { ...submitted, key: maskedSecret } }
  expect(await savePayment(api([[payment], true, [saved]]), payment, {}, submitted)).toEqual(saved)
  await expect(
    savePayment(
      api([[payment], true, [{ ...saved, config: { ...saved.config, type: 'different' } }]]),
      payment,
      {},
      submitted,
    ),
  ).rejects.toThrow('config')
})
