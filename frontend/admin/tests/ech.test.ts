import { expect, it, vi } from 'vitest'
import { XboardApi } from '../src/api/client'
import { echName, generateEch, parseEch } from '../src/domain/ech'
function pair(name = 'public.fixture.invalid') {
  const contents = Buffer.concat([
    Buffer.from([7, 0, 32, 0, 32]),
    Buffer.alloc(32, 9),
    Buffer.from([0, 8, 0, 1, 0, 1, 0, 1, 0, 3, 0, name.length]),
    Buffer.from(name),
    Buffer.from([0, 0]),
  ])
  const c = Buffer.concat([Buffer.from([254, 13, 0, contents.length]), contents])
  const pem = (label: string, b: Buffer) =>
    '-----BEGIN ' + label + '-----\n' + b.toString('base64') + '\n-----END ' + label + '-----'
  return {
    key: pem(
      'ECH KEYS',
      Buffer.concat([Buffer.from([0, 32]), Buffer.alloc(32, 3), Buffer.from([0, c.length]), c]),
    ),
    config: pem('ECH CONFIGS', Buffer.concat([Buffer.from([0, c.length]), c])),
  }
}
it('validates backend ECH wire format, paired public config and name', () =>
  expect(parseEch(pair(), 'public.fixture.invalid')).toEqual(pair()))
it.each([
  'https://public.test',
  '*.public.test',
  '-public.test',
  'public-.test',
  '127.0.0.1',
  'public..test',
  '单词.test',
  'a'.repeat(64) + '.test',
])('rejects invalid ECH domain %s', (name) => expect(() => echName(name)).toThrow())
it('normalizes public name', () =>
  expect(echName(' PUBLIC.FIXTURE.INVALID ')).toBe('public.fixture.invalid'))
it('rejects mismatched key/config and wrong names', () => {
  expect(() =>
    parseEch({ ...pair(), config: pair('other.fixture.invalid').config }, 'public.fixture.invalid'),
  ).toThrow()
  expect(() => parseEch(pair(), 'other.fixture.invalid')).toThrow()
})
it.each([
  {},
  null,
  { key: 'bad', config: 'bad' },
  { key: pair().key, config: pair().config.replace('CONFIGS', 'KEYS') },
])('rejects malformed ECH response %#', (raw) =>
  expect(() => parseEch(raw, 'public.fixture.invalid')).toThrow(),
)
it('generation is an explicit GET with no node write or cache result', async () => {
  const f = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(JSON.stringify({ data: pair(), extra: 'discard' }))),
    api = new XboardApi({ apiOrigin: 'https://fixture.invalid', securePath: 'fixture' }, '', f)
  expect(await generateEch(api, 'public.fixture.invalid')).toEqual(pair())
  expect(f).toHaveBeenCalledTimes(1)
  expect(String(f.mock.calls[0][0])).toContain('generateEchKey?public_name=public.fixture.invalid')
  expect(f.mock.calls[0][1]?.method).toBe('GET')
  expect(f.mock.calls[0][1]?.body).toBeUndefined()
})
it('ECH error never retains backend private data', async () => {
  const f = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        new Response(JSON.stringify({ message: 'private-canary' }), { status: 500 }),
      ),
    api = new XboardApi({ apiOrigin: 'https://fixture.invalid', securePath: 'fixture' }, '', f)
  const e = await generateEch(api, 'public.fixture.invalid').catch((e) => e)
  expect(e.message).not.toContain('private-canary')
})
