/**
 * SSRF boundary tests.
 *
 * Radar fetches user-supplied URLs from Cloudflare's network. If this validator
 * lets an internal address through, the product becomes a request-forgery proxy
 * with a public form on the homepage. These are the highest-stakes tests here.
 */

import { describe, expect, it } from 'vitest';

import { ApiError } from '../../backend/src/lib/errors.js';
import { parseScanTarget } from '../../backend/src/scanner/target.js';

function expectRejected(input: string): void {
  let thrown: unknown;
  try {
    parseScanTarget(input);
  } catch (error) {
    thrown = error;
  }
  expect(thrown, `expected "${input}" to be rejected`).toBeInstanceOf(ApiError);
  expect((thrown as ApiError).code).toBe('invalid_target');
}

describe('accepted targets', () => {
  it('normalises a bare domain to an https origin', () => {
    expect(parseScanTarget('example.com')).toEqual({
      input: 'example.com',
      url: 'https://example.com/',
      host: 'example.com',
    });
  });

  it('keeps the host but discards the path, query and fragment', () => {
    const target = parseScanTarget('https://example.com/some/page?a=1#top');
    expect(target.url).toBe('https://example.com/');
    expect(target.host).toBe('example.com');
  });

  it('lowercases the host and drops a trailing root dot', () => {
    expect(parseScanTarget('EXAMPLE.COM.').host).toBe('example.com');
  });

  it('allows an http:// input and scans the https origin', () => {
    expect(parseScanTarget('http://example.com').url).toBe('https://example.com/');
  });

  it('allows explicit standard ports', () => {
    expect(parseScanTarget('https://example.com:443').host).toBe('example.com');
    expect(parseScanTarget('http://example.com:80').host).toBe('example.com');
  });

  it('allows subdomains and hyphens', () => {
    expect(parseScanTarget('my-app.staging.example.co.uk').host).toBe('my-app.staging.example.co.uk');
  });
});

describe('rejected targets — loopback and private ranges', () => {
  const blocked = [
    'localhost',
    'http://localhost',
    'app.localhost',
    '127.0.0.1',
    '127.1.2.3',
    '0.0.0.0',
    '10.0.0.1',
    '10.255.255.255',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.1.1',
    '192.0.2.5',
    '100.64.0.1',
    '224.0.0.1',
    '255.255.255.255',
  ];
  for (const input of blocked) {
    it(`rejects ${input}`, () => expectRejected(input));
  }
});

describe('rejected targets — cloud metadata', () => {
  // The single most valuable SSRF destination on any cloud host.
  const blocked = ['169.254.169.254', 'http://169.254.169.254/latest/meta-data/', 'metadata.google.internal'];
  for (const input of blocked) {
    it(`rejects ${input}`, () => expectRejected(input));
  }
});

describe('rejected targets — IPv6', () => {
  const blocked = ['[::1]', '[::]', '[fe80::1]', '[fd00::1]', '[::ffff:127.0.0.1]'];
  for (const input of blocked) {
    it(`rejects ${input}`, () => expectRejected(input));
  }
});

describe('rejected targets — internal naming', () => {
  const blocked = ['server.internal', 'db.local', 'host.lan', 'thing.corp', 'site.test', 'x.onion', 'intranet-box'];
  for (const input of blocked) {
    it(`rejects ${input}`, () => expectRejected(input));
  }
});

describe('rejected targets — protocol and shape abuse', () => {
  const blocked = [
    'file:///etc/passwd',
    'gopher://example.com',
    'ftp://example.com',
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'https://example.com:8080',
    'https://example.com:22',
    'https://user:pass@example.com',
    'https://example.com/ evil',
    '',
    '   ',
    'not a domain',
  ];
  for (const input of blocked) {
    it(`rejects ${JSON.stringify(input)}`, () => expectRejected(input));
  }

  it('rejects a hostname longer than 255 characters', () => {
    expectRejected(`${'a'.repeat(250)}.example.com`);
  });
});
