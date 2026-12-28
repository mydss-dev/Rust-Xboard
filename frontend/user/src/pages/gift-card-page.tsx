import { RichText } from '@/components/rich-text'
import { useRef,useState } from 'react'
import { useMutation,useQuery,useQueryClient } from '@tanstack/react-query'
import { CheckCircle2,Gift,RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { AccountPageHeader } from '@/components/account-page-header'
import { GiftRewardSummary } from '@/components/gift-reward-summary'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog,DialogContent,DialogDescription,DialogHeader,DialogTitle } from '@/components/ui/dialog'
import { useAuth } from '@/features/auth/auth-context'
import { checkGiftCard,getGiftCardHistory,getGiftCardTypes,redeemGiftCard,GiftRedeemUncertainError } from '@/lib/api/services/gift-card'
import { apiErrorMessage } from '@/lib/api/error-message'
import { formatDateTime } from '@/lib/format'
export function GiftCardPage(){
 const {refreshAccount}=useAuth(),client=useQueryClient()
 const [code,setCode]=useState(''),[confirmOpen,setConfirmOpen]=useState(false),[page,setPage]=useState(1)
 const redeemLock=useRef(false)
 const types=useQuery({queryKey:['gift-card-types'],queryFn:getGiftCardTypes,retry:false,staleTime:60_000})
 const history=useQuery({queryKey:['gift-card-history',page],queryFn:()=>getGiftCardHistory(page),retry:1})
 const check=useMutation({mutationFn:checkGiftCard,retry:false})
 const redeem=useMutation({mutationFn:redeemGiftCard,retry:false,
  onSuccess:async()=>{setConfirmOpen(false);check.reset();setCode('');setPage(1);await Promise.allSettled([refreshAccount(),client.invalidateQueries({queryKey:['gift-card-history']})]);toast.success('礼品卡兑换成功')},
  onError:()=>{setConfirmOpen(false);check.reset()},
  onSettled:()=>{redeemLock.current=false}
 })
 const preview=check.variables===code.trim()?check.data:undefined
 const mystery=preview?.type===3
 function submitCheck(){if(!code.trim()||check.isPending||redeem.isPending)return;redeem.reset();check.mutate(code.trim())}
 function confirmRedeem(){if(redeemLock.current||!preview?.canRedeem||!check.variables)return;redeemLock.current=true;redeem.mutate(check.variables)}
 return <div className='ios-page gift-page'><AccountPageHeader title='礼品兑换'/><div className='gift-layout px-4 lg:px-6'>
  <div className='min-w-0 space-y-5'>
   <section className='ios-group gift-section'><h2 className='gift-section-title'><Gift className='size-5 text-primary'/>兑换礼品卡</h2><p className='mb-5 text-sm leading-6 text-muted-foreground'>查询卡片权益，确认后再兑换到账户。</p>
    {types.isError?<div className='ios-inline-error' role='alert'>礼品卡服务暂不可用<Button variant='ghost' onClick={()=>void types.refetch()}>重试</Button></div>:<form onSubmit={event=>{event.preventDefault();submitCheck()}} className='space-y-3'><label htmlFor='gift-code' className='text-sm'>兑换码</label><Input id='gift-code' value={code} autoComplete='off' autoCapitalize='none' autoCorrect='off' spellCheck={false} disabled={redeem.isPending||check.isPending} placeholder='输入礼品卡兑换码' onChange={event=>{setCode(event.target.value);check.reset();redeem.reset()}}/><Button type='submit' className='w-full sm:w-auto' disabled={!types.isSuccess||check.isPending||redeem.isPending||!code.trim()}>{types.isPending?'正在确认服务…':check.isPending?'查询中…':'查询礼品卡'}</Button></form>}
    {check.isError&&<p className='mt-4 text-sm text-destructive' role='alert'>{apiErrorMessage(check.error,'查询失败，请稍后重试')}</p>}
   </section>
   {preview&&<section className='ios-group gift-section' aria-label='礼品卡查询结果'><div className='mb-4'><p className='text-xs text-muted-foreground'>{preview.typeName}</p><h2 className='mt-2 break-words text-lg font-semibold'>{preview.name}</h2>{preview.description&&<div className='mt-2'><RichText content={preview.description}/></div>}</div>
    <div className='mb-4 flex flex-wrap gap-x-5 gap-y-2 text-xs text-muted-foreground'>{preview.expiresAt&&<span>有效期至 {formatDateTime(preview.expiresAt)}</span>}{preview.maxUsage!=null&&preview.maxUsage>0&&<span>已使用 {preview.usageCount??0} / {preview.maxUsage} 次</span>}</div>
    {mystery?<p className='gift-random-note'>这是一张随机礼品卡。具体权益将在兑换后揭晓，查询结果不代表最终奖励。</p>:<GiftRewardSummary rewards={preview.rewards} planName={preview.planName} preview/>}
    {!preview.canRedeem&&<p className='mt-4 text-sm text-destructive' role='status'>{preview.reason||'当前不可兑换'}</p>}<Button className='mt-5 w-full sm:w-auto' disabled={!preview.canRedeem||redeem.isPending} onClick={()=>setConfirmOpen(true)}>兑换此卡片</Button>
   </section>}
   {redeem.isSuccess&&<section className='ios-group gift-section' aria-label='兑换结果'><h2 className='gift-section-title'><CheckCircle2 className='size-5 text-green-600'/>兑换成功</h2><p className='mb-4 break-words text-sm text-muted-foreground'>{redeem.data.template_name}</p><GiftRewardSummary rewards={redeem.data.rewards} inviteRewards={redeem.data.inviteRewards}/></section>}
   {redeem.isError&&<div className='ios-inline-error' role='alert'>{redeem.error instanceof GiftRedeemUncertainError?redeem.error.message:apiErrorMessage(redeem.error,'兑换失败，请重新查询卡片状态。')}</div>}
  </div>
  <section className='gift-history-panel min-w-0'><div className='mb-3 flex items-center justify-between gap-3'><h2 className='ios-section-label mb-0!'>兑换记录</h2><Button variant='ghost' onClick={()=>void history.refetch()} disabled={history.isFetching}><RefreshCw className={'size-4 '+(history.isFetching?'animate-spin':'')}/>刷新记录</Button></div>
   {history.isPending?<p role='status' className='py-4 text-sm text-muted-foreground'>正在加载记录…</p>:history.isError?<div className='ios-inline-error' role='alert'>记录加载失败<Button variant='ghost' onClick={()=>void history.refetch()}>重试</Button></div>:history.data&&<><div className='ios-group'>{history.data.items.length?history.data.items.map(item=><article className='gift-history-row' key={item.id}><h3>{item.name}</h3><p className='mb-3 text-xs text-muted-foreground'>{item.typeName}{item.createdAt?' · '+formatDateTime(item.createdAt):''}</p><GiftRewardSummary rewards={item.rewards} inviteRewards={item.inviteRewards} multiplier={item.multiplier}/>{item.code&&<p className='mt-3 text-xs text-muted-foreground'>{item.code}</p>}</article>):<p className='p-5 text-sm text-muted-foreground'>暂无兑换记录</p>}</div>{history.data.pages>1&&<div className='mt-3 flex items-center justify-between gap-2'><Button variant='outline' disabled={page<=1||history.isFetching} onClick={()=>setPage(v=>v-1)}>上一页</Button><span className='text-xs text-muted-foreground'>{history.data.page} / {history.data.pages}</span><Button variant='outline' disabled={page>=history.data.pages||history.isFetching} onClick={()=>setPage(v=>v+1)}>下一页</Button></div>}</>}
  </section>
 </div>
 <Dialog open={confirmOpen} onOpenChange={open=>{if(!redeem.isPending)setConfirmOpen(open)}}><DialogContent><DialogHeader><DialogTitle>确认兑换礼品卡？</DialogTitle><DialogDescription>{preview?.name||'请确认卡片权益后继续。'}</DialogDescription></DialogHeader><div className='my-5'>{mystery?<p className='gift-random-note'>兑换后揭晓随机权益，不保证查询时的随机结果。</p>:preview&&<GiftRewardSummary rewards={preview.rewards} planName={preview.planName} preview/>}</div><p className='mb-5 text-xs leading-6 text-muted-foreground'>确认后将使用此卡片，兑换成功后无法撤销。</p><div className='flex gap-3'><Button className='flex-1' variant='outline' disabled={redeem.isPending} onClick={()=>setConfirmOpen(false)}>取消</Button><Button className='flex-1' disabled={redeem.isPending||!preview?.canRedeem} onClick={confirmRedeem}>{redeem.isPending?'兑换中…':'确认兑换'}</Button></div></DialogContent></Dialog>
 </div>
}
