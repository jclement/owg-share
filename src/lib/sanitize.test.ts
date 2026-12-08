// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import DOMPurify from "dompurify";
import { sanitizeMarkdownHtml, sanitizeMermaidSvg, isSafeLinkUrl, RendererStyles } from "./sanitize";
import { escapeHtml } from "./format";

function parse(html: string): HTMLElement {
  const div = document.createElement("div");
  div.innerHTML = html;
  return div;
}

describe("sanitizeMarkdownHtml", () => {
  it("drops <style> elements", () => {
    const out = sanitizeMarkdownHtml(DOMPurify, "<p>hi</p><style>body{display:none}</style>");
    expect(parse(out).querySelector("style")).toBeNull();
    expect(out).toContain("<p>hi</p>");
  });

  it("drops forms and their controls", () => {
    const out = sanitizeMarkdownHtml(
      DOMPurify,
      '<form action="https://evil.example/collect" method="post"><input name="password" type="password"><textarea></textarea><select><option>a</option></select><button formaction="https://evil.example">Go</button></form>',
    );
    const root = parse(out);
    expect(root.querySelector("form, input, textarea, select, option")).toBeNull();
    expect(out).not.toContain("evil.example");
  });

  it("drops every author inline style, however the CSS is written", () => {
    const styles = [
      "position: fixed; inset: 0; z-index: 9999",
      "position:fixed",
      "position:/**/fixed;inset:0",
      "posi\\74ion: fixed; inset: 0",
      "\\70osition:\\66ixed;top:0;left:0;width:100vw;height:100vh",
      "position: fix\\65d",
      "transform: translateY(-100vh)",
      "color:red",
    ];
    const html = styles.map((st) => `<div style="${st}">Session expired</div>`).join("");
    const root = parse(sanitizeMarkdownHtml(DOMPurify, html, new RendererStyles()));
    expect(root.querySelectorAll("div")).toHaveLength(styles.length);
    expect(root.querySelectorAll("[style]")).toHaveLength(0);
  });

  it("keeps what the renderer itself emits", () => {
    const styles = new RendererStyles();
    const html =
      `<div class="code-block-wrapper"><pre${styles.attr("background:#24292e;color:#e1e4e8")}><code class="language-ts">x</code></pre><button class="copy-code-btn" title="Copy"><svg width="14"></svg></button></div>` +
      '<div class="mermaid-block my-3">graph TD; A--&gt;B</div>' +
      `<div class="callout"${styles.attr("background:#fff;border-left:4px solid red")}>` +
      styles.adopt('<div style="font-weight:600"><svg width="16" style="flex-shrink:0"></svg> Note</div>') +
      '<div><p style="position:fixed">author body</p></div></div>';
    const root = parse(sanitizeMarkdownHtml(DOMPurify, html, styles));
    expect(root.querySelector("button.copy-code-btn")).not.toBeNull();
    expect(root.querySelector("pre")!.getAttribute("style")).toBe("background:#24292e;color:#e1e4e8");
    expect(root.querySelector("code.language-ts")).not.toBeNull();
    expect(root.querySelector(".mermaid-block")!.textContent).toBe("graph TD; A-->B");
    expect(root.querySelector(".callout")!.getAttribute("style")).toContain("border-left");
    expect(root.querySelector(".callout > div")!.getAttribute("style")).toBe("font-weight:600");
    expect(root.querySelector(".callout svg")!.getAttribute("style")).toBe("flex-shrink:0");
    expect(root.querySelector(".callout p")!.getAttribute("style")).toBeNull();
  });

  it("restores only the styles the renderer registered", () => {
    const styles = new RendererStyles();
    const html =
      `<pre${styles.attr("background:#24292e;color:#e1e4e8")}><code>x</code></pre>` +
      '<div style="color:red">author</div>';
    const root = parse(sanitizeMarkdownHtml(DOMPurify, html, styles));
    expect(root.querySelector("pre")!.getAttribute("style")).toBe("background:#24292e;color:#e1e4e8");
    expect(root.querySelector("div")!.getAttribute("style")).toBeNull();
    expect(root.querySelector("[data-owg-style]")).toBeNull();
  });

  it("does not let an author forge the renderer's style marker", () => {
    const styles = new RendererStyles();
    const own = styles.attr("color:#e1e4e8");
    // Author markup guessing at keys of its own
    const html =
      `<span${own}>ours</span>` +
      '<div data-owg-style="0" class="a">x</div>' +
      '<div data-owg-style="undefined-0" class="b">x</div>' +
      `<div data-owg-style="${"0".repeat(32)}-0" class="c">x</div>`;
    const root = parse(sanitizeMarkdownHtml(DOMPurify, html, styles));
    expect(root.querySelector("span")!.getAttribute("style")).toBe("color:#e1e4e8");
    for (const cls of ["a", "b", "c"]) {
      const el = root.querySelector(`.${cls}`)!;
      expect(el.getAttribute("style")).toBeNull();
      expect(el.hasAttribute("data-owg-style")).toBe(false);
    }
  });

  it("does not carry one render's styles to another", () => {
    const marker = new RendererStyles().attr("position:fixed;inset:0");
    // An author who learnt a key from an earlier render
    const root = parse(sanitizeMarkdownHtml(DOMPurify, `<div${marker}>x</div>`, new RendererStyles()));
    expect(root.querySelector("div")!.getAttribute("style")).toBeNull();
  });

  it("adopts the highlighter's own styles", () => {
    const styles = new RendererStyles();
    const shiki =
      '<pre class="shiki github-dark" style="background-color:#24292e;color:#e1e4e8" tabindex="0"><code>' +
      '<span class="line"><span style="color:#F97583">const</span><span style="color:#E1E4E8"> x</span></span></code></pre>';
    const adopted = styles.adopt(shiki);
    expect(adopted).not.toMatch(/\sstyle=/);
    const root = parse(sanitizeMarkdownHtml(DOMPurify, adopted, styles));
    expect(root.querySelector("pre")!.getAttribute("style")).toBe("background-color:#24292e;color:#e1e4e8");
    const spans = root.querySelectorAll("code span span");
    expect(spans[0].getAttribute("style")).toBe("color:#F97583");
    expect(spans[1].getAttribute("style")).toBe("color:#E1E4E8");
    expect(root.textContent).toBe("const x");
  });

  it("keeps no styles when given no table", () => {
    const html = '<pre style="background:#000"><code>x</code></pre><div data-owg-style="k">y</div>';
    const root = parse(sanitizeMarkdownHtml(DOMPurify, html));
    expect(root.querySelector("[style], [data-owg-style]")).toBeNull();
  });

  it("keeps a hostile code fence language inside the class attribute", () => {
    // What the renderer builds for a fence whose info string closes the class
    const lang = 'x" style="transform:translateY(-100vh)';
    const html = `<pre><code class="language-${escapeHtml(lang)}">y</code></pre>`;
    const code = parse(sanitizeMarkdownHtml(DOMPurify, html)).querySelector("code")!;
    expect(code.getAttribute("style")).toBeNull();
    expect(code.getAttribute("class")).toBe(`language-${lang}`);
  });
});

describe("sanitizeMermaidSvg", () => {
  it("strips scripts and handlers but keeps diagram content", () => {
    const svg =
      '<svg id="m" xmlns="http://www.w3.org/2000/svg"><style>#m .node{fill:#eee}</style>' +
      '<script>alert(1)</script><g onclick="alert(2)"><rect width="10" height="10" onload="alert(3)"></rect>' +
      '<foreignObject width="50" height="20"><div xmlns="http://www.w3.org/1999/xhtml"><span class="nodeLabel">Start</span><img src="x" onerror="alert(4)"></div></foreignObject>' +
      '<a href="javascript:alert(5)"><text>link</text></a></g></svg>';
    const out = sanitizeMermaidSvg(DOMPurify, svg);
    expect(out).not.toMatch(/<script|onclick|onload|onerror|javascript:/i);
    const root = parse(out);
    expect(root.querySelector("svg style")).not.toBeNull();
    expect(root.querySelector("rect")).not.toBeNull();
    expect(root.textContent).toContain("Start");
  });
});

describe("isSafeLinkUrl", () => {
  it("allows web and mail links", () => {
    expect(isSafeLinkUrl("https://example.com")).toBe(true);
    expect(isSafeLinkUrl("http://example.com/x")).toBe(true);
    expect(isSafeLinkUrl("mailto:a@example.com")).toBe(true);
  });

  it("refuses script, data and local schemes, and garbage", () => {
    for (const u of ["javascript:alert(1)", "JAVASCRIPT:alert(1)", "data:text/html,x", "vbscript:x", "file:///etc/passwd", "blob:https://x/y", "not a url"]) {
      expect(isSafeLinkUrl(u)).toBe(false);
    }
  });
});
