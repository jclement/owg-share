import { describe, it, expect } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { EXPIRED_SHARES_SQL, MAX_SHARES_PER_RUN, cleanupExpiredShares } from "./cleanup";
import type { Env } from "../types";

const SCHEMA = `
  PRAGMA foreign_keys = ON;
  CREATE TABLE shares (id TEXT PRIMARY KEY, type TEXT, expires_at TEXT, max_hits INTEGER, hits INTEGER DEFAULT 0);
  CREATE TABLE file_shares (id TEXT PRIMARY KEY, share_id TEXT REFERENCES shares(id) ON DELETE CASCADE, r2_key TEXT);
  CREATE TABLE gallery_shares (id TEXT PRIMARY KEY, share_id TEXT REFERENCES shares(id) ON DELETE CASCADE);
  CREATE TABLE gallery_images (id TEXT PRIMARY KEY, gallery_id TEXT REFERENCES gallery_shares(id) ON DELETE CASCADE, r2_key TEXT);
`;

/**
 * A D1 stand-in over real SQLite that also enforces the D1 limits the cron
 * has to live within: 100 bound parameters per query, 50 queries per
 * invocation (Workers Free).
 */
function d1(db: DatabaseSync) {
  let queries = 0;
  const stmt = (sql: string, params: unknown[] = []) => {
    const count = () => {
      queries++;
      if (queries > 50) throw new Error("Too many API requests by single Worker invocation");
      if (params.length > 100) throw new Error("too many SQL variables");
    };
    return {
      bind: (...p: unknown[]) => stmt(sql, p),
      all: async () => { count(); return { results: db.prepare(sql).all(...params) }; },
      run: async () => { count(); db.prepare(sql).run(...params); return { meta: {} }; },
    };
  };
  return { api: { prepare: (sql: string) => stmt(sql) }, queries: () => queries, reset: () => { queries = 0; } };
}

function r2() {
  const deleted: string[] = [];
  return {
    api: { delete: async (keys: string | string[]) => { deleted.push(...(Array.isArray(keys) ? keys : [keys])); } },
    deleted,
  };
}

const past = "2020-01-01T00:00:00.000Z";

describe("EXPIRED_SHARES_SQL (run against real SQLite)", () => {
  function selectExpired(rows: Array<{ id: string; expires_at: string | null; max_hits?: number | null; hits?: number }>) {
    const db = new DatabaseSync(":memory:");
    db.exec(SCHEMA);
    const insert = db.prepare("INSERT INTO shares VALUES (?, 'markdown', ?, ?, ?)");
    for (const r of rows) insert.run(r.id, r.expires_at, r.max_hits ?? null, r.hits ?? 0);
    return (db.prepare(EXPIRED_SHARES_SQL).all() as Array<{ id: string }>).map((r) => r.id).sort();
  }

  it("catches a share that expired earlier today (ISO timestamp with T and Z)", () => {
    const anHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const inAnHour = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    expect(selectExpired([
      { id: "expired-today", expires_at: anHourAgo },
      { id: "later-today", expires_at: inAnHour },
      { id: "never", expires_at: null },
    ])).toEqual(["expired-today"]);
  });

  it("catches shares that used up their views", () => {
    expect(selectExpired([
      { id: "used-up", expires_at: null, max_hits: 3, hits: 3 },
      { id: "has-views-left", expires_at: null, max_hits: 3, hits: 2 },
    ])).toEqual(["used-up"]);
  });
});

describe("cleanupExpiredShares (real SQLite, D1 limits enforced)", () => {
  function seed(db: DatabaseSync, files: number, galleries: number, imagesPerGallery: number) {
    db.exec(SCHEMA);
    const share = db.prepare("INSERT INTO shares (id, type, expires_at) VALUES (?, ?, ?)");
    const file = db.prepare("INSERT INTO file_shares VALUES (?, ?, ?)");
    const gallery = db.prepare("INSERT INTO gallery_shares VALUES (?, ?)");
    const image = db.prepare("INSERT INTO gallery_images VALUES (?, ?, ?)");
    const keys: string[] = [];
    for (let i = 0; i < files; i++) {
      share.run(`f${i}`, "file", past);
      file.run(`fs${i}`, `f${i}`, `u/f${i}`);
      keys.push(`u/f${i}`);
    }
    for (let g = 0; g < galleries; g++) {
      share.run(`g${g}`, "gallery", past);
      gallery.run(`gs${g}`, `g${g}`);
      for (let j = 0; j < imagesPerGallery; j++) {
        image.run(`gi${g}-${j}`, `gs${g}`, `u/g${g}-${j}`);
        keys.push(`u/g${g}-${j}`);
      }
    }
    share.run("live-file", "file", "2999-01-01T00:00:00.000Z");
    file.run("fs-live", "live-file", "u/live");
    share.run("md", "markdown", past);
    return keys;
  }

  it("works through a backlog of file and gallery shares within 50 queries per run", async () => {
    const db = new DatabaseSync(":memory:");
    const expectedKeys = seed(db, 1100, 30, 3);
    const D1 = d1(db);
    const R2 = r2();
    const env = { DB: D1.api, R2: R2.api } as unknown as Env;
    const remaining = () => (db.prepare("SELECT COUNT(*) AS n FROM shares WHERE id != 'live-file'").get() as { n: number }).n;
    const total = remaining();

    await cleanupExpiredShares(env);
    expect(D1.queries()).toBeLessThanOrEqual(50);
    expect(remaining()).toBe(total - MAX_SHARES_PER_RUN);

    // Later runs finish the backlog
    while (remaining() > 0) {
      D1.reset();
      await cleanupExpiredShares(env);
      expect(D1.queries()).toBeLessThanOrEqual(50);
    }

    expect(R2.deleted.sort()).toEqual(expectedKeys.sort());
    expect(R2.deleted).not.toContain("u/live");
    expect(db.prepare("SELECT id FROM shares").all()).toEqual([{ id: "live-file" }]);
    expect(db.prepare("SELECT COUNT(*) AS n FROM gallery_images").get()).toEqual({ n: 0 });
  });

  it("does nothing when nothing has expired", async () => {
    const db = new DatabaseSync(":memory:");
    db.exec(SCHEMA);
    const D1 = d1(db);
    const R2 = r2();
    await cleanupExpiredShares({ DB: D1.api, R2: R2.api } as unknown as Env);
    expect(D1.queries()).toBe(1);
    expect(R2.deleted).toEqual([]);
  });
});
