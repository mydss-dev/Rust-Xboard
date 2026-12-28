import { isRecord, type RecordData, type XboardApi } from '@/api/client'
import {
  assertConfigFresh,
  flattenConfig,
  verifyConfig,
  verifyConfigPreserved,
} from '@/domain/config'
import { maskedSecret } from '@/domain/config-fields'
import { verifiedMutation } from '@/domain/mutation'
import { ReadbackError } from '@/domain/records'

const tokenKey = 'server_token'
const requireKey = 'node_auth_require_machine_token'
async function readConfig(api: XboardApi) {
  const result = await api.admin('config/fetch')
  if (!isRecord(result)) throw new ReadbackError(['配置格式'])
  return result
}

export async function revealServerToken(api: XboardApi): Promise<string | null> {
  const result = await api.admin('config/serverToken/reveal')
  if (!isRecord(result) || !Object.hasOwn(result, tokenKey)) throw Error('节点通信密钥响应格式错误')
  const value = result[tokenKey]
  if (value === null || value === '') return null
  if (typeof value !== 'string' || !value.trim() || value === maskedSecret)
    throw Error('后端未返回真实节点通信密钥')
  return value
}

export async function rotateServerToken(api: XboardApi, source: RecordData) {
  const fresh = await readConfig(api)
  assertConfigFresh(source, fresh, [tokenKey])
  let response: unknown
  const saved = await verifiedMutation({
    write: async () => {
      response = await api.admin('config/serverToken/rotate', {})
      return true
    },
    read: () => readConfig(api),
    verify: (saved) => {
      // Rotation returns a newly generated 32-hex key, not a boolean or the masked fetch value.
      if (
        !isRecord(response) ||
        typeof response[tokenKey] !== 'string' ||
        !/^[0-9a-f]{32}$/i.test(response[tokenKey])
      )
        throw new ReadbackError([tokenKey])
      if (flattenConfig(saved)[tokenKey] !== maskedSecret) throw new ReadbackError([tokenKey])
      verifyConfigPreserved(fresh, saved, [tokenKey])
    },
  })
  return { token: (response as RecordData)[tokenKey] as string, saved }
}

export async function setNodeAuthRequireMachineToken(
  api: XboardApi,
  source: RecordData,
  enabled: boolean,
  password: string,
) {
  if (typeof enabled !== 'boolean' || !password.length) throw Error('请输入当前管理员密码')
  const fresh = await readConfig(api)
  assertConfigFresh(source, fresh, [requireKey])
  return verifiedMutation({
    write: async () => {
      const result = await api.admin('config/nodeAuthRequireMachineToken', { enabled, password })
      // Backend returns the new value. false is valid ONLY when disabling.
      if (result !== enabled) throw new ReadbackError([requireKey])
      return true
    },
    read: () => readConfig(api),
    verify: (saved) => {
      verifyConfig({ [requireKey]: enabled }, saved)
      verifyConfigPreserved(fresh, saved, [requireKey])
    },
  })
}
