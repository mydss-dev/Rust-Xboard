import { apiClient } from '@/lib/api/client';
import { appConfig } from '@/lib/config';
import { mockPlans, mockSubscribe, mockUser } from '@/lib/api/mock';
import type { ApiEnvelope, Coupon, Plan, UserInfo } from '@/lib/api/types';

import { normalizeSubscribeInfo, type RawSubscribeInfo } from '@/lib/api/normalizers/subscribe'

export async function getUserInfo() {
  if (appConfig.enableMock) return { ...mockUser };
  const response = await apiClient.get<ApiEnvelope<UserInfo>>('/api/v1/user/info');
  return response.data.data;
}

export async function getSubscribeInfo() {
  if (appConfig.enableMock) return { ...mockSubscribe };
  const response = await apiClient.get<ApiEnvelope<RawSubscribeInfo>>('/api/v1/user/getSubscribe');
  return normalizeSubscribeInfo(response.data.data);
}

export async function getPlans() {
  if (appConfig.enableMock) return mockPlans;
  const response = await apiClient.get<ApiEnvelope<Plan[]>>('/api/v1/user/plan/fetch');
  return response.data.data;
}

export type CouponCheckPayload = {
  code: string;
  plan_id: number;
  period: string;
};

export async function checkCoupon(payload: CouponCheckPayload) {
  if (appConfig.enableMock) {
    throw new Error('演示环境不提供优惠券校验');
  }
  const response = await apiClient.post<ApiEnvelope<Coupon>>('/api/v1/user/coupon/check', payload);
  return response.data.data;
}
