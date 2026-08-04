/**
 * The public grade distribution.
 *
 * `GET /api/public/stats` is the only unauthenticated endpoint that aggregates
 * the whole `scans` table, and `/stats` publishes what it returns. The shaping
 * is pure, so the arithmetic and — more importantly — the shape of the response
 * can be held here without a database.
 */

import { describe, expect, it } from 'vitest';

import { GRADE_ORDER, shapeGradeDistribution } from '../../backend/src/data/scans.js';

describe('shapeGradeDistribution', () => {
  it('returns every band, best to worst, even at zero', () => {
    // The shape of the ladder is the finding. A chart that omits S+ because
    // nobody has one reads as "there is no S+", which is a different claim.
    const { bands } = shapeGradeDistribution([{ grade: 'F', total: 3 }]);

    expect(bands.map((band) => band.grade)).toEqual(['S+', 'S', 'A', 'B', 'C', 'D', 'F']);
    expect(bands.map((band) => band.grade)).toEqual([...GRADE_ORDER]);
    expect(bands.find((band) => band.grade === 'S+')).toEqual({ grade: 'S+', sites: 0, share: 0 });
  });

  it('totals the sites and works out each share', () => {
    const { sites, bands } = shapeGradeDistribution([
      { grade: 'A', total: 1 },
      { grade: 'C', total: 1 },
      { grade: 'F', total: 2 },
    ]);

    expect(sites).toBe(4);
    expect(bands.find((band) => band.grade === 'F')?.share).toBe(0.5);
    expect(bands.find((band) => band.grade === 'A')?.share).toBe(0.25);
    expect(bands.reduce((total, band) => total + band.share, 0)).toBeCloseTo(1);
  });

  it('divides by nothing safely when no site has been graded', () => {
    const { sites, bands } = shapeGradeDistribution([]);

    expect(sites).toBe(0);
    expect(bands).toHaveLength(7);
    expect(bands.every((band) => band.sites === 0 && band.share === 0)).toBe(true);
  });

  it('drops grades it does not recognise', () => {
    // The only way one appears is a row written by an engine that graded
    // differently. Publishing a band nobody can interpret is worse than
    // publishing a smaller total.
    const { sites, bands } = shapeGradeDistribution([
      { grade: 'A', total: 2 },
      { grade: 'Z', total: 99 },
      { grade: '', total: 1 },
    ]);

    expect(sites).toBe(2);
    expect(bands).toHaveLength(7);
  });

  it('refuses to let a bad row invent sites', () => {
    // D1 returns what SQLite gives it. A negative or non-finite count is a bug
    // somewhere upstream, and it must not become a number on a public page.
    const { sites } = shapeGradeDistribution([
      { grade: 'B', total: -5 },
      { grade: 'C', total: Number.NaN },
      { grade: 'D', total: 2.7 },
    ]);

    expect(sites).toBe(2);
  });

  it('sums duplicate rows for the same grade', () => {
    expect(shapeGradeDistribution([{ grade: 'F', total: 2 }, { grade: 'F', total: 3 }]).sites).toBe(5);
  });
});
