import { createHash } from 'node:crypto';
import type { Env, OrderSecret } from '../types';

export interface PpobFulfillInput {
  orderId: string;
  skuCode: string;
  category: 'pulsa' | 'data' | 'pln' | 'ewallet';
  target: string;
}

export interface PpobFulfillResult {
  status: 'diproses' | 'sukses' | 'gagal';
  providerRef: string;
  secret?: OrderSecret;
  message?: string;
}

export interface PpobProvider {
  readonly name: string;
  fulfill(input: PpobFulfillInput): Promise<PpobFulfillResult>;
}

/**
 * Default provider for 100% Cloudflare testing without external IP whitelist.
 */
class MockPpobProvider implements PpobProvider {
  readonly name = 'mock';

  async fulfill(input: PpobFulfillInput): Promise<PpobFulfillResult> {
    const rand4 = () => String(Math.floor(1000 + Math.random() * 9000));
    if (input.category === 'pln') {
      return {
        status: 'sukses',
        providerRef: `MOCK-${input.orderId}`,
        secret: { token: `${rand4()} ${rand4()} ${rand4()} ${rand4()} ${rand4()}` },
      };
    }
    return {
      status: 'sukses',
      providerRef: `MOCK-${input.orderId}`,
      secret: { sn: `SN${Date.now().toString().slice(-10)}` },
    };
  }
}

/**
 * Digiflazz adapter.
 * Note: Digiflazz requires IP whitelisting for outbound POST /transaction requests.
 * Set DIGIFLAZZ_BASE_URL to your static-IP relay endpoint when running on Cloudflare Workers.
 */
class DigiflazzProvider implements PpobProvider {
  readonly name = 'digiflazz';

  constructor(private env: Env) {}

  async fulfill(input: PpobFulfillInput): Promise<PpobFulfillResult> {
    const username = this.env.DIGIFLAZZ_USERNAME;
    const apiKey = this.env.DIGIFLAZZ_API_KEY;
    const baseUrl = (this.env.DIGIFLAZZ_BASE_URL || 'https://api.digiflazz.com/v1').replace(/\/$/, '');

    if (!username || !apiKey) {
      return {
        status: 'gagal',
        providerRef: input.orderId,
        message: 'Konfigurasi DIGIFLAZZ_USERNAME / DIGIFLAZZ_API_KEY belum lengkap.',
      };
    }

    const sign = createHash('md5')
      .update(`${username}${apiKey}${input.orderId}`)
      .digest('hex');

    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (this.env.DIGIFLAZZ_RELAY_SECRET) {
      headers['X-Relay-Secret'] = this.env.DIGIFLAZZ_RELAY_SECRET;
    }

    const res = await fetch(`${baseUrl}/transaction`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        username,
        buyer_sku_code: input.skuCode,
        customer_no: input.target,
        ref_id: input.orderId,
        sign,
      }),
    });

    if (!res.ok) {
      return {
        status: 'gagal',
        providerRef: input.orderId,
        message: `HTTP ${res.status} dari provider PPOB.`,
      };
    }

    const json = (await res.json()) as { data?: { status?: string; sn?: string; ref_id?: string; message?: string } };
    const data = json.data;
    const st = (data?.status || '').toLowerCase();

    if (st === 'sukses') {
      return {
        status: 'sukses',
        providerRef: data?.ref_id || input.orderId,
        secret: input.category === 'pln' ? { token: data?.sn || '' } : { sn: data?.sn || '' },
      };
    }
    if (st === 'gagal') {
      return {
        status: 'gagal',
        providerRef: data?.ref_id || input.orderId,
        message: data?.message || 'Transaksi gagal di provider.',
      };
    }
    return {
      status: 'diproses',
      providerRef: data?.ref_id || input.orderId,
      message: data?.message || 'Sedang diproses operator.',
    };
  }
}

export function getPpobProvider(env: Env): PpobProvider {
  if ((env.PPOB_PROVIDER || 'mock').toLowerCase() === 'digiflazz') {
    return new DigiflazzProvider(env);
  }
  return new MockPpobProvider();
}
