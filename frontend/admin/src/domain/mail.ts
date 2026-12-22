import { isRecord, records, type XboardApi } from '@/api/client'
import { ReadbackError } from '@/domain/records'
import { verifiedMutation } from '@/domain/mutation'
import { matchesRequestText } from '@/domain/request-text'

export const mailPurposes = {
  verify: '邮箱验证码',
  notify: '站点通知',
  remindExpire: '到期提醒',
  remindTraffic: '流量提醒',
  mailLogin: '邮件登录',
}
export type MailPurpose = keyof typeof mailPurposes
const root = 'mail/template/'
const purposeOf = (name: unknown) => {
  if (typeof name !== 'string' || !Object.hasOwn(mailPurposes, name)) throw Error('邮件用途无效')
  return name as MailPurpose
}
export function parseMailRow(r: unknown) {
  if (
    !isRecord(r) ||
    (r.id !== null && (!Number.isSafeInteger(r.id) || Number(r.id) <= 0)) ||
    typeof r.label !== 'string' ||
    typeof r.active !== 'boolean' ||
    typeof r.revision !== 'string' ||
    !/^[a-f0-9]{64}$/.test(r.revision)
  )
    throw Error('邮件模板格式不匹配')
  return {
    name: purposeOf(r.name),
    id: r.id as number | null,
    label: r.label,
    active: r.active,
    revision: r.revision,
  }
}
export type MailRow = ReturnType<typeof parseMailRow>

export async function mailList(api: XboardApi, signal?: AbortSignal) {
  const rows = records(await api.admin(root + 'catalogue', undefined, { signal })).map(parseMailRow)
  for (const name of Object.keys(mailPurposes)) {
    const group = rows.filter((r) => r.name === name)
    const ids = new Set(group.map((r) => r.id))
    if (!ids.has(null) || ids.size !== group.length || group.filter((r) => r.active).length !== 1)
      throw Error('每种邮件用途应有一份内置模板和一个当前使用项')
  }
  return rows
}

const variables = (v: unknown) => {
  if (!Array.isArray(v) || v.some((x) => typeof x !== 'string' || !/^\w+$/.test(x)))
    throw Error('模板变量定义格式不匹配')
  return v as string[]
}
export function parseMail(d: unknown) {
  const row = parseMailRow(d)
  if (!isRecord(d) || typeof d.subject !== 'string' || typeof d.content !== 'string')
    throw Error('邮件模板正文格式不匹配')
  return {
    ...row,
    subject: d.subject,
    content: d.content,
    required: variables(d.required_vars),
    optional: variables(d.optional_vars),
  }
}
export type MailDetail = ReturnType<typeof parseMail>
export async function mailDetail(
  api: XboardApi,
  name: MailPurpose,
  id: number | null,
  signal?: AbortSignal,
) {
  const params = new URLSearchParams({ name })
  if (id !== null) params.set('id', String(id))
  const detail = parseMail(await api.admin(root + 'variant?' + params, undefined, { signal }))
  if (detail.name !== name || detail.id !== id) throw Error('邮件模板身份不匹配')
  return detail
}
export type MailDraft = { label: string; subject: string; content: string }
export function mailPayload(source: MailDetail, draft: MailDraft) {
  const label = draft.label.trim()
  if (!label || label.length > 80 || label === '内置模板') throw Error('请输入有效的模板名称')
  if (!draft.subject.trim() || draft.subject.length > 255 || /[\r\n]/.test(draft.subject))
    throw Error('邮件主题需要 1–255 个字符且只能占一行')
  if (!draft.content.trim() || draft.content.length > 500000)
    throw Error('请填写邮件正文（最多 50 万字符）')
  const missing = source.required.filter((v) => !draft.content.includes('{{' + v + '}}'))
  if (missing.length)
    throw Error('正文缺少必要占位符：' + missing.map((v) => '{{' + v + '}}').join('、'))
  return { ...draft, label, name: source.name }
}
export async function saveMail(
  api: XboardApi,
  source: MailDetail,
  draft: MailDraft,
  create: boolean,
) {
  const input = mailPayload(source, draft)
  if (!create && source.id === null) throw Error('内置模板不能编辑')
  const payload = create
    ? input
    : { ...input, id: source.id, revision: source.revision, confirm_active: source.active }
  let response: unknown
  return verifiedMutation({
    write: async () => (response = await api.admin(root + 'save', payload)),
    read: () => {
      const written = parseMailRow(response)
      if (
        written.id === null ||
        written.name !== source.name ||
        (!create && written.id !== source.id)
      )
        throw new ReadbackError(['邮件模板身份'])
      return mailDetail(api, written.name, written.id)
    },
    verify: (saved) => {
      if (
        saved.active !== (create ? false : source.active) ||
        saved.label !== input.label ||
        !matchesRequestText(input.subject, saved.subject) ||
        !matchesRequestText(input.content, saved.content) ||
        saved.required.join(',') !== source.required.join(',') ||
        saved.optional.join(',') !== source.optional.join(',')
      )
        throw new ReadbackError(['邮件模板名称/当前使用/主题/正文/变量'])
    },
  })
}
export async function activateMail(api: XboardApi, row: MailRow, expectedActive: MailRow) {
  return verifiedMutation({
    write: () =>
      api.admin(root + 'activate', {
        name: row.name,
        id: row.id,
        revision: row.revision,
        expected_active_id: expectedActive.id,
      }),
    read: () => mailList(api),
    verify: (rows) => {
      const active = rows.find((candidate) => candidate.name === row.name && candidate.active)
      if (active?.id !== row.id || active?.revision !== row.revision)
        throw new ReadbackError(['当前使用的邮件模板'])
    },
  })
}
export async function dropMail(api: XboardApi, row: MailRow) {
  if (row.active || row.id === null) throw Error('内置或正在使用的模板不能删除')
  return verifiedMutation({
    write: () => api.admin(root + 'drop', { name: row.name, id: row.id, revision: row.revision }),
    read: () => mailList(api),
    verify: (rows) => {
      if (rows.some((candidate) => candidate.name === row.name && candidate.id === row.id))
        throw new ReadbackError(['删除的邮件模板'])
    },
  })
}
const examples: Record<string, string> = {
  name: '示例站点',
  url: 'https://example.invalid',
  code: '123456',
  content: '这是一条示例通知，预览不会发送邮件。',
  link: 'https://example.invalid/login?token=preview-only',
}
export function renderMailSample(text: string) {
  return text.replace(
    /\{\{\s*([a-zA-Z0-9_.-]+)(?:\|([^}]*))?\s*\}\}/g,
    (match, key: string, fallback: string | undefined) =>
      Object.hasOwn(examples, key)
        ? examples[key]
        : fallback !== undefined
          ? fallback.trim()
          : match,
  )
}
