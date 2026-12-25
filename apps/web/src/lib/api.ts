import { getTelegramWebApp } from './telegram';
import type {
  AccountProduct,
  AdminAccountProduct,
  AdminOrderRow,
  AdminPpobProduct,
  AdminStats,
  AdminStockRow,
  AdminUserRow,
  LowStockItem,
  OrderItem,
  OrderSecret,
  PpobProduct,
  QrisInvoice,
  StoreSettings,
  UserProfile,
} from '../types';

const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
const ADMIN_SECRET_KEY = 'nv_admin_secret';

export function getStoredAdminSecret(): string {
  try {
    return window.sessionStorage.getItem(ADMIN_SECRET_KEY) || '';
  } catch {
    return '';
  }
}

export function setStoredAdminSecret(secret: string) {
  try {
    if (secret) window.sessionStorage.setItem(ADMIN_SECRET_KEY, secret);
    else window.sessionStorage.removeItem(ADMIN_SECRET_KEY);
  } catch {
    // Ignore storage errors
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const tg = getTelegramWebApp();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((init.headers as Record<string, string>) || {}),
  };

  if (tg?.initData) {
    headers['X-Telegram-Init-Data'] = tg.initData;
  } else if (import.meta.env.DEV) {
    headers['X-Dev-User-Id'] = '100001';
    headers['X-Dev-User-Name'] = 'Erl (Dev)';
  }

  const adminSecret = getStoredAdminSecret();
  if (adminSecret) {
    headers['X-Admin-Secret'] = adminSecret;
  }

  const res = await fetch(`${API_BASE}${path}`, { ...init, headers });
  const json = (await res.json()) as T & { error?: string };
  if (!res.ok) {
    throw new Error(json.error || `Request gagal (${res.status})`);
  }
  return json;
}

export const api = {
  getCatalog: () => request<{ store?: StoreSettings; accounts: AccountProduct[]; ppob: PpobProduct[] }>('/api/catalog'),
  getMe: () => request<{ user: UserProfile; isAdmin?: boolean }>('/api/me'),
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

export const adminApi = {
  getStats: () =>
    request<{
      stats: AdminStats;
      lowStock: LowStockItem[];
      recentOrders: {
        id: string;
        title: string;
        target: string;
        price: number;
        status: string;
        createdAt: string;
        userName: string;
        username: string | null;
      }[];
    }>('/api/admin/stats'),
  getAccounts: () => request<{ accounts: AdminAccountProduct[] }>('/api/admin/accounts'),
  createAccount: (payload: {
    name: string;
    tagline?: string;
    badge?: string;
    color?: string;
    warranty?: string;
    delivery?: string;
    note?: string;
    imageUrl?: string;
    featured?: boolean;
    sortOrder?: number;
    active?: boolean;
  }) =>
    request<{ ok: boolean; id: string }>('/api/admin/accounts', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateAccount: (
    id: string,
    payload: {
      name?: string;
      tagline?: string;
      badge?: string;
      color?: string;
      warranty?: string;
      delivery?: string;
      note?: string;
      imageUrl?: string | null;
      featured?: boolean;
      sortOrder?: number;
      active?: boolean;
    }
  ) =>
    request<{ ok: boolean }>(`/api/admin/accounts/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  createVariant: (
    productId: string,
    payload: { tier: 'Sharing' | 'Private'; durationMonths: number; price: number }
  ) =>
    request<{ ok: boolean; id: string }>(`/api/admin/accounts/${encodeURIComponent(productId)}/variants`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateVariantPrice: (variantId: string, price: number) =>
    request<{ ok: boolean }>(`/api/admin/accounts/variants/${encodeURIComponent(variantId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ price }),
    }),
  deleteVariant: (variantId: string) =>
    request<{ ok: boolean }>(`/api/admin/accounts/variants/${encodeURIComponent(variantId)}`, {
      method: 'DELETE',
    }),
  getStock: (variantId: string) =>
    request<{ stock: AdminStockRow[] }>(`/api/admin/stock?variantId=${encodeURIComponent(variantId)}`),
  addBulkStock: (variantId: string, bulkText: string) =>
    request<{ ok: boolean; added: number }>('/api/admin/stock', {
      method: 'POST',
      body: JSON.stringify({ variantId, bulkText }),
    }),
  deleteStock: (id: number) =>
    request<{ ok: boolean }>(`/api/admin/stock/${id}`, { method: 'DELETE' }),
  getPpob: () => request<{ ppob: AdminPpobProduct[] }>('/api/admin/ppob'),
  updatePpob: (id: string, payload: { price?: number; active?: boolean; hot?: boolean; skuCode?: string }) =>
    request<{ ok: boolean }>(`/api/admin/ppob/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  getOrders: (status?: string) =>
    request<{ orders: AdminOrderRow[] }>(
      status && status !== 'semua' ? `/api/admin/orders?status=${encodeURIComponent(status)}` : '/api/admin/orders'
    ),
  updateOrder: (
    id: string,
    payload: { status?: OrderItem['status']; secret?: OrderSecret | null; notify?: boolean }
  ) =>
    request<{ ok: boolean }>(`/api/admin/orders/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  getUsers: () => request<{ users: AdminUserRow[] }>('/api/admin/users'),
  adjustBalance: (userId: number, delta: number) =>
    request<{ ok: boolean; balance: number }>(`/api/admin/users/${userId}/balance`, {
      method: 'POST',
      body: JSON.stringify({ delta }),
    }),
  getSettings: () => request<{ settings: StoreSettings }>('/api/admin/settings'),
  updateSettings: (payload: Partial<StoreSettings>) =>
    request<{ ok: boolean; settings: StoreSettings }>('/api/admin/settings', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
};
