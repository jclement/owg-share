#!/usr/bin/env node
// `vite preview` runs the built worker with the variables that were baked into
// dist/<worker>/.dev.vars at build time. Built without a .dev.vars, preview
// silently uses the production RP_ID/RP_ORIGIN from wrangler.toml, and passkey
// sign-in fails on localhost with no hint why. Refuse to preview in that case.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** Returns an error message, or null when the build can be previewed locally. */
export function checkPreviewVars(distDir) {
  if (!existsSync(distDir)) return `${distDir} does not exist: build first.`;
  const workerDirs = readdirSync(distDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(distDir, d.name, "wrangler.json")))
    .map((d) => join(distDir, d.name));
  if (workerDirs.length === 0) return `No built worker in ${distDir}: build first.`;
  for (const dir of workerDirs) {
    const varsFile = join(dir, ".dev.vars");
    const vars = existsSync(varsFile) ? readFileSync(varsFile, "utf8") : "";
    if (!/^RP_ID=/m.test(vars) || !/^RP_ORIGIN=/m.test(vars)) {
      return (
        `${varsFile} has no RP_ID/RP_ORIGIN, so preview would use the production values from wrangler.toml ` +
        `and passkeys would not work locally. Create .dev.vars from .dev.vars.sample, then build again.`
      );
    }
  }
  return null;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const problem = checkPreviewVars(process.argv[2] ?? "dist");
  if (problem) {
    console.error(`preview: ${problem}`);
    process.exit(1);
  }
}
