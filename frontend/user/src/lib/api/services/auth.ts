import type { CaptchaRequestFields, GuestCaptchaConfig } from '@/lib/captcha';
import { z } from 'zod';
import { apiClient } from '@/lib/api/client';
import { appConfig } from '@/lib/config';
import { tokenStorage } from '@/lib/storage';
import { mockSubscribe, mockUser } from '@/lib/api/mock';
import type { ApiEnvelope, AuthPayload } from '@/lib/api/types';

// Match Rust's new-password rules without rejecting imported legacy login passwords.
const byteLength = (value: string) => new TextEncoder().encode(value).length;
const loginPassword = z.string().min(1, '请输入密码').refine(value => byteLength(value) <= 128, '密码不能超过 128 字节');
const newPassword = loginPassword.refine(value => Array.from(value).length >= 8, '密码至少 8 位');

export const loginSchema = z.object({
  email: z.string().email('请输入有效邮箱'),
  password: loginPassword,
});

export const registerSchema = z.object({
  email: z.string().email('请输入有效邮箱'),
  email_code: z.string(),
  password: newPassword,
  confirmPassword: z.string().min(1, '请再次输入密码'),
  invite_code: z.string().optional(),
}).refine((data) => data.password === data.confirmPassword, {
  message: '两次输入的密码不一致',
  path: ['confirmPassword'],
});

export const forgotPasswordSchema = z.object({
  email: z.string().email('请输入有效邮箱'),
  email_code: z.string().trim().regex(/^\d{6}$/, '请输入6位邮箱验证码'),
  password: newPassword,
  confirmPassword: z.string().min(1, '请再次输入密码'),
}).refine((data) => data.password === data.confirmPassword, {
  message: '两次输入的密码不一致',
  path: ['confirmPassword'],
});

export type LoginInput = z.infer<typeof loginSchema>;
export type RegisterInput = z.infer<typeof registerSchema>;
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;

export class TwoFactorRequired extends Error {
  readonly challenge: string;
  constructor(challenge: string) { super('需要双重验证'); this.challenge = challenge; }
}
export type PublicAuthConfig = GuestCaptchaConfig & { is_email_verify: number; is_invite_force: number; is_login_with_mail_link: number; is_admin_captcha?: number; tos_url?: string | null }
export async function getPublicAuthConfig(): Promise<PublicAuthConfig> {
  if (appConfig.enableMock) return { is_email_verify: 1, is_invite_force: 0, is_login_with_mail_link: 0, is_captcha: 0 };
  const response = await apiClient.get<ApiEnvelope<PublicAuthConfig>>('/api/v1/guest/comm/config');
  const config = response.data.data;
  if (!config || ![0,1].includes(config.is_email_verify) || ![0,1].includes(config.is_invite_force) || ![0,1].includes(config.is_captcha ?? -1) || ![0,1].includes(config.is_login_with_mail_link)) throw new Error('认证配置无效');
  return config;
}
function acceptAuth(payload: AuthPayload) {
  if (typeof payload?.auth_data !== 'string' || !/^Bearer \S+$/.test(payload.auth_data)) throw new Error('登录凭证无效');
  tokenStorage.set(payload.auth_data);
  return payload;
}
export async function loginTwoFactor(challenge: string, code: string) {
  const response = await apiClient.post<ApiEnvelope<AuthPayload>>('/api/v1/passport/auth/loginTwoFactor', { two_factor_token: challenge, code });
  return acceptAuth(response.data.data);
}
export async function login(values: LoginInput & CaptchaRequestFields) {
  if (appConfig.enableMock) {
    const fakeToken = `demo-token-${values.email}`;
    tokenStorage.set(fakeToken);
    return {
      auth_data: fakeToken,
      user: mockUser,
      subscribe: mockSubscribe,
    };
  }

  const response = await apiClient.post<ApiEnvelope<AuthPayload & { requires_two_factor?: boolean; two_factor_token?: string }>>('/api/v1/passport/auth/login', values);
  const payload = response.data.data;
  if (payload?.requires_two_factor) {
    if (!payload.two_factor_token) throw new Error('双重验证凭证无效');
    throw new TwoFactorRequired(payload.two_factor_token);
  }
  return acceptAuth(payload);
}

export async function sendRegisterEmailVerify(email: string, captcha: CaptchaRequestFields = {}) {
  if (appConfig.enableMock) {
    return { message: '验证码已发送到你的邮箱（演示环境）' };
  }

  const response = await apiClient.post<ApiEnvelope<boolean>>('/api/v1/passport/comm/sendEmailVerify', { email, ...captcha });
  if (response.data.data !== true) throw new Error('验证码未发送');
  return response.data;
}

export async function sendForgotPasswordEmailVerify(email: string, captcha: CaptchaRequestFields = {}) {
  return sendRegisterEmailVerify(email, captcha);
}

export async function register(values: RegisterInput, config: PublicAuthConfig, captcha: CaptchaRequestFields = {}) {
  const payload = {
    email: values.email,
    email_code: config.is_email_verify === 1 ? values.email_code.trim() : undefined,
    password: values.password,
    ...captcha,
    invite_code: values.invite_code?.trim() || undefined,
  };

  if (appConfig.enableMock) {
    const fakeToken = `demo-token-${values.email}`;
    tokenStorage.set(fakeToken);
    return {
      auth_data: fakeToken,
      user: mockUser,
      subscribe: mockSubscribe,
    };
  }

  const response = await apiClient.post<ApiEnvelope<AuthPayload>>('/api/v1/passport/auth/register', payload);
  return acceptAuth(response.data.data);
}

export async function resetForgotPassword(values: ForgotPasswordInput) {
  const payload = {
    email: values.email,
    email_code: values.email_code,
    password: values.password,
  };

  if (appConfig.enableMock) {
    return { message: '密码已重置（演示环境）' };
  }

  const response = await apiClient.post<ApiEnvelope<null>>('/api/v1/passport/auth/forget', payload);
  return response.data;
}

export async function logout() {
  tokenStorage.clear();
}

export async function sendLoginMailLink(email: string, captcha: CaptchaRequestFields = {}) {
  const response = await apiClient.post<ApiEnvelope<boolean>>('/api/v1/passport/auth/loginWithMailLink', {
    email: email.trim(), redirect: '/dashboard', ...captcha,
  });
  if (response.data.data !== true) throw new Error(response.data.message || '登录链接未发送');
}
export async function exchangeLoginToken(verify: string) {
  const response = await apiClient.get<ApiEnvelope<AuthPayload & { requires_two_factor?: boolean; two_factor_token?: string }>>('/api/v1/passport/auth/token2Login', { params: { verify } });
  const payload = response.data.data;
  if (payload?.requires_two_factor) {
    if (!payload.two_factor_token) throw new Error('双重验证凭证无效');
    throw new TwoFactorRequired(payload.two_factor_token);
  }
  return acceptAuth(payload);
}
export async function recordInviteVisit(inviteCode: string) {
  if (appConfig.enableMock) return;
  const response = await apiClient.post<ApiEnvelope<boolean>>('/api/v1/passport/comm/pv', { invite_code: inviteCode });
  if (response.data.data !== true) throw new Error('邀请码访问记录失败');
}
