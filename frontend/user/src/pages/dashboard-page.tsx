import { useIsMobile } from '@/hooks/use-mobile'
import { ChartAreaInteractive } from '@/components/chart-area-interactive'
import { TrafficWeeklySummary } from '@/components/traffic-weekly-summary'
import { Button } from '@/components/ui/button'
import { Announcements } from '@/components/announcements'

import { useQuery } from '@tanstack/react-query'
import { WalletCards, RefreshCw } from 'lucide-react'
import { useEffect, useState } from 'react'
import { subscriptionLifecycle } from '@/lib/subscription-lifecycle'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { SubscribeActions } from '@/components/subscribe-actions'
import { PageHeader } from '@/components/page-header'
import { useAuth } from '@/features/auth/auth-context'
import { getTrafficLogs } from '@/lib/api/services/traffic'
import { formatBytes, formatDateTime } from '@/lib/format'
import { accountUsage } from '@/lib/traffic'

import { SectionCards } from '@/components/section-cards'

export function DashboardPage(){
 const {user,subscribe,refreshAccount,accountError}=useAuth()
 const [now,setNow]=useState(Date.now),[refreshing,setRefreshing]=useState(false)
 useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),60000);return()=>clearInterval(timer)},[])
 const life=subscriptionLifecycle(subscribe,user,now)
 async function refresh(){setRefreshing(true);try{await refreshAccount();setNow(Date.now())}finally{setRefreshing(false)}}
 const isMobile=useIsMobile()
 const trafficLogsQuery=useQuery({queryKey:['traffic-logs'],queryFn:getTrafficLogs})
 const trafficLogs=trafficLogsQuery.data ?? []
 const planName=life.plan
 const {total,used,remaining,rate:usageRate}=accountUsage(subscribe,user)
 const expired=life.expired
 const soon=life.expiryDays!=null && life.expiryDays<=7
 const status=!planName?'尚未订阅':expired?'已到期':total>0&&used>=total?'流量已用尽':usageRate>=85?'用量偏高':soon?'即将到期':'使用中'
 const progressColor=usageRate>=85?'var(--ios-red)':usageRate>=60?'var(--ios-orange)':'var(--primary)'
 const updated=trafficLogsQuery.dataUpdatedAt?new Date(trafficLogsQuery.dataUpdatedAt).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'}):'—'
 return <div className='ios-dashboard ios-page'>
  <PageHeader title='总览'/>
  <Announcements/>
  {accountError&&<div className='px-4 lg:px-6'><div className='ios-inline-error' role='alert'>账户数据暂未更新<Button variant='ghost' disabled={refreshing} onClick={()=>void refresh()}>重试</Button></div></div>}
  <div className='dashboard-overview-grid px-4 lg:px-6'>
  <Card className='ios-wallet gap-0 py-0'>
   <div className='ios-wallet-top'><div className='flex min-w-0 flex-1 items-center gap-3'><div className='ios-wallet-icon'><WalletCards className='size-6' strokeWidth={1.6}/></div><div className='min-w-0'><p className='text-xs text-muted-foreground'>我的订阅</p><div className='dashboard-plan-line'><h2>{planName || '选择你的第一份套餐'}</h2><Badge variant={expired || usageRate>=85?'warning':planName?'success':'secondary'}>{status}</Badge></div></div></div><div className='flex shrink-0 items-center gap-1'><Button variant='ghost' size='icon' aria-label='刷新套餐用量' disabled={refreshing} onClick={()=>void refresh()}><RefreshCw className={'size-4 '+(refreshing?'animate-spin':'')}/></Button></div></div>
   <div className='ios-wallet-usage'>
    <div><p className='text-[13px] text-muted-foreground'>剩余流量</p><div className='ios-wallet-number'>{total>0?formatBytes(remaining):'—'}</div><p className='text-xs text-muted-foreground'>已用 {formatBytes(used)} <span className='mx-1.5 opacity-50'>/</span> 总量 {formatBytes(total)}</p></div>
    <div className='pb-1'><div className='mb-2.5 flex justify-between text-xs text-muted-foreground'><span>本周期用量</span><span>{usageRate}%</span></div><div className='ios-wallet-progress' role='progressbar' aria-label='本周期已用流量' aria-valuenow={usageRate} aria-valuemin={0} aria-valuemax={100}><div className='h-full rounded-full transition-all' style={{width:usageRate+'%',background:progressColor}}/></div>{total===0 && <p className='mt-2.5 text-xs text-muted-foreground'>订阅开通后在这里查看用量</p>}</div>
   </div>
   <div className='ios-wallet-bottom'><div className='ios-wallet-meta'>到期时间<strong className={expired?'text-destructive':''}>{life.expiryLabel}</strong>{planName&&life.expiry!=null&&life.expiry>0&&<time dateTime={new Date(life.expiry*1000).toISOString()}>{formatDateTime(life.expiry)}</time>}</div><div className='ios-wallet-meta'>下次流量重置<strong>{life.resetLabel}</strong>{planName&&life.resetAt&&<time dateTime={new Date(life.resetAt*1000).toISOString()}>{formatDateTime(life.resetAt)}</time>}</div></div>
   <div className='dashboard-subscribe-actions'><SubscribeActions url={subscribe?.subscribe_url} hasPlan={!!planName}/></div>
  </Card>
  <section className='dashboard-services' aria-labelledby='dashboard-services-title'><h2 id='dashboard-services-title' className='ios-section-label'>账户服务</h2><SectionCards/></section>
  </div>
  <section className='dashboard-traffic space-y-3 px-4 lg:px-6' aria-labelledby='dashboard-traffic-title'><h2 id='dashboard-traffic-title' className='ios-section-label'>流量趋势</h2>
   {trafficLogsQuery.isError?<Card><CardContent className='text-sm text-destructive'>流量日志暂时未能加载。<Button variant='ghost' onClick={()=>void trafficLogsQuery.refetch()}>重试</Button></CardContent></Card>:trafficLogsQuery.isPending?<div className='traffic-loading' role='status' aria-label='正在加载流量记录'/>:<div className='traffic-dashboard-grid'><ChartAreaInteractive trafficLogs={trafficLogs} updatedAtLabel={updated} compact/>{isMobile?<details className='traffic-week-detail ios-group'><summary>最近一周明细<span aria-hidden='true'>⌄</span></summary><TrafficWeeklySummary trafficLogs={trafficLogs}/></details>:<TrafficWeeklySummary trafficLogs={trafficLogs}/>}</div>}
  </section>
 </div>
}
