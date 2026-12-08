// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { renderMarkdown } from "./markdown";

// Shiki loads its wasm through Blob.stream(), which browsers have and jsdom's
// Blob lacks.
if (!Blob.prototype.stream) {
  Blob.prototype.stream = function stream(this: Blob) {
    return new ReadableStream({
      start: async (controller) => {
        controller.enqueue(new Uint8Array(await this.arrayBuffer()));
        controller.close();
      },
    });
  } as Blob["stream"];
}

function parse(html: string): HTMLElement {
  const div = document.createElement("div");
  div.innerHTML = html;
  return div;
}

describe("renderMarkdown", () => {
  it("highlights a tilde fence even when another fence names an unknown language", async () => {
    const md = [
      "```nosuchlang",
      "plain fallback block",
      "```",
      "",
      "~~~typescript",
      "const answer: number = 42;",
      "~~~",
      "",
      "```ts title=main.ts",
      "let x = 1;",
      "```",
    ].join("\n");
    const root = parse(await renderMarkdown(md, true));
    const shiki = [...root.querySelectorAll("pre.shiki")];
    expect(shiki).toHaveLength(2);
    expect(shiki[0].textContent).toContain("const answer");
    expect(shiki[0].querySelectorAll("span[style]").length).toBeGreaterThan(1);
    expect(shiki[1].textContent).toContain("let x");
    const plain = [...root.querySelectorAll("pre:not(.shiki)")];
    expect(plain.map((p) => p.textContent)).toEqual(["plain fallback block"]);
  });

  it("keeps a callout body as the body when the title line is empty", async () => {
    const root = parse(await renderMarkdown("> [!note]\n> Dates are targets.", false));
    const callout = root.querySelector(".callout")!;
    expect(callout.querySelector("div")!.textContent).toContain("Note");
    expect(callout.textContent).toContain("Dates are targets.");
  });

  it("still strips author styles", async () => {
    const root = parse(await renderMarkdown('<div class="x" style="position:fixed;inset:0">over</div>', true));
    expect(root.querySelector(".x")!.getAttribute("style")).toBeNull();
  });
});
