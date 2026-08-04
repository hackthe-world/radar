import { beforeAll, describe, expect, it } from 'vitest';

import { GUEST_ACTOR, resolveActor } from '../../backend/src/auth.js';
import { clerkConfig, type ClerkConfig, verifySessionToken } from '../../backend/src/lib/clerk.js';
import { getCatalogue } from '../../backend/src/routes/meta.js';
import type { RequestContext } from '../../backend/src/router.js';

const NOW = Date.UTC(2026, 7, 1);

function base64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function base64url(bytes: Uint8Array): string {
  return base64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function jsonSegment(value: object): string {
  return base64url(new TextEncoder().encode(JSON.stringify(value)));
}

describe('Clerk session verification', () => {
  let privateKey: CryptoKey;
  let config: ClerkConfig;

  beforeAll(async () => {
    const keys = (await crypto.subtle.generateKey(
      {
        name: 'RSASSA-PKCS1-v1_5',
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: 'SHA-256',
      },
      true,
      ['sign', 'verify'],
    )) as CryptoKeyPair;

    privateKey = keys.privateKey;
    const der = new Uint8Array((await crypto.subtle.exportKey('spki', keys.publicKey)) as ArrayBuffer);
    const encoded = base64(der).match(/.{1,64}/g)?.join('\n') ?? '';
    config = {
      secretKey: undefined,
      jwtKey: `-----BEGIN PUBLIC KEY-----\n${encoded}\n-----END PUBLIC KEY-----`,
      authorizedParties: ['https://radar.hackthe.world'],
    };
  });

  async function token(payload: object): Promise<string> {
    const header = jsonSegment({ alg: 'RS256', typ: 'JWT' });
    const body = jsonSegment(payload);
    const signed = `${header}.${body}`;
    const signature = await crypto.subtle.sign(
      'RSASSA-PKCS1-v1_5',
      privateKey,
      new TextEncoder().encode(signed),
    );
    return `${signed}.${base64url(new Uint8Array(signature))}`;
  }

  it('verifies a Clerk-shaped RS256 token with the configured PEM', async () => {
    const jwt = await token({
      sub: 'user_123',
      sid: 'session_123',
      azp: 'https://radar.hackthe.world',
      exp: NOW / 1000 + 60,
    });

    await expect(verifySessionToken(config, jwt, NOW)).resolves.toEqual({
      userId: 'user_123',
      sessionId: 'session_123',
      organizationId: null,
    });
  });

  it('rejects a valid token minted for another origin', async () => {
    const jwt = await token({ sub: 'user_123', azp: 'https://other.example', exp: NOW / 1000 + 60 });
    await expect(verifySessionToken(config, jwt, NOW)).rejects.toMatchObject({ code: 'unauthorized' });
  });

  it('downgrades a malformed session token to a guest', async () => {
    const request = new Request('https://radar.hackthe.world/api/account', {
      headers: { Authorization: 'Bearer not-a-jwt' },
    });
    const env = {
      CLERK_SECRET_KEY: 'sk_test_x',
      PUBLIC_BASE_URL: 'https://radar.hackthe.world',
    } as unknown as RequestContext['env'];

    await expect(resolveActor(request, env, new Date(NOW))).resolves.toBe(GUEST_ACTOR);
  });

  it('accepts either backend credential but not neither', () => {
    const production = clerkConfig({ CLERK_SECRET_KEY: 'sk_test_x', PUBLIC_BASE_URL: 'https://radar.hackthe.world' });
    expect(production.secretKey).toBe('sk_test_x');
    expect(production.authorizedParties).toEqual(['https://radar.hackthe.world']);
    expect(clerkConfig({ CLERK_JWT_KEY: 'pem', PUBLIC_BASE_URL: 'https://radar.hackthe.world' }).jwtKey).toBe('pem');
    expect(clerkConfig({ CLERK_JWT_KEY: 'pem', PUBLIC_BASE_URL: 'http://localhost:8787' }).authorizedParties)
      .toEqual(['http://localhost:8787']);
    expect(() => clerkConfig({ PUBLIC_BASE_URL: 'https://radar.hackthe.world' })).toThrowError();
  });

  it('publishes the frontend key at clerk.publishableKey', async () => {
    const response = await getCatalogue({
      env: { CLERK_PUBLISHABLE_KEY: 'pk_test_public' },
    } as unknown as RequestContext);

    await expect(response.json()).resolves.toMatchObject({
      clerk: { publishableKey: 'pk_test_public' },
    });
  });
});
