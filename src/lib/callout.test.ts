import { describe, it, expect } from "vitest";
import { parseCallout } from "./callout";

describe("parseCallout", () => {
  it("reads type, title and body", () => {
    expect(parseCallout("[!warning] Heads up\nBody text")).toEqual({ type: "warning", title: "Heads up", body: "Body text" });
  });

  it("keeps the body as the body when the title line is empty", () => {
    expect(parseCallout("[!note]\nDates are targets.")).toEqual({ type: "note", title: "Note", body: "Dates are targets." });
  });

  it("allows a title without a body", () => {
    expect(parseCallout("[!TIP] Short")).toEqual({ type: "tip", title: "Short", body: "" });
  });

  it("returns null for an ordinary quote", () => {
    expect(parseCallout("Just a quote")).toBeNull();
  });
});
