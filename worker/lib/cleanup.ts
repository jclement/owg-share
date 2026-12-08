import type { Env } from "../types";

// expires_at is stored as the client sent it, an ISO string such as
// "2026-12-08T10:00:00.000Z". Compared as text with datetime('now')
// ("2026-12-08 14:00:00") the "T" sorts after the space, so a share expiring
// today was not cleaned up until tomorrow. datetime() normalises both sides.
export const EXPIRED_SHARES_SQL =
  "SELECT id, type FROM shares WHERE (expires_at IS NOT NULL AND datetime(expires_at) < datetime('now')) OR (max_hits IS NOT NULL AND hits >= max_hits)";

export async function cleanupExpiredShares(env: Env) {
  // Find expired shares and shares that exceeded max_hits
  const expired = await env.DB.prepare(EXPIRED_SHARES_SQL).all<{ id: string; type: string }>();

  if (expired.results.length === 0) return;

  // Delete R2 objects for file and gallery shares
  for (const share of expired.results) {
    if (share.type === "file") {
      const fileData = await env.DB.prepare(
        "SELECT r2_key FROM file_shares WHERE share_id = ?"
      ).bind(share.id).first<{ r2_key: string }>();
      if (fileData) await env.R2.delete(fileData.r2_key);
    } else if (share.type === "gallery") {
      const gallery = await env.DB.prepare(
        "SELECT id FROM gallery_shares WHERE share_id = ?"
      ).bind(share.id).first<{ id: string }>();
      if (gallery) {
        const images = await env.DB.prepare(
          "SELECT r2_key FROM gallery_images WHERE gallery_id = ?"
        ).bind(gallery.id).all<{ r2_key: string }>();
        await Promise.all(images.results.map((img) => env.R2.delete(img.r2_key)));
      }
    }
  }

  // Batch delete DB rows. D1 allows at most 100 bound parameters per query,
  // so a day with more than 100 expired shares used to fail outright.
  const ids = expired.results.map((s) => s.id);
  for (let i = 0; i < ids.length; i += DELETE_CHUNK) {
    const chunk = ids.slice(i, i + DELETE_CHUNK);
    const placeholders = chunk.map(() => "?").join(",");
    await env.DB.prepare(`DELETE FROM shares WHERE id IN (${placeholders})`)
      .bind(...chunk)
      .run();
  }
}

const DELETE_CHUNK = 100;
