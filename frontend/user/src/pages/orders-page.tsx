import { useCurrency } from '@/lib/use-currency'
import { usePageState } from '@/features/navigation/navigation-context'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { ReceiptText } from 'lucide-react'
import { toast } from 'sonner'
import { PageHeader } from '@/components/page-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  cancelOrder,
  checkoutOrder,
  getOrderDetail,
  getOrders,
  orderName,
  getPaymentMethods,
} from '@/lib/api/services/orders'
import { formatDateTime } from '@/lib/format'
import { getOrderAmounts, getStoredPayable, quotePayment } from '@/lib/order-amounts'
import type { Order, OrderDetail, PaymentMethod } from '@/lib/api/types'

const periodLabelMap: Record<string, string> = {
  topup: '充值',
  month_price: '月付',
  quarter_price: '季付',
  half_year_price: '半年付',
  year_price: '年付',
  two_year_price: '两年付',
  three_year_price: '三年付',
  onetime_price: '一次性',
  reset_price: '重置流量包',
}

const statusMap: Record<number, { label: string; variant: 'warning' | 'secondary' | 'destructive' | 'success'; summary: string }> = {
  0: { label: '待支付', variant: 'warning', summary: '订单已生成，等待完成支付' },
  1: { label: '开通中', variant: 'secondary', summary: '订单已支付，系统正在处理开通' },
  2: { label: '已取消', variant: 'secondary', summary: '订单已取消，不可继续支付' },
  3: { label: '已完成', variant: 'success', summary: '订单已完成并已开通' },
  4: { label: '已折抵', variant: 'secondary', summary: '订单已被折抵处理' },
}

function getPeriodLabel(period?: string) {
  if (!period) return '--'
  return periodLabelMap[period] ?? period
}

function getStatusMeta(status: number) {
  return statusMap[status] ?? { label: '状态未知', variant: 'secondary' as const, summary: '暂未识别此订单状态，请刷新或联系支持' }
}

function sortOrders(orders: Order[]) {
  return [...orders].sort((a, b) => b.created_at - a.created_at)
}

function getErrorMessage(error: unknown, fallback: string) {
  if (typeof error === 'object' && error !== null) {
    const maybeResponse = 'response' in error ? (error as { response?: { data?: { message?: unknown } } }).response : undefined
    const message = maybeResponse?.data?.message
    if (typeof message === 'string' && message.trim()) return message

    const directMessage = 'message' in error ? (error as { message?: unknown }).message : undefined
    if (typeof directMessage === 'string' && directMessage.trim()) return directMessage
  }

  return fallback
}

function getPaymentFallbackMeta(name: string) {
  if (name.includes('支付宝')) {
    return { label: '支', className: 'bg-[#1677ff] text-white' }
  }
  if (name.includes('微信')) {
    return { label: '微', className: 'bg-[#07c160] text-white' }
  }
  if (name.includes('余额')) {
    return { label: '¥', className: 'bg-amber-500 text-white' }
  }
  return { label: name.slice(0, 1) || '?', className: 'bg-muted text-foreground dark:bg-slate-700 dark:text-slate-100' }
}

function getPaymentIconClass(name: string) {
  if (name.includes('支付宝')) {
    return 'h-7 w-7'
  }
  if (name.includes('微信')) {
    return 'h-[1.875rem] w-10'
  }
  if (name.includes('余额')) {
    return 'h-7 w-7'
  }
  return 'h-[1.875rem] w-[1.875rem]'
}

function PaymentMethodIcon({ method }: { method: PaymentMethod }) {
  const [broken, setBroken] = useState(false)
  const fallback = getPaymentFallbackMeta(method.name)
  const iconClassName = getPaymentIconClass(method.name)

  return (
    <div className='flex h-10 w-11 shrink-0 items-center justify-center overflow-hidden'>
      {method.icon && !broken ? (
        <img
          src={method.icon}
          alt={method.name}
          className={`${iconClassName} object-contain`}
          onError={() => setBroken(true)}
        />
      ) : (
        <div className={`flex h-8 w-8 items-center justify-center rounded-lg text-sm font-semibold ${fallback.className}`}>
          {fallback.label}
        </div>
      )}
    </div>
  )
}

type OrderFilter = 'all' | 'pending' | 'completed' | 'cancelled'

export function OrdersPage() {
  const { formatCurrency } = useCurrency()
  const queryClient = useQueryClient()
  const [searchParams, setSearchParams] = useSearchParams()
  const highlightedTradeNo = searchParams.get('trade_no')
  const mobileDetailOpen=!!highlightedTradeNo
  const orderListScroll=useRef(0)
  const selectedRowRef=useRef<HTMLButtonElement|null>(null)
  useEffect(()=>{
    if(!window.matchMedia('(max-width:1279px)').matches)return
    window.scrollTo({top:mobileDetailOpen?0:orderListScroll.current,behavior:'instant'})
    if(!mobileDetailOpen)selectedRowRef.current?.focus({preventScroll:true})
  },[mobileDetailOpen])
  const [listTradeNo, setSelectedTradeNo] = useState<string | null>(null)
  const selectedTradeNo = highlightedTradeNo ?? listTradeNo
  const [orderFilter, setOrderFilter] = usePageState<OrderFilter>('filter','all')
  const [qr, setQr] = useState<{ trade: string; image: string } | null>(null)
  const [paymentDialogOpen, setPaymentDialogOpen] = useState(false)
  const [cancelDialogOpen, setCancelDialogOpen] = useState(false)
  const [selectedPaymentMethodId, setSelectedPaymentMethodId] = useState<number | null>(null)

  const ordersQuery = useQuery({ queryKey: ['orders'], queryFn: getOrders })
  const paymentMethodsQuery = useQuery({ queryKey: ['order-payment-methods'], queryFn: getPaymentMethods })
  const orders = useMemo(() => sortOrders(ordersQuery.data ?? []), [ordersQuery.data])
  const filteredOrders = useMemo(() => orders.filter((order) => {
    switch (orderFilter) {
      case 'pending':
        return order.status === 0
      case 'completed':
        return order.status === 3
      case 'cancelled':
        return order.status === 2
      default:
        return true
    }
  }), [orderFilter, orders])

  useEffect(() => {
    // An explicit order destination wins over a previously remembered list filter.
    if (highlightedTradeNo && orders.some(order => order.trade_no === highlightedTradeNo) && !filteredOrders.some(order => order.trade_no === highlightedTradeNo)) {
      setOrderFilter('all')
    }
    if (!filteredOrders.length) {
      setSelectedTradeNo(null)
      return
    }

    setSelectedTradeNo((current) => {
      if (highlightedTradeNo && filteredOrders.some((item) => item.trade_no === highlightedTradeNo)) {
        return highlightedTradeNo
      }
      if (current && filteredOrders.some((item) => item.trade_no === current)) return current
      return filteredOrders[0].trade_no
    })
  }, [filteredOrders, highlightedTradeNo, orders, setOrderFilter])


  useEffect(() => {
    setSelectedPaymentMethodId((current) => paymentMethodsQuery.data?.some(method => method.id === current) ? current : paymentMethodsQuery.data?.[0]?.id ?? null)
  }, [paymentMethodsQuery.data])

  const detailQuery = useQuery({
    queryKey: ['order-detail', selectedTradeNo],
    queryFn: () => getOrderDetail(selectedTradeNo as string),
    enabled: selectedTradeNo != null,
    refetchInterval: (query) => {
      const detail = query.state.data as OrderDetail | undefined
      if (!detail) return false
      return detail.status === 0 || detail.status === 1 ? 10000 : false
    },
    refetchIntervalInBackground: true,
  })

  const cancelOrderMutation = useMutation({
    mutationFn: cancelOrder,
    onSuccess: (_data, variables) => {
      queryClient.setQueryData<Order[]>(['orders'], (current) => sortOrders((current ?? []).map((item) => (
        item.trade_no === variables.trade_no ? { ...item, status: 2 } : item
      ))))
      queryClient.setQueryData<OrderDetail | undefined>(['order-detail', variables.trade_no], (current) => current ? { ...current, status: 2 } : current)
      toast.success('订单已取消')
      setCancelDialogOpen(false)
      void queryClient.invalidateQueries({ queryKey: ['orders'], refetchType: 'inactive' })
      void queryClient.invalidateQueries({ queryKey: ['order-detail', variables.trade_no], refetchType: 'inactive' })
    },
    onError: (error) => {
      toast.error(getErrorMessage(error, '取消订单失败，请稍后重试'))
    },
  })

  const checkoutOrderMutation = useMutation({
    mutationFn: checkoutOrder,
    onSuccess: async (result, variables) => {
      setPaymentDialogOpen(false)
      void queryClient.invalidateQueries({ queryKey: ['orders'] })
      void queryClient.invalidateQueries({ queryKey: ['order-detail', variables.trade_no] })
      if (result.kind === 'paid') {
        toast.success('订单已完成')
        await queryClient.invalidateQueries({ queryKey: ['account'] })
      } else if (result.kind === 'redirect') {
        window.location.assign(result.url)
      } else {
        try {
          const image = await (await import('qrcode')).toDataURL(result.value, { width: 360 })
          setQr({ trade: variables.trade_no, image })
        } catch {
          toast.error('无法显示付款码，请先核对订单状态')
        }
      }
    },
    onError: (error) => {
      toast.error(getErrorMessage(error, '发起支付失败，请稍后重试'))
    },
  })

  const pendingCount = orders.filter((item) => item.status === 0).length
  const detail = detailQuery.data
  const amounts = detail ? getOrderAmounts(detail) : null
  const selectedMethod = paymentMethodsQuery.isSuccess ? paymentMethodsQuery.data.find(method => method.id === selectedPaymentMethodId) : undefined
  const paymentQuote = detail && selectedMethod ? quotePayment(detail.total_amount, selectedMethod) : null
  const detailStatus = detail?.status
  useEffect(() => {
    if (detailStatus == null || detailStatus === 0) return
    setQr(null)
    if (detailStatus === 3) {
      void queryClient.invalidateQueries({ queryKey: ['account'] })
      void queryClient.invalidateQueries({ queryKey: ['orders'] })
    }
  }, [detail?.trade_no, detailStatus, queryClient])

  function handleCancelOrder() {
    if (!selectedTradeNo) {
      toast.error('请先选择订单')
      return
    }
    cancelOrderMutation.mutate({ trade_no: selectedTradeNo })
  }

  function handleCheckoutOrder() {
    if (!selectedTradeNo) {
      toast.error('请先选择订单')
      return
    }
    if (!detail || detail.trade_no !== selectedTradeNo || detail.status !== 0) return
    if (!amounts) {
      toast.error('订单金额异常，请刷新订单核对')
      return
    }
    if (detail.total_amount === 0) {
      checkoutOrderMutation.mutate({ trade_no: selectedTradeNo })
      return
    }
    if (!selectedMethod || !paymentQuote) {
      toast.error('支付方式或金额异常，请重新选择')
      return
    }
    checkoutOrderMutation.mutate({ trade_no: selectedTradeNo, method: selectedMethod.id })
  }

  if(ordersQuery.isSuccess&&!orders.length&&!highlightedTradeNo)return <div className='ios-page orders-page'><PageHeader title='订单中心'/><div className='px-4 lg:px-6'><div className='ios-group order-zero-state'><ReceiptText aria-hidden='true'/><h2>暂无订单记录</h2><p>开通订阅套餐后，可在这里查看订单与支付状态。</p><Button asChild><Link to='/plans'>去选购套餐</Link></Button></div></div></div>
  return (
    <div className={'ios-page orders-page '+(mobileDetailOpen?'order-detail-open':'')}>
      <PageHeader
        badge='订单中心'
        title='订单中心'
        meta={orders.length?`共 ${orders.length} 笔${pendingCount?' · 待支付 '+pendingCount+' 笔':''}`:undefined}
      />

      <div className='px-4 lg:px-6'>
        <div className={'order-workspace grid gap-6 xl:grid-cols-[0.95fr_1.05fr] '+(!filteredOrders.length&&!highlightedTradeNo?'is-single':'')}>
          <Card className='order-list-panel border-border bg-card shadow-lg shadow-slate-200/60 dark:border-border/70 dark:bg-card dark:shadow-none'>
            <CardHeader className='space-y-4'>
              <div>
                <CardTitle>订单列表</CardTitle>
              </div>
              <div className='ios-filter'>
                {[
                  { key: 'all' as const, label: '全部' },
                  { key: 'pending' as const, label: '待支付' },
                  { key: 'completed' as const, label: '已完成' },
                  { key: 'cancelled' as const, label: '已取消' },
                ].map((item) => (
                  <Button
                    key={item.key}
                    variant={orderFilter === item.key ? 'default' : 'outline'}
                    className={orderFilter === item.key ? 'rounded-2xl' : 'rounded-2xl bg-card dark:bg-transparent'}
                    onClick={() => {setOrderFilter(item.key);setSearchParams(current=>{const next=new URLSearchParams(current);next.delete('trade_no');return next},{replace:true})}}
                  >
                    {item.label}
                  </Button>
                ))}
              </div>
            </CardHeader>
            <CardContent className='space-y-3'>
              {ordersQuery.isError ? (
                <div className='rounded-3xl border border-rose-200 bg-rose-50/80 p-6 dark:border-rose-500/30 dark:bg-rose-500/10'>
                  <div className='text-base font-medium text-rose-700 dark:text-rose-300'>订单列表加载失败</div>
                  <div className='mt-2 text-sm text-rose-600/90 dark:text-rose-200/80'>请稍后重试。</div>
                  <div className='mt-4'>
                    <Button variant='outline' className='bg-card dark:bg-transparent' onClick={() => ordersQuery.refetch()}>
                      重新加载
                    </Button>
                  </div>
                </div>
              ) : ordersQuery.isLoading ? (
                Array.from({ length: 3 }).map((_, index) => (
                  <div key={index} className='rounded-3xl border border-border bg-background/85 p-5 dark:border-border/70 dark:bg-card'>
                    <div className='h-5 w-40 rounded-full bg-muted/80 dark:bg-white/10' />
                    <div className='mt-3 h-4 w-32 rounded-full bg-muted/60 dark:bg-white/5' />
                  </div>
                ))
              ) : !filteredOrders.length ? <div className='order-empty'><p>{orders.length?'暂无符合条件的订单':'暂无订单'}</p>{orders.length?<Button variant='ghost' onClick={()=>setOrderFilter('all')}>查看全部订单</Button>:<Button asChild variant='ghost'><Link to='/plans'>去选购套餐</Link></Button>}</div> : filteredOrders.map((order) => {
                const status = getStatusMeta(order.status)
                const active = order.trade_no === selectedTradeNo
                return (
                  <button
                    key={order.trade_no}
                    type='button'
                    onClick={event => {selectedRowRef.current=event.currentTarget;orderListScroll.current=window.scrollY;setSelectedTradeNo(order.trade_no);if(highlightedTradeNo!==order.trade_no)setSearchParams(current=>{const next=new URLSearchParams(current);next.set('trade_no',order.trade_no);return next},{state:{fromOrderList:true}})}}
                    data-order-row
                    aria-pressed={active}
                    className={active
                      ? 'w-full rounded-3xl border border-primary/45 bg-primary/[0.03] p-5 text-left shadow-none transition'
                      : 'w-full rounded-3xl border border-border bg-card p-5 text-left transition hover:border-primary/30 hover:bg-muted/30'}
                  >
                    <div className='flex flex-col gap-3 md:flex-row md:items-center md:justify-between'>
                      <div className='min-w-0 space-y-2'>
                        <div className='flex flex-wrap items-center gap-2'>
                          <div className='break-all font-semibold text-foreground dark:text-foreground'>{order.trade_no}</div>
                          <Badge variant={status.variant}>{status.label}</Badge>
                        </div>
                        <div className='break-words text-sm text-foreground dark:text-foreground'>{orderName(order)} · {getPeriodLabel(order.period)}</div>
                        <div className='text-sm text-muted-foreground dark:text-muted-foreground'>创建时间：{formatDateTime(order.created_at)}</div>
                      </div>
                      <div className='text-lg font-semibold text-foreground dark:text-foreground'>{formatCurrency(getStoredPayable(order))}</div>
                    </div>
                  </button>
                )
              })}

            </CardContent>
          </Card>

          {(filteredOrders.length>0||highlightedTradeNo)&&<Card className='order-detail-panel border-border bg-card shadow-lg shadow-slate-200/60 dark:border-border/70 dark:bg-card dark:shadow-none'>
            <CardHeader>
              <CardTitle>订单详情</CardTitle>
            </CardHeader>
            <CardContent className='space-y-6'>
              {detailQuery.isError ? (
                <div className='rounded-3xl border border-rose-200 bg-rose-50/80 p-6 dark:border-rose-500/30 dark:bg-rose-500/10'>
                  <div className='text-base font-medium text-rose-700 dark:text-rose-300'>订单详情加载失败</div>
                  <div className='mt-2 text-sm text-rose-600/90 dark:text-rose-200/80'>请稍后重试。</div>
                  <div className='mt-4'>
                    <Button variant='outline' className='bg-card dark:bg-transparent' onClick={() => detailQuery.refetch()}>
                      重新加载详情
                    </Button>
                  </div>
                </div>
              ) : detailQuery.isLoading ? (
                <div className='space-y-3'>
                  <div className='h-6 w-48 rounded-full bg-muted/80 dark:bg-white/10' />
                  <div className='h-24 rounded-3xl bg-muted/80 dark:bg-white/5' />
                </div>
              ) : detail ? (
                <>
                  <div className='rounded-3xl border border-border bg-background/85 p-5 dark:border-border/70 dark:bg-card'>
                    <div className='flex flex-wrap items-center gap-2'>
                      <Badge variant={getStatusMeta(detail.status).variant}>{getStatusMeta(detail.status).label}</Badge>
                      <Badge variant='outline' className='bg-card dark:bg-transparent'>{getPeriodLabel(detail.period)}</Badge>
                      {(detail.status === 0 || detail.status === 1) ? (
                        <span className='text-xs text-muted-foreground'>
                          每 10 秒自动更新
                        </span>
                      ) : null}
                    </div>
                    <div className='mt-3 break-words text-xl font-semibold text-foreground dark:text-foreground'>{orderName(detail)}</div>
                    <div className='mt-2 break-all text-sm text-muted-foreground dark:text-muted-foreground'>订单号：{detail.trade_no}</div>
                    <div className='mt-2 text-sm text-muted-foreground dark:text-muted-foreground'>创建时间：{formatDateTime(detail.created_at)}</div>
                    {(detail.status === 0 || detail.status === 1) ? (
                      <div className='mt-3 text-sm text-muted-foreground'>
                        当前订单状态更新中。
                      </div>
                    ) : null}
                  </div>

                  <div className='grid gap-3 sm:grid-cols-2'>
                    <div className='rounded-3xl border border-border bg-background/85 p-5 dark:border-border/70 dark:bg-card'>
                      <div className='text-sm text-muted-foreground dark:text-muted-foreground'>商品流量</div>
                      <div className='mt-2 text-lg font-semibold text-foreground dark:text-foreground'>{detail.plan ? detail.plan.transfer_enable + ' GB' : '—'}</div>
                    </div>
                    <div className='rounded-3xl border border-border bg-background/85 p-5 dark:border-border/70 dark:bg-card'>
                      <div className='text-sm text-muted-foreground dark:text-muted-foreground'>订单状态说明</div>
                      <div className='mt-2 text-sm text-foreground dark:text-foreground'>{detail.period === 'topup' && detail.status === 3 ? '余额已到账' : getStatusMeta(detail.status).summary}</div>
                    </div>
                  </div>

                  <div className='space-y-3 rounded-3xl border border-border bg-card p-5 dark:border-border/70 dark:bg-card'>
                    <div className='text-base font-medium text-foreground dark:text-foreground'>订单摘要</div>
                    {amounts ? <>
                      <div className='flex flex-col gap-1 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between dark:text-muted-foreground'><span>商品价格</span><span>{formatCurrency(amounts.price)}</span></div>
                      {amounts.balance > 0 && <div className='flex flex-col gap-1 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between dark:text-muted-foreground'><span>余额支付</span><span>-{formatCurrency(amounts.balance)}</span></div>}
                      {amounts.discount > 0 && <div className='flex flex-col gap-1 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between dark:text-muted-foreground'><span>折扣金额</span><span>-{formatCurrency(amounts.discount)}</span></div>}
                      {amounts.appliedSurplus > 0 && <div className='flex flex-col gap-1 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between dark:text-muted-foreground'><span>旧套餐折抵</span><span>-{formatCurrency(amounts.appliedSurplus)}</span></div>}
                      {amounts.handling > 0 && <div className='flex flex-col gap-1 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between dark:text-muted-foreground'><span>支付手续费</span><span>+{formatCurrency(amounts.handling)}</span></div>}
                      <div className='h-px bg-muted/80 dark:bg-border' />
                      <div className='flex flex-col gap-1 text-base font-semibold text-foreground sm:flex-row sm:items-center sm:justify-between dark:text-foreground'><span>应付金额</span><span>{formatCurrency(amounts.payable)}</span></div>
                      {amounts.credit > 0 && <div className='flex flex-col gap-1 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between dark:text-muted-foreground'><span>剩余折抵余额</span><span>{formatCurrency(amounts.credit)}</span></div>}
                    </> : <p role='alert' className='text-sm text-destructive'>订单金额异常，请刷新订单核对</p>}
                  </div>

                  <div className='flex w-full flex-col gap-3 sm:w-auto sm:flex-row sm:flex-wrap'>
                    {detail.status === 0 ? (
                      <>
                        <Button className='w-full sm:w-auto' onClick={() => detail.total_amount === 0 ? handleCheckoutOrder() : setPaymentDialogOpen(true)} disabled={checkoutOrderMutation.isPending || !amounts}>继续支付</Button>
                        <Button variant='outline' className='w-full bg-card sm:w-auto dark:bg-transparent' onClick={() => setCancelDialogOpen(true)} disabled={cancelOrderMutation.isPending}>取消订单</Button>
                      </>
                    ) : null}
                    <Button variant='outline' className='w-full bg-card sm:w-auto dark:bg-transparent' onClick={() => detailQuery.refetch()} disabled={detailQuery.isFetching}>刷新详情</Button>
                  </div>
                </>
              ) : (
                <div className='rounded-3xl border border-dashed border-border bg-background/70 p-8 text-center text-sm text-muted-foreground dark:border-border/70 dark:bg-card dark:text-muted-foreground'>请选择一条订单查看详情。</div>
              )}
            </CardContent>
          </Card>}
        </div>
      </div>

      <Dialog open={paymentDialogOpen} onOpenChange={setPaymentDialogOpen}>
        <DialogContent className='border-border bg-card shadow-2xl shadow-slate-200/70 dark:border-border dark:bg-card dark:shadow-black/30'>
          <DialogHeader>
            <DialogTitle>选择支付方式</DialogTitle>
            <DialogDescription>请选择支付方式</DialogDescription>
          </DialogHeader>
          <div className='space-y-4'>
            {paymentMethodsQuery.isError ? (
              <div className='rounded-3xl border border-rose-200 bg-rose-50/80 p-4 text-sm text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200'>
                支付方式加载失败，请稍后重试。
              </div>
            ) : paymentMethodsQuery.data?.length ? paymentMethodsQuery.data.map((method: PaymentMethod) => {
              const active = method.id === selectedPaymentMethodId
              const quote = detail ? quotePayment(detail.total_amount, method) : null
              return (
                <button
                  key={method.id}
                  type='button'
                  onClick={() => setSelectedPaymentMethodId(method.id)}
                  aria-pressed={active}
                  disabled={!quote || checkoutOrderMutation.isPending}
                  className={active
                    ? 'flex w-full items-center gap-4 rounded-3xl border border-primary/35 bg-primary/5 p-4 text-left dark:bg-primary/10'
                    : 'flex w-full items-center gap-4 rounded-3xl border border-border bg-background/85 p-4 text-left dark:border-border/70 dark:bg-card'}
                >
                  <PaymentMethodIcon method={method} />
                  <div className='min-w-0 flex-1 font-medium text-foreground dark:text-foreground'>{method.name}</div>
                  {quote ? quote.handling > 0 && <span className='text-sm text-muted-foreground'>手续费 {formatCurrency(quote.handling)}</span> : <span className='text-sm text-destructive'>金额异常</span>}
                </button>
              )
            }) : (
              <div className='rounded-3xl border border-dashed border-border bg-background/70 p-6 text-sm text-muted-foreground dark:border-border/70 dark:bg-card dark:text-muted-foreground'>
                当前没有可用的支付方式。
              </div>
            )}
            {paymentQuote && <div className='flex items-center justify-between border-t pt-3 font-semibold'><span>应付金额</span><span>{formatCurrency(paymentQuote.payable)}</span></div>}
            <div className='flex flex-col gap-3 sm:flex-row'>
              <Button className='w-full sm:w-auto' onClick={handleCheckoutOrder} disabled={checkoutOrderMutation.isPending || !amounts || !paymentQuote || paymentMethodsQuery.isFetching || detailQuery.isError || detail?.status !== 0}>{checkoutOrderMutation.isPending ? '跳转中...' : '确认支付'}</Button>
              <Button variant='outline' className='w-full bg-card sm:w-auto dark:bg-transparent' onClick={() => setPaymentDialogOpen(false)}>取消</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={!!qr && qr.trade === selectedTradeNo && detail?.status === 0} onOpenChange={open => { if (!open) setQr(null) }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>扫码支付</DialogTitle>
            <DialogDescription>订单号 {qr?.trade}</DialogDescription>
          </DialogHeader>
          {qr && <img className='mx-auto' src={qr.image} alt='付款二维码' />}
        </DialogContent>
      </Dialog>

      <Dialog open={cancelDialogOpen} onOpenChange={setCancelDialogOpen}>
        <DialogContent className='border-border bg-card shadow-2xl shadow-slate-200/70 dark:border-border dark:bg-card dark:shadow-black/30'>
          <DialogHeader>
            <DialogTitle>确认取消订单？</DialogTitle>
            <DialogDescription>取消后该订单将不可继续支付，请确认是否继续。</DialogDescription>
          </DialogHeader>
          <div className='space-y-4'>
            <div className='break-all rounded-2xl border border-border bg-background/90 p-4 text-sm text-muted-foreground dark:border-border/70 dark:bg-card dark:text-muted-foreground'>
              当前订单：{detail ? `${detail.trade_no} · ${orderName(detail)}` : '--'}
            </div>
            <div className='flex flex-col gap-3 sm:flex-row'>
              <Button className='w-full sm:w-auto' variant='destructive' onClick={handleCancelOrder} disabled={cancelOrderMutation.isPending}>{cancelOrderMutation.isPending ? '取消中...' : '确认取消'}</Button>
              <Button variant='outline' className='w-full bg-card sm:w-auto dark:bg-transparent' onClick={() => setCancelDialogOpen(false)}>返回</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
