/**
 * Wall of Fame ordering and honesty.
 *
 * The wall names other people's domains on a page Radar controls. The failure
 * that matters is not a mis-sorted list — it is the page asserting a grade a
 * site no longer holds.
 */

import { describe, expect, it } from 'vitest';

import { WALL_GRADES } from '../../backend/src/data/wall.js';

describe('wall floor', () => {
  it('sits above the badge floor', () => {
    // The badge goes down to B; the wall does not. A leaderboard everyone
    // qualifies for is a directory, and the wall is meant to be worth wanting.
    expect(WALL_GRADES).toEqual(['S+', 'S', 'A']);
    expect(WALL_GRADES).not.toContain('B');
  });

  it('lists only passing grades, so it can never become a shame list', () => {
    for (const grade of ['B', 'C', 'D', 'F']) {
      expect(WALL_GRADES.includes(grade), grade).toBe(false);
    }
  });
});
