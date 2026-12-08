import { describe, it, expect, vi } from "vitest";
import { Hono } from "hono";
import { requireAuth } from "./auth";
import { hashApiKey } from "../lib/crypto";
import type { Env } from "../types";

type App = { Bindings: Env; Variables: { userId: string } };

function buildApp() {
  const app = new Hono<App>();
  app.use("/*", requireAuth);
  app.get("/me", (c) => c.json({ userId: c.get("userId") }));
  app.post("/me", (c) => c.json({ userId: c.get("userId") }));
  return app;
}

function buildEnv(opts: { session?: object; apiKey?: { user_id: string; expires_at: string | null; key_hash: string } } = {}) {
  const KV = {
    get: vi.fn(async (key: string) => (key === "session:good-token" && opts.session ? JSON.stringify(opts.session) : null)),
    delete: vi.fn(),
  };
  const DB = {
    prepare: vi.fn(() => ({
      bind: vi.fn((hash: string) => ({
        first: vi.fn(async () => (opts.apiKey && opts.apiKey.key_hash === hash ? opts.apiKey : null)),
        run: vi.fn(async () => ({})),
      })),
    })),
  };
  return { KV, DB, RP_ORIGIN: "https://share.example.com" } as unknown as Env;
}

const ctx = { waitUntil: vi.fn(), passThroughOnException: vi.fn(), props: {} } as unknown as ExecutionContext;

async function get(env: Env, headers: Record<string, string>) {
  return buildApp().fetch(new Request("http://localhost/me", { headers }), env, ctx);
}

async function post(env: Env, headers: Record<string, string>) {
  return buildApp().fetch(new Request("http://localhost/me", { method: "POST", headers }), env, ctx);
}

const liveSession = { userId: "u1", createdAt: "", expiresAt: new Date(Date.now() + 60_000).toISOString() };

describe("requireAuth", () => {
  it("accepts a live session cookie", async () => {
    const env = buildEnv({ session: { userId: "u1", createdAt: "", expiresAt: new Date(Date.now() + 60_000).toISOString() } });
    const res = await get(env, { Cookie: "session=good-token" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ userId: "u1" });
  });

  it("rejects a request with no credentials", async () => {
    const res = await get(buildEnv(), {});
    expect(res.status).toBe(401);
  });

  it("accepts an API key with no expiry or a future one", async () => {
    const key = "owgs_test";
    const key_hash = await hashApiKey(key);
    for (const expires_at of [null, new Date(Date.now() + 60_000).toISOString()]) {
      const res = await get(buildEnv({ apiKey: { user_id: "u2", expires_at, key_hash } }), { Authorization: `Bearer ${key}` });
      expect(res.status).toBe(200);
    }
  });

  it("rejects an expired API key", async () => {
    const key = "owgs_old";
    const env = buildEnv({ apiKey: { user_id: "u2", expires_at: "2020-01-01T00:00:00Z", key_hash: await hashApiKey(key) } });
    const res = await get(env, { Authorization: `Bearer ${key}` });
    expect(res.status).toBe(401);
    expect((await res.json<any>()).error.code).toBe("API_KEY_EXPIRED");
  });

  it("treats an expiry that does not parse as expired", async () => {
    const key = "owgs_weird";
    const env = buildEnv({ apiKey: { user_id: "u2", expires_at: "next tuesday", key_hash: await hashApiKey(key) } });
    const res = await get(env, { Authorization: `Bearer ${key}` });
    expect(res.status).toBe(401);
  });

  describe("cookie-authenticated writes", () => {
    it("are allowed from the app's own origin", async () => {
      const res = await post(buildEnv({ session: liveSession }), { Cookie: "session=good-token", Origin: "https://share.example.com" });
      expect(res.status).toBe(200);
    });

    it("are allowed without an Origin header (not a browser page)", async () => {
      const res = await post(buildEnv({ session: liveSession }), { Cookie: "session=good-token" });
      expect(res.status).toBe(200);
    });

    it("are refused from another origin, including a sibling subdomain and opaque origins", async () => {
      for (const origin of ["https://evil.example.com", "https://other.share.example.com", "null"]) {
        const res = await post(buildEnv({ session: liveSession }), { Cookie: "session=good-token", Origin: origin });
        expect(res.status).toBe(403);
        expect((await res.json<any>()).error.code).toBe("FORBIDDEN_ORIGIN");
      }
    });

    it("do not apply to reads", async () => {
      const res = await get(buildEnv({ session: liveSession }), { Cookie: "session=good-token", Origin: "https://evil.example.com" });
      expect(res.status).toBe(200);
    });

    it("do not apply to API keys, which are not ambient", async () => {
      const key = "owgs_cli";
      const env = buildEnv({ apiKey: { user_id: "u2", expires_at: null, key_hash: await hashApiKey(key) } });
      const res = await post(env, { Authorization: `Bearer ${key}`, Origin: "https://elsewhere.example" });
      expect(res.status).toBe(200);
    });
  });
});
