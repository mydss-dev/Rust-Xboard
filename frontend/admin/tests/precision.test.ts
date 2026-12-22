import { it, expect } from 'vitest'
import { userPayload } from '../src/domain/user'
it('does not resend an unchanged quota above JavaScript safe-integer range', () =>
  expect(
    userPayload({ id: 1, invite_user_id: null, transfer_enable: 9e18 }, { remarks: 'safe' }),
  ).not.toHaveProperty('transfer_enable'))
