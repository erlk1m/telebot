---
description: Project conventions for NusaVault Telegram Store (Cloudflare Pages, Workers, D1).
---

# Project Conventions (NusaVault)

- Architecture: 100% Cloudflare (`apps/web` on Cloudflare Pages, `apps/api` on Cloudflare Workers + D1 with Hono & grammY).
- Keep PPOB & payment integrations behind adapters (`apps/api/src/providers/`) with `mock` defaults so local dev works without external keys or static IPs.
- UI language is Indonesian (`Obsidian Dark` theme with `#C6F432` accent and `tabular-nums` for prices, balances, and tokens).
- Run `npm run typecheck && npm run build:web` to verify changes before committing.
