import { it, expect } from 'vitest'
import { assertConfigFresh, configPayload, verifyConfig } from '../src/domain/config'

it('accepts original API template trimming and singbox JSON formatting while rejecting changed content', () => {
  expect(() =>
    verifyConfig(
      { subscribe_template_clash: 'proxies: []\n' },
      { subscribe_template: { subscribe_template_clash: 'proxies: []' } },
    ),
  ).not.toThrow()
  expect(() =>
    verifyConfig(
      { subscribe_template_singbox: '{"outbounds":[],"route":{}}' },
      {
        subscribe_template: {
          subscribe_template_singbox: '{\n  "route": {},\n  "outbounds": []\n}',
        },
      },
    ),
  ).not.toThrow()
  expect(() =>
    verifyConfig(
      { subscribe_template_clash: 'a\n  b' },
      { subscribe_template: { subscribe_template_clash: 'a\nb' } },
    ),
  ).toThrow('回读')
  expect(() =>
    verifyConfig(
      { subscribe_template_singbox: '{"outbounds":[]}' },
      { subscribe_template: { subscribe_template_singbox: '{"outbounds":[{}]}' } },
    ),
  ).toThrow('回读')
})
const source = {
  site: {
    app_name: 'Original',
    subscribe_url: 'https://subscription.example.test',
    stop_register: false,
  },
  email: { email_password: 'fixture-only', email_port: 587 },
  safe: { email_whitelist_suffix: ['example.test'] },
}
it('sends only changed fields, preserving unseen groups and subscription domain', () => {
  expect(configPayload(source, { app_name: 'Updated' })).toEqual({ app_name: 'Updated' })
  expect(source.site.subscribe_url).toBe('https://subscription.example.test')
  expect(source.email.email_password).toBe('fixture-only')
})
it('preserves false and parses full array configurations without flattening their contents', () =>
  expect(
    configPayload(source, {
      stop_register: false,
      email_whitelist_suffix: '["example.test","other.test"]',
    }),
  ).toEqual({ stop_register: 0, email_whitelist_suffix: ['example.test', 'other.test'] }))
it('rejects malformed JSON and unknown config keys before writes', () => {
  expect(() => configPayload(source, { email_whitelist_suffix: '{bad' })).toThrow('JSON')
  expect(() => configPayload(source, { unknown: 'value' })).toThrow('未知配置项')
})
it('detects concurrent changes in fields being saved while tolerating unrelated changes', () => {
  expect(() =>
    assertConfigFresh(source, { ...source, site: { ...source.site, app_name: 'Other' } }, [
      'app_name',
    ]),
  ).toThrow('其他操作更新')
  expect(() =>
    assertConfigFresh(source, { ...source, email: { ...source.email, email_port: 465 } }, [
      'app_name',
    ]),
  ).not.toThrow()
})
it('confirms reloaded configuration and reports silent write loss', () => {
  expect(() =>
    verifyConfig(
      { app_name: 'New', email_port: 587 },
      {
        ...source,
        site: { ...source.site, app_name: 'New' },
        email: { ...source.email, email_port: '587' },
      },
    ),
  ).not.toThrow()
  expect(() => verifyConfig({ app_name: 'New' }, source)).toThrow('回读存在差异')
})

it('requires the saved boolean to be explicitly returned and valid', () => {
  const expected = { force_https: false }
  expect(() => verifyConfig(expected, { site: {} })).toThrow('force_https')
  expect(() => verifyConfig(expected, { site: { force_https: 'unexpected' } })).toThrow(
    'force_https',
  )
  expect(() => verifyConfig(expected, { site: { force_https: false } })).not.toThrow()
})
