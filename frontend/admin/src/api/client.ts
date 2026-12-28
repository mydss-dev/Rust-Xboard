import type { CaptchaRequestFields } from '@/lib/captcha'
export type RecordData = Record<string, unknown>
export interface Connection {
  apiOrigin: string
  securePath: string
}
interface RequestOptions {
  envelope?: boolean
  method?: string
  signal?: AbortSignal
  mutating?: boolean
  response?: 'csv' | 'json-value' | 'text'
  deferForbidden?: boolean
  onResponseHeaders?: (headers: Headers) => void
}
export interface PageData {
  data: RecordData[]
  total: number
  current_page: number
  per_page: number
  last_page: number
}
export class TwoFactorRequired extends Error {
  constructor(public challenge: string) { super('需要双重验证') }
}
export class ApiError extends Error {
  constructor(
    message: string,
    public status = 0,
    public fields: Record<string, string[]> = {},
    public uncertain = false,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}
export const isRecord = (v: unknown): v is RecordData =>
  !!v && typeof v === 'object' && !Array.isArray(v)
export function connection(input: Connection): Connection {
  const url = new URL(input.apiOrigin.trim() || window.location.origin)
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== '/' ||
    !['https:', 'http:'].includes(url.protocol)
  )
    throw new Error('后端地址应为完整域名，不含路径、参数或账号')
  if (url.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
    throw new Error('远程后端需要 HTTPS')
  const securePath = input.securePath.trim().replace(/^\/+|\/+$/g, '')
  if (!/^[a-zA-Z0-9_-]+$/.test(securePath)) throw new Error('请填写有效的管理 API 安全路径')
  return { apiOrigin: url.origin, securePath }
}
export function records(data: unknown): RecordData[] {
  if (!Array.isArray(data) || !data.every(isRecord))
    throw new ApiError('接口未返回预期的列表，已停止显示旧数据')
  return data
}
export function pagination(body: unknown): PageData {
  if (!isRecord(body) || !Array.isArray(body.data)) throw new ApiError('分页响应格式不匹配')
  for (const key of ['total', 'current_page', 'per_page', 'last_page'])
    if (!Number.isInteger(body[key]) || Number(body[key]) < (key === 'total' ? 0 : 1))
      throw new ApiError(`分页响应缺少 ${key}`)
  return {
    data: records(body.data),
    total: Number(body.total),
    current_page: Number(body.current_page),
    per_page: Number(body.per_page),
    last_page: Number(body.last_page),
  }
}
export class XboardApi {
  constructor(
    public config: Connection,
    private token = '',
    private fetcher: typeof fetch = fetch,
    private onUnauthorized: () => void = () => {},
  ) {}
  withConnection(config: Connection) {
    return new XboardApi(connection(config), this.token, this.fetcher, this.onUnauthorized)
  }
  async request(path: string, payload?: unknown, opts: RequestOptions = {}): Promise<unknown> {
    const write = payload !== undefined
    const form = typeof FormData !== 'undefined' && payload instanceof FormData
    const mutating = write && opts.mutating !== false
    let response: Response
    try {
      const fetcher = this.fetcher
      response = await fetcher(`${this.config.apiOrigin}${path}`, {
        method: opts.method ?? (write ? 'POST' : 'GET'),
        headers: {
          Accept: opts.response === 'csv' ? 'text/csv, application/json' : 'application/json',
          ...(write && !form ? { 'Content-Type': 'application/json' } : {}),
          ...(this.token ? { Authorization: this.token } : {}),
        },
        body: write ? (form ? payload : JSON.stringify(payload)) : undefined,
        credentials: 'omit',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
        signal: opts.signal
          ? AbortSignal.any([opts.signal, AbortSignal.timeout(20000)])
          : AbortSignal.timeout(20000),
      })
    } catch (e) {
      if (opts.signal?.aborted) throw e
      throw new ApiError(
        mutating
          ? '请求中断，保存结果未知。请重新查询核对后再操作。'
          : '无法连接后端，请检查地址、网络或跨域配置',
        0,
        {},
        mutating,
      )
    }
    // Session expiry must also apply to HTML or download-shaped error responses.
    if (
      this.token &&
      (response.status === 401 || (response.status === 403 && !opts.deferForbidden))
    )
      this.onUnauthorized()
    if (opts.response === 'text' && response.ok) {
      try {
        return await response.text()
      } catch {
        throw new ApiError('响应传输中断，请查询核对生成结果', response.status, {}, mutating)
      }
    }
    if (
      opts.response === 'csv' &&
      response.ok &&
      /^text\/csv(?:\s*;|$)/i.test(response.headers.get('content-type') ?? '')
    ) {
      try {
        return await response.blob()
      } catch {
        throw new ApiError('导出文件传输中断，请重新导出', response.status)
      }
    }
    let body: unknown
    try {
      body = await response.json()
    } catch {
      throw new ApiError(
        '后端返回了非 JSON 内容，请检查后端地址与 API 路径',
        response.status,
        {},
        mutating,
      )
    }
    if (!response.ok || (isRecord(body) && body.status === 'fail')) {
      const fields =
        isRecord(body) && isRecord(body.errors)
          ? Object.fromEntries(
              Object.entries(body.errors).map(([k, v]) => [
                k,
                Array.isArray(v) ? v.map(String) : [String(v)],
              ]),
            )
          : {}
      throw new ApiError(
        isRecord(body) && typeof body.message === 'string'
          ? body.message
          : `请求失败（${response.status}）`,
        response.status,
        fields,
        mutating && response.status >= 500,
      )
    }
    if (opts.response === 'json-value') return body
    if (!isRecord(body)) throw new ApiError('API 响应格式不匹配', response.status)
    if (opts.envelope) return body
    if (!Object.hasOwn(body, 'data')) throw new ApiError('API 响应缺少 data 字段', response.status)
    opts.onResponseHeaders?.(response.headers)
    return body.data
  }
  async admin(path: string, payload?: unknown, opts?: RequestOptions) {
    const data = await this.request(`/api/v2/${this.config.securePath}/${path}`, payload, opts)
    if (path !== 'server/manage/getNodes') return data
    // The display rate is truncated to two decimals. Keep all four for edits and readback.
    return records(data).map((row) => {
      const bps = row.rate_bps
      if (bps === undefined) return row
      if (typeof bps !== 'number' || !Number.isSafeInteger(bps) || bps < 0)
        throw new ApiError('节点倍率格式异常，请核对接口数据')
      const digits = String(bps).padStart(5, '0')
      const rate = digits.slice(0, -4) + '.' + digits.slice(-4, -2) + digits.slice(-2).replace(/0+$/, '')
      return { ...row, rate }
    })
  }
  async csv(path: string, payload: RecordData) {
    const result = await this.admin(path, payload, { response: 'csv', mutating: false })
    if (!(result instanceof Blob)) throw new ApiError('后端未返回 CSV 文件')
    return result
  }
  async list(path: string, signal?: AbortSignal) {
    const rows = records(await this.admin(path, undefined, { signal }))
    // Rust plan/fetch returns cents. The admin form, order defaults and plan/save use yuan.
    if (path !== 'plan/fetch') return rows
    return rows.map((row): RecordData => {
      if (!isRecord(row.prices)) throw new ApiError('套餐价格格式异常，请重新加载')
      const prices = Object.fromEntries(
        Object.entries(row.prices).map(([period, cents]) => {
          if (cents == null) return [period, null]
          if (
            typeof cents !== 'number' ||
            !Number.isSafeInteger(cents) ||
            cents < 0 ||
            Math.round((cents / 100) * 100) !== cents
          )
            throw new ApiError('套餐价格必须为非负整数分，请核对接口数据')
          return [period, cents / 100]
        }),
      )
      return { ...row, prices }
    })
  }
  async paged(resource: 'user' | 'order', query: RecordData, signal?: AbortSignal) {
    return pagination(
      await this.admin(`${resource}/fetch`, query, { signal, mutating: false }),
    )
  }
  async authorize() {
    const result = await this.request('/api/v2/user/info')
    if (!isRecord(result) || typeof result.email !== 'string')
      throw new ApiError('会话信息无效', 403)
    // V2 没有 checkLogin。直接请求受保护接口，以 admin middleware 校验权限。
    await this.list('server/group/fetch')
    return { email: result.email }
  }
  async login(email: string, password: string, captcha: CaptchaRequestFields = {}) {
    const result = await this.request('/api/v2/passport/auth/login', { email, password, ...captcha })
    if (isRecord(result) && result.requires_two_factor === true) {
      if (typeof result.two_factor_token !== 'string' || !result.two_factor_token.trim()) throw new ApiError('双重验证凭证无效')
      throw new TwoFactorRequired(result.two_factor_token)
    }
    return this.acceptLogin(result)
  }
  async loginTwoFactor(challenge: string, code: string) {
    const result = await this.request('/api/v2/passport/auth/loginTwoFactor', { two_factor_token: challenge, code })
    return this.acceptLogin(result)
  }
  private async acceptLogin(result: unknown) {
    if (
      !isRecord(result) ||
      typeof result.auth_data !== 'string' ||
      !result.auth_data.startsWith('Bearer ')
    )
      throw new ApiError('登录响应缺少有效的 auth_data')
    const authenticated = new XboardApi(this.config, result.auth_data, this.fetcher)
    await authenticated.authorize()
    return result.auth_data
  }
}
