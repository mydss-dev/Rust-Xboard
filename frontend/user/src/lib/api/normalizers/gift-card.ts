export type GiftRewards=Record<string,unknown>
export type GiftPreview={name:string;description:string;type:number;typeName:string;expiresAt:number|null;usageCount:number|null;maxUsage:number|null;planName:string;rewards:GiftRewards;canRedeem:boolean;reason:string|null}
export type GiftHistoryItem={id:string;code:string;name:string;typeName:string;createdAt:number|null;rewards:GiftRewards}
const object=(v:unknown):Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:{}
const string=(v:unknown)=>typeof v==='string'?v:''
const number=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)?v:typeof v==='string'&&v.trim()!==''&&Number.isFinite(Number(v))?Number(v):null
export function normalizeGiftPreview(value:unknown):GiftPreview{
 const data=object(value),info=object(data.code_info),template=object(info.template)
 if(!Object.keys(info).length||!Object.keys(template).length)throw new Error('礼品卡查询结果不完整，请重试')
 return {name:string(template.name)||'礼品卡',description:string(template.description),type:number(template.type)??0,typeName:string(template.type_name)||'礼品卡',expiresAt:number(info.expires_at),usageCount:number(info.usage_count),maxUsage:number(info.max_usage),planName:string(object(info.plan_info).name),rewards:object(data.reward_preview),canRedeem:data.can_redeem===true||data.can_redeem===1||data.can_redeem==='1',reason:string(data.reason)||null}
}
export function normalizeGiftHistory(value:unknown){
 const envelope=object(value),pagination=object(envelope.pagination)
 const rows=Array.isArray(envelope.data)?envelope.data:[]
 const items:GiftHistoryItem[]=rows.map((value,index)=>{const row=object(value);return{id:String(row.id??index),code:string(row.code)?'•••• '+string(row.code).replace(/\*/g,'').slice(-4):'',name:string(row.template_name)||'礼品卡',typeName:string(row.template_type_name)||'礼品卡',createdAt:number(row.created_at),rewards:object(row.rewards_given)}})
 return{items,page:number(pagination.current_page)??1,pages:Math.max(1,number(pagination.last_page)??1),total:number(pagination.total)??items.length}
}
