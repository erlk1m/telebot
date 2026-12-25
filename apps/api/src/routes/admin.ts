import { Hono, type MiddlewareHandler } from 'hono';
import type { Env, OrderRow, OrderSecret, OrderStatus } from '../types';
import { safeEqual } from '../lib/crypto';
import { verifyTelegramInitData } from '../lib/telegram-auth';
import { sendOrderReceipt } from '../bot';
import { getStoreSettings, updateStoreSettings, type StoreSettings } from '../lib/settings';

export function isAdminTelegramId(env: Env, telegramId: number): boolean {
  const list = (env.ADMIN_TELEGRAM_IDS || '')
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n) && n > 0);
  if (list.includes(telegramId)) return true;
  if (env.ALLOW_DEV_AUTH === 'true' && telegramId === 100001) return true;
  return false;
}

const requireAdmin: MiddlewareHandler<{ Bindings: Env }> = async (c, next) => {
  // Option 1: Direct browser admin login using ADMIN_SECRET
  const headerSecret = c.req.header('X-Admin-Secret') || '';
  if (headerSecret && c.env.ADMIN_SECRET && safeEqual(headerSecret, c.env.ADMIN_SECRET)) {
    await next();
    return;
  }

  // Option 2: Telegram Mini App initData from an allowlisted admin ID
  const initData = c.req.header('X-Telegram-Init-Data') || '';
  if (initData) {
    const user = await verifyTelegramInitData(initData, c.env.BOT_TOKEN);
    if (user && isAdminTelegramId(c.env, user.id)) {
      await next();
      return;
    }
  }

  // Option 3: Local dev bypass only when ALLOW_DEV_AUTH=true
  if (c.env.ALLOW_DEV_AUTH === 'true') {
    await next();
    return;
  }

  return c.json({ error: 'Akses admin ditolak.' }, 403);
};

export const adminRoutes = new Hono<{ Bindings: Env }>();

adminRoutes.use('/*', requireAdmin);

// Dashboard stats
adminRoutes.get('/stats', async (c) => {
  const [revenueRow, orderCounts, usersRow, stockRow, lowStockRes, recentOrdersRes] = await Promise.all([
    c.env.DB.prepare(
      `SELECT COALESCE(SUM(price), 0) as total_revenue, COUNT(*) as success_count FROM orders WHERE status = 'sukses'`
    ).first<{ total_revenue: number; success_count: number }>(),
    c.env.DB.prepare(
      `SELECT status, COUNT(*) as count FROM orders GROUP BY status`
    ).all<{ status: string; count: number }>(),
    c.env.DB.prepare(`SELECT COUNT(*) as total_users FROM users`).first<{ total_users: number }>(),
    c.env.DB.prepare(`SELECT COUNT(*) as available_stock FROM account_stock WHERE is_sold = 0`).first<{
      available_stock: number;
    }>(),
    c.env.DB.prepare(
      `SELECT v.id as variant_id, p.name as product_name, v.tier, v.duration_months,
              COALESCE(SUM(CASE WHEN s.is_sold = 0 THEN 1 ELSE 0 END), 0) as available
       FROM account_variants v
       JOIN account_products p ON p.id = v.product_id
       LEFT JOIN account_stock s ON s.variant_id = v.id
       GROUP BY v.id
       HAVING available <= 2
       ORDER BY available ASC`
    ).all<{ variant_id: string; product_name: string; tier: string; duration_months: number; available: number }>(),
    c.env.DB.prepare(
      `SELECT o.id, o.title, o.target, o.price, o.status, o.created_at, u.first_name, u.username
       FROM orders o
       LEFT JOIN users u ON u.id = o.user_id
       ORDER BY o.created_at DESC
       LIMIT 8`
    ).all<{
      id: string;
      title: string;
      target: string;
      price: number;
      status: OrderStatus;
      created_at: string;
      first_name: string | null;
      username: string | null;
    }>(),
  ]);

  const byStatus: Record<string, number> = {};
  for (const row of orderCounts.results) byStatus[row.status] = Number(row.count);

  return c.json({
    stats: {
      totalRevenue: Number(revenueRow?.total_revenue ?? 0),
      successOrders: Number(revenueRow?.success_count ?? 0),
      pendingOrders: Number((byStatus.diproses ?? 0) + (byStatus.menunggu_bayar ?? 0)),
      failedOrders: Number(byStatus.gagal ?? 0),
      totalUsers: Number(usersRow?.total_users ?? 0),
      availableStock: Number(stockRow?.available_stock ?? 0),
    },
    lowStock: lowStockRes.results.map((r) => ({
      variantId: r.variant_id,
      productName: r.product_name,
      tier: r.tier,
      durationMonths: r.duration_months,
      available: Number(r.available),
    })),
    recentOrders: recentOrdersRes.results.map((o) => ({
      id: o.id,
      title: o.title,
      target: o.target,
      price: o.price,
      status: o.status,
      createdAt: o.created_at,
      userName: o.first_name || 'User',
      username: o.username,
    })),
  });
});

// Accounts & variants with available + sold counts
adminRoutes.get('/accounts', async (c) => {
  const [productsRes, variantsRes, stockAggRes] = await Promise.all([
    c.env.DB.prepare(
      `SELECT id, name, tagline, badge, color, warranty, delivery, note, image_url, sort_order, featured, active
       FROM account_products ORDER BY sort_order ASC, name ASC`
    ).all<{
      id: string;
      name: string;
      tagline: string;
      badge: string;
      color: string;
      warranty: string;
      delivery: string;
      note: string;
      image_url: string | null;
      sort_order: number;
      featured: number;
      active: number;
    }>(),
    c.env.DB.prepare(
      `SELECT id, product_id, tier, duration_months, price FROM account_variants ORDER BY tier DESC, duration_months ASC`
    ).all<{ id: string; product_id: string; tier: 'Sharing' | 'Private'; duration_months: number; price: number }>(),
    c.env.DB.prepare(
      `SELECT variant_id,
              SUM(CASE WHEN is_sold = 0 THEN 1 ELSE 0 END) as available,
              SUM(CASE WHEN is_sold = 1 THEN 1 ELSE 0 END) as sold
       FROM account_stock GROUP BY variant_id`
    ).all<{ variant_id: string; available: number; sold: number }>(),
  ]);

  const aggMap = new Map<string, { available: number; sold: number }>();
  for (const s of stockAggRes.results) {
    aggMap.set(s.variant_id, { available: Number(s.available), sold: Number(s.sold) });
  }

  return c.json({
    accounts: productsRes.results.map((p) => ({
      id: p.id,
      name: p.name,
      tagline: p.tagline,
      badge: p.badge,
      color: p.color,
      warranty: p.warranty,
      delivery: p.delivery,
      note: p.note || '',
      imageUrl: p.image_url || '',
      sortOrder: Number(p.sort_order ?? 0),
      featured: Boolean(p.featured),
      active: Boolean(p.active),
      variants: variantsRes.results
        .filter((v) => v.product_id === p.id)
        .map((v) => ({
          id: v.id,
          tier: v.tier,
          durationMonths: v.duration_months,
          price: v.price,
          available: aggMap.get(v.id)?.available ?? 0,
          sold: aggMap.get(v.id)?.sold ?? 0,
        })),
    })),
  });
});

function slugifyId(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
}

function validateImageUrl(url?: string | null): string | null {
  const trimmed = (url || '').trim();
  if (!trimmed) return null;
  if (!/^https?:\/\//i.test(trimmed)) return '__INVALID__';
  return trimmed.slice(0, 500);
}

// Create account product
adminRoutes.post('/accounts', async (c) => {
  const body = (await c.req.json()) as {
    id?: string;
    name?: string;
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
  };

  const name = (body.name || '').trim().slice(0, 60);
  if (!name) return c.json({ error: 'Nama produk wajib diisi.' }, 400);

  const imageUrl = validateImageUrl(body.imageUrl);
  if (imageUrl === '__INVALID__') {
    return c.json({ error: 'URL gambar harus diawali http:// atau https://.' }, 400);
  }

  let id = slugifyId(body.id || name);
  if (!id) id = `prod-${Date.now().toString(36)}`;

  const existing = await c.env.DB.prepare('SELECT id FROM account_products WHERE id = ?').bind(id).first();
  if (existing) {
    id = `${id}-${Math.floor(100 + Math.random() * 900)}`;
  }

  const tagline = (body.tagline || '').trim().slice(0, 80) || 'Akses Premium';
  const badge = ((body.badge || name.slice(0, 2)).trim().toUpperCase()).slice(0, 3) || 'P';
  const color = /^#[0-9a-fA-F]{6}$/.test((body.color || '').trim()) ? body.color!.trim() : '#10A37F';
  const warranty = (body.warranty || '').trim().slice(0, 40) || 'Full Garansi';
  const delivery = (body.delivery || '').trim().slice(0, 24) || 'Instant';
  const note = (body.note || '').trim().slice(0, 200);
  const sortOrder = Number.isFinite(Number(body.sortOrder)) ? Math.round(Number(body.sortOrder)) : 99;
  const featured = body.featured ? 1 : 0;
  const active = body.active === false ? 0 : 1;

  await c.env.DB.prepare(
    `INSERT INTO account_products (id, name, tagline, badge, color, warranty, delivery, note, image_url, featured, sort_order, active)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(id, name, tagline, badge, color, warranty, delivery, note, imageUrl, featured, sortOrder, active)
    .run();

  return c.json({ ok: true, id });
});

// Update account product
adminRoutes.patch('/accounts/:id', async (c) => {
  const id = c.req.param('id');
  const body = (await c.req.json()) as {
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
  };

  const fields: string[] = [];
  const vals: unknown[] = [];

  if (body.name !== undefined) {
    const v = body.name.trim().slice(0, 60);
    if (!v) return c.json({ error: 'Nama produk tidak boleh kosong.' }, 400);
    fields.push('name = ?');
    vals.push(v);
  }
  if (body.tagline !== undefined) {
    fields.push('tagline = ?');
    vals.push(body.tagline.trim().slice(0, 80));
  }
  if (body.badge !== undefined) {
    const v = body.badge.trim().toUpperCase().slice(0, 3);
    if (v) {
      fields.push('badge = ?');
      vals.push(v);
    }
  }
  if (body.color !== undefined) {
    if (/^#[0-9a-fA-F]{6}$/.test(body.color.trim())) {
      fields.push('color = ?');
      vals.push(body.color.trim());
    }
  }
  if (body.warranty !== undefined) {
    fields.push('warranty = ?');
    vals.push(body.warranty.trim().slice(0, 40));
  }
  if (body.delivery !== undefined) {
    fields.push('delivery = ?');
    vals.push(body.delivery.trim().slice(0, 24));
  }
  if (body.note !== undefined) {
    fields.push('note = ?');
    vals.push(body.note.trim().slice(0, 200));
  }
  if (body.imageUrl !== undefined) {
    const v = validateImageUrl(body.imageUrl);
    if (v === '__INVALID__') {
      return c.json({ error: 'URL gambar harus diawali http:// atau https://.' }, 400);
    }
    fields.push('image_url = ?');
    vals.push(v);
  }
  if (typeof body.featured === 'boolean') {
    fields.push('featured = ?');
    vals.push(body.featured ? 1 : 0);
  }
  if (typeof body.active === 'boolean') {
    fields.push('active = ?');
    vals.push(body.active ? 1 : 0);
  }
  if (body.sortOrder !== undefined && Number.isFinite(Number(body.sortOrder))) {
    fields.push('sort_order = ?');
    vals.push(Math.round(Number(body.sortOrder)));
  }

  if (!fields.length) return c.json({ error: 'Tidak ada perubahan.' }, 400);
  vals.push(id);

  const res = await c.env.DB.prepare(`UPDATE account_products SET ${fields.join(', ')} WHERE id = ?`)
    .bind(...vals)
    .run();
  if (!res.meta.changes) return c.json({ error: 'Produk tidak ditemukan.' }, 404);
  return c.json({ ok: true });
});

// Create account variant
adminRoutes.post('/accounts/:productId/variants', async (c) => {
  const productId = c.req.param('productId');
  const body = (await c.req.json()) as {
    tier?: 'Sharing' | 'Private';
    durationMonths?: number;
    price?: number;
  };

  const product = await c.env.DB.prepare('SELECT id FROM account_products WHERE id = ?').bind(productId).first();
  if (!product) return c.json({ error: 'Produk tidak ditemukan.' }, 404);

  const tier = body.tier === 'Private' ? 'Private' : 'Sharing';
  const durationMonths = Math.round(Number(body.durationMonths));
  const price = Math.round(Number(body.price));

  if (!Number.isFinite(durationMonths) || durationMonths < 1 || durationMonths > 36) {
    return c.json({ error: 'Durasi harus antara 1 sampai 36 bulan.' }, 400);
  }
  if (!Number.isFinite(price) || price < 1000) {
    return c.json({ error: 'Harga minimal Rp 1.000.' }, 400);
  }

  const tierCode = tier === 'Private' ? 'pr' : 'sh';
  let variantId = `${productId}-${tierCode}-${durationMonths}`;
  const existing = await c.env.DB.prepare('SELECT id FROM account_variants WHERE id = ?').bind(variantId).first();
  if (existing) {
    variantId = `${variantId}-${Math.floor(10 + Math.random() * 90)}`;
  }

  await c.env.DB.prepare(
    `INSERT INTO account_variants (id, product_id, tier, duration_months, price) VALUES (?, ?, ?, ?, ?)`
  )
    .bind(variantId, productId, tier, durationMonths, price)
    .run();

  return c.json({ ok: true, id: variantId });
});

// Update variant price
adminRoutes.patch('/accounts/variants/:variantId', async (c) => {
  const variantId = c.req.param('variantId');
  const body = (await c.req.json()) as { price?: number };
  const price = Number(body.price);
  if (!Number.isFinite(price) || price < 1000) {
    return c.json({ error: 'Harga minimal Rp 1.000.' }, 400);
  }
  const res = await c.env.DB.prepare('UPDATE account_variants SET price = ? WHERE id = ?')
    .bind(Math.round(price), variantId)
    .run();
  if (!res.meta.changes) return c.json({ error: 'Varian tidak ditemukan.' }, 404);
  return c.json({ ok: true, variantId, price: Math.round(price) });
});

// Delete variant (only if no sold stock)
adminRoutes.delete('/accounts/variants/:variantId', async (c) => {
  const variantId = c.req.param('variantId');
  const sold = await c.env.DB.prepare(
    `SELECT COUNT(*) as cnt FROM account_stock WHERE variant_id = ? AND is_sold = 1`
  )
    .bind(variantId)
    .first<{ cnt: number }>();

  if ((sold?.cnt ?? 0) > 0) {
    return c.json({ error: 'Varian sudah memiliki stok terjual dan tidak bisa dihapus.' }, 409);
  }

  const res = await c.env.DB.prepare('DELETE FROM account_variants WHERE id = ?').bind(variantId).run();
  if (!res.meta.changes) return c.json({ error: 'Varian tidak ditemukan.' }, 404);
  return c.json({ ok: true });
});

// List stock items for a variant
adminRoutes.get('/stock', async (c) => {
  const variantId = c.req.query('variantId');
  if (!variantId) return c.json({ error: 'variantId wajib diisi.' }, 400);
  const { results } = await c.env.DB.prepare(
    `SELECT id, variant_id, credential_email, credential_pass, extra_note, is_sold, sold_order_id, created_at
     FROM account_stock
     WHERE variant_id = ?
     ORDER BY is_sold ASC, id DESC
     LIMIT 50`
  )
    .bind(variantId)
    .all<{
      id: number;
      variant_id: string;
      credential_email: string;
      credential_pass: string;
      extra_note: string | null;
      is_sold: number;
      sold_order_id: string | null;
      created_at: string;
    }>();

  return c.json({
    stock: results.map((s) => ({
      id: s.id,
      variantId: s.variant_id,
      email: s.credential_email,
      pass: s.credential_pass,
      note: s.extra_note || '',
      isSold: Boolean(s.is_sold),
      soldOrderId: s.sold_order_id,
      createdAt: s.created_at,
    })),
  });
});

// Bulk add stock (supports multiple lines: email|password|catatan)
adminRoutes.post('/stock', async (c) => {
  const body = (await c.req.json()) as { variantId?: string; bulkText?: string };
  if (!body.variantId || !body.bulkText?.trim()) {
    return c.json({ error: 'Pilih varian dan isi minimal 1 baris stok.' }, 400);
  }

  const lines = body.bulkText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const items: { email: string; pass: string; note: string | null }[] = [];
  for (const line of lines) {
    const [email, pass, ...rest] = line.split('|').map((p) => p.trim());
    if (!email || !pass) {
      return c.json({ error: `Format baris tidak valid: "${line}". Gunakan email|password|catatan` }, 400);
    }
    items.push({ email, pass, note: rest.join(' | ').trim() || null });
  }

  const stmts = items.map((it) =>
    c.env.DB.prepare(
      `INSERT INTO account_stock (variant_id, credential_email, credential_pass, extra_note) VALUES (?, ?, ?, ?)`
    ).bind(body.variantId!, it.email, it.pass, it.note)
  );
  await c.env.DB.batch(stmts);

  return c.json({ ok: true, added: items.length });
});

// Delete unsold stock item
adminRoutes.delete('/stock/:id', async (c) => {
  const id = Number(c.req.param('id'));
  if (!Number.isFinite(id)) return c.json({ error: 'ID stok tidak valid.' }, 400);
  const res = await c.env.DB.prepare('DELETE FROM account_stock WHERE id = ? AND is_sold = 0').bind(id).run();
  if (!res.meta.changes) return c.json({ error: 'Stok tidak ditemukan atau sudah terjual.' }, 404);
  return c.json({ ok: true });
});

// List all PPOB products
adminRoutes.get('/ppob', async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT id, category, sku_code, label, sublabel, price, eta, is_hot, active
     FROM ppob_products ORDER BY category ASC, sort_order ASC`
  ).all<{
    id: string;
    category: 'pulsa' | 'data' | 'pln' | 'ewallet';
    sku_code: string;
    label: string;
    sublabel: string;
    price: number;
    eta: string;
    is_hot: number;
    active: number;
  }>();

  return c.json({
    ppob: results.map((p) => ({
      id: p.id,
      category: p.category,
      skuCode: p.sku_code,
      label: p.label,
      sublabel: p.sublabel,
      price: p.price,
      eta: p.eta,
      hot: Boolean(p.is_hot),
      active: Boolean(p.active),
    })),
  });
});

// Update PPOB product
adminRoutes.patch('/ppob/:id', async (c) => {
  const id = c.req.param('id');
  const body = (await c.req.json()) as {
    price?: number;
    active?: boolean;
    hot?: boolean;
    skuCode?: string;
  };

  const fields: string[] = [];
  const vals: unknown[] = [];

  if (body.price !== undefined) {
    const p = Number(body.price);
    if (!Number.isFinite(p) || p < 500) return c.json({ error: 'Harga PPOB tidak valid.' }, 400);
    fields.push('price = ?');
    vals.push(Math.round(p));
  }
  if (typeof body.active === 'boolean') {
    fields.push('active = ?');
    vals.push(body.active ? 1 : 0);
  }
  if (typeof body.hot === 'boolean') {
    fields.push('is_hot = ?');
    vals.push(body.hot ? 1 : 0);
  }
  if (typeof body.skuCode === 'string' && body.skuCode.trim()) {
    fields.push('sku_code = ?');
    vals.push(body.skuCode.trim());
  }

  if (!fields.length) return c.json({ error: 'Tidak ada perubahan.' }, 400);
  vals.push(id);

  const res = await c.env.DB.prepare(`UPDATE ppob_products SET ${fields.join(', ')} WHERE id = ?`)
    .bind(...vals)
    .run();
  if (!res.meta.changes) return c.json({ error: 'Produk PPOB tidak ditemukan.' }, 404);
  return c.json({ ok: true });
});

// List all orders
adminRoutes.get('/orders', async (c) => {
  const status = c.req.query('status');
  const validStatuses = ['menunggu_bayar', 'diproses', 'sukses', 'gagal'];
  const where = status && validStatuses.includes(status) ? 'WHERE o.status = ?' : '';
  const stmt = c.env.DB.prepare(
    `SELECT o.*, u.first_name, u.username
     FROM orders o
     LEFT JOIN users u ON u.id = o.user_id
     ${where}
     ORDER BY o.created_at DESC
     LIMIT 50`
  );
  const { results } = where
    ? await stmt.bind(status!).all<OrderRow & { first_name: string | null; username: string | null }>()
    : await stmt.all<OrderRow & { first_name: string | null; username: string | null }>();

  return c.json({
    orders: results.map((o) => ({
      id: o.id,
      userId: o.user_id,
      userName: o.first_name || 'User',
      username: o.username,
      kind: o.kind,
      productId: o.product_id,
      title: o.title,
      target: o.target,
      price: o.price,
      paymentMethod: o.payment_method,
      status: o.status,
      secret: o.secret_json ? (JSON.parse(o.secret_json) as OrderSecret) : null,
      createdAt: o.created_at,
    })),
  });
});

// Update order status / secret & optionally notify buyer
adminRoutes.patch('/orders/:id', async (c) => {
  const id = c.req.param('id');
  const body = (await c.req.json()) as {
    status?: OrderStatus;
    secret?: OrderSecret | null;
    notify?: boolean;
  };

  const order = await c.env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(id).first<OrderRow>();
  if (!order) return c.json({ error: 'Order tidak ditemukan.' }, 404);

  const nextStatus = body.status || order.status;
  const nextSecretJson = body.secret !== undefined ? (body.secret ? JSON.stringify(body.secret) : null) : order.secret_json;

  await c.env.DB.prepare(
    `UPDATE orders SET status = ?, secret_json = ?, updated_at = datetime('now') WHERE id = ?`
  )
    .bind(nextStatus, nextSecretJson, id)
    .run();

  const updated: OrderRow = { ...order, status: nextStatus, secret_json: nextSecretJson };
  if (body.notify) {
    await sendOrderReceipt(c.env, updated);
  }

  return c.json({
    ok: true,
    order: {
      id: updated.id,
      status: updated.status,
      secret: updated.secret_json ? (JSON.parse(updated.secret_json) as OrderSecret) : null,
    },
  });
});

// List users & balances
adminRoutes.get('/users', async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT u.id, u.username, u.first_name, u.balance, u.created_at,
            (SELECT COUNT(*) FROM orders o WHERE o.user_id = u.id) as order_count
     FROM users u
     ORDER BY u.created_at DESC
     LIMIT 100`
  ).all<{
    id: number;
    username: string | null;
    first_name: string;
    balance: number;
    created_at: string;
    order_count: number;
  }>();

  return c.json({
    users: results.map((u) => ({
      id: u.id,
      username: u.username,
      firstName: u.first_name,
      balance: Number(u.balance),
      orderCount: Number(u.order_count),
      createdAt: u.created_at,
    })),
  });
});

// Adjust user balance (+ / -)
adminRoutes.post('/users/:id/balance', async (c) => {
  const userId = Number(c.req.param('id'));
  const body = (await c.req.json()) as { delta?: number };
  const delta = Math.round(Number(body.delta));

  if (!Number.isFinite(userId) || !Number.isFinite(delta) || delta === 0) {
    return c.json({ error: 'Nominal penyesuaian saldo tidak valid.' }, 400);
  }

  if (delta < 0) {
    const res = await c.env.DB.prepare(
      `UPDATE users SET balance = balance + ?, updated_at = datetime('now') WHERE id = ? AND balance + ? >= 0`
    )
      .bind(delta, userId, delta)
      .run();
    if (!res.meta.changes) return c.json({ error: 'User tidak ditemukan atau saldo tidak cukup.' }, 400);
  } else {
    const res = await c.env.DB.prepare(
      `UPDATE users SET balance = balance + ?, updated_at = datetime('now') WHERE id = ?`
    )
      .bind(delta, userId)
      .run();
    if (!res.meta.changes) return c.json({ error: 'User tidak ditemukan.' }, 404);
  }

  const user = await c.env.DB.prepare('SELECT balance FROM users WHERE id = ?')
    .bind(userId)
    .first<{ balance: number }>();

  return c.json({ ok: true, balance: Number(user?.balance ?? 0) });
});

// Store settings
adminRoutes.get('/settings', async (c) => {
  const settings = await getStoreSettings(c.env);
  return c.json({ settings });
});

adminRoutes.patch('/settings', async (c) => {
  const body = (await c.req.json()) as Partial<StoreSettings>;
  if (body.name !== undefined && (!body.name.trim() || body.name.trim().length > 40)) {
    return c.json({ error: 'Nama toko wajib diisi (maks 40 karakter).' }, 400);
  }
  const settings = await updateStoreSettings(c.env, body);
  return c.json({ ok: true, settings });
});
