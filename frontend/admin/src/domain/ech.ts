import { isRecord, type XboardApi } from '@/api/client'
export function echName(input: string) {
  const name = input.trim().toLowerCase()
  if (
    name.length > 253 ||
    !name.includes('.') ||
    !name.split('.').every((s) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(s)) ||
    /^\d+(\.\d+){3}$/.test(name)
  )
    throw Error('请输入有效的ASCII公用域名，不含协议、路径或通配符')
  return name
}
function pem(value: unknown, label: string) {
  if (typeof value !== 'string' || value.length > 8192) throw Error('ECH响应格式无效')
  const match = new RegExp(
    '^-----BEGIN ' +
      label +
      '-----\\r?\\n([A-Za-z0-9+/=\\r\\n]+)\\r?\\n-----END ' +
      label +
      '-----$',
  ).exec(value.trim())
  if (!match) throw Error('ECH PEM格式无效')
  const body = match[1].replace(/\s/g, '')
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(body))
    throw Error('ECH编码无效')
  return Uint8Array.from(atob(body), (c) => c.charCodeAt(0))
}
export function parseEch(data: unknown, name: string) {
  if (!isRecord(data)) throw Error('ECH响应格式无效')
  const key = pem(data.key, 'ECH KEYS'),
    config = pem(data.config, 'ECH CONFIGS'),
    u16 = (b: Uint8Array, i: number) => (b[i] << 8) | b[i + 1]
  // Validate exact backend wire structure and bind private-key container to public config.
  if (
    u16(key, 0) !== 32 ||
    key.length < 40 ||
    u16(key, 34) !== key.length - 36 ||
    u16(config, 0) !== config.length - 2 ||
    key.length - 36 !== config.length - 2 ||
    !key.slice(36).every((v, i) => v === config[i + 2])
  )
    throw Error('ECH密钥与配置不匹配')
  const c = config.slice(2)
  if (
    u16(c, 0) !== 0xfe0d ||
    u16(c, 2) !== c.length - 4 ||
    u16(c, 5) !== 0x20 ||
    u16(c, 7) !== 32 ||
    u16(c, 41) !== 8 ||
    c[51] !== 0 ||
    c[52] !== name.length ||
    new TextDecoder().decode(c.slice(53, 53 + name.length)) !== name ||
    c.length !== 55 + name.length ||
    u16(c, c.length - 2) !== 0
  )
    throw Error('ECH公用域名或配置结构不匹配')
  return { key: data.key as string, config: data.config as string }
}
export async function generateEch(api: XboardApi, input: string) {
  const name = echName(input)
  try {
    return parseEch(
      await api.admin('server/manage/generateEchKey?public_name=' + encodeURIComponent(name)),
      name,
    )
  } catch {
    throw Error('ECH生成或响应校验失败，请检查后端支持；未修改节点')
  }
}
