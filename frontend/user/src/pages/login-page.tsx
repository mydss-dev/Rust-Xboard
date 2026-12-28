import { useAuthConfig } from '@/features/auth/use-auth-config'
import { CaptchaWidget } from '@/components/captcha-widget'
import { useEffect, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { ArrowRight, LoaderCircle, Mail } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { AuthEmailInput } from '@/components/auth-email-input'
import { AuthPasswordInput } from '@/components/auth-password-input'
import { Button } from '@/components/ui/button'
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from '@/components/ui/field'
import { useAuth } from '@/features/auth/auth-context'
import { appConfig } from '@/lib/config'
import { readLoginEntry } from '@/lib/login-entry'
import { loginSchema, TwoFactorRequired, sendLoginMailLink, exchangeLoginToken, type LoginInput } from '@/lib/api/services/auth'

function getErrorMessage(error: unknown, fallback: string) {
  if (typeof error === 'object' && error !== null) {
    const maybeResponse = 'response' in error
      ? (error as { response?: { data?: { message?: unknown } } }).response
      : undefined
    const responseMessage = maybeResponse?.data?.message
    if (typeof responseMessage === 'string' && responseMessage.trim()) return responseMessage

    const directMessage = 'message' in error ? (error as { message?: unknown }).message : undefined
    if (typeof directMessage === 'string' && directMessage.trim()) return directMessage
  }

  if (error instanceof Error && error.message.trim()) return error.message
  return fallback
}

export function LoginPage() {
  const navigate = useNavigate()
  const auth = useAuthConfig()
  const { login, completeTwoFactor, adoptSession } = useAuth()
  const [challenge, setChallenge] = useState<string | null>(null)
  const [code,setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [mode, setMode] = useState<'password' | 'mail'>('password')
  const [mailSent, setMailSent] = useState(false)
  const [entry] = useState(() => readLoginEntry(window.location))
  const [exchanging, setExchanging] = useState(!!entry.verify)
  const exchange = useRef<Promise<unknown> | null>(null)
  useEffect(() => {
    if (!entry.verify) return
    let active = true
    // Consume the URL only once; StrictMode re-runs effects on mount.
    if (!exchange.current) {
      window.history.replaceState(window.history.state, '', '/login')
      exchange.current = exchangeLoginToken(entry.verify)
    }
    void exchange.current.then(async () => {
      if (!active) return
      await adoptSession()
      if (active) navigate(entry.redirect, { replace: true })
    }).catch(err => {
      if (!active) return
      if (err instanceof TwoFactorRequired) setChallenge(err.challenge)
      else setError(getErrorMessage(err, '登录链接无效或已过期'))
    }).finally(() => { if (active) setExchanging(false) })
    return () => { active = false }
    // Login-link exchange is bound to the initial URL, never repeated on render.
  }, [entry])

  const form = useForm<LoginInput>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      email: '',
      password: '',
    },
  })

  const onSubmit = form.handleSubmit(async (values) => {
    setPending(true)
    setError(null)
    try {
      await login({...values, ...await auth.tokenFields()})
      navigate('/dashboard')
    } catch (err) {
      if(err instanceof TwoFactorRequired){ setChallenge(err.challenge); form.setValue('password',''); return }
      setError(getErrorMessage(err, '登录失败，请检查接口配置'))
    } finally {
      auth.ref.current?.reset()
      setPending(false)
    }
  })

  const mailEnabled = auth.config?.is_login_with_mail_link === 1
  const mailMode = mailEnabled && mode === 'mail'
  async function onMailSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!mailEnabled || pending) return
    const email = loginSchema.shape.email.safeParse(form.getValues('email').trim())
    if (!email.success) {
      form.setError('email', { message: email.error.issues[0]?.message ?? '请输入有效邮箱' })
      return
    }
    setPending(true); setError(null); setMailSent(false)
    try {
      await sendLoginMailLink(email.data, await auth.tokenFields())
      setMailSent(true)
    } catch (err) { setError(getErrorMessage(err, '发送登录链接失败')) }
    finally { auth.ref.current?.reset(); setPending(false) }
  }
  if (exchanging) return <div role='status' className='flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground'><LoaderCircle className='size-4 animate-spin'/>正在验证登录链接…</div>
  if(challenge) return <form className='flex flex-col gap-5' onSubmit={async event=>{event.preventDefault();setPending(true);setError(null);try{await completeTwoFactor(challenge, code.trim());navigate(entry.verify ? entry.redirect : '/dashboard', { replace: true })}catch(err){setError(getErrorMessage(err,'验证失败'))}finally{setPending(false);setCode('')}}}>
    <h1 className='text-2xl font-semibold'>双重验证</h1>
    <label htmlFor='two-factor-code'>验证码或恢复码</label>
    <input id='two-factor-code' className='border rounded-lg px-3 py-2' autoComplete='one-time-code' required value={code} onChange={e=>setCode(e.target.value)}/>
    {error && <FieldError>{error}</FieldError>}
    <Button type='submit' disabled={pending || !code.trim()}>验证并登录</Button>
    <Button type='button' variant='outline' disabled={pending} onClick={()=>{setChallenge(null);setCode('');setError(null)}}>返回登录</Button>
  </form>
  return (
    <form className='flex flex-col gap-7' onSubmit={mailMode ? onMailSubmit : onSubmit}>
      {auth.query.isError && <div role='alert'>认证配置加载失败 <Button type='button' variant='outline' onClick={()=>void auth.query.refetch()}>重试</Button></div>}
      <FieldGroup className='gap-6'>
        <div className='flex flex-col items-center gap-3 text-center'>
          <div className='space-y-2'>
            <h1 className='text-[28px] font-semibold tracking-tight'>登录 {appConfig.appName}</h1>
            <p className='mx-auto max-w-sm text-sm leading-6 text-balance text-muted-foreground'>你的服务，随时相伴。</p>
          </div>
        </div>

        {mailEnabled && <div className='grid grid-cols-2 gap-1 rounded-xl bg-muted p-1' role='group' aria-label='登录方式'>
          <Button type='button' variant={mailMode ? 'ghost' : 'outline'} aria-pressed={!mailMode} disabled={pending} onClick={()=>{setMode('password');setError(null);setMailSent(false);auth.ref.current?.reset()}}>密码登录</Button>
          <Button type='button' variant={mailMode ? 'outline' : 'ghost'} aria-pressed={mailMode} disabled={pending} onClick={()=>{setMode('mail');setError(null);setMailSent(false);auth.ref.current?.reset();form.clearErrors('password')}}>邮件快捷登录</Button>
        </div>}
        <Field>
          <FieldLabel htmlFor='email'>邮箱</FieldLabel>
          <AuthEmailInput id='email' placeholder='you@example.com' autoComplete='email' {...form.register('email')} />
          <FieldError errors={[form.formState.errors.email]} />
        </Field>

        {!mailMode && <Field>
          <FieldLabel htmlFor='password'>密码</FieldLabel>
          <AuthPasswordInput id='password' placeholder='••••••••' autoComplete='current-password' {...form.register('password')} />
          <FieldError errors={[form.formState.errors.password]} />
          <Link to='/forgot-password' className='auth-forgot-password'>忘记密码？</Link>
        </Field>}

        {mailMode && mailSent && <p role='status' className='text-sm text-muted-foreground'>若邮箱已注册，登录链接已发送。请在 5 分钟内打开邮件中的链接。</p>}
        <CaptchaWidget config={auth.captcha} ref={auth.ref} v3Action='login'/>
        {error ? (
          <FieldError className='rounded-2xl border border-destructive/15 bg-destructive/6 px-4 py-3 text-sm text-destructive shadow-none dark:border-destructive/20 dark:bg-destructive/10'>
            {error}
          </FieldError>
        ) : null}

        <Field>
          <Button
            type='submit'
            className='h-12 w-full rounded-xl text-base'
            disabled={pending || !auth.query.isSuccess}
          >
            {pending ? <LoaderCircle className='size-4 animate-spin' /> : mailMode ? <Mail className='size-4'/> : <ArrowRight className='size-4 transition-transform group-hover/button:translate-x-0.5' />}
            {mailMode ? (pending ? '发送中…' : '发送登录链接') : (pending ? '登录中…' : '登录')}
          </Button>
        </Field>

        <Field>
          <FieldDescription className='text-center'>
            还没有账户？ <Link to='/register' className='underline underline-offset-4 hover:text-primary'>立即注册</Link>
          </FieldDescription>
        </Field>
      </FieldGroup>
    </form>
  )
}
