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
      await session.connect(email, password)
      setPassword('')
    } catch (e) {
      setError(e)
    } finally {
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
                minLength={8}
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
          {configError && <ErrorBox error={Error(configError)} />}
          {error != null && <ErrorBox error={error} />}
          <Button type="submit" className="w-full" disabled={busy || !!configError}>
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
