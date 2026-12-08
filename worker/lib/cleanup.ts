import type { Env } from "../types";

// Workers Free allows 50 D1 queries per invocation. Each run therefore
// handles at most MAX_SHARES_PER_RUN shares, in chunks of CHUNK: one query for
// the chunk's storage keys, one to delete its rows (1 + 2 * 1000/50 = 41
// queries). A larger backlog is finished by later runs, and progress is kept
// chunk by chunk, so a run cut short still deletes what it got through.
export const MAX_SHARES_PER_RUN = 1000;
export const CHUNK = 50; // the keys query binds each id twice: 100 parameters, D1's maximum
const R2_DELETE_MAX = 1000; // keys per R2 delete() call

// expires_at is stored as the client sent it, an ISO string such as
// "2026-12-08T10:00:00.000Z". Compared as text with datetime('now')
// ("2026-12-08 14:00:00") the "T" sorts after the space, so a share expiring
// today was not cleaned up until tomorrow. datetime() normalises both sides.
export const EXPIRED_SHARES_SQL =
  "SELECT id, type FROM shares WHERE (expires_at IS NOT NULL AND datetime(expires_at) < datetime('now')) OR (max_hits IS NOT NULL AND hits >= max_hits) " +
  `LIMIT ${MAX_SHARES_PER_RUN}`;

function keysSql(n: number): string {
  const placeholders = Array(n).fill("?").join(",");
  return (
    `SELECT r2_key FROM file_shares WHERE share_id IN (${placeholders}) ` +
    "UNION ALL " +
    `SELECT gi.r2_key FROM gallery_images gi JOIN gallery_shares gs ON gi.gallery_id = gs.id WHERE gs.share_id IN (${placeholders})`
  );
}

export async function cleanupExpiredShares(env: Env) {
  // Expired shares and shares that used up their views
  const expired = await env.DB.prepare(EXPIRED_SHARES_SQL).all<{ id: string; type: string }>();

  for (let i = 0; i < expired.results.length; i += CHUNK) {
    const chunk = expired.results.slice(i, i + CHUNK);
    const ids = chunk.map((s) => s.id);

    // Storage first: a share row whose object is already gone is harmless (it
    // is expired) and is retried next run; the reverse would orphan objects.
    if (chunk.some((s) => s.type === "file" || s.type === "gallery")) {
      const keys = await env.DB.prepare(keysSql(ids.length)).bind(...ids, ...ids).all<{ r2_key: string }>();
      const r2Keys = keys.results.map((k) => k.r2_key);
      for (let k = 0; k < r2Keys.length; k += R2_DELETE_MAX) {
        await env.R2.delete(r2Keys.slice(k, k + R2_DELETE_MAX));
      }
    }

    await env.DB.prepare(`DELETE FROM shares WHERE id IN (${ids.map(() => "?").join(",")})`)
      .bind(...ids)
      .run();
  }
}
