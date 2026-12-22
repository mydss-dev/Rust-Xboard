import { apiClient } from '@/lib/api/client'
import { appConfig } from '@/lib/config'
import { tokenStorage } from '@/lib/storage'
import { normalizeSessions } from '@/lib/api/normalizers/sessions'
export async function getAccountSessions() {
  if (appConfig.enableMock) return normalizeSessions([
    { id: 1, name: 'Chrome · Windows', created_at: '2026-11-25T08:00:00Z', last_used_at: '2026-11-30T02:00:00Z' },
    { id: 2, name: 'Safari · iPhone', created_at: '2026-11-24T08:00:00Z', last_used_at: '2026-11-29T09:00:00Z' },
  ], '1|demo')
  const response = await apiClient.get('/api/v1/user/getActiveSession')
  return normalizeSessions(response.data.data, tokenStorage.get())
}
export async function removeAccountSession(id: string) {
  if (appConfig.enableMock) return true
  const response = await apiClient.post('/api/v1/user/removeActiveSession', { session_id: id })
  if (response.data?.data !== true) throw new Error('移除会话失败，请重试')
  return true
}
