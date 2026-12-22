import { useEffect,useState } from 'react'
import { useMutation,useQueryClient } from '@tanstack/react-query'
import { Mail,BellRing } from 'lucide-react'
import { toast } from 'sonner'
import { IosGroup,IosRow,IosSwitch } from '@/components/ios-grouped-list'
import { Button } from '@/components/ui/button'
import { accountKeys,useAuth } from '@/features/auth/auth-context'
import { updateReminderSettings } from '@/lib/api/services/settings'
import { apiErrorMessage } from '@/lib/api/error-message'
import type { UserInfo } from '@/lib/api/types'
export function NotificationsForm({onSaved,compact=false}:{onSaved?:()=>void;compact?:boolean}){
 const {user,refreshAccount}=useAuth(),client=useQueryClient()
 const [expire,setExpire]=useState(true),[traffic,setTraffic]=useState(true)
 useEffect(()=>{if(user){setExpire(user.remind_expire!==0&&user.remind_expire!==false);setTraffic(user.remind_traffic!==0&&user.remind_traffic!==false)}},[user?.remind_expire,user?.remind_traffic,user])
 const mutation=useMutation({mutationFn:updateReminderSettings,onSuccess:(_data,values)=>{client.setQueryData<UserInfo>(accountKeys.user,current=>current?{...current,...values}:current);toast.success('邮件通知已保存');onSaved?.()},onError:error=>toast.error(apiErrorMessage(error,'保存失败，请稍后重试'))})
 const unchanged=!!user&&expire===(user.remind_expire!==0&&user.remind_expire!==false)&&traffic===(user.remind_traffic!==0&&user.remind_traffic!==false)
 return <div className='notifications-form'>
  {!user?<div className='ios-inline-error' role='alert'>通知设置暂不可用<Button variant='ghost' onClick={()=>void refreshAccount()}>重试</Button></div>:<>
  <IosGroup><IosRow icon={<Mail/>} tone='green' label='到期提醒' detail='套餐到期前发送邮件' value={<IosSwitch label='到期邮件提醒' checked={expire} disabled={mutation.isPending} onChange={()=>setExpire(v=>!v)}/>}/><IosRow icon={<BellRing/>} tone='orange' label='流量提醒' detail='接近流量配额时发送邮件' value={<IosSwitch label='流量邮件提醒' checked={traffic} disabled={mutation.isPending} onChange={()=>setTraffic(v=>!v)}/>}/></IosGroup>
  {(!compact||!unchanged)&&<div className='mt-4 flex flex-wrap gap-2'><Button className='w-full sm:w-auto' disabled={unchanged||mutation.isPending} onClick={()=>mutation.mutate({remind_expire:expire?1:0,remind_traffic:traffic?1:0})}>{mutation.isPending?'保存中…':unchanged?'已保存':'保存更改'}</Button>{compact&&<Button variant='ghost' disabled={mutation.isPending} onClick={()=>{setExpire(user.remind_expire!==0&&user.remind_expire!==false);setTraffic(user.remind_traffic!==0&&user.remind_traffic!==false)}}>取消</Button>}</div>}
  </>}
 </div>
}
