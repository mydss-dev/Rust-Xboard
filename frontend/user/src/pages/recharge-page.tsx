import { useCurrency } from '@/lib/use-currency'
import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useAuth } from '@/features/auth/auth-context'
import { createRecharge, getOrders, getPaymentMethods } from '@/lib/api/services/orders'
import { formatDateTime } from '@/lib/format'
import { apiErrorMessage } from '@/lib/api/error-message'

const orderUrl = (trade: string) => '/orders?trade_no=' + encodeURIComponent(trade)
const labels = ['待支付', '处理中', '已取消', '已到账', '已折抵']

export function RechargePage() {
  const { formatCurrency, currencyLabel, currencyReady } = useCurrency()
  const { user } = useAuth()
  const cache = useQueryClient()
  const navigate = useNavigate()
  const [amount, setAmount] = useState('')
  const [page, setPage] = useState(1)
  const orders = useQuery({ queryKey: ['orders'], queryFn: getOrders })
  const methods = useQuery({ queryKey: ['order-payment-methods'], queryFn: getPaymentMethods })
  const history = (orders.data ?? []).filter(order => order.period === 'topup')
  const pending = orders.data?.find(order => order.status === 0 || order.status === 1)
  const create = useMutation({
    mutationFn: createRecharge,
    onSuccess: trade => navigate(orderUrl(trade)),
    onError: error => toast.error(apiErrorMessage(error, '充值结果未确认，请先核对订单')),
    onSettled: () => cache.invalidateQueries({ queryKey: ['orders'] }),
  })
  function submit() {
    const value = amount.trim()
    if (!/^\d+(\.\d{1,2})?$/.test(value)) {
      toast.error('请输入正确的充值金额，最多两位小数')
      return
    }
    create.mutate(Math.round(Number(value) * 100))
  }

  return <div className='ios-page recharge-page'>
    <PageHeader title='余额充值'/>
    <div className='space-y-5 px-4 lg:px-6'>
      <div className='recharge-workspace'>
        <section className='min-w-0 space-y-5'>
          <div className='ios-group p-5'>
            <p className='text-sm text-muted-foreground'>账户余额</p>
            <p className='mt-2 text-3xl font-semibold tabular-nums'>{formatCurrency(user?.balance)}</p>
          </div>
          <div className='ios-group space-y-4 p-5'>
            <h2 className='font-semibold'>充值金额</h2>
            {orders.isError || methods.isError ?
              <div role='alert'>订单或支付方式加载失败
                <Button variant='ghost' onClick={() => { void orders.refetch(); void methods.refetch() }}>重试</Button>
              </div> : orders.isPending || methods.isPending ?
              <p role='status'>正在加载…</p> : pending ?
              <Button asChild className='w-full'><Link to={orderUrl(pending.trade_no)}>查看未完成订单</Link></Button> :
              !methods.data?.length ? <p>暂无可用支付方式。</p> : <>
                <label className='block text-sm' htmlFor='recharge-amount'>金额（{currencyLabel}）</label>
                <Input id='recharge-amount' inputMode='decimal' value={amount} disabled={create.isPending}
                  onChange={event => setAmount(event.target.value)} placeholder='1 起'/>
                <p className='text-xs text-muted-foreground'>单次 1 至 10,000 {currencyLabel}，在订单中选择支付方式。</p>
                <Button className='w-full' disabled={create.isPending || !amount || orders.isFetching || !currencyReady}
                  onClick={submit}>{create.isPending ? '创建中…' : '创建充值订单'}</Button>
              </>}
          </div>
        </section>
        <section className='min-w-0 space-y-3'>
          <h2 className='ios-section-label'>充值记录</h2>
          <div className='ios-group'>
            {orders.isPending ? <p role='status' className='p-5'>正在加载…</p> :
              orders.isError ? <p role='alert' className='p-5'>记录加载失败</p> :
              !history.length ? <div className='invite-record-empty'><p>暂无充值记录</p></div> :
              history.slice((page - 1) * 10, page * 10).map(order =>
                <Link key={order.trade_no} className='recharge-record' to={orderUrl(order.trade_no)}>
                  <span><strong>{formatCurrency(order.total_amount)}</strong><small>{formatDateTime(order.created_at)}</small></span>
                  <span>{labels[order.status] ?? '未知状态'}</span>
                </Link>)}
          </div>
          {history.length > 10 && <div className='flex justify-between'>
            <Button variant='outline' disabled={page <= 1} onClick={() => setPage(page - 1)}>上一页</Button>
            <Button variant='outline' disabled={page * 10 >= history.length} onClick={() => setPage(page + 1)}>下一页</Button>
          </div>}
        </section>
      </div>
    </div>
  </div>
}
