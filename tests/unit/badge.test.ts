/**
 * Badge rendering.
 *
 * A badge is the one Radar surface that lives on somebody else's page, under
 * their name, next to their project. Two properties matter more than anything
 * about how it looks: it must never publish a grade its owner would not have
 * chosen to publish, and it must never let a stranger use it to find out a
 * grade that was withheld.
 */

import { describe, expect, it } from 'vitest';

import { gradeBadge, isPublishableGrade, renderBadge, unratedBadge } from '../../backend/src/lib/badge.js';

describe('badge publication floor', () => {
  it('publishes the grades someone would want on their README', () => {
    for (const grade of ['S+', 'S', 'A', 'B']) {
      expect(isPublishableGrade(grade), grade).toBe(true);
    }
  });

  it('refuses to publish a grade that would embarrass whoever embedded it', () => {
    for (const grade of ['C', 'D', 'F']) {
      expect(isPublishableGrade(grade), grade).toBe(false);
    }
  });

  it('renders withheld grades and unknown hosts identically', () => {
    // If these differed, the endpoint would answer "have you scanned this, and
    // was it bad?" for any domain on the internet — an oracle for exactly the
    // grade the floor exists to withhold.
    const neverScanned = unratedBadge('never-scanned.example');
    const gradedBadly = unratedBadge('graded-badly.example');
    expect(neverScanned.replaceAll('never-scanned', 'X')).toBe(gradedBadly.replaceAll('graded-badly', 'X'));
    expect(neverScanned).toContain('>unrated<');
    expect(gradedBadly).toContain('>unrated<');
  });
});

describe('badge SVG', () => {
  it('states the grade and the score where a reader can see them', () => {
    const svg = gradeBadge('example.com', 'S+', 104);
    expect(svg).toContain('>S+<');
    expect(svg).toContain('example.com');
    expect(svg).toContain('104/100');
  });

  it('carries an accessible name, because it is an image on someone elses page', () => {
    const svg = gradeBadge('example.com', 'A', 88);
    expect(svg).toContain('role="img"');
    expect(svg).toContain('aria-label=');
    expect(svg).toContain('<title>');
  });

  it('escapes the host rather than interpolating it into markup', () => {
    // The host reaches this function from a URL path. It is validated upstream,
    // but a badge that trusts its input is a stored-XSS vector wearing an
    // <img> tag — and this is a security product.
    const svg = renderBadge({
      label: 'radar',
      value: 'A',
      colour: '#8bd400',
      title: '<script>alert(1)</script>"&',
    });
    expect(svg).not.toContain('<script>');
    expect(svg).toContain('&lt;script&gt;');
    expect(svg).toContain('&quot;');
    expect(svg).toContain('&amp;');
  });

  it('sizes itself to its text so long values are not clipped', () => {
    const short = renderBadge({ label: 'radar', value: 'A', colour: '#000', title: 't' });
    const long = renderBadge({ label: 'radar', value: 'unrated', colour: '#000', title: 't' });
    const widthOf = (svg: string) => Number(/width="(\d+)"/.exec(svg)?.[1]);
    expect(widthOf(long)).toBeGreaterThan(widthOf(short));
  });

  it('puts the value text inside the value block, not over the label', () => {
    // Regression: the value's drop shadow was positioned with the label's
    // offset, so it rendered a stripe across the middle of the badge.
    const svg = renderBadge({ label: 'radar', value: 'ZZ', colour: '#000', title: 't' });
    const labelWidth = Number(/<rect width="(\d+)" height="20" fill="#24292e"/.exec(svg)?.[1]);
    const xs = [...svg.matchAll(/<text x="([\d.]+)"[^>]*>ZZ</g)].map((m) => Number(m[1]));
    expect(xs).toHaveLength(2);
    for (const x of xs) expect(x).toBeGreaterThan(labelWidth);
    expect(new Set(xs).size).toBe(1);
  });
});
