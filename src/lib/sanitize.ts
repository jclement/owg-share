import type { Config, DOMPurify } from "dompurify";

// Shared markdown is written by someone else and shown on this app's origin.
// Form controls let it pose as a login or payment form posting off-site, and a
// <style> element restyles the whole page; neither is needed to render a
// document, so both go.
const FORBIDDEN_MARKDOWN_TAGS = [
  "style", "form", "input", "textarea", "select", "option", "optgroup",
  "fieldset", "datalist", "output",
];

export const MARKDOWN_PURIFY_CONFIG: Config = {
  // The renderer's own copy buttons; inert without a form or event handlers.
  ADD_TAGS: ["button"],
  FORBID_TAGS: FORBIDDEN_MARKDOWN_TAGS,
  // Every inline style goes. Browsers parse CSS (escapes, comments, shorthand)
  // before applying it, so no check of the raw text can tell a harmless style
  // from one that covers the page. The renderer's own styles come back after
  // sanitizing, through a RendererStyles table the author cannot write to.
  FORBID_ATTR: ["action", "formaction", "form", "style"],
};

/** The attribute that marks an element whose style the renderer registered. */
const STYLE_REF_ATTR = "data-owg-style";

/**
 * Styles the markdown renderer itself puts on the markup it builds (code
 * blocks, highlighter tokens, callouts). Each one is registered under a key
 * made from a random per-render nonce, and the markup carries only the key.
 * Sanitizing strips every style attribute; applying the table afterwards
 * restores exactly the styles registered here. An author who writes the
 * marker attribute cannot guess the nonce, so their markup gets no style.
 */
export class RendererStyles {
  private readonly nonce: string;
  private readonly styles = new Map<string, string>();

  constructor() {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    this.nonce = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  }

  /** An attribute string (with a leading space) that gives an element `style`. */
  attr(style: string): string {
    const key = `${this.nonce}-${this.styles.size}`;
    this.styles.set(key, style);
    return ` ${STYLE_REF_ATTR}="${key}"`;
  }

  /**
   * Move the style attributes of renderer-built HTML (such as the syntax
   * highlighter's output) into the table. Only for HTML whose every style is
   * the renderer's own: never for anything containing author markup.
   */
  adopt(trustedHtml: string): string {
    const template = document.createElement("template");
    template.innerHTML = trustedHtml;
    for (const el of template.content.querySelectorAll<Element>("[style]")) {
      const key = `${this.nonce}-${this.styles.size}`;
      this.styles.set(key, el.getAttribute("style") ?? "");
      el.removeAttribute("style");
      el.setAttribute(STYLE_REF_ATTR, key);
    }
    return template.innerHTML;
  }

  /** Give registered elements their styles and drop every marker attribute. */
  apply(root: Element): void {
    for (const el of root.querySelectorAll<Element>(`[${STYLE_REF_ATTR}]`)) {
      const style = this.styles.get(el.getAttribute(STYLE_REF_ATTR) ?? "");
      el.removeAttribute(STYLE_REF_ATTR);
      if (style !== undefined) el.setAttribute("style", style);
    }
  }
}

/**
 * Sanitize the HTML that marked produced from shared markdown. Every inline
 * style is removed; `styles`, when given, then restores the renderer's own.
 */
export function sanitizeMarkdownHtml(purify: DOMPurify, html: string, styles?: RendererStyles): string {
  const body = purify.sanitize(html, { ...MARKDOWN_PURIFY_CONFIG, RETURN_DOM: true });
  if (!body) return "";
  if (styles) {
    styles.apply(body);
  } else {
    for (const el of body.querySelectorAll(`[${STYLE_REF_ATTR}]`)) el.removeAttribute(STYLE_REF_ATTR);
  }
  return body.innerHTML;
}

/**
 * Sanitize an SVG that mermaid rendered from shared input, before it goes into
 * the page with innerHTML. Mermaid's own "strict" mode already sanitizes; this
 * is a second pass that keeps what diagrams need (SVG, its <style>, HTML labels
 * in <foreignObject>) and drops scripts and event handlers.
 */
export function sanitizeMermaidSvg(purify: DOMPurify, svg: string): string {
  return purify.sanitize(svg, {
    USE_PROFILES: { svg: true, svgFilters: true, html: true },
    ADD_TAGS: ["foreignObject"],
    HTML_INTEGRATION_POINTS: { foreignobject: true },
    FORBID_TAGS: ["form", "input", "textarea", "select"],
  });
}

const UNSAFE_LINK_SCHEMES = new Set(["javascript:", "data:", "vbscript:", "file:", "blob:"]);

/** Whether the public page may send the browser to a link share's URL. */
export function isSafeLinkUrl(value: string): boolean {
  try {
    return !UNSAFE_LINK_SCHEMES.has(new URL(value).protocol);
  } catch {
    return false;
  }
}
