import { Hono } from "hono";
import type { Env } from "./types";
import auth from "./routes/auth";
import shares from "./routes/shares";
import upload from "./routes/upload";
import publicRoutes from "./routes/public";
import passkeys from "./routes/passkeys";
import apikeys from "./routes/apikeys";
import { cleanupExpiredShares } from "./lib/cleanup";


type AppEnv = { Bindings: Env };

const app = new Hono<AppEnv>();

// Security headers for API responses
app.use("/api/*", async (c, next) => {
  await next();
  c.header("X-Content-Type-Options", "nosniff");
  c.header("X-Frame-Options", "DENY");
  c.header("Referrer-Policy", "strict-origin-when-cross-origin");
});

// Mount route groups
app.route("/api/auth", auth);
app.route("/api/shares", shares);
app.route("/api/upload", upload);
app.route("/api/passkeys", passkeys);
app.route("/api/apikeys", apikeys);
// Public share routes
app.route("/s", publicRoutes);

// Health check
app.get("/api/health", (c) => c.json({ status: "ok" }));

// Everything else falls through to static assets via run_worker_first config

export default {
  fetch: app.fetch,

  // Cron trigger for cleanup
  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(cleanupExpiredShares(env));
  },
} satisfies ExportedHandler<Env>;
