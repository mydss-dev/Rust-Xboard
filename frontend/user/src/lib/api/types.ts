export type ApiEnvelope<T> = {
  data: T;
  message?: string;
  status?: string | number;
};

export type AuthPayload = {
  auth_data: string;
};

export type UserInfo = {
  banned?: boolean;
  email: string;
  telegram_id?: string | number | null;
  balance: number;
  commission_balance?: number;
  discount?: number | null;
  avatar_url?: string | null;
  plan?: string | null;
  expired_at?: number | null;
  transfer_enable?: number;
  u?: number;
  d?: number;
  remind_expire?: number | boolean;
  remind_traffic?: number | boolean;
};

export type SubscribeInfo = {
  plan_id?: number | null;
  next_reset_at?: number | null;
  reset_day?: number | null;
  reset_traffic_method?: number | null;
  subscribe_url: string;
  token?: string;
  transfer_enable?: number;
  u?: number;
  d?: number;
  expired_at?: number | null;
  plan?: string | null;
  currentPlan?: Plan | null;
};

export type Plan = {
  id: number;
  name: string;
  content?: string | null;
  transfer_enable?: number | null;
  device_limit?: number | null;
  speed_limit?: number | null;
  month_price?: number | null;
  quarter_price?: number | null;
  half_year_price?: number | null;
  year_price?: number | null;
  two_year_price?: number | null;
  three_year_price?: number | null;
  onetime_price?: number | null;
  reset_price?: number | null;
};

export type Coupon = {
  id: number;
  code: string;
  name: string;
  type: number;
  value: number;
  show: boolean;
  started_at: number;
  ended_at: number;
};

export type OrderPlan = {
  id: number;
  name: string;
  transfer_enable: number;
  month_price?: number | null;
  quarter_price?: number | null;
  half_year_price?: number | null;
  year_price?: number | null;
  onetime_price?: number | null;
  reset_price?: number | null;
};

export type Order = {
  trade_no: string;
  total_amount: number;
  handling_amount: number | null;
  status: number;
  period: string;
  created_at: number;
  plan?: OrderPlan | null;
};

export type OrderDetail = {
  trade_no: string;
  status: number;
  period: string;
  created_at: number;
  plan?: OrderPlan | null;
  total_amount: number;
  balance_amount: number | null;
  discount_amount: number | null;
  handling_amount: number | null;
  surplus_amount: number | null;
  surplus_credit: number | null;
};

export type PaymentMethod = {
  id: number;
  name: string;
  icon: string | null;
  handling_fee_fixed: number | null;
  handling_fee_percent: number | null;
};

export type KnowledgeArticle = {
  id: number;
  title: string;
  category?: string;
  body?: string;
  updated_at?: number;
};

export type Notice = {
  id: number;
  title: string;
  content: string;
  created_at?: number;
};

export type Ticket = {
  id: number;
  subject: string;
  status: number;
  level: number;
  reply_status: number;
  created_at: number;
  updated_at: number;
};

export type TicketMessage = {
  images?: string[];
  linked_images?: string[];
  id?: number;
  message: string;
  created_at: number;
  is_me: boolean;
};

export type TicketDetail = {
  id: number;
  subject: string;
  status: number;
  level: number;
  reply_status: number;
  created_at: number;
  updated_at: number;
  message: TicketMessage[];
};

export type InviteCommissionRecord = {
  id: string;
  title: string;
  amount: number;
  created_at: number;
  type: 'commission' | 'withdraw' | 'transfer';
  status: 'success' | 'pending' | null;
};

export type InviteStat = {
  codes: Array<{ code: string; pv: number | null; status: number; created_at: number }>;
  stat: {
    commission_balance: number;
    commission_total?: number;
    commission_rate?: number;
    commission_pending: number;
    invite_count: number;
  };
  records?: InviteCommissionRecord[];
  recordsAvailable?: boolean;
};

export type NodeStatus = {
  id: number | string;
  name: string;
  location?: string | null;
  group?: string | null;
  network?: string | null;
  tags?: string[];
  rate?: number | null;
  online: boolean | null;
  latency?: number | null;
  load?: number | null;
  loss?: number | null;
  last_checked?: number | null;
  remarks?: string | null;
};

export type TrafficLog = {
  upload: number;
  download: number;
  total: number;
  record_at: number;
  server_rate: number;
};
