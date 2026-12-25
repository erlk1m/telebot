import { Bot, InlineKeyboard } from 'grammy';
import type { Env, OrderRow, OrderSecret } from '../types';
import { isAdminTelegramId } from '../routes/admin';
import { getStoreSettings } from '../lib/settings';

function formatRp(amount: number): string {
  return `Rp ${Number(amount).toLocaleString('id-ID')}`;
}

export function createBot(env: Env): Bot {
  const bot = new Bot(env.BOT_TOKEN);
  const miniAppUrl = env.MINI_APP_URL || 'https://your-project.pages.dev';

  bot.command('start', async (ctx) => {
    const user = ctx.from;
    if (user) {
      await env.DB.prepare(
        `INSERT INTO users (id, username, first_name) VALUES (?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET username = excluded.username, first_name = excluded.first_name, updated_at = datetime('now')`
      )
        .bind(user.id, user.username || null, user.first_name || 'User')
        .run();
    }

    const store = await getStoreSettings(env);
    const kb = new InlineKeyboard().webApp(`Buka ${store.name}`, miniAppUrl);
    await ctx.reply(
      `Halo *${escapeMd(user?.first_name || 'Kak')}*\\! Selamat datang di *${escapeMd(store.name)}*\\.\n\n` +
        `Pilih *Akun Premium* atau *PPOB* \\(Pulsa, Data, Token PLN, E\\-Wallet\\) langsung dari Mini App di bawah\\.`,
      {
        parse_mode: 'MarkdownV2',
        reply_markup: kb,
      }
    );
  });

  bot.command('saldo', async (ctx) => {
    if (!ctx.from) return;
    const row = await env.DB.prepare('SELECT balance FROM users WHERE id = ?')
      .bind(ctx.from.id)
      .first<{ balance: number }>();
    const balance = row?.balance ?? 0;
    const kb = new InlineKeyboard().webApp('Top Up di Mini App', miniAppUrl);
    await ctx.reply(`Saldo kamu saat ini: *${escapeMd(formatRp(balance))}*`, {
      parse_mode: 'MarkdownV2',
      reply_markup: kb,
    });
  });

  bot.command('riwayat', async (ctx) => {
    if (!ctx.from) return;
    const { results } = await env.DB.prepare(
      'SELECT id, title, price, status FROM orders WHERE user_id = ? ORDER BY created_at DESC LIMIT 5'
    )
      .bind(ctx.from.id)
      .all<Pick<OrderRow, 'id' | 'title' | 'price' | 'status'>>();

    if (!results.length) {
      await ctx.reply('Belum ada transaksi. Buka Mini App untuk mulai belanja.');
      return;
    }

    const lines = results.map(
      (o) => `• *${escapeMd(o.id)}* — ${escapeMd(o.title)} \\(${escapeMd(formatRp(o.price))}\\) · _${escapeMd(o.status)}_`
    );
    await ctx.reply(`*5 Transaksi Terakhir:*\n${lines.join('\n')}`, { parse_mode: 'MarkdownV2' });
  });

  bot.command('admin', async (ctx) => {
    if (!ctx.from || !isAdminTelegramId(env, ctx.from.id)) {
      await ctx.reply('Akses ditolak. Perintah ini hanya untuk admin.');
      return;
    }

    const adminUrl = `${miniAppUrl.replace(/\/$/, '')}/admin`;
    const kb = new InlineKeyboard().webApp('Buka Admin Panel', adminUrl);
    await ctx.reply('Panel admin siap digunakan\\. Tekan tombol di bawah untuk membuka\\.', {
      parse_mode: 'MarkdownV2',
      reply_markup: kb,
    });
  });

  return bot;
}

export async function sendOrderReceipt(env: Env, order: OrderRow): Promise<void> {
  if (!env.BOT_TOKEN || env.BOT_TOKEN.startsWith('123456789:')) return;

  const secret: OrderSecret = order.secret_json ? (JSON.parse(order.secret_json) as OrderSecret) : {};
  const lines = [
    `*Transaksi ${order.status === 'sukses' ? 'Berhasil' : order.status === 'gagal' ? 'Gagal' : 'Diproses'}*`,
    `ID: \`${escapeMdCode(order.id)}\``,
    `Produk: ${escapeMd(order.title)}`,
    `Tujuan: ${escapeMd(order.target)}`,
    `Total: *${escapeMd(formatRp(order.price))}*`,
  ];

  if (secret.email) lines.push(`\nEmail: \`${escapeMdCode(secret.email)}\``);
  if (secret.pass) lines.push(`Password: \`${escapeMdCode(secret.pass)}\``);
  if (secret.token) lines.push(`\nToken PLN:\n\`${escapeMdCode(secret.token)}\``);
  if (secret.sn) lines.push(`\nSN: \`${escapeMdCode(secret.sn)}\``);
  if (secret.note) lines.push(`\nCatatan: ${escapeMd(secret.note)}`);

  const kb = new InlineKeyboard();
  if (env.MINI_APP_URL) {
    kb.webApp('Buka Toko Lagi', env.MINI_APP_URL);
  }

  try {
    const bot = new Bot(env.BOT_TOKEN);
    await bot.api.sendMessage(order.user_id, lines.join('\n'), {
      parse_mode: 'MarkdownV2',
      reply_markup: env.MINI_APP_URL ? kb : undefined,
    });
  } catch (err) {
    console.error('Failed to send Telegram receipt:', err);
  }
}

function escapeMd(value: string): string {
  return String(value).replace(/[_*[\]()~`>#+\-=|{}.!]/g, '\\$&');
}

function escapeMdCode(value: string): string {
  return String(value).replace(/([`\\])/g, '\\$1');
}
