import type { Plan, SubscribeInfo, UserInfo } from '@/lib/api/types'

export function canResetTraffic(plan: Plan, subscribe: SubscribeInfo | null, user: UserInfo | null, now = Date.now()) {
  if (!subscribe || user?.banned !== false || subscribe.plan_id == null || subscribe.plan_id !== plan.id) return false
  if (plan.reset_price == null || !Number.isSafeInteger(plan.reset_price) || plan.reset_price < 0) return false
  // The purchased quota must exist. Remaining traffic may already be zero.
  return (subscribe.transfer_enable ?? 0) > 0 &&
    (subscribe.expired_at === null || (subscribe.expired_at != null && subscribe.expired_at * 1000 > now))
}

export function findResetPlan(plans: Plan[], subscribe: SubscribeInfo | null, user: UserInfo | null, now = Date.now()) {
  const current = subscribe?.currentPlan ?? plans.find(plan => plan.id === subscribe?.plan_id)
  return current && canResetTraffic(current, subscribe, user, now) ? current : undefined
}

export function subscriptionLifecycle(subscribe?:SubscribeInfo|null,user?:UserInfo|null,now=Date.now()){
 const plan=subscribe?.plan??user?.plan,hasPlan=!!plan
 const expiry=subscribe?.expired_at!==undefined?subscribe.expired_at:user?.expired_at
 const expired=hasPlan&&expiry!=null&&Number.isFinite(expiry)&&expiry*1000<=now,permanent=hasPlan&&expiry===null
 const expiryDays=expiry!=null&&expiry*1000>now?Math.ceil((expiry*1000-now)/86400000):null
 const expiryHours=expiry!=null&&expiry*1000>now?Math.ceil((expiry*1000-now)/3600000):null
 const expiryLabel=!hasPlan?'尚未订阅':permanent?'长期有效':expired?'已到期':expiryDays!=null?(expiryHours!<24?`剩余 ${expiryHours} 小时`:`剩余 ${expiryDays} 天`):'暂未提供'
 const next=subscribe?.next_reset_at,days=subscribe?.reset_day
 let resetLabel='暂未提供',resetAt:number|null=null,resetDetail='站点暂未提供重置计划'
 if(!hasPlan){resetLabel='尚未订阅';resetDetail='开通套餐后查看周期安排'}
 else if(expired){resetLabel='已停止重置';resetDetail='套餐已到期'}
 else if(next!=null&&next>0){resetAt=next;if(next*1000<=now){resetLabel='等待重置';resetDetail='计划时间已到，请刷新确认'}else{const hours=Math.ceil((next*1000-now)/3600000);resetLabel=hours<24?`${hours} 小时后重置`:`${Math.ceil(hours/24)} 天后重置`;resetDetail='以站点的重置计划为准'}}
 else if(days!=null&&days>0){resetLabel=`约 ${days} 天后重置`;resetDetail='具体时间暂未提供'}
 else if(days===0){resetLabel='等待重置';resetDetail='请刷新数据确认'}
 else if(days===null||subscribe?.reset_traffic_method===2||permanent){resetLabel='不自动重置';resetDetail='流量不会按周期自动恢复'}
 return {hasPlan,plan,expiry,expired,permanent,expiryDays,expiryLabel,resetLabel,resetAt,resetDetail}
}
