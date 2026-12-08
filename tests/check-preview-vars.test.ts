import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, copyFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
// @ts-expect-error plain .mjs script without type declarations
import { checkPreviewVars } from "../scripts/check-preview-vars.mjs";

describe("checkPreviewVars", () => {
  let dist: string;
  beforeEach(() => {
    dist = mkdtempSync(join(tmpdir(), "owg-preview-"));
  });
  afterEach(() => rmSync(dist, { recursive: true, force: true }));

  function worker(devVars?: string) {
    mkdirSync(join(dist, "owg_share"));
    writeFileSync(join(dist, "owg_share", "wrangler.json"), "{}");
    if (devVars !== undefined) writeFileSync(join(dist, "owg_share", ".dev.vars"), devVars);
  }

  it("refuses a build made without .dev.vars", () => {
    worker();
    expect(checkPreviewVars(dist)).toMatch(/production values/);
  });

  it("refuses a .dev.vars without the WebAuthn variables", () => {
    worker("OTHER=1\n");
    expect(checkPreviewVars(dist)).toMatch(/RP_ID/);
  });

  it("accepts a build with local RP_ID and RP_ORIGIN", () => {
    worker("RP_ID='localhost'\nRP_ORIGIN='http://localhost:4173'\n");
    expect(checkPreviewVars(dist)).toBeNull();
  });

  it("asks for a build when there is none", () => {
    expect(checkPreviewVars(join(dist, "missing"))).toMatch(/build first/);
  });

  describe("as a command", () => {
    // Run from a folder whose path has spaces and non-ASCII characters, which
    // are percent-encoded in import.meta.url.
    function runScript(distDir: string) {
      const dir = join(dist, "check out é");
      mkdirSync(dir, { recursive: true });
      const script = join(dir, "check-preview-vars.mjs");
      copyFileSync(join(__dirname, "..", "scripts", "check-preview-vars.mjs"), script);
      return spawnSync(process.execPath, [script, distDir], { encoding: "utf8" });
    }

    it("fails a build without local WebAuthn variables", () => {
      worker();
      const res = runScript(dist);
      expect(res.status).toBe(1);
      expect(res.stderr).toMatch(/production values/);
    });

    it("passes a build with them", () => {
      worker("RP_ID='localhost'\nRP_ORIGIN='http://localhost:5173'\n");
      expect(runScript(dist).status).toBe(0);
    });
  });
});
