/**
 * Wall of Fame persistence.
 *
 * The wall is a public page naming other people's domains, so every query here
 * is written on the assumption that the wrong row appearing is the expensive
 * failure and a missing row is the cheap one.
 */

/**
 * Grades the wall will display.
 *
 * Higher than the badge floor (which goes down to B) because the wall is a
 * leaderboard and a leaderboard everyone qualifies for is a directory. A is the
 * point where the score reflects work somebody actually did.
 */
export const WALL_GRADES: readonly string[] = ['S+', 'S', 'A'];

/** Ladder position, so SQL can order by quality rather than alphabetically. */
const WALL_RANK: Record<string, number> = { 'S+': 0, S: 1, A: 2 };

export interface WallEntry {
  host: string;
  grade: string;
  score: number;
  /** When the site was listed, not when it was last scanned. */
  listedAt: number;
  /** The most recent graded scan, which is what the grade above describes. */
  scanId: string;
  scannedAt: number;
}

/**
 * Add a host to the wall, or refresh which scan it points at.
 *
 * Upsert rather than insert: a second opt-in from the same account is somebody
 * clicking the button again, not a request for a duplicate listing. `user_id`
 * is not updated on conflict — the first account to list a host keeps
 * responsibility for it, so a later scanner cannot quietly take ownership of
 * someone else's listing.
 */
export async function listOnWall(
  db: D1Database,
  options: { host: string; userId: string; scanId: string; now: number },
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO wall_entries (host, user_id, listed_scan_id, listed_at)
       VALUES (?1, ?2, ?3, ?4)
       ON CONFLICT (host) DO UPDATE SET listed_scan_id = excluded.listed_scan_id`,
    )
    .bind(options.host, options.userId, options.scanId, options.now)
    .run();
}

/**
 * Remove a host from the wall.
 *
 * Scoped to the listing account in the statement. Returns false when nothing
 * matched, which the caller reports as "not found" rather than "not yours" —
 * the wall is public, so who listed a host is not something to confirm.
 */
export async function delistFromWall(db: D1Database, host: string, userId: string): Promise<boolean> {
  const result = await db
    .prepare('DELETE FROM wall_entries WHERE host = ?1 AND user_id = ?2')
    .bind(host, userId)
    .run();
  return (result.meta.changes ?? 0) > 0;
}

/** Is this host listed, and by this user? Drives the button's state. */
export async function wallStatusFor(
  db: D1Database,
  host: string,
  userId: string | null,
): Promise<{ listed: boolean; byViewer: boolean }> {
  const row = await db
    .prepare('SELECT user_id FROM wall_entries WHERE host = ?1')
    .bind(host)
    .first<{ user_id: string }>();

  if (row === null) return { listed: false, byViewer: false };
  return { listed: true, byViewer: userId !== null && row.user_id === userId };
}

/**
 * The wall, as rendered.
 *
 * Each entry's grade comes from the host's most recent `graded` scan — not from
 * anything stored at opt-in time. A site that has since regressed below the
 * floor drops off by itself, so the page cannot advertise a grade the site no
 * longer holds, and nothing has to run on a schedule to keep that true.
 *
 * The window function picks one scan per host before the grade filter is
 * applied, so a host whose latest scan hit a bot wall does not silently fall
 * back to an older, better grade — it leaves the wall until it can be graded
 * again. Showing a stale pass would be exactly the dishonesty this design is
 * built to avoid.
 */
export async function readWall(db: D1Database, limit: number): Promise<WallEntry[]> {
  const { results } = await db
    .prepare(
      `SELECT w.host       AS host,
              s.grade      AS grade,
              s.score      AS score,
              s.id         AS scan_id,
              s.created_at AS scanned_at,
              w.listed_at  AS listed_at
         FROM wall_entries w
         JOIN (
           SELECT id, target_host, grade, score, created_at,
                  ROW_NUMBER() OVER (PARTITION BY target_host ORDER BY created_at DESC, rowid DESC) AS recency
             FROM scans
            WHERE outcome = 'graded'
         ) s ON s.target_host = w.host AND s.recency = 1
        WHERE s.grade IN ('S+', 'S', 'A')
        ORDER BY w.listed_at DESC
        LIMIT ?1`,
    )
    .bind(limit)
    .all<{ host: string; grade: string; score: number; scan_id: string; scanned_at: number; listed_at: number }>();

  return results
    .map((row) => ({
      host: row.host,
      grade: row.grade,
      score: row.score,
      scanId: row.scan_id,
      scannedAt: row.scanned_at,
      listedAt: row.listed_at,
    }))
    // Ordered in JS rather than SQL: the ladder is a product decision that lives
    // in WALL_RANK, and encoding it as a CASE expression in the query would put
    // the same list in two places and let them disagree.
    .sort((a, b) => (WALL_RANK[a.grade] ?? 99) - (WALL_RANK[b.grade] ?? 99) || b.listedAt - a.listedAt);
}
