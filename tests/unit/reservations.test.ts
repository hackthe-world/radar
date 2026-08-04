import { describe, expect, it } from 'vitest';

import { reservePlusAccess } from '../../backend/src/data/reservations.js';
import { plusReservationEmail } from '../../backend/src/routes/reservations.js';

describe('Plus reservation email', () => {
  it('includes every answer and escapes user input in HTML', () => {
    const message = plusReservationEmail(
      {
        email: 'owner@example.com',
        customerType: 'agency',
        domain: '<script>alert(1)</script>',
        intendedUse: 'Client audits',
        mostWantedFeature: 'Scheduled scans',
        userId: null,
      },
      7,
    );

    expect(message.subject).toBe('Radar Plus reservation #7');
    expect(message.text).toContain('Email: owner@example.com');
    expect(message.text).toContain('Queue position: 7');
    expect(message.html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(message.html).not.toContain('<script>');
  });
});

describe('Plus reservation persistence', () => {
  it('treats a concurrent same-email insert as an existing reservation', async () => {
    const statements: string[] = [];
    const db = {
      prepare(sql: string) {
        statements.push(sql);
        return {
          bind() {
            if (sql.startsWith('INSERT INTO plus_reservations')) {
              return { run: async () => ({ meta: { changes: 0 } }) };
            }
            if (sql.startsWith('SELECT id, created_at')) {
              return { first: async () => ({ id: 'existing', created_at: 100 }) };
            }
            if (sql.startsWith('UPDATE plus_reservations')) {
              return { run: async () => ({ meta: { changes: 1 } }) };
            }
            if (sql.startsWith('SELECT COUNT(*) AS ahead')) {
              return { first: async () => ({ ahead: 3 }) };
            }
            throw new Error(`unexpected statement: ${sql}`);
          },
        };
      },
    } as unknown as D1Database;

    const result = await reservePlusAccess(db, {
      email: 'owner@example.com',
      customerType: 'agency',
      domain: 'example.com',
      intendedUse: 'Client scans',
      mostWantedFeature: 'Scheduled scans',
      userId: null,
    }, 200);

    expect(statements[0]).toContain('ON CONFLICT (email) DO NOTHING');
    expect(result).toEqual({ id: 'existing', position: 3, alreadyReserved: true });
  });
});
