import { expect, it } from 'vitest'
import { auditSummary, HIDDEN, redactAudit } from '../src/domain/audit'

it.each(['Bearer', 'Basic'])(
  'redacts every URI query entry when a repeated ordinary key contains %s credentials',
  (scheme) => {
    const uri =
      '/api/v2/private-entry/user/update?note=ordinary&note=' +
      scheme +
      '%20canary-auth&api_key=canary-key&secret=canary-secret&mode=edit'
    const row = auditSummary({ id: 1, action: 'user.update', uri })
    expect(row.path).toBe(
      '/api/…/user/update?note=ordinary&note=' +
        HIDDEN +
        '&api_key=' +
        HIDDEN +
        '&secret=' +
        HIDDEN +
        '&mode=edit',
    )
    expect(JSON.stringify(row)).not.toMatch(/canary|private-entry/)
  },
)

it('keeps ordinary repeated parameters while hiding credentials in serialized nested URLs', () => {
  const result = redactAudit({
    config: JSON.stringify({
      callback:
        'https://service.test/path?tag=a&tag=b&note=ok&note=Bearer%20canary&token=canary-token&mode=normal',
    }),
    amount: 0,
    enabled: false,
    code: 'SAVE20',
  })
  expect(result).toEqual({
    config: {
      callback:
        'https://service.test/path?tag=a&tag=b&note=ok&note=' +
        HIDDEN +
        '&token=' +
        HIDDEN +
        '&mode=normal',
    },
    amount: 0,
    enabled: false,
    code: 'SAVE20',
  })
})
