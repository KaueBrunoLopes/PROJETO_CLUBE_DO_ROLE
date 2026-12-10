import type { Env } from './env';
const enc = new TextEncoder(), dec = new TextDecoder();
const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
const unb64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function key(env: Env): Promise<CryptoKey> {
  let secret = env.DATA_ENC_KEY;
  if (!secret || secret.length < 32) {
    if (env.APP_ENV !== 'local') throw new Error('DATA_ENC_KEY_MISSING');
    secret = 'local-only-development-key-not-for-real-data';
  }
  const raw = await crypto.subtle.digest('SHA-256', enc.encode(secret));
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
export async function encryptText(env: Env, text: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(env), enc.encode(text)));
  return `v1.${b64(iv)}.${b64(ct)}`;
}
export async function decryptText(env: Env, blob: string): Promise<string> {
  const [v, iv, ct] = blob.split('.');
  if (v !== 'v1' || !iv || !ct) throw new Error('BAD_CIPHERTEXT');
  return dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, await key(env), unb64(ct)));
}
