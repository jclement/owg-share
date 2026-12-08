import { describe, it, expect } from "vitest";
import { pageAfterEmptyResult, parsePage, pageToCorrect } from "./pagination";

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

describe("parsePage", () => {
  it("takes a whole page past 1, as a string or a number", () => {
    expect(parsePage("2", 25)).toBe(2);
    expect(parsePage(7, 25)).toBe(7);
  });

  it("treats page 1 and anything that is not a page as page 1", () => {
    for (const raw of [undefined, null, "", " ", "1", 1, "0", -3, "1.5", "abc", "Infinity", NaN, {}, [2]]) {
      expect(parsePage(raw, 25)).toBeUndefined();
    }
  });

  it("treats a page whose offset is not a safe integer as page 1", () => {
    // The review's case: an integer, but (1e20 - 1) * 25 is not safe.
    expect(parsePage("1e20", 25)).toBeUndefined();
    expect(parsePage(1e20, 25)).toBeUndefined();
    expect(parsePage(String(Number.MAX_SAFE_INTEGER), 25)).toBeUndefined();
    // The largest page whose offset still is.
    const largest = Math.floor(Number.MAX_SAFE_INTEGER / 25) + 1;
    expect(parsePage(String(largest), 25)).toBe(largest);
    expect(parsePage(String(largest + 1), 25)).toBeUndefined();
  });
});

describe("pageToCorrect", () => {
  it("leaves the page alone when the response is the page asked for", () => {
    expect(pageToCorrect(1, { rows: 25, total: 60, page: 1 }, 25)).toBeNull();
    expect(pageToCorrect(3, { rows: 10, total: 60, page: 3 }, 25)).toBeNull();
  });

  it("follows the page the worker served when it is another one", () => {
    // The worker fell back to page 1 for a page it could not use.
    expect(pageToCorrect(400000000000000, { rows: 25, total: 60, page: 1 }, 25)).toBe(1);
  });

  it("still sends an empty page past the end to the last page with rows", () => {
    expect(pageToCorrect(5, { rows: 0, total: 60, page: 5 }, 25)).toBe(3);
  });

  it("ignores a response page that is not a page", () => {
    expect(pageToCorrect(2, { rows: 5, total: 30, page: NaN }, 25)).toBeNull();
    expect(pageToCorrect(2, { rows: 5, total: 30, page: 0 }, 25)).toBeNull();
  });
});
