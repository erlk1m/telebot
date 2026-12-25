export function formatRp(value: number): string {
  return `Rp ${Number(value || 0).toLocaleString('id-ID')}`;
}

export interface OperatorInfo {
  name: string;
  color: string;
}

export function detectOperator(input: string): OperatorInfo | null {
  const clean = (input || '').replace(/\D/g, '');
  if (clean.length < 4) return null;
  const p = clean.slice(0, 4);
  if (/^(0811|0812|0813|0821|0822|0823|0852|0853)/.test(p)) return { name: 'Telkomsel', color: '#EF4444' };
  if (/^(0814|0815|0816|0855|0856|0857|0858)/.test(p)) return { name: 'Indosat', color: '#F59E0B' };
  if (/^(0817|0818|0819|0859|0877|0878)/.test(p)) return { name: 'XL Axiata', color: '#3B82F6' };
  if (/^(0831|0832|0833|0838)/.test(p)) return { name: 'AXIS', color: '#A855F7' };
  if (/^(0895|0896|0897|0898|0899)/.test(p)) return { name: 'Tri (3)', color: '#F97316' };
  if (/^(0881|0882|0883|0884|0885|0886|0887|0888|0889)/.test(p)) return { name: 'Smartfren', color: '#EC4899' };
  return null;
}

export function formatShortTime(iso?: string): string {
  if (!iso) return 'Baru saja';
  const d = new Date(iso.includes('T') ? iso : `${iso.replace(' ', 'T')}Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}
