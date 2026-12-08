import { describe, it, expect } from "vitest";
import { bundledLanguages, createHighlighter } from "shiki";
import { marked } from "marked";
import { codeLanguages, fenceLanguage, loadableLanguages, snippetLanguage } from "./highlight";

const fenceLanguages = (md: string) => codeLanguages(marked, marked.lexer(md));

describe("codeLanguages", () => {
  it("lists each fence language once and skips mermaid", () => {
    const md = "```ts\na\n```\n\n```mermaid\ngraph TD\n```\n\n```ts\nb\n```\n\n```python\nc\n```";
    expect(fenceLanguages(md)).toEqual(["ts", "python"]);
  });

  it("finds tilde fences, hyphenated names and fences nested in lists and quotes", () => {
    const md = "~~~typescript\na\n~~~\n\n> ```objective-c\n> b\n> ```\n\n- item\n\n  ```go\n  c\n  ```";
    expect(fenceLanguages(md)).toEqual(["typescript", "objective-c", "go"]);
  });

  it("takes the first word of an info string", () => {
    expect(fenceLanguages("```ts title=main.ts\na\n```")).toEqual(["ts"]);
    expect(fenceLanguage("  rust  ignore")).toBe("rust");
    expect(fenceLanguage(undefined)).toBe("");
  });

  it("returns nothing for a document without fences", () => {
    expect(fenceLanguages("# Title\n\nplain text")).toEqual([]);
  });
});

describe("loadableLanguages", () => {
  it("drops names Shiki does not know and keeps aliases it does", () => {
    expect(loadableLanguages(["ts", "nosuchlang", "py", "python"], bundledLanguages)).toEqual(["ts", "py", "python"]);
  });

  it("ignores inherited object keys", () => {
    expect(loadableLanguages(["constructor", "toString"], bundledLanguages)).toEqual([]);
  });

  it("keeps highlighting on when one fence names an unknown language", async () => {
    const md = "```ts\nconst a: number = 1;\n```\n\n```nosuchlang\nplain\n```";
    // The bug: passing every fence language made createHighlighter throw.
    await expect(createHighlighter({ themes: ["github-dark"], langs: fenceLanguages(md) })).rejects.toThrow();
    const highlighter = await createHighlighter({
      themes: ["github-dark"],
      langs: loadableLanguages(fenceLanguages(md), bundledLanguages),
    });
    const html = highlighter.codeToHtml("const a: number = 1;", { lang: "ts", theme: "github-dark" });
    expect(html).toContain('class="shiki');
    expect(html.match(/<span style="color:/g)?.length ?? 0).toBeGreaterThan(1);
    highlighter.dispose();
  });
});

describe("snippetLanguage", () => {
  it("falls back to plain text for an unknown language", () => {
    expect(snippetLanguage("python", bundledLanguages)).toBe("python");
    expect(snippetLanguage("nosuchlang", bundledLanguages)).toBe("text");
  });
});
