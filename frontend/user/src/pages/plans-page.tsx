import { orderName } from '@/lib/api/services/orders'
import { PlanFeatures } from '@/components/plan-features'
import { CreditCard, Gauge, LayoutGrid, MonitorSmartphone } from 'lucide-react'
import { PlanCheckoutDialog } from '@/components/plan-checkout-dialog'
import { canResetTraffic, subscriptionLifecycle } from '@/lib/subscription-lifecycle'
import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { PageHeader } from '@/components/page-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '@/features/auth/auth-context'
import type { Plan } from '@/lib/api/types'
import { createOrder, getOrders } from '@/lib/api/services/orders'
import { getPlans } from '@/lib/api/services/user'
import { formatBytes, formatCurrency } from '@/lib/format'
import { planOrderPayload } from '@/lib/plan-order'

type RecurringPeriodKey = 'month_price' | 'quarter_price' | 'half_year_price' | 'year_price' | 'two_year_price' | 'three_year_price'
type PeriodKey = RecurringPeriodKey | 'onetime_price' | 'reset_price'

const recurringPeriodOptions: Array<{
  key: RecurringPeriodKey
  label: string
  shortLabel: string
  cycleSuffix: string
  badge?: string
}> = [
  { key: 'month_price', label: '月付', shortLabel: '月付', cycleSuffix: '/ 月' },
  { key: 'quarter_price', label: '季付', shortLabel: '季付', cycleSuffix: '/ 季' },
  { key: 'half_year_price', label: '半年付', shortLabel: '半年付', cycleSuffix: '/ 半年' },
  { key: 'year_price', label: '年付', shortLabel: '年付', cycleSuffix: '/ 年' },
  { key: 'two_year_price', label: '两年付', shortLabel: '两年付', cycleSuffix: '/ 2 年' },
  { key: 'three_year_price', label: '三年付', shortLabel: '三年付', cycleSuffix: '/ 3 年' },
]

const oneTimePeriod = { key: 'onetime_price', label: '一次性购买' } as const

function formatPlanTraffic(transfer?: number | null) {
  if (transfer == null) return '--'
  if (transfer > 0 && transfer < 1024 * 1024) return `${transfer} GB`
  return formatBytes(transfer)
}

function getPlanPrice(plan: Plan, period: PeriodKey) {
  return plan[period]
}

function hasPrice(value?: number | null) {
  return value != null
}

function getRecurringPeriods(plan: Plan) {
  return recurringPeriodOptions.filter((option) => hasPrice(plan[option.key]))
}

function getErrorMessage(error: unknown, fallback: string) {
  if (error instanceof Error && error.message.trim()) return error.message
  if (typeof error === 'object' && error !== null) {
    const maybeResponse = 'response' in error ? (error as { response?: { data?: { message?: unknown } } }).response : undefined
    const message = maybeResponse?.data?.message
    if (typeof message === 'string' && message.trim()) return message
  }
  return fallback
}

function getYearSaving(plan: Plan) {
  if (!plan.month_price || !plan.year_price) return null
  const saving = plan.month_price * 12 - plan.year_price
  return saving > 0 ? saving : null
}

export function PlansPage() {
  const { user, subscribe } = useAuth()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const plansQuery = useQuery({ queryKey: ['plans'], queryFn: getPlans })
  const ordersQuery = useQuery({ queryKey: ['orders'], queryFn: getOrders })
  const [selectedRecurringPeriod, setSelectedRecurringPeriod] = useState<RecurringPeriodKey>('month_price')
  const [checkout, setCheckout] = useState<{ plan: Plan; period: PeriodKey } | null>(null)

  const plans = useMemo(() => plansQuery.data ?? [], [plansQuery.data])
  const orders = useMemo(() => ordersQuery.data ?? [], [ordersQuery.data])
  const pendingOrders = orders.filter((order) => order.status === 0)
  const processingOrders = orders.filter((order) => order.status === 1)
  const latestPendingOrder = pendingOrders[0]
  const latestProcessingOrder = processingOrders[0]
  const currentPlanName = subscribe?.plan ?? user?.plan ?? '未选择套餐'
  const life = subscriptionLifecycle(subscribe, user)
  const resetPlan = plans.find(plan => canResetTraffic(plan, subscribe, user))
  const blockedOrder = latestPendingOrder ?? latestProcessingOrder
  const recurringPlans = useMemo(() => plans.filter((plan) => getRecurringPeriods(plan).length > 0), [plans])
  const oneTimePlans = useMemo(() => plans.filter((plan) => getRecurringPeriods(plan).length === 0 && hasPrice(plan.onetime_price)), [plans])
  const availableRecurringOptions = useMemo(
    () => recurringPeriodOptions.filter((option) => recurringPlans.some((plan) => hasPrice(plan[option.key]))),
    [recurringPlans],
  )
  const activeRecurringPeriod = availableRecurringOptions.some((option) => option.key === selectedRecurringPeriod)
    ? selectedRecurringPeriod
    : (availableRecurringOptions[0]?.key ?? 'month_price')

  const createOrderMutation = useMutation({
    mutationFn: createOrder,
    onSuccess: async (tradeNo) => {
      toast.success(`订单已创建：${tradeNo}`)
      await queryClient.invalidateQueries({ queryKey: ['orders'] })
      navigate(`/orders?trade_no=${encodeURIComponent(tradeNo)}`)
    },
    onError: (error) => {
      toast.error(getErrorMessage(error, '创建订单失败，请稍后重试'))
    },
  })

  function handlePurchase(plan: Plan, period: PeriodKey, unsupportedMessage = '当前套餐暂不支持该购买方式') {
    if (!ordersQuery.isSuccess || createOrderMutation.isPending) return
    if (latestPendingOrder || latestProcessingOrder) {
      navigate('/orders?trade_no='+encodeURIComponent((latestPendingOrder??latestProcessingOrder).trade_no))
      return
    }

    if (period === 'reset_price' && !canResetTraffic(plan, subscribe, user)) {
      toast.error('当前套餐已无法重置流量，请刷新后重试')
      return
    }
    const displayPrice = getPlanPrice(plan, period)
    if (displayPrice == null) {
      toast.error(unsupportedMessage)
      return
    }

    setCheckout({ plan, period })
  }

  function renderPlan(plan: Plan, mode: 'recurring'|'oneTime') {
    const period = mode === 'recurring' ? recurringPeriodOptions.find(option => option.key === activeRecurringPeriod) : oneTimePeriod
    if(!period) return null
    const price = getPlanPrice(plan,period.key)
    const isCurrent = subscribe?.plan_id === plan.id
    const saving = mode==='recurring' && period.key==='year_price' ? getYearSaving(plan) : null
    return <Card key={plan.id} className={'plan-card '+(isCurrent?'plan-current':'')}><CardContent>
      <div className='flex flex-wrap items-start justify-between gap-2'><h3 className='min-w-0 break-words text-lg font-semibold'>{plan.name}</h3>{isCurrent&&<Badge variant='secondary'>当前套餐</Badge>}</div>
      <div className='plan-price'><strong>{price==null?'—':formatCurrency(price)}</strong><span>{period.label}</span></div>
      <div className='plan-specs'><span><LayoutGrid aria-hidden='true'/>流量 {formatPlanTraffic(plan.transfer_enable)}</span>{plan.device_limit !== undefined && <span><MonitorSmartphone aria-hidden='true'/>{plan.device_limit == null || plan.device_limit === 0 ? '设备不限' : `设备 ${plan.device_limit} 台`}</span>}{plan.speed_limit !== undefined && <span><Gauge aria-hidden='true'/>{plan.speed_limit == null || plan.speed_limit === 0 ? '不限速' : `限速 ${plan.speed_limit} Mbps`}</span>}</div>
      {saving&&<p className='mt-2 text-xs text-primary'>年付比连续月付节省 {formatCurrency(saving)}</p>}
      {plan.content&&<PlanFeatures content={plan.content}/>}
      <Button className='plan-purchase mt-4 w-full' variant={blockedOrder?'secondary':'default'} disabled={!!blockedOrder||!ordersQuery.isSuccess||createOrderMutation.isPending||price==null} onClick={()=>handlePurchase(plan,period.key)}>{price==null?'暂无该周期':latestPendingOrder?'请先处理待支付订单':latestProcessingOrder?'等待订单开通':createOrderMutation.isPending?'创建中…':'选择此套餐'}</Button>
    </CardContent></Card>
  }
  return <div className='ios-page plans-page'>
    <PageHeader title='订购套餐' actions={<Button asChild variant='outline'><Link to='/orders'><CreditCard className='size-4'/>查看订单</Link></Button>}/>
    <div className='space-y-5 px-4 lg:px-6'>
      <div className='plan-account-summary'>
        <div className='plan-account-info'><span className='min-w-0 break-words'>当前套餐 · <strong>{currentPlanName}</strong></span><span className='text-xs text-muted-foreground'>{life.expiryLabel}</span></div>
        {resetPlan && (
          <Button variant='outline' disabled={!!blockedOrder || !ordersQuery.isSuccess || createOrderMutation.isPending}
            onClick={() => handlePurchase(resetPlan, 'reset_price')}>
            购买流量重置包 {formatCurrency(resetPlan.reset_price)}
          </Button>
        )}
      </div>
      {ordersQuery.isPending?<p role='status' className='text-sm text-muted-foreground'>正在确认订单状态…</p>:ordersQuery.isError?<div role='alert' className='ios-inline-error'>无法确认订单状态，请重试后选购。<Button variant='ghost' onClick={()=>void ordersQuery.refetch()}>重试</Button></div>:latestPendingOrder||latestProcessingOrder?<Link className='plan-order-notice' to={'/orders?trade_no='+encodeURIComponent((latestPendingOrder??latestProcessingOrder).trade_no)}><span><strong>{latestPendingOrder?'有待支付订单':'订单开通中'}</strong><span className='mt-1 block text-xs text-muted-foreground'>{orderName(latestPendingOrder??latestProcessingOrder)} · {formatCurrency((latestPendingOrder??latestProcessingOrder).total_amount)}</span></span><span className='shrink-0 text-sm text-primary'>查看订单 ›</span></Link>:null}
      {plansQuery.isPending?<div className='grid gap-4 md:grid-cols-2' role='status' aria-label='加载套餐'>{[1,2].map(i=><div key={i} className='h-60 animate-pulse rounded-2xl bg-muted'/>)}</div>:plansQuery.isError?<div className='ios-inline-error' role='alert'>套餐加载失败<Button variant='ghost' onClick={()=>void plansQuery.refetch()}>重试</Button></div>:!plans.length?<p className='py-8 text-center text-sm text-muted-foreground'>暂无可购买的套餐</p>:null}
      {!!recurringPlans.length&&<section className='space-y-4'><h2 className='ios-section-label'>周期套餐</h2><div className='ios-plan-segments'>{availableRecurringOptions.map(option=><button key={option.key} type='button' aria-pressed={activeRecurringPeriod===option.key} onClick={()=>setSelectedRecurringPeriod(option.key)} className={'ios-plan-segment '+(activeRecurringPeriod===option.key?'is-active':'')}>{option.label}</button>)}</div><div className='plan-grid'>{recurringPlans.map(plan=>renderPlan(plan,'recurring'))}</div></section>}
      {!!oneTimePlans.length&&<section className='space-y-4'><h2 className='ios-section-label'>一次性套餐</h2><div className='plan-grid'>{oneTimePlans.map(plan=>renderPlan(plan,'oneTime'))}</div></section>}
    </div>
    {checkout && <PlanCheckoutDialog
      key={checkout.plan.id + ':' + checkout.period}
      plan={checkout.plan}
      period={checkout.period}
      periodLabel={recurringPeriodOptions.find(option => option.key === checkout.period)?.label ?? (checkout.period === 'reset_price' ? '流量重置包' : oneTimePeriod.label)}
      discountPercent={user?.discount ?? 0}
      onClose={() => setCheckout(null)}
      onConfirm={async coupon => {
        if (blockedOrder) {
          setCheckout(null)
          navigate('/orders?trade_no=' + encodeURIComponent(blockedOrder.trade_no))
          return
        }
        if (checkout.period === 'reset_price' && !canResetTraffic(checkout.plan, subscribe, user)) throw new Error('当前套餐已无法重置流量，请刷新后重试')
        await createOrderMutation.mutateAsync(planOrderPayload(checkout.plan.id, checkout.period, coupon))
      }}
    />}
  </div>
}
