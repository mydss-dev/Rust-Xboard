import { normalizeNodeStatus, type RawNodeStatus } from '@/lib/api/normalizers/node-status'
import { apiClient } from '@/lib/api/client'
import { mockNodeStatuses } from '@/lib/api/mock'
import { appConfig } from '@/lib/config'
import type { ApiEnvelope } from '@/lib/api/types'

export async function getNodeStatuses() {
  if (appConfig.enableMock) return mockNodeStatuses
  const response = await apiClient.get<ApiEnvelope<RawNodeStatus[]>>(appConfig.nodeStatus.apiPath)
  const data = Array.isArray(response.data.data) ? response.data.data : []
  return data.map((item, index) => normalizeNodeStatus(item, index))
}
