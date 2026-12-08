import { describe, it, expect, vi } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { EXPIRED_SHARES_SQL, cleanupExpiredShares } from "./cleanup";
import type { Env } from "../types";

describe("EXPIRED_SHARES_SQL (run against real SQLite)", () => {
  function selectExpired(rows: Array<{ id: string; expires_at: string | null; max_hits?: number | null; hits?: number }>) {
    const db = new DatabaseSync(":memory:");
    db.exec("CREATE TABLE shares (id TEXT, type TEXT, expires_at TEXT, max_hits INTEGER, hits INTEGER)");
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

describe("cleanupExpiredShares", () => {
  it("deletes in chunks of at most 100 ids (D1's bound-parameter limit)", async () => {
    const results = Array.from({ length: 250 }, (_, i) => ({ id: `s${i}`, type: "markdown" }));
    const deletes: unknown[][] = [];
    const DB = {
      prepare: vi.fn((sql: string) => ({
        all: vi.fn().mockResolvedValue({ results }),
        bind: (...args: unknown[]) => ({
          run: vi.fn(async () => { if (sql.startsWith("DELETE")) deletes.push(args); }),
          first: vi.fn().mockResolvedValue(null),
        }),
      })),
    };
    await cleanupExpiredShares({ DB, R2: { delete: vi.fn() } } as unknown as Env);
    expect(deletes.map((d) => d.length)).toEqual([100, 100, 50]);
    expect(deletes.flat()).toHaveLength(250);
  });
});
