import { type RecordData } from '@/api/client'
import { type FieldSpec } from '@/domain/forms'

export function giftConfigFields(
  plans: RecordData[],
  unavailable = false,
  templateType?: number,
): Record<string, FieldSpec[]> {
  const options: [string, string][] = plans.map((p) => [String(p.id), String(p.name)])
  const rewards: FieldSpec[] = [
    {
      key: 'balance',
      label: '余额奖励（元）',
      placeholder: '例如 5.00',
      kind: 'number',
      min: 0,
      storageScale: 100,
      step: '0.01',
    },
    {
      key: 'transfer_enable',
      label: '流量奖励（GiB）',
      placeholder: '例如 20',
      kind: 'number',
      min: 0,
      storageScale: 1073741824,
    },
    {
      key: 'expire_days',
      label: '延长订阅（天）',
      kind: 'number',
      min: 0,
      integer: true,
      placeholder: '例如 7',
    },
    {
      key: 'device_limit',
      label: '增加设备数',
      kind: 'number',
      min: 0,
      integer: true,
      placeholder: '例如 1',
    },
    {
      key: 'invite_reward_rate',
      label: '邀请人奖励（%）',
      placeholder: '例如 10',
      jsonFullWidth: true,
      kind: 'number',
      min: 0,
      max: 100,
      storageScale: 0.01,
      step: 'any',
    },
    {
      key: 'plan_id',
      label: '奖励套餐',
      kind: 'number',
      options: [['', '不奖励套餐'], ...options],
      disabled: unavailable,
    },
    {
      key: 'plan_validity_days',
      label: '套餐有效天数',
      kind: 'number',
      min: 0,
      integer: true,
      placeholder: '例如 30',
    },
    { key: 'reset_package', label: '重置已用流量', kind: 'boolean', jsonFullWidth: true },
  ]
  return {
    rewards: [
      ...rewards.map((field) =>
        templateType === 2 && field.key === 'plan_id'
          ? { ...field, required: true, options: [['', '请选择套餐'], ...options] as [string, string][] }
          : field,
      ),
      {
        key: 'random_rewards',
        label: '盲盒候选奖励',
        jsonFullWidth: true,
        kind: 'json',
        jsonShape: 'array',
        itemKind: 'object',
        itemLabel: '候选奖励',
        itemFields: [
          {
            key: 'weight',
            label: '抽取权重',
            kind: 'number',
            integer: true,
            min: 1,
            jsonFullWidth: true,
          },
          ...rewards,
        ],
      },
    ],
    conditions: [
      { key: 'paid_user_only', label: '仅限已付费用户', kind: 'boolean' },
      { key: 'require_invite', label: '必须有邀请人', kind: 'boolean' },
      { key: 'new_user_only', label: '仅限新用户', kind: 'boolean', jsonFullWidth: true },
      {
        key: 'new_user_max_days',
        label: '注册不超过（天）',
        kind: 'number',
        min: 0,
        integer: true,
        jsonFullWidth: true,
        placeholder: '留空按 7 天',
        help: '仅开启「仅限新用户」时生效。',
      },
      {
        key: 'allowed_plans',
        label: '允许的现有套餐',
        kind: 'json',
        jsonShape: 'array',
        jsonOptions: options,
        jsonNumberValues: true,
        emptyAsNull: true,
        disabled: unavailable,
      },
    ],
    limits: [
      {
        key: 'max_use_per_user',
        label: '每用户兑换上限',
        kind: 'number',
        min: 0,
        integer: true,
        placeholder: '不限次数',
        help: '填 0 禁止兑换。',
      },
      {
        key: 'cooldown_hours',
        label: '兑换间隔（小时）',
        kind: 'number',
        min: 0,
        integer: true,
        placeholder: '不限间隔',
      },
    ],
    special_config: [
      {
        key: 'festival_bonus',
        label: '活动奖励倍率',
        kind: 'number',
        min: 0,
        placeholder: '留空为 1 倍',
        help: '可能影响所有数值奖励，启用前请核对实际奖励。',
      },
      { key: 'start_time', label: '活动开始时间', kind: 'datetime' },
      { key: 'end_time', label: '活动结束时间', kind: 'datetime' },
    ],
  }
}
