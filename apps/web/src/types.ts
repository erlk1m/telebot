export interface AccountVariant {
  id: string;
  tier: 'Sharing' | 'Private';
  durationMonths: number;
  price: number;
  stock: number;
}

export interface AccountProduct {
  id: string;
  name: string;
  tagline: string;
  badge: string;
  color: string;
  warranty: string;
  delivery: string;
  note: string;
  featured: boolean;
  stock: number;
  variants: AccountVariant[];
}

export type PpobCategory = 'pulsa' | 'data' | 'pln' | 'ewallet';

export interface PpobProduct {
  id: string;
  category: PpobCategory;
  skuCode: string;
  label: string;
  sublabel: string;
  price: number;
  eta: string;
  hot: boolean;
}

export interface UserProfile {
  id: number;
  username: string | null;
  first_name: string;
  balance: number;
}

export interface OrderSecret {
  email?: string;
  pass?: string;
  note?: string;
  token?: string;
  sn?: string;
}

export interface OrderItem {
  id: string;
  kind: 'akun' | 'ppob';
  productId?: string;
  title: string;
  target: string;
  price: number;
  paymentMethod: 'saldo' | 'qris';
  status: 'menunggu_bayar' | 'diproses' | 'sukses' | 'gagal';
  secret: OrderSecret | null;
  createdAt?: string;
}

export interface QrisInvoice {
  paymentRef: string;
  qrPayload: string;
  expiresAt: string;
}
