import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { useSession } from '@/app/session'
import { isRecord, type RecordData } from '@/api/client'
import { fieldsToDraft, changedFields, parseDraft, type FieldSpec } from '@/domain/forms'
import { canonical } from '@/domain/records'
import { userDetail, userView, saveUser, generateUsers } from '@/domain/user'
import { useOperation } from '@/hooks/use-operation'
import { EditorDialog, OperationFeedback } from '@/components/editor-dialog'
import { Field, Loading, ErrorBox } from '@/components/common'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { date, traffic } from '@/domain/format'
import { UserPasswordDialog } from '@/features/user-password'
import { UserTrafficRecords } from '@/features/user-traffic-records'

const main: FieldSpec[] = [
  { key: 'email', label: '邮箱', kind: 'email', required: true },
  {
    key: 'invite_user_email',
    label: '邀请人邮箱',
    kind: 'email',
    placeholder: '未绑定邀请人',
  },
  { key: 'remarks', label: '备注', kind: 'textarea' },
]
const wallet: FieldSpec[] = [
  { key: 'balance', label: '账户余额（元）', kind: 'number', step: '0.01', required: true },
  {
    key: 'commission_balance',
    label: '佣金余额（元）',
    kind: 'number',
    step: '0.01',
    required: true,
  },
  {
    key: 'discount',
    label: '专属折扣（%）',
    kind: 'number',
    min: 0,
    max: 100,
    integer: true,
    placeholder: '无专属折扣',
  },
  {
    key: 'commission_rate',
    label: '邀请佣金（%）',
    kind: 'number',
    placeholder: '跟随系统比例',
    min: 0,
    max: 100,
    integer: true,
  },
  {
    key: 'commission_type',
    label: '佣金类型',
    kind: 'number',
    options: [
      ['0', '跟随系统'],
      ['1', '循环佣金'],
      ['2', '一次性佣金'],
    ],
  },
]
const subscriptionPlan: FieldSpec[] = [
  {
    key: 'plan_id',
    label: '套餐',
    kind: 'number',
  },
  { key: 'transfer_gib', label: '流量上限（GiB）', kind: 'number', min: 0, required: true },
]
const subscriptionLimits: FieldSpec[] = [
  {
    key: 'speed_limit',
    label: '限速（Mbps）',
    kind: 'number',
    min: 0,
    integer: true,
    placeholder: '不限速',
  },
  {
    key: 'device_limit',
    label: '设备数量限制',
    kind: 'number',
    min: 0,
    integer: true,
    placeholder: '不限设备数',
  },
  {
    key: 'expired_at',
    label: '到期时间',
    kind: 'datetime',
    dateClearLabel: '长期有效',
  },
]
const subscriptionUsage: FieldSpec[] = [
  { key: 'upload_gib', label: '已用上行（GiB）', kind: 'number', min: 0, required: true },
  { key: 'download_gib', label: '已用下行（GiB）', kind: 'number', min: 0, required: true },
]
const roles: FieldSpec[] = [
  { key: 'banned', label: '封禁账号', kind: 'boolean' },
  { key: 'is_admin', label: '管理员权限', kind: 'boolean' },
  { key: 'is_staff', label: '员工身份', kind: 'boolean' },
]
const fields = [
  ...main,
  ...wallet,
  ...subscriptionPlan,
  ...subscriptionLimits,
  ...subscriptionUsage,
  ...roles,
]
export function UserPasswordEditor({ id, onClose }: { id: unknown; onClose: () => void }) {
  const { api } = useSession(),
    q = useQuery({
      queryKey: ['user-detail', id],
      queryFn: () => userDetail(api, id),
      staleTime: 0,
    })
  if (!q.data || q.isFetching || q.error)
    return (
      <EditorDialog
        stableLayout
        size="compact"
        title="修改用户密码"
        description={'用户 ID ' + id}
        dirty={false}
        busy={false}
        onClose={onClose}
      >
        {q.error ? <ErrorBox error={q.error} retry={() => q.refetch()} /> : <Loading />}
      </EditorDialog>
    )
  return <UserPasswordDialog record={q.data} pendingDraft={false} onClose={onClose} />
}
export function UserEditor({
  record,
  onClose,
  onChanged,
}: {
  record: RecordData
  onClose: () => void
  onChanged: () => void | Promise<unknown>
}) {
  const { api } = useSession(),
    operation = useOperation(),
    [source, setSource] = useState(record),
    [draft, setDraft] = useState(() => fieldsToDraft(userView(record), fields))
  const [activeTab, setActiveTab] = useState('account')
  const plans = useQuery({
    queryKey: ['resource', 'plans'],
    queryFn: ({ signal }) => api.list('plan/fetch', signal),
  })
  const view = userView(source),
    originalDraft = fieldsToDraft(view, fields),
    dirty = canonical(draft) !== canonical(originalDraft)
  const planChanged = canonical(draft.plan_id) !== canonical(originalDraft.plan_id)
  const planUnavailable = plans.isPending || plans.isError || plans.isFetching
  const missingPlan =
    draft.plan_id != null &&
    draft.plan_id !== '' &&
    plans.data &&
    !plans.data.some((p) => String(p.id) === String(draft.plan_id))
  async function accept(saved: RecordData) {
    setSource(saved)
    setDraft(fieldsToDraft(userView(saved), fields))
    await onChanged()
  }
  function render(specs: FieldSpec[], columns = '') {
    return (
      <div className={'grid gap-4 ' + columns}>
        {specs.map((field) => {
          const spec = { ...field }
          if (field.key === 'plan_id') {
            spec.options = [
              ['', '无套餐'],
              ...(plans.data ?? []).map((p) => [String(p.id), String(p.name)] as [string, string]),
              ...(missingPlan
                ? [
                    [String(draft.plan_id), '套餐 #' + draft.plan_id + '（未在列表中）'] as [
                      string,
                      string,
                    ],
                  ]
                : []),
            ]
            spec.disabled = planUnavailable
            if (planChanged && view.plan_id != null && (draft.plan_id == null || draft.plan_id === ''))
              spec.hint = '保存后会撤回原套餐的节点权限和流量额度。'
          }
          if (field.key === 'invite_user_email') {
            if (originalDraft.invite_user_email && !String(draft.invite_user_email ?? '').trim()) {
              spec.placeholder = undefined
              spec.hint = '保存后解除邀请关系。'
            } else if (source.invite_user_id != null && !originalDraft.invite_user_email) {
              spec.placeholder = '已绑定，邮箱未返回'
            }
          }
          function update(value: unknown) {
            setDraft((current) => ({ ...current, [field.key]: value }))
            operation.clearVerified()
          }
          return (
            <div key={field.key} className="min-w-0">
              <Field spec={spec} value={draft[field.key]} onChange={update} />
            </div>
          )
        })}
      </div>
    )
  }
  async function save() {
    await operation.run(
      async () => {
        const changes = changedFields(view, draft, fields)
        return saveUser(api, source, changes)
      },
      async (saved) => {
        await accept(saved)
        onClose()
        toast.success('已保存更改')
      },
    )
  }
  async function reload() {
    try {
      const fresh = await userDetail(api, source.id)
      await accept(fresh)
      operation.reset()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '重新加载失败')
    }
  }
  return (
    <EditorDialog
      className="editor-dialog-fit"
      animate={false}
      size="wide"
      title={'编辑用户 · ' + source.email}
      description={
        '用户 ID ' +
        source.id +
        ' · 创建于 ' +
        date(source.created_at) +
        ' · 最近登录 ' +
        date(source.last_login_at)
      }
      dirty={dirty}
      confirmDiscard
      busy={operation.busy}
      blocked={operation.reviewRequired || (planChanged && (planUnavailable || !!missingPlan))}
      onClose={onClose}
      onSave={save}
      saveLabel="保存更改"
      reloadNeeded={operation.reviewRequired || !!operation.error}
      onReload={reload}
    >
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="editor-section-tabs">
          <TabsTrigger value="account">账户</TabsTrigger>
          <TabsTrigger value="subscription">订阅</TabsTrigger>
          <TabsTrigger value="wallet">余额与佣金</TabsTrigger>
          <TabsTrigger value="traffic">流量记录</TabsTrigger>
        </TabsList>
        <TabsContent value="account" className="space-y-4">
          {render(
            main.filter((field) => field.key !== 'remarks'),
            'sm:grid-cols-2',
          )}
          <section className="space-y-3 border-t pt-3" aria-label="账户安全与权限">
            <h3 className="text-sm font-medium">安全与权限</h3>
            {render(roles, 'sm:grid-cols-3')}
          </section>
          {render(main.filter((field) => field.key === 'remarks'))}
        </TabsContent>
        <TabsContent value="subscription" className="space-y-4">
          {plans.error && <ErrorBox error={plans.error} retry={() => plans.refetch()} />}
          {!plans.error && planChanged && missingPlan && (
            <ErrorBox error={Error('所选套餐已不存在，请重新选择')} />
          )}
          <section className="space-y-4" aria-label="套餐与用量限制">
            {render(subscriptionPlan, 'sm:grid-cols-2')}
            {render(subscriptionLimits, 'sm:grid-cols-3')}
          </section>
          <section className="space-y-3 border-t pt-3" aria-label="已用流量">
            <h3 className="flex flex-wrap items-center gap-x-2 text-sm font-medium">
              已用流量
              <span className="text-xs font-normal text-muted-foreground">
                {traffic(Number(source.u) + Number(source.d))}
              </span>
            </h3>
            {render(subscriptionUsage, 'sm:grid-cols-2')}
          </section>
        </TabsContent>
        <TabsContent value="wallet" className="space-y-4">
          {render(wallet.slice(0, 2), 'sm:grid-cols-2')}
          <section className="space-y-3 border-t pt-3" aria-label="折扣与佣金">
            <h3 className="text-sm font-medium">折扣与佣金</h3>
            {render(wallet.slice(2), 'sm:grid-cols-3')}
          </section>
        </TabsContent>
        <TabsContent value="traffic">
          <UserTrafficRecords id={String(source.id)} />
        </TabsContent>
      </Tabs>
      <OperationFeedback operation={{ ...operation, verified: false }} />
    </EditorDialog>
  )
}
export function UserCreateDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void
  onCreated: () => void | Promise<unknown>
}) {
  const { api } = useSession(),
    operation = useOperation(),
    [draft, setDraft] = useState<RecordData>({
      email_prefix: '',
      email_suffix: '',
      generate_count: 1,
      password: '',
      plan_id: null,
      expired_at: '',
    })
  const plans = useQuery({
    queryKey: ['resource', 'plans'],
    queryFn: ({ signal }) => api.list('plan/fetch', signal),
  })
  const selectedPlan = draft.plan_id != null && draft.plan_id !== ''
  const missingPlan =
    selectedPlan && plans.data && !plans.data.some((p) => String(p.id) === String(draft.plan_id))
  const specs: FieldSpec[] = [
    { key: 'email_prefix', label: '邮箱账号', hint: '留空随机生成，批量创建时自动添加序号。' },
    { key: 'email_suffix', label: '邮箱域名', required: true },
    {
      key: 'generate_count',
      label: '生成数量',
      kind: 'number',
      min: 1,
      max: 500,
      integer: true,
      required: true,
    },
    {
      key: 'password',
      label: '初始密码',
      kind: 'password',
      hint: '留空则密码与邮箱相同。',
    },
    {
      key: 'plan_id',
      label: '套餐',
      kind: 'number',
      options: [
        ['', '按系统默认分配'],
        ...(plans.data ?? []).map((p) => [String(p.id), String(p.name)] as [string, string]),
        ...(missingPlan
          ? [[String(draft.plan_id), '套餐 #' + draft.plan_id + '（已不存在）'] as [string, string]]
          : []),
      ],
      disabled: plans.isPending || plans.isError || plans.isFetching,
      hint: '未选套餐时，按系统试用设置分配。',
    },
    {
      key: 'expired_at',
      label: '到期时间',
      kind: 'datetime',
      hint: '留空时，所选套餐长期有效；自动分配试用时使用系统试用期。',
    },
  ]
  return (
    <EditorDialog
      stableLayout
      title="新增用户"
      description=""
      dirty={Object.values(draft).some(Boolean)}
      busy={operation.busy}
      blocked={
        operation.reviewRequired ||
        !!missingPlan ||
        (selectedPlan && (plans.isPending || plans.isError || plans.isFetching))
      }
      onClose={onClose}
      onSave={() =>
        operation.run(
          () => generateUsers(api, parseDraft(draft, specs)),
          async () => {
            setDraft({ ...draft, password: '' })
            await onCreated()
            onClose()
            toast.success('已创建 ' + draft.generate_count + ' 个用户')
          },
        )
      }
      reloadNeeded={operation.reviewRequired}
      onReload={
        operation.reviewRequired
          ? async () => {
              try {
                const refreshed = await onCreated()
                if (isRecord(refreshed) && refreshed.error) throw refreshed.error
                onClose()
              } catch {
                toast.error('用户列表读取失败，请重新加载核对')
              }
            }
          : undefined
      }
      saveLabel="创建用户"
    >
      <fieldset disabled={operation.reviewRequired} className="grid gap-5 sm:grid-cols-2">
        {specs.map((spec) => (
          <Field
            key={spec.key}
            spec={spec}
            value={draft[spec.key]}
            onChange={(value) => setDraft({ ...draft, [spec.key]: value })}
          />
        ))}
      </fieldset>
      {plans.error && <ErrorBox error={plans.error} retry={() => plans.refetch()} />}
      {!plans.error && missingPlan && <ErrorBox error={Error('所选套餐已不存在，请重新选择')} />}
      <OperationFeedback operation={operation} />
    </EditorDialog>
  )
}
