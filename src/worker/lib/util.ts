import { sha256 } from '../../core/security';
export { sha256 };
export const now = () => Date.now();
export function newId(prefix: string): string {
  const b = crypto.getRandomValues(new Uint8Array(12));
  return `${prefix}_${Array.from(b, n => n.toString(16).padStart(2, '0')).join('')}`;
}
/** Alfabeto sem caracteres ambíguos (0/O, 1/I/L). */
export const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export function randomCode(length: number, alphabet = CODE_ALPHABET): string {
  const out: string[] = [];
  const limit = 256 - (256 % alphabet.length);
  while (out.length < length) {
    for (const n of crypto.getRandomValues(new Uint8Array(length * 2))) {
      if (n < limit && out.length < length) out.push(alphabet[n % alphabet.length]);
    }
  }
  return out.join('');
}
export function randomDigits(length: number): string { return randomCode(length, '0123456789'); }
export function firstName(name: string | null | undefined, email: string): string {
  const n = (name ?? '').trim().split(/\s+/)[0];
  return n || email.split('@')[0].slice(0, 3) + '***';
}
export function normalizeEmail(e: string): string { return e.trim().toLowerCase(); }
