# NusaVault — Telegram Digital Store (100% Cloudflare)

Telegram Mini App + Bot untuk jualan **Akun Premium** dan **PPOB** (Pulsa, Paket Data, Token PLN, E-Wallet) berjalan penuh di **Cloudflare Pages + Workers + D1**.

## Struktur Project

```text
telebot/
├── apps/
│   ├── web/   # Telegram Mini App (Vite + React + Tailwind v4) -> Cloudflare Pages
│   └── api/   # Bot (grammY) + API (Hono) + D1 -> Cloudflare Workers
└── package.json
```

## 1. Install Dependencies

```bash
npm install
```

## 2. Development Lokal (Mode Mock)

1. Salin `apps/api/.dev.vars.example` menjadi `apps/api/.dev.vars`.
2. Jalankan migrasi D1 lokal:
   ```bash
   npm run db:migrate:local
   ```
3. Jalankan API Worker & Mini App:
   ```bash
   # Terminal 1
   npm run dev:api

   # Terminal 2
   npm run dev:web
   ```
   Buka `http://localhost:5173` — mode `ALLOW_DEV_AUTH=true` otomatis memberi user dev bersaldo `Rp 245.000`.

## 3. Deploy ke Cloudflare (Production)

### A. Buat D1 Database
```bash
cd apps/api
npx wrangler d1 create telebot
```
Tempel `database_id` ke `apps/api/wrangler.toml`, lalu jalankan migrasi remote:
```bash
npm run db:migrate:remote
```

### B. Set Secrets Worker
```bash
cd apps/api
npx wrangler secret put BOT_TOKEN
npx wrangler secret put TELEGRAM_WEBHOOK_SECRET
```
Sesuaikan `MINI_APP_URL`, `ALLOWED_ORIGINS`, dan `ADMIN_TELEGRAM_IDS` di `apps/api/wrangler.toml` (pastikan `ALLOW_DEV_AUTH = "false"` di production).

### C. Deploy API Worker & Pages Mini App
```bash
# Deploy Worker
npm run deploy:api

# Set URL API Worker untuk build Mini App
VITE_API_URL="https://telebot.erlkim.workers.dev" npm run deploy:web
```

### D. Daftarkan Webhook Telegram & BotFather
```bash
curl -X POST "https://api.telegram.org/bot<BOT_TOKEN>/setWebhook" \
  -H "Content-Type: application/json" \
  -d '{
    "url": "https://telebot.erlkim.workers.dev/api/webhooks/telegram",
    "secret_token": "<TELEGRAM_WEBHOOK_SECRET>"
  }'
```
Di `@BotFather` → `/mybots` → pilih bot → **Bot Settings** → **Menu Button** → masukkan URL Cloudflare Pages kamu (`https://nusavault-store.pages.dev`).

## 4. Auto-Deploy via GitHub Actions

Workflow sudah tersedia di `.github/workflows/deploy.yml` dan otomatis berjalan setiap `git push` ke branch `master` (typecheck → migrasi D1 → deploy Worker → deploy Pages).

Atur di **GitHub Repo → Settings → Secrets and variables → Actions**:

**Secrets (wajib):**
- `CLOUDFLARE_API_TOKEN` — token Cloudflare dengan izin *Workers Scripts (Edit)*, *D1 (Edit)*, dan *Cloudflare Pages (Edit)*.
- `CLOUDFLARE_ACCOUNT_ID` — Account ID Cloudflare kamu.

**Variables:**
- `VITE_API_URL` — `https://telebot.erlkim.workers.dev` (tanpa `/` di akhir).
- `CLOUDFLARE_PAGES_PROJECT` *(opsional)* — nama project Pages (default: `nusavault-store`).

Pastikan `database_id` di `apps/api/wrangler.toml` sudah sesuai dengan ID D1 `telebot` sebelum workflow dijalankan.

## 5. Integrasi PPOB (Digiflazz) & Payment Gateway

- **Akun Premium** berjalan **100% di Cloudflare** (stok ada di D1).
- **PPOB** menggunakan adapter di `apps/api/src/providers/ppob.ts`. Secara default berjalan dengan `PPOB_PROVIDER=mock`.
  - Untuk callback Digiflazz (inbound), arahkan ke `https://telebot.erlkim.workers.dev/api/webhooks/digiflazz`.
  - Untuk request transaksi keluar (outbound), isi `DIGIFLAZZ_USERNAME`, `DIGIFLAZZ_API_KEY`, dan jika perlu static IP whitelist, arahkan `DIGIFLAZZ_BASE_URL` ke relay statis kamu dengan `DIGIFLAZZ_RELAY_SECRET`.
- **QRIS Gateway** dapat disambungkan pada adapter `apps/api/src/providers/payment.ts`.
