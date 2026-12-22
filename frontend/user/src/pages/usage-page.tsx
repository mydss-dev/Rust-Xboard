import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { CalendarDays, RefreshCw, Timer } from 'lucide-react'
import { PageHeader } from '@/components/page-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/features/auth/auth-context'
import { accountUsage } from '@/lib/traffic'
import { subscriptionLifecycle } from '@/lib/subscription-lifecycle'
import { formatBytes, formatDateTime } from '@/lib/format'
export function UsagePage(){
 const {user,subscribe,refreshAccount,accountError}=useAuth(),[now,setNow]=useState(Date.now),[refreshing,setRefreshing]=useState(false)
 useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),60000);return()=>clearInterval(timer)},[])
 const life=subscriptionLifecycle(subscribe,user,now),{total,used,remaining,rate}=accountUsage(subscribe,user)
 const exhausted=life.hasPlan&&total>0&&used>=total,over=total>0&&used>total
 const state=!life.hasPlan?'尚未订阅':life.expired?'已到期':exhausted?'流量已用尽':life.expiryDays!=null&&life.expiryDays<=7?'即将到期':'使用中'
 const color=rate>=85?'var(--ios-red)':rate>=60?'var(--ios-orange)':'var(--primary)'
 async function refresh(){setRefreshing(true);try{await refreshAccount();setNow(Date.now())}finally{setRefreshing(false)}}
 return <div className='ios-page usage-page'><PageHeader title='用量统计'/><div className='space-y-5 px-4 lg:px-6'>
 {accountError&&<div className='ios-inline-error' role='alert'>账户数据加载失败<Button variant='ghost' onClick={()=>void refresh()}>重试</Button></div>}
 <section className='ios-group subscription-consumption'><header><div className='min-w-0'><p className='text-xs text-muted-foreground'>当前套餐</p><h2>{life.plan||'尚未订阅套餐'}</h2></div><div className='flex shrink-0 items-center gap-2'><Badge variant={life.expired||exhausted?'warning':life.hasPlan?'success':'secondary'}>{state}</Badge><Button size='icon' variant='ghost' aria-label='刷新套餐用量' disabled={refreshing} onClick={()=>void refresh()}><RefreshCw className={'size-4 '+(refreshing?'animate-spin':'')}/></Button></div></header>
 <div className='consumption-core'><p>已用流量</p><div className='consumption-number'>{life.hasPlan?formatBytes(used):'—'}<span>{life.hasPlan&&total>0?' / '+formatBytes(total):''}</span></div><div className='consumption-progress-label'><span>{over?'已超出套餐流量':life.hasPlan?'当前套餐用量':'订阅开通后查看用量'}</span><strong>{life.hasPlan&&total>0?rate+'%':'—'}</strong></div><div className='consumption-progress' role='progressbar' aria-label='套餐流量已用比例' aria-valuenow={rate} aria-valuemin={0} aria-valuemax={100}><i style={{width:rate+'%',background:color}}/></div><div className='consumption-remainder'><span>剩余可用</span><strong>{life.hasPlan&&total>0?formatBytes(remaining):'—'}</strong></div></div>
 <div className='subscription-lifecycle'><article><div className='lifecycle-label'><Timer/><span>下次流量重置</span></div><h3>{life.resetLabel}</h3>{life.resetAt&&<time dateTime={new Date(life.resetAt*1000).toISOString()}>{formatDateTime(life.resetAt)}</time>}<p>{life.resetDetail}</p></article><article><div className='lifecycle-label'><CalendarDays/><span>套餐有效期</span></div><h3 className={life.expired?'text-destructive':''}>{life.expiryLabel}</h3>{life.expiry!=null&&life.expiry>0?<time dateTime={new Date(life.expiry*1000).toISOString()}>{life.expired?'过期于':'到期日'} {formatDateTime(life.expiry)}</time>:<p>{life.permanent?'无固定到期日':life.expired?'订阅已失效':life.hasPlan?'未提供有效的到期时间':'开通套餐后查看有效期'}</p>}</article></div>
 {!life.hasPlan&&<div className='consumption-empty-action'><Button asChild><Link to='/plans'>选购套餐</Link></Button></div>}
 </section><p className='px-2 text-xs leading-6 text-muted-foreground'>流量按节点计费倍率统计，周期与到期时间以站点记录为准。</p>
 </div></div>
}
