import { useCurrency } from '@/lib/use-currency'
import { formatBytes } from '@/lib/format'
import type { GiftRewards } from '@/lib/api/normalizers/gift-card'

function positive(rewards: GiftRewards, key: string) {
 const raw = rewards[key]
 const value = (typeof raw === 'number' || (typeof raw === 'string' && raw.trim())) ? Number(raw) : NaN
 return Number.isFinite(value) && value > 0 ? value : null
}

export function GiftRewardSummary({rewards,planName,preview=false,inviteRewards={},multiplier}: {
 rewards:GiftRewards;planName?:string;preview?:boolean;inviteRewards?:GiftRewards;multiplier?:number|null
}){
 const { formatCurrency } = useCurrency()
 const n=(key:string)=>positive(rewards,key)
 const rows:Array<[string,string]>=[]
 if(n('balance'))rows.push(['账户余额',formatCurrency(n('balance'))])
 if(n('transfer_enable'))rows.push(['流量额度',preview ? n('transfer_enable')+' GB' : formatBytes(n('transfer_enable'))])
 if(n('plan_id')){
  rows.push(['套餐权益',planName||'开通套餐'])
  const validity=n('plan_validity_days')??n('expire_days')
  if(validity)rows.push(['套餐有效期',validity+' 天'])
 }else if(n('expire_days'))rows.push(['订阅延期',n('expire_days')+' 天'])
 if(n('device_limit'))rows.push(['设备额度','增加 '+n('device_limit')+' 台'])
 if(rewards.reset_package===true||rewards.reset_package===1||rewards.reset_traffic===true)rows.push(['流量重置','重置当前套餐用量'])
 if(multiplier!=null&&Number.isFinite(multiplier)&&multiplier>0&&multiplier!==1)rows.push(['活动倍率',multiplier+'×'])
 const inviteBalance=positive(inviteRewards,'balance'),inviteTraffic=positive(inviteRewards,'transfer_enable')
 if(inviteBalance)rows.push(['邀请人余额奖励',formatCurrency(inviteBalance)])
 if(inviteTraffic)rows.push(['邀请人流量奖励',formatBytes(inviteTraffic)])
 return rows.length?<dl className='gift-reward-list'>{rows.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>:<p className='text-sm leading-6 text-muted-foreground'>请以卡片说明及兑换结果为准。</p>
}
