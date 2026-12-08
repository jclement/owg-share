import { describe, it, expect } from "vitest";
import { pageAfterEmptyResult } from "./pagination";

describe("pageAfterEmptyResult", () => {
  it("leaves a page with rows alone", () => {
    expect(pageAfterEmptyResult(2, 1, 26, 25)).toBeNull();
  });

  it("leaves page 1 alone, even when empty", () => {
    expect(pageAfterEmptyResult(1, 0, 0, 25)).toBeNull();
  });

  it("sends a page past the end to the last page with rows", () => {
    // 26 shares, the only row on page 2 deleted: 25 left, one page.
    expect(pageAfterEmptyResult(2, 0, 25, 25)).toBe(1);
    // A saved page-5 link with 60 shares: last page is 3.
    expect(pageAfterEmptyResult(5, 0, 60, 25)).toBe(3);
  });

  it("sends an empty list back to page 1", () => {
    expect(pageAfterEmptyResult(3, 0, 0, 25)).toBe(1);
  });

  it("does not loop when the server says the page should have rows", () => {
    expect(pageAfterEmptyResult(2, 0, 40, 25)).toBeNull();
  });
});
