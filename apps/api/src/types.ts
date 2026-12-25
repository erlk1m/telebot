export interface Env {
  DB: D1Database;
  APP_NAME?: string;
  BOT_TOKEN: string;
  TELEGRAM_WEBHOOK_SECRET?: string;
  MINI_APP_URL?: string;
  ALLOWED_ORIGINS?: string;
  ALLOW_DEV_AUTH?: string;
  PPOB_PROVIDER?: string;
  PAYMENT_PROVIDER?: string;
  ADMIN_TELEGRAM_IDS?: string;
  ADMIN_SECRET?: string;
  DIGIFLAZZ_USERNAME?: string;
  DIGIFLAZZ_API_KEY?: string;
  DIGIFLAZZ_WEBHOOK_SECRET?: string;
  DIGIFLAZZ_BASE_URL?: string;
  DIGIFLAZZ_RELAY_SECRET?: string;
}

export interface TelegramUser {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
}

export type OrderStatus = 'menunggu_bayar' | 'diproses' | 'sukses' | 'gagal';

export interface OrderSecret {
  email?: string;
  pass?: string;
  note?: string;
  token?: string;
  sn?: string;
}

export interface OrderRow {
  id: string;
  user_id: number;
  kind: 'akun' | 'ppob';
  product_id: string;
  title: string;
  target: string;
  price: number;
  payment_method: 'saldo' | 'qris';
  status: OrderStatus;
  provider_ref: string | null;
  secret_json: string | null;
  created_at: string;
  updated_at: string;
}
