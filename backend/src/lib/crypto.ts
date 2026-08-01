/**
 * Token generation and hashing.
 *
 * Rules that must not be relaxed:
 *   - Session ids and login tokens are 256 bits of CSPRNG output.
 *   - Only the HMAC of a token is ever written to D1, so a database leak does
 *     not hand out live sessions.
 *   - Token comparison is constant-time.
 */

const encoder = new TextEncoder();

const BASE32_ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789'; // no l/o/0/1

/** URL-safe, case-insensitive, unambiguous id. Used for scan report links. */
export function generateId(byteLength = 12): string {
  const bytes = crypto.getRandomValues(new Uint8Array(byteLength));
  let out = '';
  for (const byte of bytes) {
    out += BASE32_ALPHABET[byte % BASE32_ALPHABET.length];
  }
  return out;
}

/** 256-bit secret rendered as hex. Never stored raw. */
export function generateSecretToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function hmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
}

/** Deterministic HMAC-SHA256 of a token, hex encoded. Safe to store. */
export async function hashToken(token: string, secret: string): Promise<string> {
  const key = await hmacKey(secret);
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(token));
  return [...new Uint8Array(signature)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Constant-time string comparison for equal-length hex digests. */
export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}
