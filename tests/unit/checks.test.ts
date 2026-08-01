/**
 * Behaviour of the individual checks.
 *
 * The cases picked here are the ones where a naive scanner gets it wrong and
 * publishes a confidently incorrect finding: nonce-protected CSP, sites that set
 * no cookies, reflected CORS origins, and passive vs active mixed content.
 */

import { describe, expect, it } from 'vitest';

import { runChecks } from '../../backend/src/scanner/index.js';
import { evaluateCspStrength, parseCsp } from '../../backend/src/scanner/csp.js';
import { buildContext, findingById, PERFECT_HEADERS } from './helpers.js';

function check(id: string, overrides: Parameters<typeof buildContext>[0] = {}) {
  return findingById(runChecks(buildContext(overrides)), id);
}

describe('HSTS', () => {
  it('gives full marks for a year with subdomains and preload', () => {
    const finding = check('hsts', { headers: { 'Strict-Transport-Security': 'max-age=31536000; includeSubDomains; preload' } });
    expect(finding.status).toBe('pass');
    expect(finding.points.earned).toBe(10);
  });

  it('warns when max-age is short', () => {
    const finding = check('hsts', { headers: { 'Strict-Transport-Security': 'max-age=300' } });
    expect(finding.status).toBe('warn');
    expect(finding.points.earned).toBeLessThan(10);
    expect(finding.points.earned).toBeGreaterThan(0);
  });

  it('fails a header with no usable max-age, because browsers ignore it', () => {
    const finding = check('hsts', { headers: { 'Strict-Transport-Security': 'includeSubDomains' } });
    expect(finding.status).toBe('fail');
    expect(finding.points.earned).toBe(0);
  });

  it('fails when absent', () => {
    expect(check('hsts', { headers: {} }).points.earned).toBe(0);
  });
});

describe('CSP strength', () => {
  it("does not penalise 'unsafe-inline' when a nonce is present", () => {
    // Browsers that understand nonces ignore 'unsafe-inline'. Flagging this is
    // the most common false positive in header scanners.
    const csp = parseCsp("default-src 'self'; script-src 'nonce-abc123' 'unsafe-inline'; object-src 'none'; base-uri 'self'");
    const { weaknesses } = evaluateCspStrength(csp);
    expect(weaknesses.map((weakness) => weakness.id)).not.toContain('unsafe-inline-script');
  });

  it("penalises 'unsafe-inline' without a nonce or hash", () => {
    const csp = parseCsp("default-src 'self'; script-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'self'");
    const { score, weaknesses } = evaluateCspStrength(csp);
    expect(weaknesses.map((weakness) => weakness.id)).toContain('unsafe-inline-script');
    expect(score).toBe(6);
  });

  it("penalises 'unsafe-eval'", () => {
    const csp = parseCsp("default-src 'self'; script-src 'self' 'unsafe-eval'; object-src 'none'; base-uri 'self'");
    expect(evaluateCspStrength(csp).score).toBe(7);
  });

  it('falls back to default-src when script-src is absent', () => {
    const csp = parseCsp("default-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'self'");
    expect(evaluateCspStrength(csp).weaknesses.map((weakness) => weakness.id)).toContain('unsafe-inline-script');
  });

  it("ignores a wildcard when 'strict-dynamic' is in force", () => {
    const csp = parseCsp("script-src 'strict-dynamic' 'nonce-x' https:; object-src 'none'; base-uri 'self'");
    expect(evaluateCspStrength(csp).weaknesses.map((weakness) => weakness.id)).not.toContain('wildcard-script');
  });

  it('takes the first declaration when a directive is repeated, like a browser', () => {
    const csp = parseCsp("script-src 'self'; script-src 'unsafe-inline'");
    expect(csp.directives.get('script-src')).toEqual(["'self'"]);
  });

  it('scores a meta-tag policy but marks it below a header', () => {
    const finding = check('csp_present', {
      headers: {},
      html: `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'self'"><body>x</body>`,
    });
    expect(finding.status).toBe('warn');
    expect(finding.points.earned).toBe(15);
  });

  it('does not count a report-only policy as protection', () => {
    const finding = check('csp_present', {
      headers: { 'Content-Security-Policy-Report-Only': "default-src 'self'" },
    });
    expect(finding.status).toBe('fail');
    expect(finding.points.earned).toBe(0);
  });
});

describe('cookies', () => {
  it('awards full marks when no cookies are set', () => {
    const finding = check('cookies', { setCookies: [] });
    expect(finding.status).toBe('not_applicable');
    expect(finding.points.earned).toBe(15);
  });

  it('awards full marks when every flag is present', () => {
    const finding = check('cookies', {
      setCookies: ['sid=abc; Path=/; Secure; HttpOnly; SameSite=Lax'],
    });
    expect(finding.status).toBe('pass');
    expect(finding.points.earned).toBe(15);
  });

  it('deducts five points per missing flag', () => {
    const finding = check('cookies', { setCookies: ['sid=abc; Path=/; Secure; SameSite=Lax'] });
    expect(finding.points.earned).toBe(10);
  });

  it('fails SameSite=None without Secure, which browsers reject outright', () => {
    const finding = check('cookies', { setCookies: ['sid=abc; HttpOnly; SameSite=None'] });
    expect(finding.status).toBe('fail');
    expect(finding.description).toContain('SameSite=None without Secure');
  });

  it('holds one bad cookie against the whole set', () => {
    const finding = check('cookies', {
      setCookies: ['good=1; Secure; HttpOnly; SameSite=Lax', 'bad=2; Path=/'],
    });
    expect(finding.points.earned).toBe(0);
  });
});

describe('CORS', () => {
  const probe = 'https://cors-probe.radar-scan.invalid';

  it('passes when no CORS headers come back', () => {
    expect(check('cors').points.earned).toBe(5);
  });

  it('flags a reflected origin with credentials as critical', () => {
    const finding = check('cors', {
      cors: { probedOrigin: probe, allowOrigin: probe, allowCredentials: 'true', allowMethods: 'GET' },
    });
    expect(finding.status).toBe('fail');
    expect(finding.severity).toBe('critical');
    expect(finding.points.earned).toBe(0);
  });

  it('warns on a reflected origin without credentials', () => {
    const finding = check('cors', {
      cors: { probedOrigin: probe, allowOrigin: probe, allowCredentials: null, allowMethods: null },
    });
    expect(finding.status).toBe('warn');
  });

  it('accepts a wildcard without credentials as a valid public choice', () => {
    const finding = check('cors', {
      cors: { probedOrigin: probe, allowOrigin: '*', allowCredentials: null, allowMethods: null },
    });
    expect(finding.status).toBe('pass');
  });

  it('fails a wildcard combined with credentials', () => {
    const finding = check('cors', {
      cors: { probedOrigin: probe, allowOrigin: '*', allowCredentials: 'true', allowMethods: null },
    });
    expect(finding.status).toBe('fail');
  });

  it('passes a fixed allowlist origin that is not the probe', () => {
    const finding = check('cors', {
      cors: { probedOrigin: probe, allowOrigin: 'https://app.example.com', allowCredentials: 'true', allowMethods: null },
    });
    expect(finding.status).toBe('pass');
    expect(finding.points.earned).toBe(5);
  });
});

describe('mixed content', () => {
  it('passes a page whose resources are all https', () => {
    const finding = check('mixed_content', {
      html: '<html><body><img src="https://cdn.example.com/a.png"><script src="/app.js"></script></body></html>',
    });
    expect(finding.points.earned).toBe(10);
  });

  it('fails hard on an insecure script', () => {
    const finding = check('mixed_content', {
      html: '<html><body><script src="http://cdn.example.com/a.js"></script></body></html>',
    });
    expect(finding.status).toBe('fail');
    expect(finding.severity).toBe('critical');
    expect(finding.points.earned).toBe(0);
  });

  it('treats an insecure image as a partial credit warning, not a failure', () => {
    const finding = check('mixed_content', {
      html: '<html><body><img src="http://cdn.example.com/a.png"></body></html>',
    });
    expect(finding.status).toBe('warn');
    expect(finding.points.earned).toBe(5);
  });

  it('ignores data: and protocol-relative URLs', () => {
    const finding = check('mixed_content', {
      html: '<html><body><img src="data:image/gif;base64,R0lGOD"><script src="//cdn.example.com/a.js"></script></body></html>',
    });
    expect(finding.points.earned).toBe(10);
  });
});

describe('clickjacking', () => {
  it('prefers CSP frame-ancestors', () => {
    const finding = check('clickjacking', { headers: PERFECT_HEADERS });
    expect(finding.points.earned).toBe(5);
  });

  it('accepts X-Frame-Options but scores it just below frame-ancestors', () => {
    const finding = check('clickjacking', { headers: { 'X-Frame-Options': 'DENY' } });
    expect(finding.status).toBe('pass');
    expect(finding.points.earned).toBe(4);
  });

  it('warns on ALLOW-FROM, which no browser honours', () => {
    const finding = check('clickjacking', { headers: { 'X-Frame-Options': 'ALLOW-FROM https://x.com' } });
    expect(finding.status).toBe('warn');
  });

  it('does not accept a wildcard frame-ancestors as protection', () => {
    const finding = check('clickjacking', { headers: { 'Content-Security-Policy': 'frame-ancestors *' } });
    expect(finding.points.earned).toBe(0);
  });
});

describe('http to https redirect', () => {
  it('gives full marks for a permanent redirect', () => {
    expect(check('http_to_https', { http: { status: 301, location: 'https://example.com/' } }).points.earned).toBe(5);
  });

  it('docks a temporary redirect', () => {
    const finding = check('http_to_https', { http: { status: 302, location: 'https://example.com/' } });
    expect(finding.status).toBe('warn');
    expect(finding.points.earned).toBe(3);
  });

  it('fails a plain 200 over http', () => {
    const finding = check('http_to_https', { http: { status: 200, location: null } });
    expect(finding.status).toBe('fail');
  });

  it('gives full marks when http does not answer at all', () => {
    const finding = check('http_to_https', { http: { reachable: false, status: null, location: null } });
    expect(finding.status).toBe('not_applicable');
    expect(finding.points.earned).toBe(5);
  });
});

describe('redirect chain', () => {
  it('fails a chain that downgrades to http', () => {
    const finding = check('redirect_chain', { downgraded: true });
    expect(finding.status).toBe('fail');
    expect(finding.points.earned).toBe(0);
  });

  it('fails a loop', () => {
    expect(check('redirect_chain', { looped: true }).points.earned).toBe(0);
  });

  it('warns on a long chain', () => {
    const chain = Array.from({ length: 4 }, (_, index) => ({
      url: `https://example.com/${index}`,
      status: 301,
      location: `https://example.com/${index + 1}`,
    }));
    const finding = check('redirect_chain', { chain });
    expect(finding.status).toBe('warn');
  });
});

describe('permissions policy bonus', () => {
  it('is the only bonus check and is worth 5', () => {
    const finding = check('permissions_policy', { headers: PERFECT_HEADERS });
    expect(finding.points).toEqual({ earned: 5, max: 5 });
  });

  it('scores zero for a malformed value', () => {
    expect(check('permissions_policy', { headers: { 'Permissions-Policy': 'nonsense' } }).points.earned).toBe(0);
  });

  it('does not accept the deprecated Feature-Policy header', () => {
    expect(check('permissions_policy', { headers: { 'Feature-Policy': "camera 'none'" } }).points.earned).toBe(0);
  });
});

describe('informational checks', () => {
  it('never contribute points', () => {
    const findings = runChecks(buildContext({ headers: PERFECT_HEADERS }));
    for (const id of ['x_xss_protection', 'subresource_integrity', 'security_txt', 'directory_listing', 'server_disclosure']) {
      expect(findingById(findings, id).points.max, id).toBe(0);
    }
  });

  it('flags third-party scripts without an integrity hash', () => {
    const finding = check('subresource_integrity', {
      html: '<html><body><script src="https://cdn.other.com/a.js"></script></body></html>',
    });
    expect(finding.description).toContain('without an integrity hash');
  });

  it('does not flag a third-party script that has one', () => {
    const finding = check('subresource_integrity', {
      html: '<html><body><script src="https://cdn.other.com/a.js" integrity="sha384-abc" crossorigin="anonymous"></script></body></html>',
    });
    expect(finding.description).toContain('carry an integrity hash');
  });

  it('reports a leaked server version as low severity rather than silence', () => {
    const finding = check('server_disclosure', { headers: { Server: 'nginx/1.18.0', 'X-Powered-By': 'PHP/7.4.3' } });
    expect(finding.severity).toBe('low');
    expect(finding.evidence.length).toBe(2);
  });
});
