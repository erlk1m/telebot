import { useEffect, useMemo, useState } from 'react';
import {
  BadgeCheck,
  Check,
  Copy,
  Megaphone,
  MessageCircle,
  RefreshCw,
  Search,
  Shield,
  ShieldCheck,
  Sparkles,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import AdminPanel from './components/AdminPanel';
import { api } from './lib/api';
import { detectOperator, formatRp, formatShortTime } from './lib/format';
import { haptic } from './lib/telegram';
import type {
  AccountProduct,
  AccountVariant,
  OrderItem,
  PpobCategory,
  PpobProduct,
  QrisInvoice,
  StoreSettings,
  UserProfile,
} from './types';

type Tab = 'akun' | 'ppob' | 'riwayat';

const PPOB_CATS: { id: PpobCategory; label: string }[] = [
  { id: 'pulsa', label: 'Pulsa' },
  { id: 'data', label: 'Paket Data' },
  { id: 'pln', label: 'Token PLN' },
  { id: 'ewallet', label: 'E-Wallet' },
];

type SheetState =
  | { kind: 'none' }
  | { kind: 'account'; product: AccountProduct }
  | { kind: 'ppob'; product: PpobProduct }
  | { kind: 'topup' }
  | { kind: 'qris'; title: string; amount: number; invoice: QrisInvoice; orderId?: string; topupId?: string }
  | { kind: 'order'; order: OrderItem };

function ProductThumb({
  product,
  sizeClass,
}: {
  product: Pick<AccountProduct, 'name' | 'badge' | 'color' | 'imageUrl'>;
  sizeClass: string;
}) {
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [product.imageUrl]);

  if (product.imageUrl && !imgError) {
    return (
      <img
        src={product.imageUrl}
        alt={product.name}
        onError={() => setImgError(true)}
        className={`${sizeClass} object-cover shrink-0 border border-[var(--line)] bg-[var(--bg)]`}
      />
    );
  }

  return (
    <div
      className={`${sizeClass} flex items-center justify-center font-bold text-white shrink-0`}
      style={{ backgroundColor: product.color }}
    >
      {product.badge}
    </div>
  );
}

export default function App() {
  const [view, setView] = useState<'store' | 'admin'>(() => {
    const path = window.location.pathname;
    const params = new URLSearchParams(window.location.search);
    return path === '/admin' || params.get('view') === 'admin' ? 'admin' : 'store';
  });
  const [isAdmin, setIsAdmin] = useState(false);
  const [tab, setTab] = useState<Tab>('akun');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [user, setUser] = useState<UserProfile | null>(null);
  const [store, setStore] = useState<StoreSettings>({
    name: 'NusaVault',
    tagline: 'Akun Premium & PPOB',
    supportUsername: '',
    announcement: '',
  });
  const [accounts, setAccounts] = useState<AccountProduct[]>([]);
  const [ppob, setPpob] = useState<PpobProduct[]>([]);
  const [orders, setOrders] = useState<OrderItem[]>([]);

  const [ppobCat, setPpobCat] = useState<PpobCategory>('pulsa');
  const [ppobTarget, setPpobTarget] = useState('081234567890');
  const [historyFilter, setHistoryFilter] = useState<'semua' | 'sukses' | 'diproses'>('semua');

  const [sheet, setSheet] = useState<SheetState>({ kind: 'none' });
  const [selectedTier, setSelectedTier] = useState<'Sharing' | 'Private'>('Sharing');
  const [selectedVariantId, setSelectedVariantId] = useState<string>('');
  const [payMethod, setPayMethod] = useState<'saldo' | 'qris'>('saldo');
  const [orderNote, setOrderNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 2200);
  };

  const copyText = (value: string, label: string) => {
    navigator.clipboard?.writeText(value).catch(() => {});
    haptic('success');
    showToast(`${label} disalin`);
  };

  const loadAll = async () => {
    setLoading(true);
    setError(null);
    try {
      const [catRes, meRes, ordRes] = await Promise.all([
        api.getCatalog(),
        api.getMe(),
        api.getOrders(),
      ]);
      if (catRes.store) {
        setStore(catRes.store);
        document.title = `${catRes.store.name} — ${catRes.store.tagline}`;
      }
      setAccounts(catRes.accounts);
      setPpob(catRes.ppob);
      setUser(meRes.user);
      setIsAdmin(Boolean(meRes.isAdmin));
      setOrders(ordRes.orders);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const filteredAccounts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return accounts.filter(
      (a) => !q || a.name.toLowerCase().includes(q) || a.tagline.toLowerCase().includes(q)
    );
  }, [accounts, search]);

  const filteredPpob = useMemo(() => {
    const q = search.trim().toLowerCase();
    return ppob.filter(
      (p) => p.category === ppobCat && (!q || p.label.toLowerCase().includes(q) || p.sublabel.toLowerCase().includes(q))
    );
  }, [ppob, ppobCat, search]);

  const filteredOrders = useMemo(() => {
    return orders.filter((o) =>
      historyFilter === 'semua'
        ? true
        : historyFilter === 'sukses'
          ? o.status === 'sukses'
          : o.status === 'diproses' || o.status === 'menunggu_bayar'
    );
  }, [orders, historyFilter]);

  const detectedOp = useMemo(() => {
    if (ppobCat !== 'pulsa' && ppobCat !== 'data') return null;
    return detectOperator(ppobTarget);
  }, [ppobCat, ppobTarget]);

  const openAccountSheet = (product: AccountProduct) => {
    haptic('tap');
    const first = product.variants[0];
    setSelectedTier(first?.tier || 'Sharing');
    setSelectedVariantId(first?.id || '');
    setPayMethod('saldo');
    setOrderNote('');
    setSheet({ kind: 'account', product });
  };

  const openPpobSheet = (product: PpobProduct) => {
    haptic('tap');
    if (ppobTarget.replace(/\D/g, '').length < 8) {
      showToast('Masukkan nomor tujuan yang valid');
      return;
    }
    setPayMethod('saldo');
    setSheet({ kind: 'ppob', product });
  };

  const handlePayAccount = async (product: AccountProduct) => {
    const variant: AccountVariant | undefined = product.variants.find((v) => v.id === selectedVariantId);
    if (!variant) return;
    setSubmitting(true);
    try {
      const res = await api.createAccountOrder({
        variantId: variant.id,
        paymentMethod: payMethod,
        note: orderNote.trim() || undefined,
      });
      haptic('success');
      if (res.qris) {
        setSheet({
          kind: 'qris',
          title: res.order.title,
          amount: res.order.price,
          invoice: res.qris,
          orderId: res.order.id,
        });
      } else {
        await loadAll();
        setSheet({ kind: 'order', order: res.order });
        showToast('Pembelian berhasil · Struk dikirim ke chat');
      }
    } catch (err) {
      haptic('error');
      showToast(err instanceof Error ? err.message : 'Gagal membuat pesanan');
    } finally {
      setSubmitting(false);
    }
  };

  const handlePayPpob = async (product: PpobProduct) => {
    setSubmitting(true);
    try {
      const res = await api.createPpobOrder({
        productId: product.id,
        target: ppobTarget.trim(),
        paymentMethod: payMethod,
      });
      haptic('success');
      if (res.qris) {
        setSheet({
          kind: 'qris',
          title: res.order.title,
          amount: res.order.price,
          invoice: res.qris,
          orderId: res.order.id,
        });
      } else {
        await loadAll();
        setSheet({ kind: 'order', order: res.order });
        showToast('Transaksi diproses · Struk dikirim ke chat');
      }
    } catch (err) {
      haptic('error');
      showToast(err instanceof Error ? err.message : 'Gagal memproses PPOB');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateTopup = async (amount: number) => {
    setSubmitting(true);
    try {
      const res = await api.createTopup(amount);
      haptic('tap');
      setSheet({
        kind: 'qris',
        title: `Top Up Saldo ${store.name}`,
        amount: res.amount,
        invoice: res.qris,
        topupId: res.topupId,
      });
    } catch (err) {
      haptic('error');
      showToast(err instanceof Error ? err.message : 'Gagal membuat QRIS');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSimulateQris = async () => {
    if (sheet.kind !== 'qris') return;
    setSubmitting(true);
    try {
      if (sheet.orderId) {
        const res = await api.mockPayOrder(sheet.orderId);
        await loadAll();
        haptic('success');
        setSheet({ kind: 'order', order: res.order });
        showToast('QRIS lunas · Struk dikirim ke chat');
      } else if (sheet.topupId) {
        await api.mockPayTopup(sheet.topupId);
        await loadAll();
        haptic('success');
        setSheet({ kind: 'none' });
        showToast('Saldo berhasil ditambahkan');
      }
    } catch (err) {
      haptic('error');
      showToast(err instanceof Error ? err.message : 'Gagal simulasi bayar');
    } finally {
      setSubmitting(false);
    }
  };

  if (view === 'admin') {
    return (
      <AdminPanel
        onBack={() => {
          setView('store');
          if (window.location.pathname === '/admin') {
            window.history.replaceState({}, '', '/');
          }
          loadAll();
        }}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--ink)] flex justify-center">
      <div className="w-full max-w-[430px] min-h-screen flex flex-col relative">
        {/* Sticky Top Header */}
        <header className="sticky top-0 z-20 px-4 py-3 flex items-center justify-between border-b border-[var(--line)] bg-[var(--header)]/95 backdrop-blur-md">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-xl flex items-center justify-center bg-[var(--accent)] text-[var(--accent-ink)]">
              <Zap className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-1 leading-none">
                <span className="text-sm font-bold tracking-tight">{store.name}</span>
                <BadgeCheck className="w-3.5 h-3.5 text-[var(--accent)]" />
              </div>
              <span className="text-[11px] text-[var(--muted)]">{store.tagline}</span>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            {store.supportUsername && (
              <a
                href={`https://t.me/${encodeURIComponent(store.supportUsername)}`}
                target="_blank"
                rel="noreferrer"
                className="w-8 h-8 rounded-xl border border-[var(--line)] bg-[var(--card)] flex items-center justify-center text-[var(--muted)] hover:text-[var(--ink)] active:scale-95 transition"
                aria-label="Hubungi CS"
                title={`CS @${store.supportUsername}`}
              >
                <MessageCircle className="w-3.5 h-3.5" />
              </a>
            )}
            {isAdmin && (
              <button
                onClick={() => {
                  haptic('tap');
                  setView('admin');
                }}
                className="h-8 px-2.5 rounded-xl border border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)] flex items-center gap-1 text-xs font-semibold active:scale-95 transition"
              >
                <Shield className="w-3.5 h-3.5" /> Admin
              </button>
            )}
            <button
              onClick={() => {
                haptic('tap');
                loadAll();
              }}
              className="w-8 h-8 rounded-xl border border-[var(--line)] bg-[var(--card)] flex items-center justify-center text-[var(--muted)] active:scale-95 transition"
              aria-label="Muat ulang"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </header>

        {/* Main Content */}
        <main className="flex-1 px-4 pt-4 pb-10 space-y-4">
          {store.announcement && (
            <div className="rounded-2xl border border-[var(--accent-border)] bg-[var(--accent-soft)] px-3.5 py-2.5 flex items-start gap-2.5 text-xs">
              <Megaphone className="w-4 h-4 text-[var(--accent)] shrink-0 mt-0.5" />
              <span className="leading-relaxed text-[var(--ink)]">{store.announcement}</span>
            </div>
          )}

          {/* Wallet Bar */}
          <div className="rounded-2xl border border-[var(--line)] bg-[var(--card)] p-3.5 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs text-[var(--muted)]">
                <Wallet className="w-3.5 h-3.5" />
                <span className="truncate">Saldo {user?.first_name || store.name}</span>
              </div>
              <div className="text-xl font-bold tracking-tight tabular-nums mt-0.5">
                {user ? formatRp(user.balance) : '—'}
              </div>
            </div>
            <button
              onClick={() => {
                haptic('tap');
                setSheet({ kind: 'topup' });
              }}
              className="shrink-0 px-3.5 py-2 rounded-xl text-xs font-bold bg-[var(--accent)] text-[var(--accent-ink)] active:scale-95 transition"
            >
              + Top Up
            </button>
          </div>

          {/* Search */}
          <div className="relative">
            <Search className="w-4 h-4 text-[var(--muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari Netflix, ChatGPT, pulsa, token PLN..."
              className="w-full pl-10 pr-9 py-2.5 rounded-xl border border-[var(--line)] bg-[var(--card)] text-sm outline-none focus:border-[var(--accent-border)] transition"
            />
            {search && (
              <button
                onClick={() => setSearch('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--muted)]"
                aria-label="Hapus pencarian"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Segmented Tabs */}
          <div className="grid grid-cols-3 p-1 rounded-2xl border border-[var(--line)] bg-[var(--card)]">
            {(
              [
                { id: 'akun', label: 'Akun' },
                { id: 'ppob', label: 'PPOB' },
                { id: 'riwayat', label: 'Riwayat' },
              ] as { id: Tab; label: string }[]
            ).map((t) => {
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  onClick={() => {
                    haptic('tap');
                    setTab(t.id);
                  }}
                  className={`py-2 rounded-xl text-xs font-semibold transition ${
                    active ? 'bg-[var(--accent)] text-[var(--accent-ink)]' : 'text-[var(--muted)]'
                  }`}
                >
                  {t.label}
                </button>
              );
            })}
          </div>

          {error && (
            <div className="rounded-2xl border border-red-500/30 bg-red-500/10 p-3.5 text-xs text-red-300 space-y-2">
              <div className="font-semibold">Tidak bisa terhubung ke API</div>
              <p className="opacity-85">{error}</p>
              <button onClick={loadAll} className="underline font-semibold">
                Coba lagi
              </button>
            </div>
          )}

          {/* Tab: Akun Premium (Bento Showcase) */}
          {tab === 'akun' && (
            <div className="space-y-3">
              {loading && !accounts.length ? (
                <div className="grid grid-cols-2 gap-3">
                  {[1, 2, 3, 4].map((i) => (
                    <div key={i} className="h-32 rounded-2xl bg-[var(--card)] border border-[var(--line)] animate-pulse" />
                  ))}
                </div>
              ) : filteredAccounts.length === 0 ? (
                <div className="rounded-2xl border border-[var(--line)] bg-[var(--card)] p-6 text-center text-xs text-[var(--muted)]">
                  Produk akun tidak ditemukan.
                </div>
              ) : (
                <>
                  {!search && filteredAccounts[0]?.featured && (
                    <button
                      onClick={() => openAccountSheet(filteredAccounts[0])}
                      className="w-full text-left rounded-2xl border border-[var(--accent-border)] p-4 active:scale-[0.985] transition"
                      style={{
                        background: `linear-gradient(135deg, ${filteredAccounts[0].color}26 0%, #13161D 62%)`,
                      }}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <ProductThumb
                            product={filteredAccounts[0]}
                            sizeClass="w-10 h-10 rounded-xl text-sm"
                          />
                          <div>
                            <div className="flex items-center gap-1.5">
                              <span className="text-sm font-bold">{filteredAccounts[0].name}</span>
                              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[11px] font-semibold bg-[var(--accent-soft)] text-[var(--accent)]">
                                <Sparkles className="w-3 h-3" /> Terlaris
                              </span>
                            </div>
                            <div className="text-xs text-[var(--muted)] mt-0.5">{filteredAccounts[0].tagline}</div>
                          </div>
                        </div>
                        <span className="text-[11px] px-2 py-0.5 rounded-full bg-white/5 text-[var(--muted)] tabular-nums">
                          Stok {filteredAccounts[0].stock}
                        </span>
                      </div>
                      <div className="flex items-end justify-between mt-4 pt-3 border-t border-[var(--line)]">
                        <div>
                          <div className="text-[11px] text-[var(--muted)]">Mulai dari</div>
                          <div className="text-base font-bold tabular-nums">
                            {filteredAccounts[0].variants.length
                              ? formatRp(Math.min(...filteredAccounts[0].variants.map((v) => v.price)))
                              : 'Belum ada harga'}
                            {filteredAccounts[0].variants.length > 0 && (
                              <span className="text-xs font-normal text-[var(--muted)]"> /bln</span>
                            )}
                          </div>
                        </div>
                        <span className="px-3 py-1.5 rounded-xl text-xs font-bold bg-[var(--accent)] text-[var(--accent-ink)]">
                          Pilih Paket →
                        </span>
                      </div>
                    </button>
                  )}

                  <div className="grid grid-cols-2 gap-3">
                    {(search || !filteredAccounts[0]?.featured
                      ? filteredAccounts
                      : filteredAccounts.slice(1)
                    ).map((item) => {
                      const minPrice = item.variants.length
                        ? Math.min(...item.variants.map((v) => v.price))
                        : 0;
                      const low = item.stock > 0 && item.stock <= 2;
                      return (
                        <button
                          key={item.id}
                          onClick={() => openAccountSheet(item)}
                          className="text-left rounded-2xl border border-[var(--line)] bg-[var(--card)] p-3.5 flex flex-col justify-between gap-3 active:scale-[0.98] transition"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <ProductThumb product={item} sizeClass="w-9 h-9 rounded-xl text-xs" />
                            <span
                              className={`text-[11px] font-medium px-1.5 py-0.5 rounded-full tabular-nums ${
                                item.stock === 0
                                  ? 'bg-red-500/15 text-red-400'
                                  : low
                                    ? 'bg-amber-500/15 text-amber-400'
                                    : 'bg-white/5 text-[var(--muted)]'
                              }`}
                            >
                              {item.stock === 0 ? 'Habis' : low ? `Sisa ${item.stock}` : 'Ready'}
                            </span>
                          </div>
                          <div>
                            <div className="text-sm font-semibold leading-snug">{item.name}</div>
                            <div className="text-[11px] text-[var(--muted)] mt-0.5 truncate">{item.tagline}</div>
                          </div>
                          <div className="pt-2 border-t border-[var(--line)] flex items-center justify-between">
                            <span className="text-xs font-bold tabular-nums">{formatRp(minPrice)}</span>
                            <span className="text-[11px] text-[var(--muted)]">{item.delivery}</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          )}

          {/* Tab: PPOB (Input-First) */}
          {tab === 'ppob' && (
            <div className="space-y-4">
              <div className="flex gap-2 overflow-x-auto no-scrollbar">
                {PPOB_CATS.map((c) => {
                  const active = ppobCat === c.id;
                  return (
                    <button
                      key={c.id}
                      onClick={() => {
                        haptic('tap');
                        setPpobCat(c.id);
                        setPpobTarget(c.id === 'pln' ? '14029384712' : '081234567890');
                      }}
                      className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold border transition ${
                        active
                          ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent)]'
                          : 'bg-[var(--card)] border-[var(--line)] text-[var(--muted)]'
                      }`}
                    >
                      {c.label}
                    </button>
                  );
                })}
              </div>

              <div className="rounded-2xl border border-[var(--line)] bg-[var(--card)] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[var(--muted)]">
                    {ppobCat === 'pln'
                      ? 'ID Pelanggan / No. Meter'
                      : ppobCat === 'ewallet'
                        ? 'Nomor E-Wallet'
                        : 'Nomor Handphone'}
                  </span>
                  {detectedOp && (
                    <span
                      className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold"
                      style={{ backgroundColor: `${detectedOp.color}22`, color: detectedOp.color }}
                    >
                      <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: detectedOp.color }} />
                      {detectedOp.name}
                    </span>
                  )}
                </div>
                <input
                  type="tel"
                  value={ppobTarget}
                  onChange={(e) => setPpobTarget(e.target.value)}
                  placeholder={ppobCat === 'pln' ? '14029384712' : '0812xxxxxxxx'}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--line)] bg-[var(--bg)] text-base font-semibold tracking-wide tabular-nums outline-none focus:border-[var(--accent-border)]"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                {filteredPpob.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => openPpobSheet(p)}
                    className={`text-left rounded-2xl border bg-[var(--card)] p-3 active:scale-[0.98] transition relative ${
                      p.hot ? 'border-[var(--accent-border)]' : 'border-[var(--line)]'
                    }`}
                  >
                    {p.hot && (
                      <span className="absolute top-2 right-2 px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-[var(--accent-soft)] text-[var(--accent)]">
                        Populer
                      </span>
                    )}
                    <div className="text-sm font-bold tabular-nums">{p.label}</div>
                    <div className="text-[11px] text-[var(--muted)] mt-0.5">{p.sublabel}</div>
                    <div className="flex items-center justify-between mt-2.5 pt-2 border-t border-[var(--line)]">
                      <span className="text-xs font-bold tabular-nums text-[var(--accent)]">
                        {formatRp(p.price)}
                      </span>
                      <span className="text-[10px] text-[var(--muted)]">{p.eta}</span>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Tab: Riwayat */}
          {tab === 'riwayat' && (
            <div className="space-y-3">
              <div className="flex gap-2">
                {(['semua', 'sukses', 'diproses'] as const).map((f) => {
                  const active = historyFilter === f;
                  return (
                    <button
                      key={f}
                      onClick={() => setHistoryFilter(f)}
                      className={`px-3 py-1.5 rounded-full text-xs font-semibold border capitalize transition ${
                        active
                          ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent)]'
                          : 'bg-[var(--card)] border-[var(--line)] text-[var(--muted)]'
                      }`}
                    >
                      {f}
                    </button>
                  );
                })}
              </div>

              {filteredOrders.length === 0 ? (
                <div className="rounded-2xl border border-[var(--line)] bg-[var(--card)] p-6 text-center text-xs text-[var(--muted)]">
                  Belum ada transaksi.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {filteredOrders.map((o) => {
                    const ok = o.status === 'sukses';
                    const bad = o.status === 'gagal';
                    return (
                      <button
                        key={o.id}
                        onClick={() => setSheet({ kind: 'order', order: o })}
                        className="w-full text-left rounded-2xl border border-[var(--line)] bg-[var(--card)] p-3.5 space-y-2 active:scale-[0.985] transition"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-sm font-semibold truncate">{o.title}</div>
                            <div className="text-[11px] text-[var(--muted)] truncate tabular-nums mt-0.5">
                              {o.target}
                            </div>
                          </div>
                          <span
                            className={`shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                              ok
                                ? 'bg-emerald-500/15 text-emerald-400'
                                : bad
                                  ? 'bg-red-500/15 text-red-400'
                                  : 'bg-amber-500/15 text-amber-400'
                            }`}
                          >
                            {o.status.replace('_', ' ')}
                          </span>
                        </div>
                        <div className="flex items-center justify-between pt-2 border-t border-[var(--line)] text-xs">
                          <span className="text-[var(--muted)] tabular-nums">
                            {o.id} · {formatShortTime(o.createdAt)}
                          </span>
                          <span className="font-bold tabular-nums">{formatRp(o.price)}</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </main>

        {/* Bottom Sheet Modal */}
        {sheet.kind !== 'none' && (
          <div
            onClick={(e) => {
              if (e.target === e.currentTarget) setSheet({ kind: 'none' });
            }}
            className="fixed inset-0 z-30 flex items-end justify-center bg-black/65 backdrop-blur-xs"
          >
            <div className="w-full max-w-[430px] max-h-[88vh] overflow-y-auto no-scrollbar rounded-t-[26px] border-t border-[var(--line)] bg-[var(--card)] p-4 pb-7 anim-sheet">
              <div className="w-10 h-1 rounded-full bg-white/15 mx-auto mb-3.5" />

              {sheet.kind === 'account' && (() => {
                const tiers = Array.from(new Set(sheet.product.variants.map((v) => v.tier)));
                const tierVariants = sheet.product.variants.filter((v) => v.tier === selectedTier);
                const activeVariant =
                  tierVariants.find((v) => v.id === selectedVariantId) || tierVariants[0];

                return (
                  <div className="space-y-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <ProductThumb product={sheet.product} sizeClass="w-11 h-11 rounded-2xl text-sm" />
                        <div>
                          <h3 className="text-base font-bold">{sheet.product.name}</h3>
                          <p className="text-xs text-[var(--muted)]">{sheet.product.tagline}</p>
                        </div>
                      </div>
                      <button
                        onClick={() => setSheet({ kind: 'none' })}
                        className="w-8 h-8 rounded-full bg-white/5 flex items-center justify-center text-[var(--muted)]"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-[var(--accent-soft)] text-[var(--accent)]">
                        <Zap className="w-3 h-3" /> {sheet.product.delivery}
                      </span>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-white/5 text-[var(--muted)]">
                        <ShieldCheck className="w-3 h-3" /> {sheet.product.warranty}
                      </span>
                    </div>

                    <div>
                      <div className="text-xs font-medium text-[var(--muted)] mb-1.5">Tipe Akun</div>
                      <div className="grid grid-cols-2 gap-2">
                        {tiers.map((t) => {
                          const active = selectedTier === t;
                          return (
                            <button
                              key={t}
                              onClick={() => {
                                setSelectedTier(t);
                                const firstV = sheet.product.variants.find((v) => v.tier === t);
                                if (firstV) setSelectedVariantId(firstV.id);
                              }}
                              className={`py-2.5 rounded-xl text-xs font-semibold border transition ${
                                active
                                  ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent)]'
                                  : 'bg-[var(--bg)] border-[var(--line)]'
                              }`}
                            >
                              {t}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <div className="text-xs font-medium text-[var(--muted)] mb-1.5">Durasi</div>
                      <div className="grid grid-cols-3 gap-2">
                        {tierVariants.map((v) => {
                          const active = activeVariant?.id === v.id;
                          return (
                            <button
                              key={v.id}
                              onClick={() => setSelectedVariantId(v.id)}
                              className={`py-2 rounded-xl text-xs font-semibold border tabular-nums transition ${
                                active
                                  ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent)]'
                                  : 'bg-[var(--bg)] border-[var(--line)]'
                              }`}
                            >
                              {v.durationMonths === 12 ? '1 Thn' : `${v.durationMonths} Bln`}
                              <div className="text-[10px] opacity-70">Stok {v.stock}</div>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <input
                      type="text"
                      value={orderNote}
                      onChange={(e) => setOrderNote(e.target.value)}
                      placeholder="Catatan / email pribadi (opsional)"
                      className="w-full px-3 py-2 rounded-xl border border-[var(--line)] bg-[var(--bg)] text-xs outline-none focus:border-[var(--accent-border)]"
                    />

                    <div className="grid grid-cols-2 gap-2">
                      {(['saldo', 'qris'] as const).map((m) => (
                        <button
                          key={m}
                          onClick={() => setPayMethod(m)}
                          className={`p-2.5 rounded-xl border text-left transition ${
                            payMethod === m
                              ? 'bg-[var(--accent-soft)] border-[var(--accent-border)]'
                              : 'bg-[var(--bg)] border-[var(--line)]'
                          }`}
                        >
                          <div className="text-xs font-semibold">
                            {m === 'saldo' ? 'Saldo Bot' : 'QRIS Instan'}
                          </div>
                          <div className="text-[11px] text-[var(--muted)] tabular-nums">
                            {m === 'saldo' ? formatRp(user?.balance || 0) : 'Semua E-Wallet'}
                          </div>
                        </button>
                      ))}
                    </div>

                    <button
                      disabled={submitting || !activeVariant || activeVariant.stock === 0}
                      onClick={() => handlePayAccount(sheet.product)}
                      className="w-full py-3 rounded-2xl text-sm font-bold bg-[var(--accent)] text-[var(--accent-ink)] disabled:opacity-45 tabular-nums transition active:scale-[0.98]"
                    >
                      {activeVariant?.stock === 0
                        ? 'Stok Varian Habis'
                        : submitting
                          ? 'Memproses...'
                          : `Bayar ${formatRp(activeVariant?.price || 0)}`}
                    </button>
                  </div>
                );
              })()}

              {sheet.kind === 'ppob' && (
                <div className="space-y-4">
                  <div className="flex items-start justify-between">
                    <div>
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--accent)]">
                        Checkout PPOB
                      </span>
                      <h3 className="text-base font-bold mt-0.5">
                        {PPOB_CATS.find((c) => c.id === sheet.product.category)?.label} {sheet.product.label}
                      </h3>
                    </div>
                    <button
                      onClick={() => setSheet({ kind: 'none' })}
                      className="w-8 h-8 rounded-full bg-white/5 flex items-center justify-center text-[var(--muted)]"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="rounded-2xl border border-[var(--line)] bg-[var(--bg)] p-3.5 space-y-2 text-xs">
                    <div className="flex justify-between">
                      <span className="text-[var(--muted)]">Tujuan</span>
                      <span className="font-semibold tabular-nums">
                        {ppobTarget} {detectedOp ? `(${detectedOp.name})` : ''}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[var(--muted)]">Estimasi</span>
                      <span className="font-semibold">{sheet.product.eta}</span>
                    </div>
                    <div className="flex justify-between pt-2 border-t border-[var(--line)]">
                      <span className="text-[var(--muted)]">Total Bayar</span>
                      <span className="font-bold text-sm tabular-nums text-[var(--accent)]">
                        {formatRp(sheet.product.price)}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    {(['saldo', 'qris'] as const).map((m) => (
                      <button
                        key={m}
                        onClick={() => setPayMethod(m)}
                        className={`p-2.5 rounded-xl border text-left transition ${
                          payMethod === m
                            ? 'bg-[var(--accent-soft)] border-[var(--accent-border)]'
                            : 'bg-[var(--bg)] border-[var(--line)]'
                        }`}
                      >
                        <div className="text-xs font-semibold">
                          {m === 'saldo' ? 'Saldo Bot' : 'QRIS Instan'}
                        </div>
                        <div className="text-[11px] text-[var(--muted)] tabular-nums">
                          {m === 'saldo' ? formatRp(user?.balance || 0) : 'Semua E-Wallet'}
                        </div>
                      </button>
                    ))}
                  </div>

                  <button
                    disabled={submitting}
                    onClick={() => handlePayPpob(sheet.product)}
                    className="w-full py-3 rounded-2xl text-sm font-bold bg-[var(--accent)] text-[var(--accent-ink)] disabled:opacity-45 tabular-nums"
                  >
                    {submitting ? 'Memproses...' : `Konfirmasi & Bayar ${formatRp(sheet.product.price)}`}
                  </button>
                </div>
              )}

              {sheet.kind === 'topup' && (
                <div className="space-y-4">
                  <div className="flex items-start justify-between">
                    <div>
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--accent)]">
                        Top Up Saldo
                      </span>
                      <h3 className="text-base font-bold mt-0.5">Pilih Nominal</h3>
                    </div>
                    <button
                      onClick={() => setSheet({ kind: 'none' })}
                      className="w-8 h-8 rounded-full bg-white/5 flex items-center justify-center text-[var(--muted)]"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    {[25000, 50000, 100000, 250000].map((amt) => (
                      <button
                        key={amt}
                        disabled={submitting}
                        onClick={() => handleCreateTopup(amt)}
                        className="py-3 rounded-xl border border-[var(--line)] bg-[var(--bg)] text-sm font-bold tabular-nums active:scale-95 transition"
                      >
                        + {formatRp(amt)}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {sheet.kind === 'qris' && (
                <div className="space-y-4 text-center">
                  <div className="flex items-start justify-between text-left">
                    <div>
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--accent)]">
                        QRIS Pembayaran
                      </span>
                      <h3 className="text-base font-bold tabular-nums">{formatRp(sheet.amount)}</h3>
                    </div>
                    <button
                      onClick={() => setSheet({ kind: 'none' })}
                      className="w-8 h-8 rounded-full bg-white/5 flex items-center justify-center text-[var(--muted)]"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="rounded-2xl border border-[var(--line)] bg-[var(--bg)] p-4 space-y-2">
                    <div className="text-xs text-[var(--muted)]">{sheet.title}</div>
                    <div className="font-mono text-[11px] break-all opacity-75">{sheet.invoice.qrPayload}</div>
                  </div>
                  <button
                    disabled={submitting}
                    onClick={handleSimulateQris}
                    className="w-full py-3 rounded-2xl text-sm font-bold bg-[var(--accent)] text-[var(--accent-ink)]"
                  >
                    {submitting ? 'Memverifikasi...' : 'Simulasikan Pembayaran Sukses'}
                  </button>
                </div>
              )}

              {sheet.kind === 'order' && (
                <div className="space-y-4">
                  <div className="flex items-start justify-between">
                    <div>
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--accent)]">
                        <Check className="w-3.5 h-3.5" /> {sheet.order.id}
                      </span>
                      <h3 className="text-base font-bold mt-0.5">{sheet.order.title}</h3>
                    </div>
                    <button
                      onClick={() => setSheet({ kind: 'none' })}
                      className="w-8 h-8 rounded-full bg-white/5 flex items-center justify-center text-[var(--muted)]"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {sheet.order.secret?.email && (
                    <div className="rounded-2xl border border-[var(--line)] bg-[var(--bg)] p-3.5 space-y-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-[11px] text-[var(--muted)]">Email</div>
                          <div className="font-mono font-semibold truncate">{sheet.order.secret.email}</div>
                        </div>
                        <button
                          onClick={() => copyText(sheet.order.secret!.email!, 'Email')}
                          className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--accent-soft)] text-[var(--accent)] font-semibold"
                        >
                          <Copy className="w-3 h-3" /> Salin
                        </button>
                      </div>
                      {sheet.order.secret.pass && (
                        <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--line)]">
                          <div className="min-w-0">
                            <div className="text-[11px] text-[var(--muted)]">Password</div>
                            <div className="font-mono font-semibold truncate">{sheet.order.secret.pass}</div>
                          </div>
                          <button
                            onClick={() => copyText(sheet.order.secret!.pass!, 'Password')}
                            className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--accent-soft)] text-[var(--accent)] font-semibold"
                          >
                            <Copy className="w-3 h-3" /> Salin
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {sheet.order.secret?.token && (
                    <div className="rounded-2xl border border-[var(--line)] bg-[var(--bg)] p-3.5 flex items-center justify-between gap-2">
                      <div>
                        <div className="text-[11px] text-[var(--muted)]">Token PLN</div>
                        <div className="font-mono text-sm font-bold tabular-nums">{sheet.order.secret.token}</div>
                      </div>
                      <button
                        onClick={() => copyText(sheet.order.secret!.token!, 'Token PLN')}
                        className="shrink-0 px-2.5 py-1.5 rounded-lg bg-[var(--accent-soft)] text-[var(--accent)] text-xs font-semibold"
                      >
                        Salin
                      </button>
                    </div>
                  )}

                  {sheet.order.secret?.sn && (
                    <div className="rounded-2xl border border-[var(--line)] bg-[var(--bg)] p-3.5 flex items-center justify-between gap-2">
                      <div>
                        <div className="text-[11px] text-[var(--muted)]">Serial Number</div>
                        <div className="font-mono text-xs font-bold tabular-nums">{sheet.order.secret.sn}</div>
                      </div>
                      <button
                        onClick={() => copyText(sheet.order.secret!.sn!, 'SN')}
                        className="shrink-0 px-2.5 py-1.5 rounded-lg bg-[var(--accent-soft)] text-[var(--accent)] text-xs font-semibold"
                      >
                        Salin
                      </button>
                    </div>
                  )}

                  {sheet.order.secret?.note && (
                    <div className="rounded-2xl border border-[var(--line)] bg-[var(--bg)] p-3.5 text-xs">
                      <div className="text-[11px] text-[var(--muted)] mb-1">Catatan</div>
                      <div className="font-medium leading-relaxed">{sheet.order.secret.note}</div>
                    </div>
                  )}

                  <button
                    onClick={() => setSheet({ kind: 'none' })}
                    className="w-full py-2.5 rounded-2xl text-xs font-bold bg-white/10"
                  >
                    Tutup
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Toast */}
        {toast && (
          <div className="fixed left-1/2 -translate-x-1/2 bottom-6 z-50 px-4 py-2 rounded-full text-xs font-bold bg-[var(--accent)] text-[var(--accent-ink)] shadow-lg whitespace-nowrap">
            {toast}
          </div>
        )}
      </div>
    </div>
  );
}
