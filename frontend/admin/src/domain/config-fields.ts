import { isRecord } from '@/api/client'
import { type FieldSpec, parseDraft } from '@/domain/forms'
import { canonical } from '@/domain/records'
export const configGroups: Record<string, string> = {
  site: '站点',
  invite: '邀请与佣金',
  subscribe: '订阅与订单',
  frontend: '用户端外观',
  server: '节点通信',
  email: '邮件',
  telegram: 'Telegram',
  app: '客户端下载',
  safe: '安全',
  subscribe_template: '订阅模板',
}
const specs: Record<string, FieldSpec> = {}
function add(
  key: string,
  label: string,
  kind: FieldSpec['kind'] = 'text',
  extra: Partial<FieldSpec> = {},
) {
  specs[key] = { key, label, kind, ...extra }
}
const booleans: Record<string, string> = {
  invite_force: '强制邀请注册',
  invite_never_expire: '邀请码永不过期',
  commission_first_time_enable: '仅首次购买计佣',
  commission_auto_check_enable: '自动审核佣金',
  withdraw_close_enable: '关闭佣金提现',
  commission_distribution_enable: '启用三级分销',
  force_https: '强制 HTTPS',
  stop_register: '停止注册',
  ticket_must_wait_reply: '工单需等待管理员回复',
  plan_change_enable: '允许更换套餐',
  surplus_enable: '启用剩余价值折抵',
  show_info_to_server_enable: '向节点显示用户信息',
  show_protocol_to_server_enable: '向节点显示协议信息',
  default_remind_expire: '默认开启到期提醒',
  default_remind_traffic: '默认开启流量提醒',
  server_ws_enable: '启用 WebSocket 通信',
  fast_cutoff_enable: '启用快速断开',
  real_ip_resolve_enable: '解析真实客户端 IP',
  node_auth_require_machine_token: '强制机器令牌认证',
  remind_mail_enable: '启用提醒邮件',
  telegram_bot_enable: '启用 Telegram 机器人',
  email_verify: '注册邮箱验证',
  login_with_mail_link_enable: '启用邮箱快捷登录',
  safe_mode_enable: '安全模式',
  email_whitelist_enable: '启用邮箱白名单',
  email_gmail_limit_enable: '限制 Gmail 别名注册',
  captcha_enable: '启用用户人机验证',
  admin_captcha_enable: '管理员人机验证',
  ticket_image_upload_enable: '工单图片上传',
  register_limit_by_ip_enable: '限制同 IP 注册',
  password_limit_enable: '限制登录失败次数',
}
for (const [k, v] of Object.entries(booleans)) add(k, v, 'boolean')
const texts: Record<string, string> = {
  app_name: '站点名称',
  app_description: '站点描述',
  currency: '货币代码',
  currency_symbol: '货币符号',
  subscribe_url: '订阅域名',
  subscribe_path: '订阅路径',
  server_token: '节点通信密钥',
  email_host: 'SMTP 服务器',
  email_username: 'SMTP 账号',
  email_password: 'SMTP 密码',
  email_from_address: '发信邮箱',
  telegram_bot_token: '机器人 Token',
  windows_version: 'Windows 版本',
  macos_version: 'macOS 版本',
  android_version: 'Android 版本',
  secure_path: '管理安全路径',
  frontend_admin_path: '旧版后台入口',
  frontend_theme: '用户端主题',
  recaptcha_key: 'reCAPTCHA v2 密钥',
  recaptcha_site_key: 'reCAPTCHA v2 Site Key',
  recaptcha_v3_secret_key: 'reCAPTCHA v3 密钥',
  recaptcha_v3_site_key: 'reCAPTCHA v3 Site Key',
  turnstile_secret_key: 'Turnstile 密钥',
  turnstile_site_key: 'Turnstile Site Key',
}
for (const [k, v] of Object.entries(texts)) add(k, v)
add('secure_path', '管理安全路径', 'text', {
  hint: '至少 8 位字母、数字、下划线或连字符，保存后自动切换连接。',
})
for (const [k, v] of Object.entries({
  logo: 'Logo 地址',
  app_url: '站点地址',
  tos_url: '服务条款地址',
  frontend_background_url: '用户端背景地址',
  server_ws_url: 'WebSocket 地址',
  telegram_webhook_url: 'Telegram Webhook 基础地址',
  telegram_discuss_link: 'Telegram 群组链接',
  windows_download_url: 'Windows 下载地址',
  macos_download_url: 'macOS 下载地址',
  android_download_url: 'Android 下载地址',
}))
  add(k, v, 'text')
add('app_url', '站点地址', 'text', { hint: '留空取消自定义站点地址。' })
add('server_ws_url', 'WebSocket 地址', 'text', { hint: '留空自动生成 WebSocket 地址。' })
add('telegram_webhook_url', 'Telegram Webhook 基础地址', 'text', {
  hint: '留空优先使用站点地址。',
})
const numeric: [string, string, number?, number?, boolean?][] = [
  ['invite_commission', '邀请佣金比例（%）', 0, 100, true],
  ['invite_gen_limit', '邀请码生成上限', 0, undefined, true],
  ['commission_withdraw_limit', '最低提现金额（元）', 0],
  ['commission_distribution_l1', '一级分销比例（%）', 0, 100],
  ['commission_distribution_l2', '二级分销比例（%）', 0, 100],
  ['commission_distribution_l3', '三级分销比例（%）', 0, 100],
  ['try_out_plan_id', '试用套餐 ID（0 关闭）', 0, undefined, true],
  ['try_out_hour', '试用时长（小时）', 0],
  ['server_pull_interval', '节点拉取间隔（秒）', undefined, undefined, true],
  ['server_push_interval', '节点推送间隔（秒）', undefined, undefined, true],
  ['device_limit_mode', '设备限制模式（后端整数）', 0, undefined, true],
  ['email_port', 'SMTP 端口', 1, 65535, true],
  ['recaptcha_v3_score_threshold', 'reCAPTCHA v3 分数阈值', 0, 1],
  ['register_limit_count', '同 IP 注册次数', 1, undefined, true],
  ['register_limit_expire', '同 IP 注册限制时长（分钟）', 1, undefined, true],
  ['password_limit_count', '登录失败次数上限', 1, undefined, true],
  ['password_limit_expire', '登录失败限制时长（分钟）', 1, undefined, true],
]
for (const [key, label, min, max, integer] of numeric)
  add(key, label, 'number', {
    min,
    max,
    integer,
  })
add('app_description', '站点描述', 'textarea')
add('subscribe_url', '订阅域名', 'textarea', {
  hint: '支持后端已有多域名内容；不会自动替换、补全或改写。',
})
add('email_from_address', '发信邮箱', 'email')
add('email_encryption', 'SMTP 加密方式', 'text', {
  options: [
    ['', '自动（按服务器协商）'],
    ['ssl', 'SSL（直接加密）'],
    ['tls', 'STARTTLS（必须加密）'],
  ],
})
add('captcha_type', '人机验证服务', 'text', {
  options: [
    ['recaptcha', 'reCAPTCHA v2'],
    ['recaptcha-v3', 'reCAPTCHA v3'],
    ['turnstile', 'Turnstile'],
  ],
})
add('reset_traffic_method', '系统流量重置方式', 'number', {
  options: [
    ['0', '每月 1 日'],
    ['1', '按月'],
    ['2', '不重置'],
    ['3', '每年 1 月 1 日'],
    ['4', '按年'],
  ],
})
for (const [k, v] of Object.entries({
  new_order_event_id: '新购订单事件',
  renew_order_event_id: '续费订单事件',
  change_order_event_id: '套餐变更事件',
}))
  add(k, v, 'number', {
    options: [
      ['0', '不执行'],
      ['1', '重置流量'],
    ],
  })
for (const [k, v] of Object.entries({
  frontend_theme_sidebar: '用户端侧栏风格',
  frontend_theme_header: '用户端顶栏风格',
}))
  add(k, v, 'text', {
    options: [
      ['light', '浅色'],
      ['dark', '深色'],
    ],
  })
add('frontend_theme_color', '用户端主题色', 'text', {
  options: [
    ['default', '默认'],
    ['darkblue', '深蓝'],
    ['black', '黑色'],
    ['green', '绿色'],
  ],
})
add('email_whitelist_suffix', '邮箱后缀白名单', 'json', {
  jsonShape: 'array',
  itemKind: 'text',
  itemLabel: '邮箱后缀',
  hint: '逐项填写允许注册的邮箱后缀，例如 example.com。',
})
add('commission_withdraw_method', '允许的提现方式', 'json', {
  jsonShape: 'array',
  itemKind: 'text',
  itemLabel: '提现方式',
  orderedTextItems: true,
  hint: '逐项添加，例如“支付宝”或“USDT”。',
})
for (const key of ['singbox', 'clash', 'clashmeta', 'stash', 'surge', 'surfboard'])
  add('subscribe_template_' + key, key + ' 订阅模板', 'textarea', {
    hint:
      '变量不替换；保存时去除首尾空白。' + (key === 'singbox' ? 'Sing-box 会格式化 JSON。' : ''),
  })
add('ticket_image_retention_days', '工单图片保留天数', 'number', {
  min: 0,
  max: 3650,
  integer: true,
  help: '设为 0 时不自动清理。',
})
export const maskedSecret = '••••••••'
// Exact Rust is_secret_setting_key contract. A site/public key is not a secret.
export const maskedConfigKeys = new Set([
  'server_token',
  'email_password',
  'telegram_bot_token',
  'telegram_webhook_secret',
  'recaptcha_key',
  'recaptcha_v3_secret_key',
  'turnstile_secret_key',
])
const readonlyKeys = new Set([
  'frontend_admin_path',
  'recaptcha_enable',
  'frontend_theme',
  'node_auth_require_machine_token',
])
add('recaptcha_enable', '旧版验证码开关（兼容回显）', 'boolean')
export const configSensitive = (key: string) =>
  /password|token|secret|key|email_username|secure_path|frontend_admin_path/i.test(key)
export function configField(key: string, value: unknown): FieldSpec {
  return Object.hasOwn(specs, key)
    ? {
        ...specs[key],
        kind: key === 'email_password' ? 'password' : specs[key].kind,
        ...(maskedConfigKeys.has(key)
          ? { autoComplete: 'new-password', help: '保留原值不修改；清空会清除已保存的密钥。' }
          : {}),
        disabled: readonlyKeys.has(key),
        hint: readonlyKeys.has(key)
          ? key === 'recaptcha_enable'
            ? '兼容回显字段，实际使用 captcha_enable；不单独保存。'
            : key === 'frontend_theme'
              ? '后端内置主题兼容项，前后端分离部署通常不适用；如需切换请到内置主题页面。'
              : key === 'node_auth_require_machine_token'
                ? undefined // Dedicated password-authenticated action, never generic config/save.
                : '旧版兼容字段，当前接口不支持修改。'
          : specs[key].hint,
      }
    : {
        key,
        label: key,
        kind: Array.isArray(value) || isRecord(value) ? 'json' : 'text',
        disabled: true,
        hint: '后端扩展字段，仅回显并保留；未定义保存契约。',
      }
}
export const configKnown = (key: string) => Object.hasOwn(specs, key)
export function configDraftEqual(key: string, draft: unknown, baseline: unknown) {
  const f = configField(key, baseline)
  if (f.kind === 'boolean')
    return (
      (draft === true || draft === 1 || draft === '1') ===
      (baseline === true || baseline === 1 || baseline === '1')
    )
  try {
    const parsed = validateConfigValue(key, draft, baseline)
    return typeof parsed === 'object' || typeof baseline === 'object'
      ? canonical(parsed) === canonical(baseline)
      : String(parsed) === String(baseline)
  } catch {
    return canonical(draft) === canonical(configValue(key, baseline))
  }
}
export function configValue(key: string, value: unknown) {
  const f = configField(key, value)
  return f.kind === 'json' ? JSON.stringify(value, null, 2) : value
}
export function validateConfigValue(key: string, value: unknown, original: unknown): unknown {
  const field = configField(key, original)
  if (field.disabled) throw Error(`${field.label}：当前接口仅支持读取`)
  if (field.kind === 'boolean' && ![true, false, 0, 1, '0', '1'].includes(value as never))
    throw Error(`${field.label}需要是或否`)
  const parsed = parseDraft({ [key]: value }, [field])[key]
  if (maskedConfigKeys.has(key) && parsed === maskedSecret) {
    if (typeof original !== 'string' || !original.trim()) throw Error(field.label + '未配置')
    return maskedSecret
  }
  if (key === 'secure_path' && (typeof parsed !== 'string' || !/^[A-Za-z0-9_-]{8,}$/.test(parsed)))
    throw Error('管理安全路径至少 8 位，只能包含字母、数字、下划线或连字符')
  if (
    field.kind === 'number' &&
    parsed == null &&
    ![
      'invite_commission',
      'invite_gen_limit',
      'commission_withdraw_limit',
      'commission_distribution_l1',
      'commission_distribution_l2',
      'commission_distribution_l3',
    ].includes(key)
  )
    throw Error(`${field.label}不能为空`)
  if (field.options && !field.options.some(([v]) => v === String(parsed ?? '')))
    throw Error(`${field.label}：选项无效`)
  if (
    [
      'logo',
      'app_url',
      'tos_url',
      'frontend_background_url',
      'server_ws_url',
      'telegram_webhook_url',
      'telegram_discuss_link',
    ].includes(key) &&
    parsed
  ) {
    try {
      const url = new URL(String(parsed))
      if (
        !['http:', 'https:', ...(key === 'server_ws_url' ? ['ws:', 'wss:'] : [])].includes(
          url.protocol,
        ) ||
        url.username ||
        url.password
      )
        throw Error()
    } catch {
      throw Error(`${field.label}需要有效的完整地址，不含账号密码`)
    }
  }
  if (
    field.kind === 'json' &&
    parsed !== null &&
    (!Array.isArray(parsed) || parsed.some((v) => typeof v !== 'string'))
  )
    throw Error(`${field.label}必须为字符串数组`)
  if (key === 'subscribe_template_singbox' && parsed) {
    try {
      const d = JSON.parse(String(parsed))
      if (!isRecord(d)) throw Error()
    } catch {
      throw Error('singbox 模板必须是 JSON 对象')
    }
  }
  if (key === 'server_token' && parsed && String(parsed).length < 16)
    throw Error('节点通信密钥至少 16 个字符')
  if (['force_https', 'stop_register'].includes(key)) return parsed ? 1 : 0
  return parsed
}
