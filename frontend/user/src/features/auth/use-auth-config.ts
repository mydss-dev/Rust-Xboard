import { useRef } from 'react'
import { useQuery } from '@tanstack/react-query'
import { getPublicAuthConfig } from '@/lib/api/services/auth'
import { captchaRequestFields, resolveCaptchaConfig } from '@/lib/captcha'
import type { CaptchaWidgetHandle } from '@/components/captcha-widget'
export function useAuthConfig() {
  const query = useQuery({ queryKey: ['public-auth-config'], queryFn: getPublicAuthConfig, staleTime: 0, retry: false })
  const ref = useRef<CaptchaWidgetHandle>(null)
  const captcha = resolveCaptchaConfig(query.data)
  async function tokenFields(required = captcha.enabled) {
    if (!query.isSuccess) throw new Error('认证配置尚未加载')
    if (!required) return {}
    const token = await ref.current?.getToken()
    if (!token || !captcha.type) throw new Error('请先完成人机验证')
    return captchaRequestFields(captcha.type, token)
  }
  return { query, config: query.data, captcha, ref, tokenFields }
}
