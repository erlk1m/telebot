import type { Env } from '../types';

export interface QrisInvoice {
  paymentRef: string;
  qrPayload: string;
  expiresAt: string;
}

export interface PaymentProvider {
  readonly name: string;
  createQris(refId: string, amount: number, description: string): Promise<QrisInvoice>;
}

class MockPaymentProvider implements PaymentProvider {
  readonly name = 'mock';

  async createQris(refId: string, amount: number, description: string): Promise<QrisInvoice> {
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
    return {
      paymentRef: `QR-${refId}`,
      qrPayload: `00020101021226NUSAVAULT|REF=${refId}|AMT=${amount}|DESC=${description.slice(0, 20)}`,
      expiresAt,
    };
  }
}

export function getPaymentProvider(_env: Env): PaymentProvider {
  // Plug Midtrans / Tripay / Duitku / Xendit here when ready for live QRIS.
  return new MockPaymentProvider();
}
