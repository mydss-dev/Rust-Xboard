import { formatBytes,formatCurrency } from '@/lib/format'
import type { GiftRewards } from '@/lib/api/normalizers/gift-card'
export function GiftRewardSummary({rewards,planName}:{rewards:GiftRewards;planName?:string}){
 const n=(key:string)=>{const value=Number(rewards[key]);return Number.isFinite(value)&&value>0?value:null}
 const rows:Array<[string,string]>=[]
 if(n('balance'))rows.push(['账户余额',formatCurrency(n('balance'))])
 if(n('transfer_enable'))rows.push(['流量额度',formatBytes(n('transfer_enable'))])
 if(n('expire_days'))rows.push(['订阅延期',n('expire_days')+' 天'])
 if(n('plan_id'))rows.push(['套餐权益',planName||'开通套餐'])
 if(n('plan_validity_days'))rows.push(['套餐有效期',n('plan_validity_days')+' 天'])
 if(n('device_limit'))rows.push(['设备额度','增加 '+n('device_limit')+' 台'])
 if(rewards.reset_package===true||rewards.reset_package===1)rows.push(['流量重置','重置当前套餐用量'])
 return rows.length?<dl className='gift-reward-list'>{rows.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>:<p className='text-sm leading-6 text-muted-foreground'>请以卡片说明及兑换结果为准。</p>
}
