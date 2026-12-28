import { useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useSession } from '@/app/session'
import { EditorDialog } from '@/components/editor-dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ErrorBox } from '@/components/common'
import { isRecord } from '@/api/client'

type Status = {globally_enabled:boolean;enabled:boolean;has_pending:boolean;has_binding:boolean;unused_recovery_codes:number}
type Setup = {qr_svg:string;secret:string}
type Action = 'global' | 'setup' | 'confirm' | 'disable' | 'reenable' | 'rebind' | 'unbind'
const labels: Record<Action,string> = {global:'切换全局双重验证',setup:'绑定验证器',confirm:'确认绑定',disable:'停用双重验证',reenable:'重新启用',rebind:'重新绑定',unbind:'解除绑定'}

export function AdminTwoFactorDialog({onClose}:{onClose:()=>void}) {
  const {api} = useSession()
  const statusQuery=useQuery({queryKey:['admin-two-factor'],queryFn:async()=>{
    const result=await api.admin('twoFactor/status')
    if(!isRecord(result)||typeof result.globally_enabled!=='boolean'||typeof result.enabled!=='boolean'||typeof result.has_binding!=='boolean'||typeof result.has_pending!=='boolean'||typeof result.unused_recovery_codes!=='number') throw new Error('双重验证状态无效')
    return result as Status
  },retry:false,staleTime:0})
  const status=statusQuery.data
  const [action,setAction]=useState<Action|null>(null)
  const [password,setPassword]=useState('')
  const [code,setCode]=useState('')
  const [setup,setSetup]=useState<Setup|null>(null)
  const [recovery,setRecovery]=useState<string[]|null>(null)
  const [error,setError]=useState<unknown>(null)
  const [busy,setBusy]=useState(false)
  const pending=useRef(false)
  const requiresCode = action==='confirm'||action==='disable'||action==='reenable'||action==='rebind'||action==='unbind'||(action==='setup'&&status?.has_binding)||(action==='global'&&status?.globally_enabled&&status?.enabled)
  function choose(next:Action|null) {setAction(next);setCode('');setPassword('');setError(null);if(next!=='confirm')setSetup(null)}
  async function submit() {
    if(!status||!action||pending.current)return
    if(action!=='confirm'&&!password.trim()||requiresCode&&!code.trim())return
    pending.current=true;setBusy(true);setError(null)
    try {
      const payload=action==='confirm'?{verification_token:code.trim()}:{password,verification_token:code.trim()||undefined,...(action==='global'?{enabled:!status.globally_enabled}:{})}
      const result=await api.admin('twoFactor/'+action,payload)
      if(action==='setup'||action==='rebind') {
        if(!isRecord(result)||typeof result.qr_svg!=='string'||typeof result.secret!=='string')throw new Error('验证器绑定信息无效')
        setSetup({qr_svg:result.qr_svg,secret:result.secret})
        setAction('confirm')
      } else if(action==='confirm') {
        if(!isRecord(result)||!Array.isArray(result.recovery_codes)||!result.recovery_codes.every(c=>typeof c==='string'))throw new Error('恢复码响应无效，请核对绑定状态')
        setRecovery(result.recovery_codes)
        setSetup(null);setAction(null)
      } else {if(result !== true && !(action==='global' && result===false && status.globally_enabled)) throw new Error('操作结果未确认，请核对状态');setAction(null);setSetup(null)}
      await statusQuery.refetch()
    } catch(e){setError(e)}
    finally{pending.current=false;setBusy(false);setPassword('');setCode('')}
  }
  const incomplete = !action || (action !== 'confirm' && !password.trim()) || (requiresCode && !code.trim())
  return <EditorDialog title="双重验证" description="" dirty={!!action||!!setup||!!recovery?.length} busy={busy} blocked={incomplete} onClose={onClose} onSave={action?()=>void submit():undefined} saveLabel="确认" confirmDiscard={!!setup||!!recovery?.length} size="compact" stableLayout>
    <div className="space-y-4">
      {statusQuery.isError?<ErrorBox error={statusQuery.error} retry={()=>void statusQuery.refetch()}/>:!status?<p role="status">正在加载…</p>:<>
        <div className="space-y-2"><p>全局双重验证：{status.globally_enabled?'已开启':'已关闭'}</p><p>本账户：{status.enabled?'已启用':status.has_binding?'已绑定，未启用':'未绑定'}</p>{status.has_binding&&<p>未使用恢复码：{status.unused_recovery_codes} 个</p>}</div>
        {!action&&!recovery&&<div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={()=>choose('global')}>{status.globally_enabled?'关闭全局':'开启全局'}</Button>
          {status.globally_enabled&&(!status.has_binding?<Button onClick={()=>choose('setup')}>绑定验证器</Button>:status.enabled?<><Button variant="outline" onClick={()=>choose('disable')}>停用</Button><Button variant="outline" onClick={()=>choose('rebind')}>重新绑定</Button></>:<Button onClick={()=>choose('reenable')}>重新启用</Button>)}
          {status.has_binding&&<Button variant="outline" onClick={()=>choose('unbind')}>解除绑定</Button>}
        </div>}
        {setup&&<div className="space-y-2"><img className="mx-auto max-w-48 bg-white rounded-md p-2" alt="验证器二维码" src={'data:image/svg+xml,'+encodeURIComponent(setup.qr_svg)}/><p className="break-all select-all">手动密钥：{setup.secret}</p></div>}
        {recovery&&<div className="space-y-2"><p>{recovery.length?'请保存恢复码，仅显示一次：':'绑定已完成，原恢复码仍有效。'}</p><ul className="grid grid-cols-2 gap-2 select-all">{recovery.map(value=><li key={value}><code>{value}</code></li>)}</ul><Button onClick={()=>setRecovery(null)}>已保存</Button></div>}
        {action&&<div className="space-y-3">
          <p className="font-medium">{labels[action]}</p>{action==='unbind'&&<p className="text-sm text-destructive">解除绑定将删除验证密钥及所有恢复码。</p>}
          {action!=='confirm'&&<div className="field"><Label htmlFor="two-factor-password">当前密码</Label><Input id="two-factor-password" type="password" autoComplete="current-password" value={password} required disabled={busy} onChange={e=>setPassword(e.target.value)}/></div>}
          {requiresCode&&<div className="field"><Label htmlFor="verification-token">验证码或恢复码</Label><Input id="verification-token" autoComplete="one-time-code" value={code} required disabled={busy} onChange={e=>setCode(e.target.value)}/></div>}
          <Button type="button" variant="outline" disabled={busy} onClick={()=>choose(null)}>返回</Button>
        </div>}
      </>}
      {error!=null&&<ErrorBox error={error}/>}
    </div>
  </EditorDialog>
}
