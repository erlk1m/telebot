import type { Env } from '../types';

export interface StoreSettings {
  name: string;
  tagline: string;
  supportUsername: string;
  announcement: string;
}

const DEFAULT_TAGLINE = 'Akun Premium & PPOB';

export async function getStoreSettings(env: Env): Promise<StoreSettings> {
  const fallbackName = env.APP_NAME || 'NusaVault';
  try {
    const { results } = await env.DB.prepare(
      `SELECT key, value FROM settings WHERE key IN ('store_name', 'store_tagline', 'support_username', 'announcement')`
    ).all<{ key: string; value: string }>();

    const map = new Map<string, string>();
    for (const row of results) {
      map.set(row.key, row.value);
    }

    return {
      name: (map.get('store_name') || '').trim() || fallbackName,
      tagline: (map.get('store_tagline') || '').trim() || DEFAULT_TAGLINE,
      supportUsername: (map.get('support_username') || '').trim().replace(/^@+/, ''),
      announcement: (map.get('announcement') || '').trim(),
    };
  } catch {
    return {
      name: fallbackName,
      tagline: DEFAULT_TAGLINE,
      supportUsername: '',
      announcement: '',
    };
  }
}

export async function updateStoreSettings(
  env: Env,
  input: Partial<StoreSettings>
): Promise<StoreSettings> {
  const updates: [string, string][] = [];

  if (typeof input.name === 'string') {
    const val = input.name.trim().slice(0, 40);
    if (val) updates.push(['store_name', val]);
  }
  if (typeof input.tagline === 'string') {
    updates.push(['store_tagline', input.tagline.trim().slice(0, 80)]);
  }
  if (typeof input.supportUsername === 'string') {
    updates.push(['support_username', input.supportUsername.trim().replace(/^@+/, '').slice(0, 40)]);
  }
  if (typeof input.announcement === 'string') {
    updates.push(['announcement', input.announcement.trim().slice(0, 200)]);
  }

  if (updates.length) {
    const stmts = updates.map(([key, value]) =>
      env.DB.prepare(
        `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, datetime('now'))
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`
      ).bind(key, value)
    );
    await env.DB.batch(stmts);
  }

  return getStoreSettings(env);
}
