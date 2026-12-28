import { useCurrency } from '@/lib/use-currency'
import { useAuth } from '@/features/auth/auth-context'
import { useMemo, useState } from 'react'
import { InviteCodeCarousel } from '@/components/invite-code-carousel'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Gift, Plus, Wallet } from 'lucide-react'
import { toast } from 'sonner'
import { PageHeader } from '@/components/page-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { copyText } from '@/lib/clipboard'
import {
  generateInviteCode,
  getCommissionConfig,
  getCommissionDetails,
  getInviteStat,
  transferCommission,
  withdrawCommission,
} from '@/lib/api/services/invite'
import { formatDateTime } from '@/lib/format'
import type { InviteCommissionRecord } from '@/lib/api/types'

type WithdrawalChannel = string

function getInviteLink(code?: string) {
  if (!code || typeof window === 'undefined') return ''
  return `${window.location.origin}/register?code=${encodeURIComponent(code)}`
}

function getRecordTypeLabel(type: InviteCommissionRecord['type']) {
  switch (type) {
    case 'commission':
      return '佣金发放'
    case 'withdraw':
      return '佣金提现'
    case 'transfer':
      return '划转到余额'
  }
}

function getWithdrawalChannelLabel(channel?: WithdrawalChannel) {
  switch (channel) {
    case 'alipay':
      return '支付宝'
    case 'usdt':
      return 'USDT'
    case 'paypal':
      return 'PayPal'
    case 'wechat':
      return '微信'
    case 'bank':
      return '银行卡'
    default:
      return channel || ''
  }
}

export function InvitePage() {
  const { formatCurrency } = useCurrency()
  const queryClient = useQueryClient()
  const {refreshAccount,user}=useAuth()
  const [recordPage,setRecordPage]=useState(1)
  const [focusCode, setFocusCode] = useState<string | null>(null)
  const recordsQuery=useQuery({queryKey:['invite-details',recordPage],queryFn:()=>getCommissionDetails(recordPage)})
  const inviteQuery = useQuery({ queryKey: ['invite'], queryFn: getInviteStat })
  const commConfigQuery = useQuery({ queryKey: ['user-config'], queryFn: getCommissionConfig })
  const invite = inviteQuery.data
  const withdrawMethods = commConfigQuery.data?.withdraw_methods?.length
    ? commConfigQuery.data.withdraw_methods
    : []

  const [withdrawOpen, setWithdrawOpen] = useState(false)
  const [transferOpen, setTransferOpen] = useState(false)
  const [withdrawChannel, setWithdrawChannel] = useState<WithdrawalChannel>('alipay')
  const [withdrawAccount, setWithdrawAccount] = useState('')
  const [transferAmount, setTransferAmount] = useState('')

  const commissionBalance = invite?.stat.commission_balance ?? user?.commission_balance ?? 0
  const commissionPending = invite?.stat.commission_pending ?? 0
  const records = recordsQuery.data?.items ?? []
  const activeCodes = useMemo(() => invite?.codes.filter(item => item.status === 0) ?? [], [invite?.codes])
  const availableBalanceInCents = commissionBalance

  const generateInviteMutation = useMutation({
    mutationFn: generateInviteCode,
    onSuccess: async (result) => {
      const previousCodes = invite?.codes.map((item) => item.code) ?? []
      const updatedInvite = await queryClient.fetchQuery({
        queryKey: ['invite'],
        queryFn: getInviteStat,
        staleTime: 0,
      })

      const newCode = typeof result === 'object' && result && 'code' in result && typeof result.code === 'string'
        ? result.code
        : updatedInvite.codes.find((item) => !previousCodes.includes(item.code))?.code

      if (newCode) setFocusCode(newCode)
      toast.success(newCode ? `邀请码已生成：${newCode}` : '邀请码已生成')
    },
    onError: (error) => {
      const message = error instanceof Error ? error.message : '生成邀请码失败，请稍后再试'
      toast.error(message)
    },
  })

  async function copyInviteLink(code: string) {
    const link = getInviteLink(code)
    if (!link) {
      toast.error('当前没有可复制的邀请码链接')
      return
    }

    try {
      await copyText(link)
      toast.success('邀请链接已复制')
    } catch {
      toast.error('复制失败，请稍后再试')
    }
  }


  const withdrawMutation = useMutation({
    mutationFn: withdrawCommission,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['invite'] })
      setWithdrawChannel(withdrawMethods[0] ?? 'alipay')
      setWithdrawAccount('')
      setWithdrawOpen(false)
      toast.success('提现申请已提交')
    },
    onError: (error) => {
      const message = error instanceof Error ? error.message : '提交提现申请失败'
      toast.error(message)
    },
  })

  const transferMutation = useMutation({
    mutationFn: transferCommission,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['invite'] })
      await refreshAccount()
      setTransferAmount('')
      setTransferOpen(false)
      toast.success('佣金已划转到余额')
    },
    onError: (error) => {
      const message = error instanceof Error ? error.message : '佣金划转失败'
      toast.error(message)
    },
  })

  function handleWithdraw() {
    if(!inviteQuery.isSuccess||!commConfigQuery.isSuccess)return
    const account = withdrawAccount.trim()

    if (commConfigQuery.data?.withdraw_close) {
      toast.error('当前站点已关闭提现')
      return
    }

    if (!withdrawChannel) {
      toast.error('请选择提现渠道')
      return
    }

    if (!account) {
      toast.error('请输入提现账号')
      return
    }

    if (commissionBalance <= 0) {
      toast.error('当前没有可提现返利')
      return
    }

    withdrawMutation.mutate({ method: withdrawChannel, account })
  }

  function handleTransfer() {
    if(!inviteQuery.isSuccess||transferMutation.isPending)return
    const amountInYuan = Number(transferAmount)
    const amountInCents = Math.round(amountInYuan * 100)

    if (!Number.isFinite(amountInYuan) || amountInCents <= 0) {
      toast.error('请输入正确的划转金额')
      return
    }

    if (amountInCents > commissionBalance) {
      toast.error('划转金额不能超过当前可提现返利')
      return
    }

    transferMutation.mutate({ amount: amountInCents })
  }


  return <div className='ios-page invite-page'>
    <PageHeader title='邀请返利'/>
    <div className='space-y-5 px-4 lg:px-6'>
      {inviteQuery.isError&&<div className='ios-inline-error' role='alert'>返利信息加载失败<Button variant='ghost' onClick={()=>void inviteQuery.refetch()}>重试</Button></div>}
      <div className='invite-workspace'><div className='invite-primary space-y-6'>
      <section className='invite-code-section space-y-3'><div className='invite-section-heading'><h2 className='ios-section-label'>邀请码管理</h2><Button variant='ghost' disabled={generateInviteMutation.isPending||!inviteQuery.isSuccess} onClick={()=>generateInviteMutation.mutate()}><Plus className='size-4'/>{generateInviteMutation.isPending?'新建中…':'新建邀请码'}</Button></div>
        {inviteQuery.isPending?<p className='ios-group p-5 text-sm text-muted-foreground'>正在加载邀请码…</p>:activeCodes.length?<InviteCodeCarousel key={focusCode ?? 'initial'} codes={activeCodes} initialCode={focusCode} onCopyLink={copyInviteLink}/>:<p className='ios-group p-5 text-sm text-muted-foreground'>{inviteQuery.isError?'邀请码暂不可用':'还没有邀请码，点击上方新建'}</p>}
      </section>

      <Card className='invite-summary'><CardContent><p className='text-sm text-muted-foreground'>可提现返利</p><div className='invite-main-amount'>{inviteQuery.isSuccess?formatCurrency(availableBalanceInCents):'—'}</div><div className='invite-secondary'>{invite?.stat.commission_rate!=null&&<span>返佣比例 <strong>{inviteQuery.isSuccess?invite.stat.commission_rate+'%':'—'}</strong></span>}<span>待结算 <strong>{inviteQuery.isSuccess?formatCurrency(commissionPending):'—'}</strong></span><span>累计 <strong>{inviteQuery.isSuccess?formatCurrency(invite?.stat.commission_total):'—'}</strong></span><span>已邀请 <strong>{inviteQuery.isSuccess?invite?.stat.invite_count:'—'}</strong> 人</span></div><div className='mt-5 flex flex-wrap gap-3'><Button disabled={!inviteQuery.isSuccess||!commConfigQuery.isSuccess||!withdrawMethods.length||availableBalanceInCents<=0||Boolean(commConfigQuery.data?.withdraw_close)} onClick={()=>{if(!withdrawMethods.includes(withdrawChannel))setWithdrawChannel(withdrawMethods[0]);setWithdrawOpen(true)}}><Wallet className='size-4'/>提现</Button><Button variant='outline' disabled={!inviteQuery.isSuccess||availableBalanceInCents<=0} onClick={()=>setTransferOpen(true)}><Gift className='size-4'/>划转到余额</Button></div>{commConfigQuery.isError&&<p className='mt-3 text-xs text-muted-foreground'>提现配置加载失败<Button variant='ghost' onClick={()=>void commConfigQuery.refetch()}>重试</Button></p>}</CardContent></Card>

      </div><section className='invite-records space-y-3'><h2 className='ios-section-label'>佣金记录</h2><div className='ios-group'>
        {recordsQuery.isPending?<p className='p-5 text-sm text-muted-foreground' role='status'>正在加载记录…</p>:recordsQuery.isError?<div className='p-5 text-sm' role='alert'>加载失败<Button variant='ghost' onClick={()=>void recordsQuery.refetch()}>重试</Button></div>:!records.length?<div className='invite-record-empty'><Wallet className='size-6' aria-hidden='true'/><p>暂无佣金记录</p><span>邀请产生返利后会显示在这里</span></div>:records.map(item=><article key={item.id} className='commission-record'><div className='min-w-0 flex-1'><p className='break-words text-sm font-medium'>{item.title}</p><p className='mt-1 text-xs text-muted-foreground'>{getRecordTypeLabel(item.type)} · {formatDateTime(item.created_at)}</p>{item.status&&<Badge className='mt-2' variant={item.status==='success'?'secondary':'warning'}>{item.status==='success'?'已完成':'处理中'}</Badge>}</div><strong className='break-all text-right text-base tabular-nums'>{formatCurrency(item.amount)}</strong></article>)}
      </div>{recordsQuery.data&&recordsQuery.data.pages>1&&<div className='flex items-center justify-between gap-3'><Button variant='outline' disabled={recordPage<=1||recordsQuery.isFetching} onClick={()=>setRecordPage(v=>v-1)}>上一页</Button><span className='text-xs text-muted-foreground'>{recordPage} / {recordsQuery.data.pages}</span><Button variant='outline' disabled={recordPage>=recordsQuery.data.pages||recordsQuery.isFetching} onClick={()=>setRecordPage(v=>v+1)}>下一页</Button></div>}</section>
      </div>
    </div>
      <Dialog open={withdrawOpen} onOpenChange={setWithdrawOpen}>
        <DialogContent className='border-border bg-card shadow-2xl shadow-slate-200/70 dark:border-border dark:bg-card dark:shadow-black/30'>
          <DialogHeader>
            <DialogTitle>推广佣金提现</DialogTitle>
            <DialogDescription>填写提现渠道与账号后提交申请。</DialogDescription>
          </DialogHeader>
          <div className='space-y-4'>
            <div className='rounded-2xl border border-border bg-background/90 p-4 text-sm text-muted-foreground dark:border-border/70 dark:bg-card dark:text-muted-foreground'>
              当前可提现返利：{formatCurrency(availableBalanceInCents)}
            </div>
            <div className='grid gap-4 sm:grid-cols-2'>
              <div className='space-y-2'>
                <div className='text-sm font-medium text-foreground dark:text-foreground'>提现渠道</div>
                <Select value={withdrawChannel} onValueChange={(value) => setWithdrawChannel(value as WithdrawalChannel)}>
                  <SelectTrigger className='bg-card dark:bg-input/30'>
                    <SelectValue placeholder='请选择提现渠道' />
                  </SelectTrigger>
                  <SelectContent>
                    {withdrawMethods.map((method) => (
                      <SelectItem key={method} value={method}>{getWithdrawalChannelLabel(method) || method}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className='space-y-2'>
                <div className='text-sm font-medium text-foreground dark:text-foreground'>提现账号</div>
                <Input
                  placeholder={withdrawChannel === 'usdt' ? '请输入 USDT 钱包地址' : '请输入收款账号'}
                  value={withdrawAccount}
                  onChange={(event) => setWithdrawAccount(event.target.value)}
                  className='bg-card dark:bg-input/30'
                />
              </div>
            </div>
            <div className='rounded-2xl border border-dashed border-border bg-card p-4 text-sm text-muted-foreground dark:border-border/70 dark:bg-card dark:text-muted-foreground'>
              本次申请金额：{formatCurrency(availableBalanceInCents)}
            </div>
            <div className='flex flex-col gap-3 sm:flex-row'>
              <Button className='w-full sm:w-auto' onClick={handleWithdraw} disabled={withdrawMutation.isPending}>
                {withdrawMutation.isPending ? '提交中…' : '提交提现'}
              </Button>
              <Button variant='outline' className='w-full bg-card sm:w-auto dark:bg-transparent' onClick={() => setWithdrawOpen(false)}>取消</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={transferOpen} onOpenChange={setTransferOpen}>
        <DialogContent className='border-border bg-card shadow-2xl shadow-slate-200/70 dark:border-border dark:bg-card dark:shadow-black/30'>
          <DialogHeader>
            <DialogTitle>划转佣金到余额</DialogTitle>
            <DialogDescription>输入金额后将返利划转到账户余额。</DialogDescription>
          </DialogHeader>
          <div className='space-y-4'>
            <div className='rounded-2xl border border-border bg-background/90 p-4 text-sm text-muted-foreground dark:border-border/70 dark:bg-card dark:text-muted-foreground'>
              当前可划转返利：{formatCurrency(availableBalanceInCents)}
            </div>
            <Input
              type='number'
              min='0'
              step='0.01'
              placeholder='请输入划转金额'
              value={transferAmount}
              onChange={(event) => setTransferAmount(event.target.value)}
              className='bg-card dark:bg-input/30'
            />
            <div className='flex flex-col gap-3 sm:flex-row'>
              <Button className='w-full sm:w-auto' onClick={handleTransfer} disabled={transferMutation.isPending}>
                {transferMutation.isPending ? '划转中…' : '确认划转'}
              </Button>
              <Button variant='outline' className='w-full bg-card sm:w-auto dark:bg-transparent' onClick={() => setTransferOpen(false)}>取消</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
}
