PRAGMA foreign_keys = ON;

-- Telegram users & wallet balance
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, -- Telegram user ID
  username TEXT,
  first_name TEXT NOT NULL DEFAULT 'User',
  balance INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Premium account catalog
CREATE TABLE IF NOT EXISTS account_products (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  tagline TEXT NOT NULL,
  badge TEXT NOT NULL,
  color TEXT NOT NULL,
  warranty TEXT NOT NULL,
  delivery TEXT NOT NULL DEFAULT 'Instant',
  note TEXT NOT NULL DEFAULT '',
  featured INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1
);

-- Variants (Sharing/Private x duration in months)
CREATE TABLE IF NOT EXISTS account_variants (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL,
  tier TEXT NOT NULL CHECK (tier IN ('Sharing', 'Private')),
  duration_months INTEGER NOT NULL,
  price INTEGER NOT NULL,
  FOREIGN KEY (product_id) REFERENCES account_products(id) ON DELETE CASCADE
);

-- Actual digital inventory for premium accounts
CREATE TABLE IF NOT EXISTS account_stock (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  variant_id TEXT NOT NULL,
  credential_email TEXT NOT NULL,
  credential_pass TEXT NOT NULL,
  extra_note TEXT,
  is_sold INTEGER NOT NULL DEFAULT 0,
  sold_order_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (variant_id) REFERENCES account_variants(id) ON DELETE CASCADE
);

-- PPOB catalog (Pulsa, Paket Data, Token PLN, E-Wallet)
CREATE TABLE IF NOT EXISTS ppob_products (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL CHECK (category IN ('pulsa', 'data', 'pln', 'ewallet')),
  sku_code TEXT NOT NULL,
  label TEXT NOT NULL,
  sublabel TEXT NOT NULL,
  price INTEGER NOT NULL,
  eta TEXT NOT NULL DEFAULT '< 5 dtk',
  is_hot INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1
);

-- Orders (both premium accounts & PPOB)
CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('akun', 'ppob')),
  product_id TEXT NOT NULL,
  title TEXT NOT NULL,
  target TEXT NOT NULL,
  price INTEGER NOT NULL,
  payment_method TEXT NOT NULL CHECK (payment_method IN ('saldo', 'qris')),
  status TEXT NOT NULL CHECK (status IN ('menunggu_bayar', 'diproses', 'sukses', 'gagal')),
  provider_ref TEXT,
  secret_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id)
);

-- Wallet top-ups
CREATE TABLE IF NOT EXISTS topups (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  amount INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'paid', 'expired')),
  payment_ref TEXT,
  qr_payload TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id)
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_stock_variant_sold ON account_stock(variant_id, is_sold);
CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ppob_cat ON ppob_products(category, sort_order);

-- Seed premium accounts
INSERT OR IGNORE INTO account_products (id, name, tagline, badge, color, warranty, delivery, note, featured, sort_order) VALUES
  ('chatgpt', 'ChatGPT Plus', 'GPT-5 · Voice · Deep Research', 'AI', '#10A37F', 'Full 30 Hari', 'Instant', 'Bisa pakai email pribadi untuk paket Private.', 1, 1),
  ('netflix', 'Netflix 4K', 'UHD HDR · 1 Profil PIN', 'N', '#E50914', 'Full Garansi', 'Instant', 'Anti on-hold, bebas ganti region.', 0, 2),
  ('spotify', 'Spotify Prem', 'Individual / Family Plan', 'S', '#1DB954', 'Garansi Penuh', 'Instant', 'Invite via link atau akun baru.', 0, 3),
  ('canva', 'Canva Pro', 'Brand Kit · Magic Studio', 'C', '#00C4CC', 'Full Garansi', '< 2 dtk', 'Invite langsung ke email Canva kamu.', 0, 4),
  ('capcut', 'CapCut Pro', '4K Export · AI Caption', 'CC', '#64748B', 'Full Garansi', 'Instant', 'Support HP & Desktop bersamaan.', 0, 5),
  ('youtube', 'YouTube Prem', 'No Ads · YT Music', 'YT', '#FF0033', 'Full Garansi', 'Instant', 'Invite family group tanpa password.', 0, 6);

-- Seed variants
INSERT OR IGNORE INTO account_variants (id, product_id, tier, duration_months, price) VALUES
  ('chatgpt-sh-1', 'chatgpt', 'Sharing', 1, 35000),
  ('chatgpt-sh-3', 'chatgpt', 'Sharing', 3, 95000),
  ('chatgpt-pr-1', 'chatgpt', 'Private', 1, 279000),
  ('netflix-sh-1', 'netflix', 'Sharing', 1, 28000),
  ('netflix-sh-3', 'netflix', 'Sharing', 3, 75000),
  ('netflix-pr-1', 'netflix', 'Private', 1, 115000),
  ('spotify-sh-1', 'spotify', 'Sharing', 1, 18000),
  ('spotify-pr-1', 'spotify', 'Private', 1, 42000),
  ('canva-sh-1', 'canva', 'Sharing', 1, 12000),
  ('canva-sh-12', 'canva', 'Sharing', 12, 89000),
  ('capcut-sh-1', 'capcut', 'Sharing', 1, 19000),
  ('capcut-pr-1', 'capcut', 'Private', 1, 68000),
  ('youtube-sh-1', 'youtube', 'Sharing', 1, 15000),
  ('youtube-pr-1', 'youtube', 'Private', 1, 49000);

-- Seed sample inventory (ganti dengan stok asli sebelum production)
INSERT OR IGNORE INTO account_stock (id, variant_id, credential_email, credential_pass, extra_note) VALUES
  (1, 'chatgpt-sh-1', 'ai.slot01@nusavault.id', 'Nusa#AI01', 'Jangan ubah password.'),
  (2, 'chatgpt-sh-1', 'ai.slot02@nusavault.id', 'Nusa#AI02', 'Jangan ubah password.'),
  (3, 'chatgpt-sh-3', 'ai.3m01@nusavault.id', 'Nusa#AI3M', 'Garansi aktif 90 hari.'),
  (4, 'netflix-sh-1', 'nf.4k01@nusavault.id', 'Nusa#NF01', 'Profil 2 · PIN 4819'),
  (5, 'netflix-sh-1', 'nf.4k02@nusavault.id', 'Nusa#NF02', 'Profil 3 · PIN 7720'),
  (6, 'spotify-sh-1', 'sp.fam01@nusavault.id', 'Nusa#SP01', 'Region Indonesia'),
  (7, 'canva-sh-1', 'cv.pro01@nusavault.id', 'Nusa#CV01', 'Join team via link di email'),
  (8, 'capcut-sh-1', 'cc.pro01@nusavault.id', 'Nusa#CC01', 'Max 1 perangkat aktif'),
  (9, 'youtube-sh-1', 'yt.fam01@nusavault.id', 'Nusa#YT01', 'Invite Family Group');

-- Seed PPOB catalog
INSERT OR IGNORE INTO ppob_products (id, category, sku_code, label, sublabel, price, eta, is_hot, sort_order) VALUES
  ('pulsa-5', 'pulsa', 'PULSA5', '5.000', 'Pulsa Reguler', 6200, '< 5 dtk', 0, 1),
  ('pulsa-10', 'pulsa', 'PULSA10', '10.000', 'Pulsa Reguler', 11100, '< 5 dtk', 0, 2),
  ('pulsa-25', 'pulsa', 'PULSA25', '25.000', 'Pulsa Reguler', 25700, '< 5 dtk', 0, 3),
  ('pulsa-50', 'pulsa', 'PULSA50', '50.000', 'Admin Rp0', 50500, '< 5 dtk', 1, 4),
  ('pulsa-100', 'pulsa', 'PULSA100', '100.000', 'Best Rate', 99800, '< 5 dtk', 0, 5),
  ('data-3', 'data', 'DATA3G', '3 GB', 'Masa 7 Hari', 14500, '< 10 dtk', 0, 1),
  ('data-7', 'data', 'DATA7G', '7 GB', 'Masa 30 Hari', 28900, '< 10 dtk', 0, 2),
  ('data-15', 'data', 'DATA15G', '15 GB', 'All Jaringan', 46500, '< 10 dtk', 1, 3),
  ('data-25', 'data', 'DATA25G', '25 GB', 'All Jaringan', 68000, '< 10 dtk', 0, 4),
  ('pln-20', 'pln', 'PLN20', '20.000', 'Admin Rp800', 20800, '< 5 dtk', 0, 1),
  ('pln-50', 'pln', 'PLN50', '50.000', 'Admin Rp800', 50800, '< 5 dtk', 1, 2),
  ('pln-100', 'pln', 'PLN100', '100.000', 'Admin Rp800', 100800, '< 5 dtk', 0, 3),
  ('pln-200', 'pln', 'PLN200', '200.000', 'Admin Rp500', 200500, '< 5 dtk', 0, 4),
  ('ew-20', 'ewallet', 'EW20', '20.000', 'DANA · OVO · GoPay', 21200, '< 8 dtk', 0, 1),
  ('ew-50', 'ewallet', 'EW50', '50.000', 'DANA · OVO · GoPay', 51000, '< 8 dtk', 1, 2),
  ('ew-100', 'ewallet', 'EW100', '100.000', 'Admin Rp800', 100800, '< 8 dtk', 0, 3),
  ('ew-200', 'ewallet', 'EW200', '200.000', 'Admin Rp500', 200500, '< 8 dtk', 0, 4);
