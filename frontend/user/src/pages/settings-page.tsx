import { useQuery } from '@tanstack/react-query'
import { getAccountFeatures } from '@/lib/api/services/account-features'
import { Navigate } from 'react-router-dom'
import { useIsMobile } from '@/hooks/use-mobile'
import { AccountSecurityPanel } from '@/pages/account-security-page'
import { useSearchParams } from 'react-router-dom'
import { useAppNavigation } from '@/features/navigation/navigation-context'
import { NotificationsForm } from '@/components/notifications-form'
import { useEffect,useState } from 'react'
import { useTheme } from 'next-themes'
import { Gift, LifeBuoy, LogOut, Mail, ReceiptText, UserRound, Wallet, ChevronDown, Palette, Check, ShieldCheck } from 'lucide-react'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { Dialog,DialogContent,DialogDescription,DialogHeader,DialogTitle } from '@/components/ui/dialog'
import { IosGroup,IosRow } from '@/components/ios-grouped-list'
import { SupportDialog } from '@/components/support-dialog'
import { useAuth } from '@/features/auth/auth-context'
import { formatCurrency } from '@/lib/format'
export function SettingsPage(){
 const {user,logout,accountError,refreshAccount}=useAuth()
 const features=useQuery({queryKey:['user-config'],queryFn:getAccountFeatures,staleTime:60000})
 const mobile=useIsMobile()
 const {theme,setTheme}=useTheme()
 const [appearanceOpen,setAppearanceOpen]=useState(false)
 const [params,setParams]=useSearchParams()
 const {back}=useAppNavigation()
 const panel=params.get('panel')
 const [notificationsOpen,setNotificationsOpen]=useState(panel==='notifications')
 useEffect(()=>{if(panel==='notifications')setNotificationsOpen(true)},[panel])
 const openPanel=(value:string)=>setParams(current=>{const next=new URLSearchParams(current);next.set('panel',value);return next})
 const enabledReminders=user?[user.remind_expire,user.remind_traffic].filter(v=>v!==0&&v!==false).length:0
 useEffect(()=>{if(mobile)return;const id=panel==='notifications'?'account-notifications':params.get('section')==='security'?'account-security':null;if(id){const frame=requestAnimationFrame(()=>document.getElementById(id)?.scrollIntoView({block:'start'}));return()=>cancelAnimationFrame(frame)}},[mobile,panel,params])
 if(!mobile&&panel==='support')return <Navigate to='/support' replace/>
 if(!mobile)return <div className='ios-page account-page desktop-account-page'>
  <PageHeader title='账户中心'/>
  <div className='space-y-6 px-4 lg:px-6'>
   {accountError&&<div role='alert' className='ios-inline-error'>账户信息加载失败<Button variant='ghost' onClick={()=>void refreshAccount()}>重试</Button></div>}
   <IosGroup><IosRow icon={<UserRound/>} label={user?.email||'账户'} detail={'账户余额 '+formatCurrency(user?.balance)}/></IosGroup>
   <div className='account-settings-layout'>
    <section id='account-notifications'><h2 className='ios-section-label'>账户服务</h2><IosGroup className='account-service-group'>
     {features.data?.rechargeEnabled&&features.data.rechargeVersion>=1&&<IosRow icon={<Wallet/>} label='余额充值' to='/recharge'/>}

     <details className='account-setting-disclosure account-group-disclosure' open={notificationsOpen} onToggle={event=>setNotificationsOpen(event.currentTarget.open)}><summary><span className='ios-row-icon ios-tone-green'><Mail/></span><span className='account-disclosure-label'>邮件通知</span><span className='account-disclosure-tail'>{!user?'暂不可用':enabledReminders===2?'全部开启':enabledReminders===0?'已关闭':'部分开启'}<ChevronDown/></span></summary><div className='account-setting-body'>{notificationsOpen&&<NotificationsForm compact/>}</div></details>
    </IosGroup></section>
    <section id='account-security'><AccountSecurityPanel embedded/></section>
   </div>
  </div>
 </div>

 return <div className='ios-page account-page'>
  <PageHeader title='账户中心'/>
  <div className='space-y-6 px-4 lg:px-6'>
   {accountError&&<div role='alert' className='ios-inline-error'>账户信息加载失败<Button variant='ghost' onClick={()=>void refreshAccount()}>重试</Button></div>}
   <IosGroup><IosRow icon={<UserRound/>} label={user?.email||'账户'} detail={'账户余额 '+formatCurrency(user?.balance)}/>{features.data?.rechargeEnabled&&features.data.rechargeVersion>=1&&<IosRow icon={<Wallet/>} label='余额充值' to='/recharge'/>}</IosGroup>
   <div className='grid items-start gap-6 lg:grid-cols-2'>
    <section><h2 className='ios-section-label'>账户服务</h2><IosGroup><IosRow icon={<ReceiptText/>} label='订单中心' to='/orders'/><IosRow icon={<Gift/>} tone='purple' label='邀请返利' to='/invite'/></IosGroup></section>
    <div className='space-y-6'>
     <section><h2 className='ios-section-label'>偏好与安全</h2><IosGroup><IosRow icon={<Palette/>} tone='purple' label='外观模式' value={theme==='dark'?'深色':theme==='light'?'浅色':'跟随系统'} onClick={()=>setAppearanceOpen(true)}/><IosRow icon={<Mail/>} tone='green' label='邮件通知' value={!user?'暂不可用':enabledReminders===2?'全部开启':enabledReminders===0?'已关闭':'部分开启'} onClick={()=>openPanel('notifications')}/><IosRow icon={<ShieldCheck/>} tone='gray' label='账户与安全' to='/settings/security'/><IosRow icon={<LifeBuoy/>} label='获取支持' onClick={()=>openPanel('support')}/></IosGroup></section>
    </div>
   </div>
   <button type='button' className='ios-logout' onClick={logout}><LogOut className='size-4'/>退出登录</button>
  </div>
  <SupportDialog open={panel==='support'} onOpenChange={open=>{if(!open)back()}}/>
  <Dialog open={panel==='notifications'} onOpenChange={open=>{if(!open)back()}}><DialogContent><DialogHeader><DialogTitle>邮件通知</DialogTitle><DialogDescription>选择希望收到的账户邮件提醒。</DialogDescription></DialogHeader><div className='mt-4'><NotificationsForm onSaved={back}/></div></DialogContent></Dialog>
  <Dialog open={appearanceOpen} onOpenChange={setAppearanceOpen}><DialogContent><DialogHeader><DialogTitle>外观模式</DialogTitle><DialogDescription>在所有页面使用同一种外观。</DialogDescription></DialogHeader><IosGroup>{[{value:'system',label:'跟随系统'},{value:'light',label:'浅色'},{value:'dark',label:'深色'}].map(item=><button key={item.value} type='button' className='ios-row w-full justify-between' onClick={()=>{setTheme(item.value);setAppearanceOpen(false)}}>{item.label}{theme===item.value&&<Check className='size-5 text-primary'/>}</button>)}</IosGroup></DialogContent></Dialog>
 </div>
}
