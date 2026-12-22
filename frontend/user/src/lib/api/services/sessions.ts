import { apiClient } from '@/lib/api/client'
import { appConfig } from '@/lib/config'
import { normalizeSessions } from '@/lib/api/normalizers/sessions'
export async function getAccountSessions() {
  if (appConfig.enableMock) return normalizeSessions([
    { id: 1, device: 'Chrome · Windows', is_current: true, created_at: 1795564800 },
    { id: 2, device: 'Safari · iPhone', is_current: false, created_at: 1795651200 },
  ])
  const response = await apiClient.get('/api/v1/user/getActiveSession')
  return normalizeSessions(response.data.data)
}
export async function removeAccountSession(id: string) {
  if (appConfig.enableMock) return true
  const response = await apiClient.post('/api/v1/user/removeActiveSession', { session_id: id })
  if (response.data?.data !== true) throw new Error('移除会话失败，请重试')
  return true
}
