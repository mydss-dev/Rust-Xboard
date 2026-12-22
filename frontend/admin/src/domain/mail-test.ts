import { ApiError, isRecord, type XboardApi } from '@/api/client'
import { ReviewRequiredError } from '@/domain/mutation'
export type MailTestTarget =
  | { kind: 'smtp'; email: string }
  | { kind: 'template'; email: string; name: string; variantId?: number | null }
const templates = ['verify', 'notify', 'remindExpire', 'remindTraffic', 'mailLogin']
export function mailTestEmail(value: string) {
  const email = value.trim()
  if (email.length > 254 || !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email))
    throw Error('请输入一个有效的收件邮箱，不支持多个地址')
  return email
}
export async function sendMailTest(api: XboardApi, target: MailTestTarget): Promise<void> {
  const email =
    target.kind === 'template' && !target.email.trim() ? '' : mailTestEmail(target.email)
  if (target.kind === 'template' && !templates.includes(target.name))
    throw Error('邮件模板名称无效')
  let data: unknown
  try {
    data =
      target.kind === 'smtp'
        ? await api.admin('config/testSendMail', {})
        : await api.admin('mail/template/test', {
            name: target.name,
            ...(target.variantId !== undefined ? { id: target.variantId } : {}),
            ...(email ? { email } : {}),
          })
  } catch (error) {
    // SMTP exceptions and error fields can contain passwords, hosts and raw mail bodies.
    // Never retain the backend Error or its fields inside operation feedback.
    const status = error instanceof ApiError ? error.status : 0
    if (!(error instanceof ApiError) || error.uncertain || status < 400 || status >= 500)
      throw new ReviewRequiredError(
        Error('请求未完成，发送结果未知。请先检查收件箱及邮件服务日志，不要重复发送'),
      )
    throw new ApiError(
      status === 401 || status === 403
        ? '当前会话无权发送测试邮件，请检查登录权限'
        : '后端拒绝测试发送，请检查邮箱或模板后重试',
      status,
    )
  }
  if (target.kind === 'template' && data === true) return
  if (target.kind === 'smtp' && isRecord(data) && Object.hasOwn(data, 'error')) {
    if (data.error === null && data.email === email) return
    if (typeof data.error === 'string' && data.error.length > 0)
      throw new ReviewRequiredError(
        Error('后端报告邮件发送异常。请检查邮件服务日志及收件箱后再决定是否重发'),
      )
  }
  throw new ReviewRequiredError(
    Error('后端未返回预期的发送确认。请先检查收件箱及邮件服务日志，不要重复发送'),
  )
}
