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
  imageUrl?: string;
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

export interface AdminStats {
  totalRevenue: number;
  successOrders: number;
  pendingOrders: number;
  failedOrders: number;
  totalUsers: number;
  availableStock: number;
}

export interface LowStockItem {
  variantId: string;
  productName: string;
  tier: string;
  durationMonths: number;
  available: number;
}

export interface AdminAccountVariant {
  id: string;
  tier: 'Sharing' | 'Private';
  durationMonths: number;
  price: number;
  available: number;
  sold: number;
}

export interface AdminAccountProduct {
  id: string;
  name: string;
  tagline: string;
  badge: string;
  color: string;
  warranty: string;
  delivery: string;
  note?: string;
  imageUrl?: string;
  sortOrder?: number;
  featured: boolean;
  active: boolean;
  variants: AdminAccountVariant[];
}

export interface AdminStockRow {
  id: number;
  variantId: string;
  email: string;
  pass: string;
  note: string;
  isSold: boolean;
  soldOrderId: string | null;
  createdAt: string;
}

export interface AdminPpobProduct extends PpobProduct {
  active: boolean;
}

export interface AdminOrderRow extends OrderItem {
  userId: number;
  userName: string;
  username: string | null;
}

export interface AdminUserRow {
  id: number;
  username: string | null;
  firstName: string;
  balance: number;
  orderCount: number;
  createdAt: string;
}

export interface StoreSettings {
  name: string;
  tagline: string;
  supportUsername: string;
  announcement: string;
}

