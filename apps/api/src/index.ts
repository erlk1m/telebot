import { Hono, type MiddlewareHandler } from 'hono';
import { cors } from 'hono/cors';
import { webhookCallback } from 'grammy';
import { createHmac } from 'node:crypto';
import type { Env, OrderRow, OrderSecret, TelegramUser } from './types';
import { generateId, safeEqual } from './lib/crypto';
import { verifyTelegramInitData } from './lib/telegram-auth';
import { createBot, sendOrderReceipt } from './bot';
import { getPpobProvider } from './providers/ppob';
import { getPaymentProvider } from './providers/payment';
import { adminRoutes, isAdminTelegramId } from './routes/admin';
import { getStoreSettings } from './lib/settings';

type Variables = {
  tgUser: TelegramUser;
};

const app = new Hono<{ Bindings: Env; Variables: Variables }>();

app.use('/api/*', async (c, next) => {
  const allowed = (c.env.ALLOWED_ORIGINS || 'http://localhost:5173')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  return cors({
    origin: (origin) => {
      if (!origin) return allowed[0] || '*';
      return allowed.includes(origin) ? origin : '';
    },
    allowHeaders: ['Content-Type', 'X-Telegram-Init-Data', 'X-Dev-User-Id', 'X-Dev-User-Name', 'X-Admin-Secret'],
    allowMethods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
  })(c, next);
});

app.get('/api/health', (c) =>
  c.json({
    ok: true,
    app: c.env.APP_NAME || 'NusaVault',
    ppobProvider: c.env.PPOB_PROVIDER || 'mock',
    paymentProvider: c.env.PAYMENT_PROVIDER || 'mock',
    ts: new Date().toISOString(),
  })
);

// Public catalog (accounts + variants + live stock count, and PPOB products)
app.get('/api/catalog', async (c) => {
  const [productsRes, variantsRes, stockRes, ppobRes, store] = await Promise.all([
    c.env.DB.prepare(
      'SELECT id, name, tagline, badge, color, warranty, delivery, note, featured, image_url FROM account_products WHERE active = 1 ORDER BY sort_order ASC'
    ).all<{
      id: string;
      name: string;
      tagline: string;
      badge: string;
      color: string;
      warranty: string;
      delivery: string;
      note: string;
      featured: number;
      image_url: string | null;
    }>(),
    c.env.DB.prepare(
      'SELECT id, product_id, tier, duration_months, price FROM account_variants ORDER BY tier DESC, duration_months ASC'
    ).all<{ id: string; product_id: string; tier: 'Sharing' | 'Private'; duration_months: number; price: number }>(),
    c.env.DB.prepare(
      'SELECT variant_id, COUNT(*) as available FROM account_stock WHERE is_sold = 0 GROUP BY variant_id'
    ).all<{ variant_id: string; available: number }>(),
    c.env.DB.prepare(
      'SELECT id, category, sku_code, label, sublabel, price, eta, is_hot FROM ppob_products WHERE active = 1 ORDER BY category ASC, sort_order ASC'
    ).all<{
      id: string;
      category: 'pulsa' | 'data' | 'pln' | 'ewallet';
      sku_code: string;
      label: string;
      sublabel: string;
      price: number;
      eta: string;
      is_hot: number;
    }>(),
    getStoreSettings(c.env),
  ]);

  const stockMap = new Map<string, number>();
  for (const s of stockRes.results) {
    stockMap.set(s.variant_id, Number(s.available));
  }

  const accounts = productsRes.results.map((p) => {
    const variants = variantsRes.results
      .filter((v) => v.product_id === p.id)
      .map((v) => ({
        id: v.id,
        tier: v.tier,
        durationMonths: v.duration_months,
        price: v.price,
        stock: stockMap.get(v.id) ?? 0,
      }));
    const totalStock = variants.reduce((sum, v) => sum + v.stock, 0);
    return {
      id: p.id,
      name: p.name,
      tagline: p.tagline,
      badge: p.badge,
      color: p.color,
      warranty: p.warranty,
      delivery: p.delivery,
      note: p.note,
      imageUrl: p.image_url || '',
      featured: Boolean(p.featured),
      stock: totalStock,
      variants,
    };
  });

  const ppob = ppobRes.results.map((p) => ({
    id: p.id,
    category: p.category,
    skuCode: p.sku_code,
    label: p.label,
    sublabel: p.sublabel,
    price: p.price,
    eta: p.eta,
    hot: Boolean(p.is_hot),
  }));

  return c.json({ store, accounts, ppob });
});

// Telegram webhook
app.post('/api/webhooks/telegram', async (c) => {
  const expectedSecret = c.env.TELEGRAM_WEBHOOK_SECRET;
  if (!expectedSecret) {
    if (c.env.ALLOW_DEV_AUTH !== 'true') {
      return c.json({ error: 'TELEGRAM_WEBHOOK_SECRET belum dikonfigurasi.' }, 503);
    }
  } else {
    const headerSecret = c.req.header('X-Telegram-Bot-Api-Secret-Token') || '';
    if (!safeEqual(headerSecret, expectedSecret)) {
      return c.json({ error: 'Unauthorized webhook' }, 401);
    }
  }
  const bot = createBot(c.env);
  return webhookCallback(bot, 'hono')(c);
});

// Digiflazz callback webhook (inbound HTTPS — no static IP required)
app.post('/api/webhooks/digiflazz', async (c) => {
  const rawBody = await c.req.text();
  const secret = c.env.DIGIFLAZZ_WEBHOOK_SECRET;
  if (!secret) {
    if (c.env.ALLOW_DEV_AUTH !== 'true') {
      return c.json({ error: 'DIGIFLAZZ_WEBHOOK_SECRET belum dikonfigurasi.' }, 503);
    }
  } else {
    const sigHeader = c.req.header('X-Hub-Signature') || '';
    const expected = 'sha1=' + createHmac('sha1', secret).update(rawBody).digest('hex');
    if (!safeEqual(sigHeader, expected)) {
      return c.json({ error: 'Invalid signature' }, 401);
    }
  }

  let payload: { data?: { ref_id?: string; status?: string; sn?: string; message?: string } };
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return c.json({ error: 'Invalid JSON' }, 400);
  }

  const refId = payload.data?.ref_id;
  const statusRaw = (payload.data?.status || '').toLowerCase();
  if (!refId) return c.json({ ok: true });

  const order = await c.env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(refId).first<OrderRow>();
  if (!order) return c.json({ ok: true });

  // Idempotency: ignore callbacks for already-finalized orders
  if (order.status === 'sukses' || order.status === 'gagal') {
    return c.json({ ok: true, skipped: true });
  }

  const newStatus = statusRaw === 'sukses' ? 'sukses' : statusRaw === 'gagal' ? 'gagal' : 'diproses';
  const secretObj: OrderSecret = payload.data?.sn
    ? order.title.toLowerCase().includes('pln')
      ? { token: payload.data.sn }
      : { sn: payload.data.sn }
    : {};
  const secretJsonUpdate = Object.keys(secretObj).length ? JSON.stringify(secretObj) : null;

  const updateRes = await c.env.DB.prepare(
    `UPDATE orders SET status = ?, secret_json = COALESCE(?, secret_json), updated_at = datetime('now')
     WHERE id = ? AND status NOT IN ('sukses', 'gagal')`
  )
    .bind(newStatus, secretJsonUpdate, order.id)
    .run();

  if (!updateRes.meta.changes) {
    return c.json({ ok: true, skipped: true });
  }

  if (newStatus === 'gagal' && order.payment_method === 'saldo') {
    await c.env.DB.prepare(`UPDATE users SET balance = balance + ?, updated_at = datetime('now') WHERE id = ?`)
      .bind(order.price, order.user_id)
      .run();
  }

  const updated: OrderRow = {
    ...order,
    status: newStatus,
    secret_json: secretJsonUpdate ?? order.secret_json,
  };
  await sendOrderReceipt(c.env, updated);

  return c.json({ ok: true });
});

// Auth middleware for user-specific routes
const requireUser: MiddlewareHandler<{ Bindings: Env; Variables: Variables }> = async (c, next) => {
  const initData = c.req.header('X-Telegram-Init-Data') || '';
  let user: TelegramUser | null = null;

  if (initData) {
    user = await verifyTelegramInitData(initData, c.env.BOT_TOKEN);
  } else if (c.env.ALLOW_DEV_AUTH === 'true') {
    const devId = Number(c.req.header('X-Dev-User-Id') || '100001');
    const devName = c.req.header('X-Dev-User-Name') || 'Erl (Dev)';
    if (Number.isFinite(devId) && devId > 0) {
      user = { id: devId, first_name: devName, username: 'dev_user' };
    }
  }

  if (!user) {
    return c.json({ error: 'Autentikasi Telegram tidak valid. Buka melalui aplikasi Telegram.' }, 401);
  }

  await c.env.DB.prepare(
    `INSERT INTO users (id, username, first_name, balance) VALUES (?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET username = excluded.username, first_name = excluded.first_name, updated_at = datetime('now')`
  )
    .bind(user.id, user.username || null, user.first_name || 'User', c.env.ALLOW_DEV_AUTH === 'true' ? 245000 : 0)
    .run();

  c.set('tgUser', user);
  await next();
};

app.get('/api/me', requireUser, async (c) => {
  const tgUser = c.get('tgUser');
  const row = await c.env.DB.prepare('SELECT id, username, first_name, balance FROM users WHERE id = ?')
    .bind(tgUser.id)
    .first<{ id: number; username: string | null; first_name: string; balance: number }>();

  return c.json({
    user: row ?? { id: tgUser.id, username: tgUser.username || null, first_name: tgUser.first_name, balance: 0 },
    isAdmin: isAdminTelegramId(c.env, tgUser.id),
  });
});

app.route('/api/admin', adminRoutes);

app.get('/api/orders', requireUser, async (c) => {
  const tgUser = c.get('tgUser');
  const { results } = await c.env.DB.prepare(
    'SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC LIMIT 30'
  )
    .bind(tgUser.id)
    .all<OrderRow>();

  return c.json({
    orders: results.map((o) => ({
      id: o.id,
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

// Create premium account order
app.post('/api/orders/account', requireUser, async (c) => {
  const tgUser = c.get('tgUser');
  const body = (await c.req.json()) as { variantId?: string; paymentMethod?: 'saldo' | 'qris'; note?: string };
  if (!body.variantId || !['saldo', 'qris'].includes(body.paymentMethod || '')) {
    return c.json({ error: 'Data pesanan tidak lengkap.' }, 400);
  }

  const variant = await c.env.DB.prepare(
    `SELECT v.id, v.tier, v.duration_months, v.price, p.name as product_name, p.warranty
     FROM account_variants v
     JOIN account_products p ON p.id = v.product_id
     WHERE v.id = ? AND p.active = 1`
  )
    .bind(body.variantId)
    .first<{ id: string; tier: string; duration_months: number; price: number; product_name: string; warranty: string }>();

  if (!variant) return c.json({ error: 'Varian produk tidak ditemukan.' }, 404);

  const stockCheck = await c.env.DB.prepare(
    'SELECT id FROM account_stock WHERE variant_id = ? AND is_sold = 0 LIMIT 1'
  )
    .bind(variant.id)
    .first<{ id: number }>();

  if (!stockCheck) {
    return c.json({ error: 'Stok varian ini sedang habis. Pilih durasi/tipe lain.' }, 409);
  }

  const orderId = generateId('NV');
  const durLabel = variant.duration_months === 12 ? '1 Thn' : `${variant.duration_months} Bln`;
  const title = `${variant.product_name} · ${variant.tier} (${durLabel})`;
  const target = body.note?.trim() || `${variant.tier} · ${variant.warranty}`;

  if (body.paymentMethod === 'saldo') {
    const deduct = await c.env.DB.prepare(
      'UPDATE users SET balance = balance - ?, updated_at = datetime(\'now\') WHERE id = ? AND balance >= ?'
    )
      .bind(variant.price, tgUser.id, variant.price)
      .run();

    if (!deduct.meta.changes) {
      return c.json({ error: 'Saldo tidak mencukupi.' }, 400);
    }

    const order: OrderRow = {
      id: orderId,
      user_id: tgUser.id,
      kind: 'akun',
      product_id: variant.id,
      title,
      target,
      price: variant.price,
      payment_method: 'saldo',
      status: 'diproses',
      provider_ref: null,
      secret_json: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    await c.env.DB.prepare(
      `INSERT INTO orders (id, user_id, kind, product_id, title, target, price, payment_method, status)
       VALUES (?, ?, 'akun', ?, ?, ?, ?, 'saldo', 'diproses')`
    )
      .bind(order.id, order.user_id, order.product_id, order.title, order.target, order.price)
      .run();

    const fulfilled = await fulfillAccountOrder(c.env, order);
    return c.json({ order: formatOrderResponse(fulfilled) });
  }

  // QRIS flow
  const payment = getPaymentProvider(c.env);
  const invoice = await payment.createQris(orderId, variant.price, title);

  await c.env.DB.prepare(
    `INSERT INTO orders (id, user_id, kind, product_id, title, target, price, payment_method, status, provider_ref)
     VALUES (?, ?, 'akun', ?, ?, ?, ?, 'qris', 'menunggu_bayar', ?)`
  )
    .bind(orderId, tgUser.id, variant.id, title, target, variant.price, invoice.paymentRef)
    .run();

  return c.json({
    order: {
      id: orderId,
      kind: 'akun',
      title,
      target,
      price: variant.price,
      paymentMethod: 'qris',
      status: 'menunggu_bayar',
      secret: null,
    },
    qris: invoice,
  });
});

// Create PPOB order
app.post('/api/orders/ppob', requireUser, async (c) => {
  const tgUser = c.get('tgUser');
  const body = (await c.req.json()) as { productId?: string; target?: string; paymentMethod?: 'saldo' | 'qris' };
  const targetClean = (body.target || '').replace(/\s+/g, '');

  if (!body.productId || targetClean.length < 8 || !['saldo', 'qris'].includes(body.paymentMethod || '')) {
    return c.json({ error: 'Nomor tujuan atau data pesanan tidak valid.' }, 400);
  }

  const prod = await c.env.DB.prepare(
    'SELECT id, category, sku_code, label, price FROM ppob_products WHERE id = ? AND active = 1'
  )
    .bind(body.productId)
    .first<{ id: string; category: 'pulsa' | 'data' | 'pln' | 'ewallet'; sku_code: string; label: string; price: number }>();

  if (!prod) return c.json({ error: 'Produk PPOB tidak ditemukan.' }, 404);

  const catNames: Record<string, string> = {
    pulsa: 'Pulsa',
    data: 'Paket Data',
    pln: 'Token PLN',
    ewallet: 'E-Wallet',
  };
  const orderId = generateId('NV');
  const title = `${catNames[prod.category] || 'PPOB'} ${prod.label}`;

  if (body.paymentMethod === 'saldo') {
    const deduct = await c.env.DB.prepare(
      'UPDATE users SET balance = balance - ?, updated_at = datetime(\'now\') WHERE id = ? AND balance >= ?'
    )
      .bind(prod.price, tgUser.id, prod.price)
      .run();

    if (!deduct.meta.changes) {
      return c.json({ error: 'Saldo tidak mencukupi.' }, 400);
    }

    const order: OrderRow = {
      id: orderId,
      user_id: tgUser.id,
      kind: 'ppob',
      product_id: prod.id,
      title,
      target: targetClean,
      price: prod.price,
      payment_method: 'saldo',
      status: 'diproses',
      provider_ref: null,
      secret_json: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    await c.env.DB.prepare(
      `INSERT INTO orders (id, user_id, kind, product_id, title, target, price, payment_method, status)
       VALUES (?, ?, 'ppob', ?, ?, ?, ?, 'saldo', 'diproses')`
    )
      .bind(order.id, order.user_id, order.product_id, order.title, order.target, order.price)
      .run();

    const fulfilled = await fulfillPpobOrder(c.env, order, prod.sku_code, prod.category);
    return c.json({ order: formatOrderResponse(fulfilled) });
  }

  const payment = getPaymentProvider(c.env);
  const invoice = await payment.createQris(orderId, prod.price, title);

  await c.env.DB.prepare(
    `INSERT INTO orders (id, user_id, kind, product_id, title, target, price, payment_method, status, provider_ref)
     VALUES (?, ?, 'ppob', ?, ?, ?, ?, 'qris', 'menunggu_bayar', ?)`
  )
    .bind(orderId, tgUser.id, prod.id, title, targetClean, prod.price, invoice.paymentRef)
    .run();

  return c.json({
    order: {
      id: orderId,
      kind: 'ppob',
      title,
      target: targetClean,
      price: prod.price,
      paymentMethod: 'qris',
      status: 'menunggu_bayar',
      secret: null,
    },
    qris: invoice,
  });
});

// Mock QRIS settlement for testing (active only when PAYMENT_PROVIDER=mock)
app.post('/api/orders/:id/mock-pay', requireUser, async (c) => {
  if ((c.env.PAYMENT_PROVIDER || 'mock') !== 'mock') {
    return c.json({ error: 'Endpoint mock dinonaktifkan di production.' }, 403);
  }
  const tgUser = c.get('tgUser');
  const orderId = c.req.param('id');
  const order = await c.env.DB.prepare('SELECT * FROM orders WHERE id = ? AND user_id = ?')
    .bind(orderId, tgUser.id)
    .first<OrderRow>();

  if (!order) return c.json({ error: 'Pesanan tidak ditemukan.' }, 404);
  if (order.status !== 'menunggu_bayar') return c.json({ order: formatOrderResponse(order) });

  // Atomic claim so concurrent requests cannot double-fulfill
  const claim = await c.env.DB.prepare(
    `UPDATE orders SET status = 'diproses', updated_at = datetime('now')
     WHERE id = ? AND user_id = ? AND status = 'menunggu_bayar'`
  )
    .bind(orderId, tgUser.id)
    .run();

  if (!claim.meta.changes) {
    const latest = await c.env.DB.prepare('SELECT * FROM orders WHERE id = ? AND user_id = ?')
      .bind(orderId, tgUser.id)
      .first<OrderRow>();
    return c.json({ order: formatOrderResponse(latest ?? order) });
  }

  const claimedOrder: OrderRow = { ...order, status: 'diproses' };

  if (claimedOrder.kind === 'akun') {
    const fulfilled = await fulfillAccountOrder(c.env, claimedOrder);
    return c.json({ order: formatOrderResponse(fulfilled) });
  }

  const prod = await c.env.DB.prepare('SELECT sku_code, category FROM ppob_products WHERE id = ?')
    .bind(claimedOrder.product_id)
    .first<{ sku_code: string; category: 'pulsa' | 'data' | 'pln' | 'ewallet' }>();

  const fulfilled = await fulfillPpobOrder(
    c.env,
    claimedOrder,
    prod?.sku_code || 'MOCK',
    prod?.category || 'pulsa'
  );
  return c.json({ order: formatOrderResponse(fulfilled) });
});

// Top-up wallet via QRIS
app.post('/api/topups', requireUser, async (c) => {
  const tgUser = c.get('tgUser');
  const body = (await c.req.json()) as { amount?: number };
  const amount = Number(body.amount);
  if (!Number.isFinite(amount) || amount < 10000 || amount > 5000000) {
    return c.json({ error: 'Nominal top up antara Rp 10.000 - Rp 5.000.000.' }, 400);
  }

  const topupId = generateId('TU');
  const payment = getPaymentProvider(c.env);
  const invoice = await payment.createQris(topupId, amount, 'Top Up Saldo');

  await c.env.DB.prepare(
    `INSERT INTO topups (id, user_id, amount, status, payment_ref, qr_payload) VALUES (?, ?, ?, 'pending', ?, ?)`
  )
    .bind(topupId, tgUser.id, amount, invoice.paymentRef, invoice.qrPayload)
    .run();

  return c.json({ topupId, amount, qris: invoice });
});

app.post('/api/topups/:id/mock-pay', requireUser, async (c) => {
  if ((c.env.PAYMENT_PROVIDER || 'mock') !== 'mock') {
    return c.json({ error: 'Endpoint mock dinonaktifkan di production.' }, 403);
  }
  const tgUser = c.get('tgUser');
  const topupId = c.req.param('id');

  const topup = await c.env.DB.prepare(
    `SELECT id, amount, status FROM topups WHERE id = ? AND user_id = ?`
  )
    .bind(topupId, tgUser.id)
    .first<{ id: string; amount: number; status: string }>();

  if (!topup) return c.json({ error: 'Top up tidak ditemukan.' }, 404);
  if (topup.status === 'pending') {
    // Atomic status transition first to prevent double-credit on concurrent requests
    const claim = await c.env.DB.prepare(
      `UPDATE topups SET status = 'paid' WHERE id = ? AND user_id = ? AND status = 'pending'`
    )
      .bind(topupId, tgUser.id)
      .run();

    if (claim.meta.changes) {
      await c.env.DB.prepare(
        `UPDATE users SET balance = balance + ?, updated_at = datetime('now') WHERE id = ?`
      )
        .bind(topup.amount, tgUser.id)
        .run();
    }
  }

  const user = await c.env.DB.prepare('SELECT balance FROM users WHERE id = ?')
    .bind(tgUser.id)
    .first<{ balance: number }>();

  return c.json({ ok: true, balance: user?.balance ?? 0 });
});

// Fulfillment helpers
async function fulfillAccountOrder(env: Env, order: OrderRow): Promise<OrderRow> {
  let reserved: { credential_email: string; credential_pass: string; extra_note: string | null } | null = null;

  for (let attempt = 0; attempt < 3; attempt++) {
    const stock = await env.DB.prepare(
      `SELECT id, credential_email, credential_pass, extra_note
       FROM account_stock WHERE variant_id = ? AND is_sold = 0 ORDER BY id ASC LIMIT 1`
    )
      .bind(order.product_id)
      .first<{ id: number; credential_email: string; credential_pass: string; extra_note: string | null }>();

    if (!stock) break;

    const reserve = await env.DB.prepare(
      `UPDATE account_stock SET is_sold = 1, sold_order_id = ? WHERE id = ? AND is_sold = 0`
    )
      .bind(order.id, stock.id)
      .run();

    if (reserve.meta.changes) {
      reserved = stock;
      break;
    }
  }

  if (!reserved) {
    // Refund if paid via saldo
    if (order.payment_method === 'saldo') {
      await env.DB.prepare(`UPDATE users SET balance = balance + ?, updated_at = datetime('now') WHERE id = ?`)
        .bind(order.price, order.user_id)
        .run();
    }
    await env.DB.prepare(`UPDATE orders SET status = 'gagal', updated_at = datetime('now') WHERE id = ?`)
      .bind(order.id)
      .run();
    const failedOrder: OrderRow = { ...order, status: 'gagal' };
    await sendOrderReceipt(env, failedOrder);
    return failedOrder;
  }

  const secret: OrderSecret = {
    email: reserved.credential_email,
    pass: reserved.credential_pass,
    note: reserved.extra_note || undefined,
  };
  const secretJson = JSON.stringify(secret);

  await env.DB.prepare(
    `UPDATE orders SET status = 'sukses', secret_json = ?, updated_at = datetime('now') WHERE id = ?`
  )
    .bind(secretJson, order.id)
    .run();

  const finalOrder: OrderRow = { ...order, status: 'sukses', secret_json: secretJson };
  await sendOrderReceipt(env, finalOrder);
  return finalOrder;
}

async function fulfillPpobOrder(
  env: Env,
  order: OrderRow,
  skuCode: string,
  category: 'pulsa' | 'data' | 'pln' | 'ewallet'
): Promise<OrderRow> {
  const provider = getPpobProvider(env);
  const res = await provider.fulfill({
    orderId: order.id,
    skuCode,
    category,
    target: order.target,
  });

  if (res.status === 'gagal' && order.payment_method === 'saldo') {
    await env.DB.prepare('UPDATE users SET balance = balance + ? WHERE id = ?')
      .bind(order.price, order.user_id)
      .run();
  }

  const secretJson = res.secret ? JSON.stringify(res.secret) : null;
  await env.DB.prepare(
    `UPDATE orders SET status = ?, provider_ref = ?, secret_json = ?, updated_at = datetime('now') WHERE id = ?`
  )
    .bind(res.status, res.providerRef, secretJson, order.id)
    .run();

  const finalOrder: OrderRow = {
    ...order,
    status: res.status,
    provider_ref: res.providerRef,
    secret_json: secretJson,
  };
  if (res.status === 'sukses' || res.status === 'gagal') {
    await sendOrderReceipt(env, finalOrder);
  }
  return finalOrder;
}

function formatOrderResponse(o: OrderRow) {
  return {
    id: o.id,
    kind: o.kind,
    productId: o.product_id,
    title: o.title,
    target: o.target,
    price: o.price,
    paymentMethod: o.payment_method,
    status: o.status,
    secret: o.secret_json ? (JSON.parse(o.secret_json) as OrderSecret) : null,
    createdAt: o.created_at,
  };
}

export default app;
