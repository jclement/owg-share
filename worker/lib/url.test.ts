import { describe, it, expect } from "vitest";
import { validateLinkUrl } from "./url";

describe("validateLinkUrl", () => {
  it("accepts ordinary links", () => {
    expect(validateLinkUrl("https://example.com/a?b=c")).toBeNull();
    expect(validateLinkUrl("http://example.com")).toBeNull();
    expect(validateLinkUrl("mailto:someone@example.com")).toBeNull();
  });

  it("rejects strings that are not URLs", () => {
    expect(validateLinkUrl("not a url")).toBe("Invalid URL");
  });

  it("rejects schemes that run script or read local data", () => {
    for (const u of [
      "javascript:alert(1)",
      "JavaScript:alert(1)",
      " javascript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "vbscript:msgbox(1)",
      "file:///etc/passwd",
      "blob:https://example.com/uuid",
    ]) {
      expect(validateLinkUrl(u)).not.toBeNull();
    }
  });
});
