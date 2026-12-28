// Visual sections only: keep every field in its original API category.
const groups: Record<string, readonly [title: string, keys: readonly string[]][]> = {
  site: [
    ['品牌信息', ['app_name', 'logo', 'app_description']],
    ['地址与协议', ['app_url', 'force_https', 'subscribe_url', 'tos_url']],
    ['注册与试用', ['stop_register', 'try_out_plan_id', 'try_out_hour']],
    [
      '显示与工单',
      [
        'currency',
        'currency_symbol',
        'ticket_must_wait_reply',
        'ticket_image_upload_enable',
        'ticket_image_retention_days',
      ],
    ],
  ],
  invite: [
    ['邀请注册', ['invite_force', 'invite_never_expire', 'invite_gen_limit']],
    [
      '佣金规则',
      ['invite_commission', 'commission_first_time_enable', 'commission_auto_check_enable'],
    ],
    [
      '提现规则',
      ['withdraw_close_enable', 'commission_withdraw_limit', 'commission_withdraw_method'],
    ],
    [
      '三级分销',
      [
        'commission_distribution_enable',
        'commission_distribution_l1',
        'commission_distribution_l2',
        'commission_distribution_l3',
      ],
    ],
  ],
  subscribe: [
    [
      '订阅与续费',
      ['subscribe_path', 'reset_traffic_method', 'plan_change_enable', 'surplus_enable'],
    ],
    ['订单事件', ['new_order_event_id', 'renew_order_event_id', 'change_order_event_id']],
    [
      '订阅展示与提醒',
      [
        'show_info_to_server_enable',
        'show_protocol_to_server_enable',
        'default_remind_expire',
        'default_remind_traffic',
      ],
    ],
  ],
  frontend: [
    [
      '主题配置',
      [
        'frontend_theme',
        'frontend_theme_sidebar',
        'frontend_theme_header',
        'frontend_theme_color',
        'frontend_background_url',
      ],
    ],
  ],
  server: [
    ['节点连接', ['server_token', 'server_pull_interval', 'server_push_interval']],
    [
      '认证与连接控制',
      ['node_auth_require_machine_token', 'fast_cutoff_enable', 'real_ip_resolve_enable'],
    ],
    ['WebSocket', ['server_ws_enable', 'server_ws_url']],
  ],
  email: [
    [
      'SMTP 配置',
      [
        'email_host',
        'email_port',
        'email_username',
        'email_password',
        'email_encryption',
        'email_from_address',
      ],
    ],
    ['邮件提醒', ['remind_mail_enable']],
  ],
  telegram: [
    [
      '机器人配置',
      [
        'telegram_bot_enable',
        'telegram_bot_token',
        'telegram_webhook_url',
        'telegram_discuss_link',
      ],
    ],
  ],
  app: [
    ['Windows', ['windows_version', 'windows_download_url']],
    ['macOS', ['macos_version', 'macos_download_url']],
    ['Android', ['android_version', 'android_download_url']],
  ],
  safe: [
    ['管理端访问', ['secure_path', 'safe_mode_enable']],
    ['用户登录', ['login_with_mail_link_enable']],
    [
      '注册邮箱',
      [
        'email_verify',
        'email_gmail_limit_enable',
        'email_whitelist_enable',
        'email_whitelist_suffix',
      ],
    ],
    [
      '人机验证',
      [
        'captcha_enable',
        'admin_captcha_enable',
        'captcha_type',
        'recaptcha_site_key',
        'recaptcha_key',
        'recaptcha_v3_site_key',
        'recaptcha_v3_secret_key',
        'recaptcha_v3_score_threshold',
        'turnstile_site_key',
        'turnstile_secret_key',
      ],
    ],
    [
      '同 IP 注册限制',
      ['register_limit_by_ip_enable', 'register_limit_count', 'register_limit_expire'],
    ],
    ['登录失败限制', ['password_limit_enable', 'password_limit_count', 'password_limit_expire']],
  ],
}

export function settingsSections(group: string, entries: [string, unknown][]) {
  const remaining = new Map(entries)
  const sections = (groups[group] ?? []).flatMap(([title, keys]) => {
    const fields: [string, unknown][] = []
    for (const key of keys) {
      if (!remaining.has(key)) continue
      fields.push([key, remaining.get(key)])
      remaining.delete(key)
    }
    return fields.length ? [{ title, fields }] : []
  })
  if (remaining.size) sections.push({ title: '其他设置', fields: [...remaining] })
  return sections
}

// Match the two-column grid, including rows interrupted by a full-width field.
export function settingsPairedSwitches(
  fields: { key: string; fullWidth: boolean; toggle: boolean }[],
) {
  const paired = new Set<string>()
  let left: (typeof fields)[number] | undefined
  for (const field of fields) {
    if (field.fullWidth) {
      left = undefined
    } else if (!left) {
      left = field
    } else {
      if (left.toggle !== field.toggle) paired.add(left.toggle ? left.key : field.key)
      left = undefined
    }
  }
  return paired
}

const captchaProviders: Record<string, readonly string[]> = {
  recaptcha: ['recaptcha_site_key', 'recaptcha_key'],
  'recaptcha-v3': [
    'recaptcha_v3_site_key',
    'recaptcha_v3_secret_key',
    'recaptcha_v3_score_threshold',
  ],
  turnstile: ['turnstile_site_key', 'turnstile_secret_key'],
}
const captchaFields = new Set(Object.values(captchaProviders).flat())

const settingFlag = (v: unknown) => v === true || v === 1 || v === '1'

export function effectiveSettingValue(
  key: string,
  values: Record<string, unknown>,
  changes: Record<string, unknown>,
) {
  if (Object.hasOwn(changes, key)) return changes[key]
  // The read API reports the effective inherited value, not a stored override.
  if (
    key === 'admin_captcha_enable' &&
    values.admin_captcha_enable_explicit === false &&
    Object.hasOwn(values, 'captcha_enable')
  ) {
    return Object.hasOwn(changes, 'captcha_enable') ? changes.captcha_enable : values.captcha_enable
  }
  return values[key]
}

export function settingVisible(
  key: string,
  values: Record<string, unknown>,
  changes: Record<string, unknown>,
) {
  const effective = (field: string) =>
    Object.hasOwn(changes, field) ? changes[field] : values[field]
  const enabled = (field: string) => {
    const value = effective(field)
    return value === true || value === 1 || value === '1'
  }
  if (key === 'server_ws_url') return enabled('server_ws_enable')
  if (
    [
      'commission_distribution_l1',
      'commission_distribution_l2',
      'commission_distribution_l3',
    ].includes(key)
  )
    return enabled('commission_distribution_enable')
  // User captcha applies to admin logins too. Admin-only captcha still requires provider fields.
  const captchaEnabled =
    enabled('captcha_enable') ||
    settingFlag(effectiveSettingValue('admin_captcha_enable', values, changes))
  if (key === 'captcha_type') return captchaEnabled
  if (captchaFields.has(key)) {
    const provider = effective('captcha_type')
    return (
      captchaEnabled &&
      typeof provider === 'string' &&
      Object.hasOwn(captchaProviders, provider) &&
      captchaProviders[provider].includes(key)
    )
  }
  return true
}

export function settingsGroupChanges(
  values: Record<string, unknown>,
  changes: Record<string, unknown>,
) {
  return Object.fromEntries(Object.entries(changes).filter(([key]) => Object.hasOwn(values, key)))
}
