import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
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
});
