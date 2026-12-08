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
  FORBID_ATTR: ["action", "formaction", "form"],
};

// Inline styles that lift an element out of the document flow can cover the
// page (a full-screen fake prompt). The renderer's own styles never use them.
const ESCAPING_STYLE = /position\s*:\s*(fixed|absolute|sticky)/i;

/** Sanitize the HTML that marked produced from shared markdown. */
export function sanitizeMarkdownHtml(purify: DOMPurify, html: string): string {
  purify.addHook("uponSanitizeAttribute", (_node, data) => {
    if (data.attrName === "style" && ESCAPING_STYLE.test(data.attrValue)) {
      data.keepAttr = false;
    }
  });
  try {
    return purify.sanitize(html, MARKDOWN_PURIFY_CONFIG);
  } finally {
    purify.removeHook("uponSanitizeAttribute");
  }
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
