-- Store settings (editable from Admin Panel)
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT OR IGNORE INTO settings (key, value) VALUES
  ('store_name', 'NusaVault'),
  ('store_tagline', 'Akun Premium & PPOB'),
  ('support_username', ''),
  ('announcement', '');
