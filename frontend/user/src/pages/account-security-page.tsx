import { AccountSessions } from '@/components/account-sessions'
import { Navigate } from 'react-router-dom'
import { useIsMobile } from '@/hooks/use-mobile'
import { useEffect, useState } from 'react'
import { useMutation,useQuery } from '@tanstack/react-query'
import { KeyRound,RefreshCcw,Send,ShieldCheck,ChevronDown } from 'lucide-react'
import { toast } from 'sonner'
import { AccountPageHeader } from '@/components/account-page-header'
import { IosGroup,IosRow } from '@/components/ios-grouped-list'
import { Button } from '@/components/ui/button'
import { AuthPasswordInput } from '@/components/auth-password-input'
import { Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription } from '@/components/ui/dialog'
import { useAuth } from '@/features/auth/auth-context'
import { changePassword,resetSubscribeSecurity } from '@/lib/api/services/settings'
import { getAccountFeatures,getTelegramBot,createTelegramBinding,unbindTelegram } from '@/lib/api/services/account-features'
import { apiErrorMessage } from '@/lib/api/error-message'
import { copyText } from '@/lib/clipboard'
const emptyPassword={old_password:'',new_password:'',new_password_2:''}
export function AccountSecurityPanel({embedded=false}:{embedded?:boolean}){
 const {user,subscribe,refreshAccount}=useAuth()
 const [passwordOpen,setPasswordOpen]=useState(false),[resetOpen,setResetOpen]=useState(false),[telegramOpen,setTelegramOpen]=useState(false)
 const [password,setPassword]=useState(emptyPassword)
 const features=useQuery({queryKey:['user-config'],queryFn:getAccountFeatures,staleTime:60_000})
 const telegram=useQuery({queryKey:['telegram-bot'],queryFn:getTelegramBot,enabled:telegramOpen&&features.data?.telegramEnabled===true,retry:false})
 const [bindingLink,setBindingLink]=useState<{url:string;expires_at:number}|null>(null),[unbindPassword,setUnbindPassword]=useState(''),[unbindOpen,setUnbindOpen]=useState(false)
 const binding=useMutation({mutationFn:createTelegramBinding,onSuccess:setBindingLink,onError:error=>toast.error(apiErrorMessage(error,'创建绑定链接失败'))})
 const unbinding=useMutation({mutationFn:unbindTelegram,onSuccess:async()=>{setUnbindOpen(false);setUnbindPassword('');setTelegramOpen(false);toast.success('Telegram 已解绑');await refreshAccount()},onError:error=>toast.error(apiErrorMessage(error,'解绑失败'))})
 const modernBinding=(features.data?.telegramBindingVersion??0)>=1
 useEffect(()=>{if(!bindingLink)return;const timer=setTimeout(()=>setBindingLink(null),Math.max(0,bindingLink.expires_at*1000-Date.now()));return()=>clearTimeout(timer)},[bindingLink])
 const bound=!!user?.telegram_id
 const passwordMutation=useMutation({mutationFn:changePassword,onSuccess:()=>{setPassword(emptyPassword);setPasswordOpen(false);toast.success('密码修改成功')},onError:error=>toast.error(apiErrorMessage(error,'密码修改失败，请稍后重试'))})
 const resetMutation=useMutation({mutationFn:resetSubscribeSecurity,onSuccess:async()=>{setResetOpen(false);toast.success('订阅信息已重置，请重新导入订阅');await refreshAccount()},onError:error=>toast.error(apiErrorMessage(error,'重置失败，请稍后重试'))})
 function submitPassword(){
  if(Object.values(password).some(value=>value.length<8)){toast.error('密码不能小于 8 位');return}
  if(password.new_password!==password.new_password_2){toast.error('两次输入的新密码不一致');return}
  passwordMutation.mutate(password)
 }
 async function copyBindCommand(){
  if(!subscribe?.subscribe_url)return
  try{await copyText('/bind '+subscribe.subscribe_url);toast.success('绑定指令已复制，请仅发送给站点机器人')}catch{toast.error('复制失败，请重试')}
 }
 const passwordForm=<div className='mt-4 space-y-4'>{([{key:'old_password',label:'当前密码',auto:'current-password'},{key:'new_password',label:'新密码',auto:'new-password'},{key:'new_password_2',label:'确认新密码',auto:'new-password'}] as const).map(field=><div key={field.key}><label htmlFor={field.key} className='mb-2 block text-sm'>{field.label}</label><AuthPasswordInput id={field.key} value={password[field.key]} autoComplete={field.auto} disabled={passwordMutation.isPending} onChange={event=>setPassword(current=>({...current,[field.key]:event.target.value}))}/></div>)}<Button className='w-full' disabled={passwordMutation.isPending} onClick={submitPassword}>{passwordMutation.isPending?'修改中…':'更新密码'}</Button></div>
 return <div className={embedded?'account-security-panel':'ios-page'}>{!embedded&&<AccountPageHeader title='账户安全'/>}<div className={embedded?'space-y-6':'account-detail-content space-y-6 px-4 lg:px-6'}>
  <section>{embedded&&<h2 className='ios-section-label'>账户安全</h2>}<IosGroup className='account-security-group'>
  {embedded?<details className='account-setting-disclosure account-group-disclosure' onToggle={event=>{if(!event.currentTarget.open&&!passwordMutation.isPending)setPassword(emptyPassword)}}><summary><span className='ios-row-icon ios-tone-gray'><KeyRound/></span><span className='account-disclosure-label'>修改密码</span><span className='account-disclosure-tail'><ChevronDown/></span></summary><div className='account-setting-body'>{passwordForm}</div></details>:<IosRow icon={<KeyRound/>} tone='gray' label='修改密码' onClick={()=>setPasswordOpen(true)}/>}
  <AccountSessions grouped/>
  <IosRow icon={<Send/>} label='Telegram 绑定' value={!user?'状态未知':bound?'已绑定':'未绑定'} detail={features.isPending?'正在确认服务状态…':features.isError?'服务状态暂不可用':!features.data?.telegramEnabled?'站点暂未开启 Telegram 绑定':undefined} onClick={user&&(features.data?.telegramEnabled||bound&&modernBinding)?()=>setTelegramOpen(true):undefined}/>
  {features.isError&&<Button variant='ghost' className='m-2' onClick={()=>void features.refetch()}>重试</Button>}
  <IosRow icon={<ShieldCheck/>} tone='orange' label='重置订阅信息' detail='旧地址失效，所有客户端需重新导入' onClick={()=>setResetOpen(true)}/>
  </IosGroup></section>
 </div>
 <Dialog open={passwordOpen} onOpenChange={open=>{if(!passwordMutation.isPending){setPasswordOpen(open);if(!open)setPassword(emptyPassword)}}}><DialogContent><DialogHeader><DialogTitle>修改密码</DialogTitle><DialogDescription>密码至少 8 位，请妥善保管。</DialogDescription></DialogHeader>{passwordForm}</DialogContent></Dialog>
 <Dialog open={resetOpen} onOpenChange={open=>{if(!resetMutation.isPending)setResetOpen(open)}}><DialogContent><DialogHeader><DialogTitle>确认重置订阅信息？</DialogTitle><DialogDescription>重置后 UUID 与订阅地址会变更，旧订阅将失效。</DialogDescription></DialogHeader><p className='my-5 text-sm leading-6 text-muted-foreground'>仅在订阅信息泄露时使用。重置后，需要在所有客户端重新导入。</p><div className='flex gap-3'><Button variant='outline' className='flex-1' disabled={resetMutation.isPending} onClick={()=>setResetOpen(false)}>取消</Button><Button variant='destructive' className='flex-1' disabled={resetMutation.isPending} onClick={()=>resetMutation.mutate()}><RefreshCcw className='size-4'/>{resetMutation.isPending?'重置中…':'确认重置'}</Button></div></DialogContent></Dialog>
 <Dialog open={telegramOpen} onOpenChange={open=>{setTelegramOpen(open);if(!open){setBindingLink(null);setUnbindPassword('');setUnbindOpen(false)}}}><DialogContent><DialogHeader><DialogTitle>Telegram 绑定</DialogTitle><DialogDescription>{bound?'账户已绑定。可在站点机器人中管理绑定。':'绑定账户后，可在机器人中查询账户信息。'}</DialogDescription></DialogHeader>{bound&&modernBinding?<div className='mt-4 space-y-4'><p className='text-sm text-muted-foreground'>确认当前密码即可解除本账户的绑定。</p><Button variant='outline' className='w-full' onClick={()=>setUnbindOpen(true)}>解除绑定</Button><Button variant='ghost' className='w-full' onClick={()=>void refreshAccount()}>刷新绑定状态</Button></div>:telegram.isPending?<p className='py-4 text-sm text-muted-foreground' role='status'>正在获取站点机器人…</p>:telegram.isError?<div className='ios-inline-error' role='alert'>机器人暂不可用<Button variant='ghost' onClick={()=>void telegram.refetch()}>重试</Button></div>:telegram.data&&<div className='mt-4 space-y-4'><p className='text-sm leading-7 text-muted-foreground'>{bound?'如需解绑，可在机器人中发送 /unbind。':modernBinding?'绑定链接仅用于本账户，请勿转发。':'先复制绑定指令，再打开下方站点机器人，将指令发送给它。指令包含订阅凭证，请勿发送到群组或客服。'}</p>{!bound&&modernBinding?<><p className='text-xs leading-6 text-muted-foreground'>生成一次性绑定链接，在站点机器人中确认。链接五分钟内有效；进入 Telegram 后点击 Start 完成绑定。</p>{bindingLink&&bindingLink.expires_at*1000>Date.now()?<Button asChild className='w-full'><a href={bindingLink.url} target='_blank' rel='noopener noreferrer'>前往机器人绑定</a></Button>:<Button className='w-full' disabled={binding.isPending} onClick={()=>binding.mutate()}>{binding.isPending?'生成中…':'生成绑定链接'}</Button>}</>:!bound&&<Button className='w-full' disabled={!subscribe?.subscribe_url} onClick={()=>void copyBindCommand()}>复制绑定指令</Button>}
 {bound&&modernBinding&&<Button variant='outline' className='w-full' onClick={()=>setUnbindOpen(true)}>解除绑定</Button>}{!modernBinding&&<Button asChild variant='outline' className='w-full'><a href={'https://t.me/'+telegram.data.username} target='_blank' rel='noopener noreferrer'>打开站点机器人</a></Button>}<Button className='w-full' variant='ghost' onClick={()=>void refreshAccount()}>刷新绑定状态</Button></div>}</DialogContent></Dialog>
 <Dialog open={unbindOpen} onOpenChange={open=>{if(!unbinding.isPending){setUnbindOpen(open);if(!open)setUnbindPassword('')}}}><DialogContent><DialogHeader><DialogTitle>解除 Telegram 绑定？</DialogTitle><DialogDescription>输入当前密码确认，解绑后机器人将无法查询此账户。</DialogDescription></DialogHeader><label htmlFor='unbind-password' className='text-sm'>当前密码</label><AuthPasswordInput id='unbind-password' value={unbindPassword} autoComplete='current-password' disabled={unbinding.isPending} onChange={event=>setUnbindPassword(event.target.value)}/><Button variant='destructive' disabled={!unbindPassword||unbinding.isPending} onClick={()=>unbinding.mutate(unbindPassword)}>{unbinding.isPending?'解绑中…':'确认解绑'}</Button></DialogContent></Dialog>
 </div>
}

export function AccountSecurityPage(){const mobile=useIsMobile();return mobile?<AccountSecurityPanel/>:<Navigate to="/settings?section=security" replace/>}
