import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  KeyRound,
  PackagePlus,
  Pencil,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  Store,
  Trash2,
  Users,
} from 'lucide-react';
import { adminApi, getStoredAdminSecret, setStoredAdminSecret } from '../lib/api';
import { formatRp, formatShortTime } from '../lib/format';
import { haptic } from '../lib/telegram';
import type {
  AdminAccountProduct,
  AdminOrderRow,
  AdminPpobProduct,
  AdminStats,
  AdminStockRow,
  AdminUserRow,
  LowStockItem,
  OrderItem,
  StoreSettings,
} from '../types';

type AdminTab = 'overview' | 'stock' | 'ppob' | 'orders' | 'users' | 'settings';

interface AdminPanelProps {
  onBack: () => void;
}

export default function AdminPanel({ onBack }: AdminPanelProps) {
  const [tab, setTab] = useState<AdminTab>('overview');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [needsSecret, setNeedsSecret] = useState(false);
  const [secretInput, setSecretInput] = useState(getStoredAdminSecret());

  // Data
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [lowStock, setLowStock] = useState<LowStockItem[]>([]);
  const [recentOrders, setRecentOrders] = useState<
    { id: string; title: string; target: string; price: number; status: string; createdAt: string; userName: string; username: string | null }[]
  >([]);
  const [accounts, setAccounts] = useState<AdminAccountProduct[]>([]);
  const [selectedVariantId, setSelectedVariantId] = useState<string>('');
  const [variantPriceInput, setVariantPriceInput] = useState<string>('');
  const [stockRows, setStockRows] = useState<AdminStockRow[]>([]);
  const [bulkText, setBulkText] = useState('');

  const [ppobList, setPpobList] = useState<AdminPpobProduct[]>([]);
  const [ppobCatFilter, setPpobCatFilter] = useState<string>('all');
  const [ppobDraftPrices, setPpobDraftPrices] = useState<Record<string, string>>({});

  const [orders, setOrders] = useState<AdminOrderRow[]>([]);
  const [orderStatusFilter, setOrderStatusFilter] = useState<string>('semua');
  const [editingOrder, setEditingOrder] = useState<AdminOrderRow | null>(null);
  const [orderStatusDraft, setOrderStatusDraft] = useState<OrderItem['status']>('sukses');
  const [orderSecretDraft, setOrderSecretDraft] = useState('');
  const [notifyBuyer, setNotifyBuyer] = useState(true);

  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [balanceDeltas, setBalanceDeltas] = useState<Record<number, string>>({});

  const [settingsDraft, setSettingsDraft] = useState<StoreSettings>({
    name: '',
    tagline: '',
    supportUsername: '',
    announcement: '',
  });
  const [savingSettings, setSavingSettings] = useState(false);

  const [productModal, setProductModal] = useState<{
    open: boolean;
    editingId: string | null;
    name: string;
    tagline: string;
    badge: string;
    color: string;
    warranty: string;
    delivery: string;
    note: string;
    imageUrl: string;
    sortOrder: string;
    featured: boolean;
    active: boolean;
  }>({
    open: false,
    editingId: null,
    name: '',
    tagline: '',
    badge: '',
    color: '#10A37F',
    warranty: 'Full Garansi',
    delivery: 'Instant',
    note: '',
    imageUrl: '',
    sortOrder: '10',
    featured: false,
    active: true,
  });
  const [savingProduct, setSavingProduct] = useState(false);

  const [variantModal, setVariantModal] = useState<{
    open: boolean;
    productId: string;
    productName: string;
    tier: 'Sharing' | 'Private';
    durationMonths: number;
    price: string;
  }>({
    open: false,
    productId: '',
    productName: '',
    tier: 'Sharing',
    durationMonths: 1,
    price: '25000',
  });
  const [savingVariant, setSavingVariant] = useState(false);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 2200);
  };

  const handleApiError = (err: unknown) => {
    const msg = err instanceof Error ? err.message : 'Terjadi kesalahan.';
    if (msg.toLowerCase().includes('ditolak') || msg.includes('403')) {
      setNeedsSecret(true);
    }
    setError(msg);
  };

  const loadOverview = async () => {
    const res = await adminApi.getStats();
    setStats(res.stats);
    setLowStock(res.lowStock);
    setRecentOrders(res.recentOrders);
  };

  const loadAccounts = async () => {
    const res = await adminApi.getAccounts();
    setAccounts(res.accounts);
    const firstVar =
      selectedVariantId && res.accounts.some((a) => a.variants.some((v) => v.id === selectedVariantId))
        ? selectedVariantId
        : res.accounts[0]?.variants[0]?.id || '';
    if (firstVar) {
      setSelectedVariantId(firstVar);
      const found = res.accounts.flatMap((a) => a.variants).find((v) => v.id === firstVar);
      if (found) setVariantPriceInput(String(found.price));
      const stRes = await adminApi.getStock(firstVar);
      setStockRows(stRes.stock);
    }
  };

  const loadPpob = async () => {
    const res = await adminApi.getPpob();
    setPpobList(res.ppob);
    const drafts: Record<string, string> = {};
    for (const p of res.ppob) drafts[p.id] = String(p.price);
    setPpobDraftPrices(drafts);
  };

  const loadOrders = async (status = orderStatusFilter) => {
    const res = await adminApi.getOrders(status);
    setOrders(res.orders);
  };

  const loadUsers = async () => {
    const res = await adminApi.getUsers();
    setUsers(res.users);
  };

  const loadSettings = async () => {
    const res = await adminApi.getSettings();
    setSettingsDraft(res.settings);
  };

  const refreshTab = async (targetTab: AdminTab = tab) => {
    setLoading(true);
    setError(null);
    setNeedsSecret(false);
    try {
      if (targetTab === 'overview') await loadOverview();
      else if (targetTab === 'stock') await loadAccounts();
      else if (targetTab === 'ppob') await loadPpob();
      else if (targetTab === 'orders') await loadOrders();
      else if (targetTab === 'users') await loadUsers();
      else if (targetTab === 'settings') await loadSettings();
    } catch (err) {
      handleApiError(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    refreshTab(tab);
  }, [tab]);

  const handleSelectVariant = async (variantId: string) => {
    setSelectedVariantId(variantId);
    const found = accounts.flatMap((a) => a.variants).find((v) => v.id === variantId);
    if (found) setVariantPriceInput(String(found.price));
    try {
      const res = await adminApi.getStock(variantId);
      setStockRows(res.stock);
    } catch (err) {
      handleApiError(err);
    }
  };

  const handleSaveVariantPrice = async () => {
    if (!selectedVariantId) return;
    try {
      await adminApi.updateVariantPrice(selectedVariantId, Number(variantPriceInput));
      haptic('success');
      showToast('Harga varian diperbarui');
      await loadAccounts();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal update harga');
    }
  };

  const handleAddBulkStock = async () => {
    if (!selectedVariantId || !bulkText.trim()) return;
    try {
      const res = await adminApi.addBulkStock(selectedVariantId, bulkText);
      setBulkText('');
      haptic('success');
      showToast(`${res.added} stok berhasil ditambahkan`);
      await loadAccounts();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menambah stok');
    }
  };

  const handleDeleteStock = async (id: number) => {
    try {
      await adminApi.deleteStock(id);
      showToast('Stok dihapus');
      await loadAccounts();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menghapus stok');
    }
  };

  const handleUpdatePpob = async (item: AdminPpobProduct, patch: { price?: number; active?: boolean; hot?: boolean }) => {
    try {
      await adminApi.updatePpob(item.id, patch);
      haptic('success');
      showToast(`PPOB ${item.label} diperbarui`);
      await loadPpob();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal update PPOB');
    }
  };

  const openEditOrder = (order: AdminOrderRow) => {
    setEditingOrder(order);
    setOrderStatusDraft(order.status);
    setOrderSecretDraft(order.secret ? JSON.stringify(order.secret, null, 2) : '');
    setNotifyBuyer(true);
  };

  const handleSaveOrder = async () => {
    if (!editingOrder) return;
    let parsedSecret: OrderItem['secret'] = null;
    if (orderSecretDraft.trim()) {
      try {
        parsedSecret = JSON.parse(orderSecretDraft);
      } catch {
        showToast('Format JSON secret tidak valid');
        return;
      }
    }
    try {
      await adminApi.updateOrder(editingOrder.id, {
        status: orderStatusDraft,
        secret: parsedSecret,
        notify: notifyBuyer,
      });
      haptic('success');
      showToast(notifyBuyer ? 'Order diperbarui & struk dikirim' : 'Order diperbarui');
      setEditingOrder(null);
      await loadOrders();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal update order');
    }
  };

  const handleAdjustBalance = async (userId: number, sign: 1 | -1) => {
    const raw = Number((balanceDeltas[userId] || '').replace(/\D/g, ''));
    if (!raw) {
      showToast('Isi nominal terlebih dahulu');
      return;
    }
    try {
      await adminApi.adjustBalance(userId, raw * sign);
      setBalanceDeltas((prev) => ({ ...prev, [userId]: '' }));
      haptic('success');
      showToast(`Saldo ${sign > 0 ? 'ditambah' : 'dikurangi'} ${formatRp(raw)}`);
      await loadUsers();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal mengubah saldo');
    }
  };

  const handleSubmitSecret = async () => {
    setStoredAdminSecret(secretInput.trim());
    await refreshTab(tab);
  };

  const handleSaveSettings = async () => {
    if (!settingsDraft.name.trim()) {
      showToast('Nama toko wajib diisi');
      return;
    }
    setSavingSettings(true);
    try {
      const res = await adminApi.updateSettings(settingsDraft);
      setSettingsDraft(res.settings);
      haptic('success');
      showToast('Pengaturan toko disimpan');
    } catch (err) {
      haptic('error');
      showToast(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan');
    } finally {
      setSavingSettings(false);
    }
  };

  const openCreateProduct = () => {
    setProductModal({
      open: true,
      editingId: null,
      name: '',
      tagline: '',
      badge: '',
      color: '#10A37F',
      warranty: 'Full Garansi',
      delivery: 'Instant',
      note: '',
      imageUrl: '',
      sortOrder: String(accounts.length + 1),
      featured: false,
      active: true,
    });
  };

  const openEditProduct = (p: AdminAccountProduct) => {
    setProductModal({
      open: true,
      editingId: p.id,
      name: p.name,
      tagline: p.tagline,
      badge: p.badge,
      color: p.color,
      warranty: p.warranty,
      delivery: p.delivery,
      note: p.note || '',
      imageUrl: p.imageUrl || '',
      sortOrder: String(p.sortOrder ?? 0),
      featured: p.featured,
      active: p.active,
    });
  };

  const handleSaveProduct = async () => {
    if (!productModal.name.trim()) {
      showToast('Nama produk wajib diisi');
      return;
    }
    setSavingProduct(true);
    try {
      const payload = {
        name: productModal.name.trim(),
        tagline: productModal.tagline.trim(),
        badge: productModal.badge.trim(),
        color: productModal.color.trim(),
        warranty: productModal.warranty.trim(),
        delivery: productModal.delivery.trim(),
        note: productModal.note.trim(),
        imageUrl: productModal.imageUrl.trim(),
        sortOrder: Number(productModal.sortOrder) || 0,
        featured: productModal.featured,
        active: productModal.active,
      };
      if (productModal.editingId) {
        await adminApi.updateAccount(productModal.editingId, payload);
        showToast('Produk diperbarui');
      } else {
        await adminApi.createAccount(payload);
        showToast('Produk baru ditambahkan');
      }
      haptic('success');
      setProductModal((prev) => ({ ...prev, open: false }));
      await loadAccounts();
    } catch (err) {
      haptic('error');
      showToast(err instanceof Error ? err.message : 'Gagal menyimpan produk');
    } finally {
      setSavingProduct(false);
    }
  };

  const openAddVariant = (p: AdminAccountProduct) => {
    setVariantModal({
      open: true,
      productId: p.id,
      productName: p.name,
      tier: 'Sharing',
      durationMonths: 1,
      price: '25000',
    });
  };

  const handleSaveVariant = async () => {
    const price = Number(variantModal.price);
    if (!Number.isFinite(price) || price < 1000) {
      showToast('Harga minimal Rp 1.000');
      return;
    }
    setSavingVariant(true);
    try {
      const res = await adminApi.createVariant(variantModal.productId, {
        tier: variantModal.tier,
        durationMonths: variantModal.durationMonths,
        price,
      });
      haptic('success');
      showToast('Varian ditambahkan');
      setVariantModal((prev) => ({ ...prev, open: false }));
      setSelectedVariantId(res.id);
      setVariantPriceInput(String(price));
      await loadAccounts();
    } catch (err) {
      haptic('error');
      showToast(err instanceof Error ? err.message : 'Gagal menambah varian');
    } finally {
      setSavingVariant(false);
    }
  };

  const handleDeleteVariant = async (variantId: string) => {
    try {
      await adminApi.deleteVariant(variantId);
      haptic('success');
      showToast('Varian dihapus');
      if (selectedVariantId === variantId) setSelectedVariantId('');
      await loadAccounts();
    } catch (err) {
      haptic('error');
      showToast(err instanceof Error ? err.message : 'Gagal menghapus varian');
    }
  };

  const allVariants = accounts.flatMap((a) =>
    a.variants.map((v) => ({
      ...v,
      label: `${a.name} · ${v.tier} (${v.durationMonths === 12 ? '1 Thn' : `${v.durationMonths} Bln`})`,
    }))
  );

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--ink)] flex justify-center">
      <div className="w-full max-w-3xl min-h-screen flex flex-col">
        {/* Header */}
        <header className="sticky top-0 z-20 px-4 py-3 flex items-center justify-between border-b border-[var(--line)] bg-[var(--header)]/95 backdrop-blur-md">
          <div className="flex items-center gap-2.5">
            <button
              onClick={onBack}
              className="w-8 h-8 rounded-xl border border-[var(--line)] bg-[var(--card)] flex items-center justify-center text-[var(--muted)] hover:text-[var(--ink)] active:scale-95 transition"
              aria-label="Kembali ke toko"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div>
              <div className="flex items-center gap-1.5 leading-none">
                <ShieldCheck className="w-4 h-4 text-[var(--accent)]" />
                <span className="text-sm font-bold">Admin Panel</span>
              </div>
              <span className="text-[11px] text-[var(--muted)]">Kelola stok, harga, order &amp; saldo</span>
            </div>
          </div>
          <button
            onClick={() => refreshTab(tab)}
            className="w-8 h-8 rounded-xl border border-[var(--line)] bg-[var(--card)] flex items-center justify-center text-[var(--muted)] active:scale-95 transition"
            aria-label="Muat ulang"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </header>

        <main className="flex-1 p-4 pb-12 space-y-4">
          {/* Tabs */}
          <div className="flex gap-1.5 overflow-x-auto no-scrollbar p-1 rounded-2xl border border-[var(--line)] bg-[var(--card)]">
            {(
              [
                { id: 'overview', label: 'Ringkasan' },
                { id: 'stock', label: 'Produk' },
                { id: 'ppob', label: 'PPOB' },
                { id: 'orders', label: 'Order' },
                { id: 'users', label: 'User' },
                { id: 'settings', label: 'Pengaturan' },
              ] as { id: AdminTab; label: string }[]
            ).map((t) => {
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  onClick={() => {
                    haptic('tap');
                    setTab(t.id);
                  }}
                  className={`shrink-0 flex-1 px-3 py-2 rounded-xl text-xs font-semibold transition ${
                    active ? 'bg-[var(--accent)] text-[var(--accent-ink)]' : 'text-[var(--muted)]'
                  }`}
                >
                  {t.label}
                </button>
              );
            })}
          </div>

          {/* Admin Secret Prompt (for browser login) */}
          {needsSecret && (
            <div className="rounded-2xl border border-[var(--accent-border)] bg-[var(--card)] p-4 space-y-3">
              <div className="flex items-center gap-2 text-sm font-bold">
                <KeyRound className="w-4 h-4 text-[var(--accent)]" />
                Masukkan Admin Secret
              </div>
              <p className="text-xs text-[var(--muted)]">
                Untuk membuka panel admin dari browser, masukkan nilai <code className="font-mono">ADMIN_SECRET</code>. Di dalam Telegram, admin dikenali otomatis lewat <code className="font-mono">ADMIN_TELEGRAM_IDS</code>.
              </p>
              <div className="flex gap-2">
                <input
                  type="password"
                  value={secretInput}
                  onChange={(e) => setSecretInput(e.target.value)}
                  placeholder="ADMIN_SECRET"
                  className="flex-1 px-3 py-2 rounded-xl border border-[var(--line)] bg-[var(--bg)] text-sm outline-none focus:border-[var(--accent-border)]"
                />
                <button
                  onClick={handleSubmitSecret}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-[var(--accent)] text-[var(--accent-ink)]"
                >
                  Masuk
                </button>
              </div>
            </div>
          )}

          {error && !needsSecret && (
            <div className="rounded-2xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-300">
              {error}
            </div>
          )}

          {/* TAB: OVERVIEW */}
          {!needsSecret && tab === 'overview' && stats && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-2xl border border-[var(--line)] bg-[var(--card)] p-3.5">
                  <div className="text-[11px] text-[var(--muted)]">Pendapatan</div>
                  <div className="text-base font-bold tabular-nums mt-1 text-[var(--accent)]">
                    {formatRp(stats.totalRevenue)}
                  </div>
                </div>
                <div className="rounded-2xl border border-[var(--line)] bg-[var(--card)] p-3.5">
                  <div className="text-[11px] text-[var(--muted)]">Order Sukses</div>
                  <div className="text-base font-bold tabular-nums mt-1">{stats.successOrders}</div>
                  <div className="text-[10px] text-[var(--muted)] mt-0.5">
                    {stats.pendingOrders} pending
                  </div>
                </div>
                <div className="rounded-2xl border border-[var(--line)] bg-[var(--card)] p-3.5">
                  <div className="text-[11px] text-[var(--muted)]">Stok Tersedia</div>
                  <div className="text-base font-bold tabular-nums mt-1">{stats.availableStock}</div>
                </div>
                <div className="rounded-2xl border border-[var(--line)] bg-[var(--card)] p-3.5">
                  <div className="text-[11px] text-[var(--muted)]">Total User</div>
                  <div className="text-base font-bold tabular-nums mt-1 flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-[var(--muted)]" />
                    {stats.totalUsers}
                  </div>
                </div>
              </div>

              {lowStock.length > 0 && (
                <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3.5 space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-amber-300">
                    <AlertTriangle className="w-4 h-4" />
                    Stok Menipis ({lowStock.length} varian)
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs">
                    {lowStock.map((it) => (
                      <button
                        key={it.variantId}
                        onClick={() => {
                          setSelectedVariantId(it.variantId);
                          setTab('stock');
                        }}
                        className="flex items-center justify-between px-2.5 py-1.5 rounded-xl bg-black/25 hover:bg-black/40 transition text-left"
                      >
                        <span className="truncate">
                          {it.productName} · {it.tier} ({it.durationMonths}b)
                        </span>
                        <span className="font-bold tabular-nums text-amber-300 shrink-0 ml-2">
                          {it.available}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="rounded-2xl border border-[var(--line)] bg-[var(--card)] p-3.5 space-y-2.5">
                <div className="text-xs font-bold">Order Terbaru</div>
                {recentOrders.length === 0 ? (
                  <div className="text-xs text-[var(--muted)] py-3 text-center">Belum ada order.</div>
                ) : (
                  <div className="divide-y divide-[var(--line)]">
                    {recentOrders.map((o) => (
                      <div key={o.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <div className="font-semibold truncate">{o.title}</div>
                          <div className="text-[11px] text-[var(--muted)] truncate">
                            {o.userName} · {o.id} · {formatShortTime(o.createdAt)}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="font-bold tabular-nums">{formatRp(o.price)}</div>
                          <div
                            className={`text-[10px] font-semibold ${
                              o.status === 'sukses'
                                ? 'text-emerald-400'
                                : o.status === 'gagal'
                                  ? 'text-red-400'
                                  : 'text-amber-400'
                            }`}
                          >
                            {o.status}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB: STOCK AKUN */}
          {!needsSecret && tab === 'stock' && (
            <div className="space-y-4">
              {/* Daftar Produk */}
              <div className="rounded-2xl border border-[var(--line)] bg-[var(--card)] p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold">Daftar Produk ({accounts.length})</div>
                    <div className="text-[11px] text-[var(--muted)]">
                      Tambah produk baru, ubah nama/gambar, atau kelola varian.
                    </div>
                  </div>
                  <button
                    onClick={openCreateProduct}
                    className="shrink-0 inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold bg-[var(--accent)] text-[var(--accent-ink)] active:scale-95 transition"
                  >
                    <Plus className="w-3.5 h-3.5" /> Produk
                  </button>
                </div>

                <div className="divide-y divide-[var(--line)]">
                  {accounts.map((p) => (
                    <div key={p.id} className="py-2.5 flex items-start justify-between gap-2.5 text-xs">
                      <div className="flex items-center gap-2.5 min-w-0">
                        {p.imageUrl ? (
                          <img
                            src={p.imageUrl}
                            alt={p.name}
                            className="w-9 h-9 rounded-xl object-cover border border-[var(--line)] shrink-0 bg-[var(--bg)]"
                          />
                        ) : (
                          <div
                            className="w-9 h-9 rounded-xl flex items-center justify-center font-bold text-xs text-white shrink-0"
                            style={{ backgroundColor: p.color }}
                          >
                            {p.badge}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="font-bold truncate">{p.name}</span>
                            {!p.active && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-red-500/15 text-red-400">
                                Off
                              </span>
                            )}
                            {p.featured && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[var(--accent-soft)] text-[var(--accent)]">
                                Terlaris
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-[var(--muted)] truncate">
                            {p.variants.length} varian · {p.tagline}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          onClick={() => openAddVariant(p)}
                          className="px-2 py-1.5 rounded-lg text-[11px] font-semibold bg-white/5 hover:bg-white/10"
                        >
                          + Varian
                        </button>
                        <button
                          onClick={() => openEditProduct(p)}
                          className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-[var(--muted)] hover:text-[var(--ink)]"
                          aria-label={`Edit ${p.name}`}
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-2xl border border-[var(--line)] bg-[var(--card)] p-3.5 space-y-3">
                <div className="text-xs font-bold">Pilih Varian untuk Harga &amp; Stok</div>
                <select
                  value={selectedVariantId}
                  onChange={(e) => handleSelectVariant(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-[var(--line)] bg-[var(--bg)] text-sm outline-none"
                >
                  {allVariants.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.label} — Stok {v.available} ({formatRp(v.price)})
                    </option>
                  ))}
                </select>

                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    value={variantPriceInput}
                    onChange={(e) => setVariantPriceInput(e.target.value)}
                    placeholder="Harga jual"
                    className="flex-1 px-3 py-2 rounded-xl border border-[var(--line)] bg-[var(--bg)] text-sm tabular-nums outline-none"
                  />
                  <button
                    onClick={handleSaveVariantPrice}
                    className="px-4 py-2 rounded-xl text-xs font-bold bg-[var(--accent)] text-[var(--accent-ink)]"
                  >
                    Simpan Harga
                  </button>
                  {selectedVariantId && (
                    <button
                      onClick={() => handleDeleteVariant(selectedVariantId)}
                      className="p-2 rounded-xl bg-red-500/15 text-red-400 hover:bg-red-500/25"
                      title="Hapus varian (jika belum ada stok terjual)"
                      aria-label="Hapus varian"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              <div className="rounded-2xl border border-[var(--line)] bg-[var(--card)] p-3.5 space-y-2.5">
                <div className="flex items-center gap-1.5 text-xs font-bold">
                  <PackagePlus className="w-4 h-4 text-[var(--accent)]" />
                  Tambah Stok (Bulk)
                </div>
                <p className="text-[11px] text-[var(--muted)]">
                  Satu akun per baris dengan format: <code className="font-mono">email|password|catatan_opsional</code>
                </p>
                <textarea
                  rows={4}
                  value={bulkText}
                  onChange={(e) => setBulkText(e.target.value)}
                  placeholder={'akun1@mail.com|Pass#123|Profil 1 PIN 1111\nakun2@mail.com|Pass#456|Profil 2 PIN 2222'}
                  className="w-full px-3 py-2 rounded-xl border border-[var(--line)] bg-[var(--bg)] text-xs font-mono outline-none focus:border-[var(--accent-border)]"
                />
                <button
                  onClick={handleAddBulkStock}
                  className="w-full py-2.5 rounded-xl text-xs font-bold bg-[var(--accent)] text-[var(--accent-ink)]"
                >
                  Simpan Stok ke D1
                </button>
              </div>

              <div className="rounded-2xl border border-[var(--line)] bg-[var(--card)] p-3.5 space-y-2">
                <div className="text-xs font-bold">Daftar Stok ({stockRows.length})</div>
                {stockRows.length === 0 ? (
                  <div className="text-xs text-[var(--muted)] py-3 text-center">Belum ada stok pada varian ini.</div>
                ) : (
                  <div className="divide-y divide-[var(--line)]">
                    {stockRows.map((s) => (
                      <div key={s.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <div className="font-mono font-semibold truncate">{s.email}</div>
                          <div className="text-[11px] text-[var(--muted)] truncate">
                            {s.pass} {s.note ? `· ${s.note}` : ''}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                              s.isSold ? 'bg-white/5 text-[var(--muted)]' : 'bg-emerald-500/15 text-emerald-400'
                            }`}
                          >
                            {s.isSold ? 'Terjual' : 'Ready'}
                          </span>
                          {!s.isSold && (
                            <button
                              onClick={() => handleDeleteStock(s.id)}
                              className="p-1.5 rounded-lg text-red-400 hover:bg-red-500/10"
                              aria-label="Hapus stok"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB: PPOB */}
          {!needsSecret && tab === 'ppob' && (
            <div className="space-y-3">
              <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
                {['all', 'pulsa', 'data', 'pln', 'ewallet'].map((cat) => {
                  const active = ppobCatFilter === cat;
                  return (
                    <button
                      key={cat}
                      onClick={() => setPpobCatFilter(cat)}
                      className={`px-3 py-1.5 rounded-full text-xs font-semibold border capitalize ${
                        active
                          ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent)]'
                          : 'bg-[var(--card)] border-[var(--line)] text-[var(--muted)]'
                      }`}
                    >
                      {cat === 'all' ? 'Semua' : cat}
                    </button>
                  );
                })}
              </div>

              <div className="space-y-2.5">
                {ppobList
                  .filter((p) => ppobCatFilter === 'all' || p.category === ppobCatFilter)
                  .map((p) => (
                    <div
                      key={p.id}
                      className="rounded-2xl border border-[var(--line)] bg-[var(--card)] p-3.5 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-sm font-bold">
                            {p.category.toUpperCase()} · {p.label}
                          </div>
                          <div className="text-[11px] text-[var(--muted)]">
                            SKU: <span className="font-mono">{p.skuCode}</span> · {p.sublabel}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            onClick={() => handleUpdatePpob(p, { hot: !p.hot })}
                            className={`px-2 py-0.5 rounded-lg text-[10px] font-bold border ${
                              p.hot
                                ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent)]'
                                : 'bg-[var(--bg)] border-[var(--line)] text-[var(--muted)]'
                            }`}
                          >
                            Populer
                          </button>
                          <button
                            onClick={() => handleUpdatePpob(p, { active: !p.active })}
                            className={`px-2 py-0.5 rounded-lg text-[10px] font-bold ${
                              p.active ? 'bg-emerald-500/15 text-emerald-400' : 'bg-red-500/15 text-red-400'
                            }`}
                          >
                            {p.active ? 'Aktif' : 'Off'}
                          </button>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          value={ppobDraftPrices[p.id] ?? String(p.price)}
                          onChange={(e) =>
                            setPpobDraftPrices((prev) => ({ ...prev, [p.id]: e.target.value }))
                          }
                          className="flex-1 px-3 py-1.5 rounded-xl border border-[var(--line)] bg-[var(--bg)] text-xs tabular-nums outline-none"
                        />
                        <button
                          onClick={() => handleUpdatePpob(p, { price: Number(ppobDraftPrices[p.id]) })}
                          className="px-3 py-1.5 rounded-xl text-xs font-bold bg-[var(--accent)] text-[var(--accent-ink)]"
                        >
                          Simpan
                        </button>
                      </div>
                    </div>
                  ))}
              </div>
            </div>
          )}

          {/* TAB: ORDERS */}
          {!needsSecret && tab === 'orders' && (
            <div className="space-y-3">
              <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
                {['semua', 'menunggu_bayar', 'diproses', 'sukses', 'gagal'].map((st) => {
                  const active = orderStatusFilter === st;
                  return (
                    <button
                      key={st}
                      onClick={() => {
                        setOrderStatusFilter(st);
                        loadOrders(st);
                      }}
                      className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold border ${
                        active
                          ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent)]'
                          : 'bg-[var(--card)] border-[var(--line)] text-[var(--muted)]'
                      }`}
                    >
                      {st.replace('_', ' ')}
                    </button>
                  );
                })}
              </div>

              <div className="space-y-2.5">
                {orders.map((o) => (
                  <div
                    key={o.id}
                    className="rounded-2xl border border-[var(--line)] bg-[var(--card)] p-3.5 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-bold truncate">{o.title}</div>
                      <div className="text-[11px] text-[var(--muted)] truncate">
                        {o.userName} ({o.userId}) · {o.target}
                      </div>
                      <div className="text-[11px] text-[var(--muted)] tabular-nums mt-0.5">
                        {o.id} · {formatRp(o.price)}
                      </div>
                    </div>
                    <button
                      onClick={() => openEditOrder(o)}
                      className="shrink-0 px-3 py-1.5 rounded-xl font-semibold bg-white/10 hover:bg-white/15"
                    >
                      Kelola
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB: USERS */}
          {!needsSecret && tab === 'users' && (
            <div className="space-y-2.5">
              {users.map((u) => (
                <div
                  key={u.id}
                  className="rounded-2xl border border-[var(--line)] bg-[var(--card)] p-3.5 space-y-2.5 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-bold">
                        {u.firstName} {u.username ? <span className="text-[var(--muted)]">@{u.username}</span> : null}
                      </div>
                      <div className="text-[11px] text-[var(--muted)] tabular-nums">
                        ID: {u.id} · {u.orderCount} order
                      </div>
                    </div>
                    <div className="font-bold tabular-nums text-sm text-[var(--accent)]">
                      {formatRp(u.balance)}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      placeholder="Nominal (mis. 50000)"
                      value={balanceDeltas[u.id] || ''}
                      onChange={(e) =>
                        setBalanceDeltas((prev) => ({ ...prev, [u.id]: e.target.value }))
                      }
                      className="flex-1 px-3 py-1.5 rounded-xl border border-[var(--line)] bg-[var(--bg)] text-xs tabular-nums outline-none"
                    />
                    <button
                      onClick={() => handleAdjustBalance(u.id, 1)}
                      className="px-3 py-1.5 rounded-xl font-bold bg-emerald-500/20 text-emerald-300"
                    >
                      + Tambah
                    </button>
                    <button
                      onClick={() => handleAdjustBalance(u.id, -1)}
                      className="px-3 py-1.5 rounded-xl font-bold bg-red-500/20 text-red-300"
                    >
                      - Kurangi
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* TAB: PENGATURAN TOKO */}
          {!needsSecret && tab === 'settings' && (
            <div className="rounded-2xl border border-[var(--line)] bg-[var(--card)] p-4 space-y-4">
              <div className="flex items-center gap-2">
                <Store className="w-4 h-4 text-[var(--accent)]" />
                <div>
                  <div className="text-sm font-bold">Pengaturan Toko</div>
                  <div className="text-[11px] text-[var(--muted)]">
                    Perubahan otomatis tampil di Mini App dan sapaan bot Telegram.
                  </div>
                </div>
              </div>

              <div className="space-y-3 text-xs">
                <div>
                  <label className="block text-[var(--muted)] mb-1 font-medium">Nama Toko</label>
                  <input
                    type="text"
                    maxLength={40}
                    value={settingsDraft.name}
                    onChange={(e) => setSettingsDraft((prev) => ({ ...prev, name: e.target.value }))}
                    placeholder="Contoh: KimStore"
                    className="w-full px-3 py-2.5 rounded-xl border border-[var(--line)] bg-[var(--bg)] text-sm outline-none focus:border-[var(--accent-border)]"
                  />
                </div>

                <div>
                  <label className="block text-[var(--muted)] mb-1 font-medium">Tagline / Subjudul</label>
                  <input
                    type="text"
                    maxLength={80}
                    value={settingsDraft.tagline}
                    onChange={(e) => setSettingsDraft((prev) => ({ ...prev, tagline: e.target.value }))}
                    placeholder="Contoh: Akun Premium & PPOB"
                    className="w-full px-3 py-2.5 rounded-xl border border-[var(--line)] bg-[var(--bg)] text-sm outline-none focus:border-[var(--accent-border)]"
                  />
                </div>

                <div>
                  <label className="block text-[var(--muted)] mb-1 font-medium">
                    Username CS Telegram <span className="opacity-70">(opsional)</span>
                  </label>
                  <input
                    type="text"
                    maxLength={40}
                    value={settingsDraft.supportUsername}
                    onChange={(e) =>
                      setSettingsDraft((prev) => ({ ...prev, supportUsername: e.target.value.replace(/^@+/, '') }))
                    }
                    placeholder="Tanpa @, mis. kimstore_cs"
                    className="w-full px-3 py-2.5 rounded-xl border border-[var(--line)] bg-[var(--bg)] text-sm outline-none focus:border-[var(--accent-border)]"
                  />
                </div>

                <div>
                  <label className="block text-[var(--muted)] mb-1 font-medium">
                    Banner Pengumuman <span className="opacity-70">(opsional)</span>
                  </label>
                  <textarea
                    rows={3}
                    maxLength={200}
                    value={settingsDraft.announcement}
                    onChange={(e) => setSettingsDraft((prev) => ({ ...prev, announcement: e.target.value }))}
                    placeholder="Kosongkan jika tidak ingin menampilkan banner di toko."
                    className="w-full px-3 py-2 rounded-xl border border-[var(--line)] bg-[var(--bg)] text-sm outline-none focus:border-[var(--accent-border)]"
                  />
                </div>
              </div>

              <button
                disabled={savingSettings}
                onClick={handleSaveSettings}
                className="w-full py-2.5 rounded-xl text-xs font-bold bg-[var(--accent)] text-[var(--accent-ink)] disabled:opacity-50 active:scale-[0.98] transition"
              >
                {savingSettings ? 'Menyimpan...' : 'Simpan Pengaturan'}
              </button>
            </div>
          )}
        </main>

        {/* Order Edit Sheet */}
        {editingOrder && (
          <div
            onClick={(e) => {
              if (e.target === e.currentTarget) setEditingOrder(null);
            }}
            className="fixed inset-0 z-40 flex items-end justify-center bg-black/65 backdrop-blur-xs"
          >
            <div className="w-full max-w-lg rounded-t-[26px] border-t border-[var(--line)] bg-[var(--card)] p-4 pb-7 space-y-3 anim-sheet">
              <div className="w-10 h-1 rounded-full bg-white/15 mx-auto" />
              <div>
                <div className="text-[11px] text-[var(--muted)]">{editingOrder.id}</div>
                <h3 className="text-base font-bold">{editingOrder.title}</h3>
              </div>

              <div>
                <label className="text-xs text-[var(--muted)] block mb-1">Status</label>
                <select
                  value={orderStatusDraft}
                  onChange={(e) => setOrderStatusDraft(e.target.value as OrderItem['status'])}
                  className="w-full px-3 py-2 rounded-xl border border-[var(--line)] bg-[var(--bg)] text-sm outline-none"
                >
                  <option value="menunggu_bayar">menunggu_bayar</option>
                  <option value="diproses">diproses</option>
                  <option value="sukses">sukses</option>
                  <option value="gagal">gagal</option>
                </select>
              </div>

              <div>
                <label className="text-xs text-[var(--muted)] block mb-1">
                  Data Produk (JSON: email/pass/token/sn)
                </label>
                <textarea
                  rows={4}
                  value={orderSecretDraft}
                  onChange={(e) => setOrderSecretDraft(e.target.value)}
                  placeholder='{"email":"a@b.com","pass":"123"}'
                  className="w-full px-3 py-2 rounded-xl border border-[var(--line)] bg-[var(--bg)] text-xs font-mono outline-none"
                />
              </div>

              <label className="flex items-center gap-2 text-xs text-[var(--muted)]">
                <input
                  type="checkbox"
                  checked={notifyBuyer}
                  onChange={(e) => setNotifyBuyer(e.target.checked)}
                  className="accent-[var(--accent)]"
                />
                <Send className="w-3.5 h-3.5" /> Kirim ulang struk ke chat Telegram pembeli
              </label>

              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  onClick={() => setEditingOrder(null)}
                  className="py-2.5 rounded-xl text-xs font-bold bg-white/10"
                >
                  Batal
                </button>
                <button
                  onClick={handleSaveOrder}
                  className="py-2.5 rounded-xl text-xs font-bold bg-[var(--accent)] text-[var(--accent-ink)]"
                >
                  Simpan
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Product Create/Edit Sheet */}
        {productModal.open && (
          <div
            onClick={(e) => {
              if (e.target === e.currentTarget) setProductModal((prev) => ({ ...prev, open: false }));
            }}
            className="fixed inset-0 z-40 flex items-end justify-center bg-black/65 backdrop-blur-xs"
          >
            <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto no-scrollbar rounded-t-[26px] border-t border-[var(--line)] bg-[var(--card)] p-4 pb-7 space-y-3 anim-sheet">
              <div className="w-10 h-1 rounded-full bg-white/15 mx-auto" />
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold">
                  {productModal.editingId ? 'Edit Produk' : 'Tambah Produk Baru'}
                </h3>
                {productModal.imageUrl ? (
                  <img
                    src={productModal.imageUrl}
                    alt="Preview"
                    className="w-10 h-10 rounded-xl object-cover border border-[var(--line)] bg-[var(--bg)]"
                  />
                ) : (
                  <div
                    className="w-10 h-10 rounded-xl flex items-center justify-center font-bold text-xs text-white"
                    style={{ backgroundColor: productModal.color || '#10A37F' }}
                  >
                    {(productModal.badge || productModal.name.slice(0, 2) || 'P').toUpperCase()}
                  </div>
                )}
              </div>

              <div className="space-y-2.5 text-xs">
                <div>
                  <label className="text-[var(--muted)] block mb-1">Nama Produk</label>
                  <input
                    type="text"
                    value={productModal.name}
                    onChange={(e) => setProductModal((prev) => ({ ...prev, name: e.target.value }))}
                    placeholder="Contoh: Akun Muse"
                    className="w-full px-3 py-2 rounded-xl border border-[var(--line)] bg-[var(--bg)] text-sm outline-none focus:border-[var(--accent-border)]"
                  />
                </div>

                <div>
                  <label className="text-[var(--muted)] block mb-1">Tagline Singkat</label>
                  <input
                    type="text"
                    value={productModal.tagline}
                    onChange={(e) => setProductModal((prev) => ({ ...prev, tagline: e.target.value }))}
                    placeholder="Contoh: Pro Plan · 1 Bulan"
                    className="w-full px-3 py-2 rounded-xl border border-[var(--line)] bg-[var(--bg)] text-sm outline-none focus:border-[var(--accent-border)]"
                  />
                </div>

                <div>
                  <label className="text-[var(--muted)] block mb-1">
                    URL Gambar <span className="opacity-70">(opsional, fallback ke badge warna)</span>
                  </label>
                  <input
                    type="url"
                    value={productModal.imageUrl}
                    onChange={(e) => setProductModal((prev) => ({ ...prev, imageUrl: e.target.value }))}
                    placeholder="https://example.com/logo.png"
                    className="w-full px-3 py-2 rounded-xl border border-[var(--line)] bg-[var(--bg)] text-sm outline-none focus:border-[var(--accent-border)]"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[var(--muted)] block mb-1">Badge (1–3 huruf)</label>
                    <input
                      type="text"
                      maxLength={3}
                      value={productModal.badge}
                      onChange={(e) => setProductModal((prev) => ({ ...prev, badge: e.target.value }))}
                      placeholder="MU"
                      className="w-full px-3 py-2 rounded-xl border border-[var(--line)] bg-[var(--bg)] text-sm uppercase outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-[var(--muted)] block mb-1">Urutan Tampil</label>
                    <input
                      type="number"
                      value={productModal.sortOrder}
                      onChange={(e) => setProductModal((prev) => ({ ...prev, sortOrder: e.target.value }))}
                      className="w-full px-3 py-2 rounded-xl border border-[var(--line)] bg-[var(--bg)] text-sm tabular-nums outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-[var(--muted)] block mb-1">Warna Badge</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={productModal.color}
                      onChange={(e) => setProductModal((prev) => ({ ...prev, color: e.target.value }))}
                      className="w-10 h-9 rounded-lg border border-[var(--line)] bg-[var(--bg)] p-0.5 cursor-pointer"
                    />
                    <div className="flex gap-1.5 flex-wrap">
                      {['#10A37F', '#E50914', '#1DB954', '#00C4CC', '#6366F1', '#F59E0B', '#EC4899'].map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          onClick={() => setProductModal((prev) => ({ ...prev, color: hex }))}
                          className={`w-6 h-6 rounded-full border ${
                            productModal.color.toLowerCase() === hex.toLowerCase()
                              ? 'border-white scale-110'
                              : 'border-white/20'
                          }`}
                          style={{ backgroundColor: hex }}
                          aria-label={hex}
                        />
                      ))}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[var(--muted)] block mb-1">Garansi</label>
                    <input
                      type="text"
                      value={productModal.warranty}
                      onChange={(e) => setProductModal((prev) => ({ ...prev, warranty: e.target.value }))}
                      placeholder="Full Garansi"
                      className="w-full px-3 py-2 rounded-xl border border-[var(--line)] bg-[var(--bg)] text-sm outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-[var(--muted)] block mb-1">Pengiriman</label>
                    <input
                      type="text"
                      value={productModal.delivery}
                      onChange={(e) => setProductModal((prev) => ({ ...prev, delivery: e.target.value }))}
                      placeholder="Instant"
                      className="w-full px-3 py-2 rounded-xl border border-[var(--line)] bg-[var(--bg)] text-sm outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-[var(--muted)] block mb-1">Catatan Produk (opsional)</label>
                  <input
                    type="text"
                    value={productModal.note}
                    onChange={(e) => setProductModal((prev) => ({ ...prev, note: e.target.value }))}
                    placeholder="Contoh: Login via email & password"
                    className="w-full px-3 py-2 rounded-xl border border-[var(--line)] bg-[var(--bg)] text-sm outline-none"
                  />
                </div>

                <div className="flex items-center gap-4 pt-1">
                  <label className="flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={productModal.active}
                      onChange={(e) => setProductModal((prev) => ({ ...prev, active: e.target.checked }))}
                      className="accent-[var(--accent)]"
                    />
                    Aktif di toko
                  </label>
                  <label className="flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={productModal.featured}
                      onChange={(e) => setProductModal((prev) => ({ ...prev, featured: e.target.checked }))}
                      className="accent-[var(--accent)]"
                    />
                    Sorot Terlaris
                  </label>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  onClick={() => setProductModal((prev) => ({ ...prev, open: false }))}
                  className="py-2.5 rounded-xl text-xs font-bold bg-white/10"
                >
                  Batal
                </button>
                <button
                  disabled={savingProduct}
                  onClick={handleSaveProduct}
                  className="py-2.5 rounded-xl text-xs font-bold bg-[var(--accent)] text-[var(--accent-ink)] disabled:opacity-50"
                >
                  {savingProduct ? 'Menyimpan...' : 'Simpan Produk'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Add Variant Sheet */}
        {variantModal.open && (
          <div
            onClick={(e) => {
              if (e.target === e.currentTarget) setVariantModal((prev) => ({ ...prev, open: false }));
            }}
            className="fixed inset-0 z-40 flex items-end justify-center bg-black/65 backdrop-blur-xs"
          >
            <div className="w-full max-w-lg rounded-t-[26px] border-t border-[var(--line)] bg-[var(--card)] p-4 pb-7 space-y-3 anim-sheet">
              <div className="w-10 h-1 rounded-full bg-white/15 mx-auto" />
              <div>
                <div className="text-[11px] text-[var(--muted)]">Tambah Varian</div>
                <h3 className="text-base font-bold">{variantModal.productName}</h3>
              </div>

              <div className="space-y-3 text-xs">
                <div>
                  <label className="text-[var(--muted)] block mb-1">Tipe</label>
                  <div className="grid grid-cols-2 gap-2">
                    {(['Sharing', 'Private'] as const).map((tier) => (
                      <button
                        key={tier}
                        type="button"
                        onClick={() => setVariantModal((prev) => ({ ...prev, tier }))}
                        className={`py-2 rounded-xl font-semibold border transition ${
                          variantModal.tier === tier
                            ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent)]'
                            : 'bg-[var(--bg)] border-[var(--line)]'
                        }`}
                      >
                        {tier}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="text-[var(--muted)] block mb-1">Durasi</label>
                  <div className="grid grid-cols-4 gap-2">
                    {[
                      { m: 1, label: '1 Bln' },
                      { m: 3, label: '3 Bln' },
                      { m: 6, label: '6 Bln' },
                      { m: 12, label: '1 Thn' },
                    ].map((d) => (
                      <button
                        key={d.m}
                        type="button"
                        onClick={() => setVariantModal((prev) => ({ ...prev, durationMonths: d.m }))}
                        className={`py-2 rounded-xl font-semibold border transition ${
                          variantModal.durationMonths === d.m
                            ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent)]'
                            : 'bg-[var(--bg)] border-[var(--line)]'
                        }`}
                      >
                        {d.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="text-[var(--muted)] block mb-1">Harga Jual (Rp)</label>
                  <input
                    type="number"
                    value={variantModal.price}
                    onChange={(e) => setVariantModal((prev) => ({ ...prev, price: e.target.value }))}
                    placeholder="25000"
                    className="w-full px-3 py-2 rounded-xl border border-[var(--line)] bg-[var(--bg)] text-sm tabular-nums outline-none focus:border-[var(--accent-border)]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  onClick={() => setVariantModal((prev) => ({ ...prev, open: false }))}
                  className="py-2.5 rounded-xl text-xs font-bold bg-white/10"
                >
                  Batal
                </button>
                <button
                  disabled={savingVariant}
                  onClick={handleSaveVariant}
                  className="py-2.5 rounded-xl text-xs font-bold bg-[var(--accent)] text-[var(--accent-ink)] disabled:opacity-50"
                >
                  {savingVariant ? 'Menyimpan...' : 'Tambah Varian'}
                </button>
              </div>
            </div>
          </div>
        )}

        {toast && (
          <div className="fixed left-1/2 -translate-x-1/2 bottom-6 z-50 px-4 py-2 rounded-full text-xs font-bold bg-[var(--accent)] text-[var(--accent-ink)] shadow-lg whitespace-nowrap">
            {toast}
          </div>
        )}
      </div>
    </div>
  );
}
