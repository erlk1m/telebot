import { getTelegramWebApp } from './telegram';
import type { AccountProduct, OrderItem, PpobProduct, QrisInvoice, UserProfile } from '../types';

const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const tg = getTelegramWebApp();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((init.headers as Record<string, string>) || {}),
  };

  if (tg?.initData) {
    headers['X-Telegram-Init-Data'] = tg.initData;
  } else {
    // Only honored by the API when ALLOW_DEV_AUTH=true in local dev
    headers['X-Dev-User-Id'] = '100001';
    headers['X-Dev-User-Name'] = 'Erl (Dev)';
  }

  const res = await fetch(`${API_BASE}${path}`, { ...init, headers });
  const json = (await res.json()) as T & { error?: string };
  if (!res.ok) {
    throw new Error(json.error || `Request gagal (${res.status})`);
  }
  return json;
}

export const api = {
  getCatalog: () => request<{ accounts: AccountProduct[]; ppob: PpobProduct[] }>('/api/catalog'),
  getMe: () => request<{ user: UserProfile }>('/api/me'),
  getOrders: () => request<{ orders: OrderItem[] }>('/api/orders'),
  createAccountOrder: (payload: { variantId: string; paymentMethod: 'saldo' | 'qris'; note?: string }) =>
    request<{ order: OrderItem; qris?: QrisInvoice }>('/api/orders/account', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  createPpobOrder: (payload: { productId: string; target: string; paymentMethod: 'saldo' | 'qris' }) =>
    request<{ order: OrderItem; qris?: QrisInvoice }>('/api/orders/ppob', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  mockPayOrder: (orderId: string) =>
    request<{ order: OrderItem }>(`/api/orders/${encodeURIComponent(orderId)}/mock-pay`, {
      method: 'POST',
    }),
  createTopup: (amount: number) =>
    request<{ topupId: string; amount: number; qris: QrisInvoice }>('/api/topups', {
      method: 'POST',
      body: JSON.stringify({ amount }),
    }),
  mockPayTopup: (topupId: string) =>
    request<{ ok: boolean; balance: number }>(`/api/topups/${encodeURIComponent(topupId)}/mock-pay`, {
      method: 'POST',
    }),
};
