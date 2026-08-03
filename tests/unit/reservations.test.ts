import { describe, expect, it } from 'vitest';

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
