import { useQuery } from '@tanstack/react-query'
import { TwoFactorRequired } from '@/api/client'
import { resolveCaptchaConfig, captchaRequestFields, type GuestCaptchaConfig } from '@/lib/captcha'
import { CaptchaWidget, type CaptchaWidgetHandle } from '@/components/captcha-widget'
import { useRef, useState, type FormEvent } from 'react'
import { ShieldCheck, Eye, EyeOff } from 'lucide-react'
import { configurationError, siteBrand } from '@/app/runtime-config'
import { BrandMark } from '@/components/brand-mark'
import { useSession } from '@/app/session'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ErrorBox } from '@/components/common'
export function Login() {
  const session = useSession()
  const brand = siteBrand()
  const configError = configurationError(session.config)
  const captchaRef = useRef<CaptchaWidgetHandle>(null)
  const guest = useQuery({queryKey:['admin-public-auth-config',session.config.apiOrigin],enabled:!configError,retry:false,queryFn:async()=>{
    const result = await session.api.request('/api/v1/guest/comm/config') as GuestCaptchaConfig & {is_admin_captcha?:number}
    if(!result || ![0,1].includes(result.is_admin_captcha ?? -1)) throw new Error('认证配置无效')
    return result
  }})
  const captcha = resolveCaptchaConfig({...guest.data,is_captcha:guest.data?.is_admin_captcha})
  const [challenge,setChallenge] = useState<string|null>(null)
  const [code,setCode] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [busy, setBusy] = useState(false)
  const submitting = useRef(false)
  const [error, setError] = useState<unknown>(null)
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (submitting.current) return
    submitting.current = true
    setBusy(true)
    setError(null)
    try {
      if(challenge) {
        await session.completeTwoFactor(challenge,code.trim())
      } else {
        if(!guest.isSuccess) throw new Error('认证配置尚未加载')
        if (!password || new TextEncoder().encode(password).length > 128) throw new Error('密码格式无效')
        const token = captcha.enabled ? await captchaRef.current?.getToken() : null
        if(captcha.enabled && (!token || !captcha.type)) throw new Error('请先完成人机验证')
        await session.connect(email, password, captchaRequestFields(captcha.type,token))
      }
      setPassword('')
    } catch (e) {
      if(e instanceof TwoFactorRequired){setChallenge(e.challenge);setPassword('');return}
      setError(e)
    } finally {
      captchaRef.current?.reset()
      setCode('')
      submitting.current = false
      setBusy(false)
    }
  }
  return (
    <div className="login-page">
      <section className="login-aside">
        <div className="brand">
          <BrandMark />
          <span>{brand.name}</span>
        </div>
        <div>
          <p className="eyebrow">ADMIN WORKSPACE</p>
          <h1>
            让管理，
            <br />
            回归清晰。
          </h1>
          <p>
            账户、订阅与基础设施。
            <br />
            在一个专注的工作空间中管理。
          </p>
        </div>
      </section>
      <main className="login-main">
        <form onSubmit={submit} className="login-form">
          <div className="mb-8">
            <div className="mb-4 flex items-center gap-2 text-sm text-muted-foreground">
              <ShieldCheck size={18} />
              管理员访问
            </div>
            <h1 className="text-3xl font-semibold tracking-tight">登录控制台</h1>
          </div>
          {!challenge && <>
          <div className="field">
            <Label htmlFor="email">邮箱</Label>
            <Input
              id="email"
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <div className="field">
            <Label htmlFor="password">密码</Label>
            <div className="relative">
              <Input
                id="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                required
                maxLength={128}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="pr-11"
              />
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="absolute right-0 top-0 h-full w-10"
                aria-label={showPassword ? '隐藏密码' : '显示密码'}
                onClick={() => setShowPassword((value) => !value)}
              >
                {showPassword ? <EyeOff /> : <Eye />}
              </Button>
            </div>
          </div>
          <CaptchaWidget config={captcha} ref={captchaRef} v3Action='login'/>
          </>}
          {challenge && <div className="field"><Label htmlFor="two-factor-code">验证码或恢复码</Label><Input id="two-factor-code" required value={code} autoComplete="one-time-code" onChange={e=>setCode(e.target.value)}/><Button type="button" variant="outline" disabled={busy} onClick={()=>{setChallenge(null);setCode('');setError(null)}}>返回登录</Button></div>}
          {guest.isError && !challenge && <ErrorBox error={guest.error} retry={()=>void guest.refetch()}/>}
          {configError && <ErrorBox error={Error(configError)} />}
          {error != null && <ErrorBox error={error} />}
          <Button type="submit" className="w-full" disabled={busy || !!configError || (!challenge && !guest.isSuccess)}>
            {busy ? '正在验证权限…' : '登录'}
          </Button>
          <p className="mt-5 text-center text-sm text-muted-foreground">
            会话仅保存在当前浏览器标签页。
          </p>
        </form>
      </main>
    </div>
  )
}
