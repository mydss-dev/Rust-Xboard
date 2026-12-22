import { apiClient } from '@/lib/api/client';
import { appConfig } from '@/lib/config';
import { mockOrderDetails, mockOrders, mockPaymentMethods } from '@/lib/api/mock';
import type { ApiEnvelope, Order, OrderDetail, PaymentMethod } from '@/lib/api/types';

export type CancelOrderPayload = {
  trade_no: string;
};

export type CheckoutOrderPayload = {
  trade_no: string;
  method?: number;
};

type CheckoutOrderResponse = { type: number; data: unknown }

export function orderName(order: Order | OrderDetail) {
  return order.period === 'topup' ? '余额充值' : order.plan?.name || '套餐已下架'
}

export function parseCheckout({ type, data }: CheckoutOrderResponse) {
  if (type === -1 && data === true) return { kind: 'paid' } as const
  if (typeof data === 'string' && data.trim()) {
    if (type === 0) return { kind: 'qr', value: data } as const
    if (type === 1) {
      const url = new URL(data)
      if (url.protocol === 'https:' && !url.username && !url.password)
        return { kind: 'redirect', url: url.href } as const
    }
  }
  throw new Error('支付结果异常，请先刷新订单核对状态')
}

export type CreateOrderPayload = {
  period: string;
  plan_id: number;
  coupon_code?: string;
}

export async function getOrders() {
  if (appConfig.enableMock) return mockOrders;
  const response = await apiClient.get<ApiEnvelope<Order[]>>('/api/v1/user/order/fetch');
  return response.data.data;
}

export async function getOrderDetail(tradeNo: string) {
  if (appConfig.enableMock) {
    const detail = mockOrderDetails[tradeNo];
    if (!detail) throw new Error('Order not found');
    return detail;
  }
  const response = await apiClient.get<ApiEnvelope<OrderDetail>>(`/api/v1/user/order/detail?trade_no=${encodeURIComponent(tradeNo)}`);
  return response.data.data;
}

export async function getPaymentMethods() {
  if (appConfig.enableMock) return mockPaymentMethods;
  const response = await apiClient.get<ApiEnvelope<PaymentMethod[]>>('/api/v1/user/order/getPaymentMethod');
  return response.data.data;
}

export async function cancelOrder(payload: CancelOrderPayload) {
  if (appConfig.enableMock) {
    return { success: true, payload };
  }
  const response = await apiClient.post<ApiEnvelope<unknown>>('/api/v1/user/order/cancel', payload);
  return response.data.data;
}

export async function checkoutOrder(payload: CheckoutOrderPayload) {
  if (appConfig.enableMock) {
    throw new Error('演示环境不发起支付')
  }
  const response = await apiClient.post<CheckoutOrderResponse>('/api/v1/user/order/checkout', payload)
  return parseCheckout(response.data)
}

export async function createRecharge(amount_cents: number) {
  if (appConfig.enableMock) throw new Error('演示环境不发起充值')
  if (!Number.isSafeInteger(amount_cents) || amount_cents < 100 || amount_cents > 1_000_000)
    throw new Error('单次充值金额为 1 至 10,000 元')
  const response = await apiClient.post<ApiEnvelope<string>>('/api/v1/user/order/topup', { amount_cents })
  const trade = response.data.data
  if (typeof trade !== 'string' || !trade) throw new Error('请先在订单中心核对充值订单')
  return trade
}

export async function createOrder(payload: CreateOrderPayload) {
  if (appConfig.enableMock) {
    return mockOrders[0]?.trade_no ?? 'mock-trade-no'
  }
  const response = await apiClient.post<ApiEnvelope<string>>('/api/v1/user/order/save', payload)
  return response.data.data
}
