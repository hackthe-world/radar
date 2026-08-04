import { defineConfig } from 'vitest/config';

/**
 * Unit tests run on plain Node, not in workerd.
 *
 * Everything under test here is a pure function of a literal — the scan checks,
 * the scoring budget, target validation, redaction. Nothing touches a binding,
 * so the Workers pool would add startup cost and a config surface for no
 * coverage. Integration tests that need D1 belong in tests/integration and will
 * bring the pool with them; see docs/ENGINEERING/TESTING.md.
 */
export default defineConfig({
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
  },
});
