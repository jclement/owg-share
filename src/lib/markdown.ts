// Shared markdown to sanitized HTML: the renderer behind the Ledger page.
// Sanitizing strips every author style; the renderer's own styles come back
// through RendererStyles (see sanitize.ts).
import { escapeHtml } from "./format";
import { sanitizeMarkdownHtml, RendererStyles } from "./sanitize";
import { codeLanguages, fenceLanguage, loadableLanguages } from "./highlight";
import { parseCallout } from "./callout";

export async function renderMarkdown(content: string, isDark: boolean): Promise<string> {
  const [{ marked }, { default: DOMPurify }, { createHighlighter, bundledLanguages }] = await Promise.all([
    import("marked"),
    import("dompurify"),
    import("shiki"),
  ]);

  // Code follows the reading theme; the Ledger stylesheet sets the
  // block background to its own code tone.
  const shikiTheme = isDark ? "github-dark" : "github-light";
  let highlighter: Awaited<ReturnType<typeof createHighlighter>> | null = null;

  // Sanitizing strips every inline style; the renderer's own styles are
  // registered here and restored afterwards (see RendererStyles).
  const styles = new RendererStyles();
  const renderer = new marked.Renderer();
  const wrapCode = (html: string) =>
    `<div class="code-block-wrapper">${html}<button class="copy-code-btn" title="Copy">${copySvgSmall}</button></div>`;

  renderer.code = function ({ text, lang: info }: { text: string; lang?: string }) {
    // The info string may carry more than the language ("ts title=x").
    const lang = fenceLanguage(info);
    // Mermaid blocks — render as placeholder, hydrated after mount
    if (lang === "mermaid") {
      return `<div class="mermaid-block my-3">${escapeHtml(text)}</div>`;
    }
    if (highlighter && lang) {
      try {
        return wrapCode(styles.adopt(highlighter.codeToHtml(text, { lang, theme: shikiTheme })));
      } catch {
        // language not loaded, fall through
      }
    }
    return wrapCode(`<pre${styles.attr(isDark ? "background:#1c1c1c;color:#f2f2f0" : "background:#f4f4f2;color:#111111")}><code class="language-${escapeHtml(lang || "plaintext")}">${escapeHtml(text)}</code></pre>`);
  };

  // Obsidian-style callouts: > [!type] Title
  renderer.blockquote = function ({ text }: { text: string }) {
    const callout = parseCallout(text);
    if (callout) {
      const { type, title, body: bodyRaw } = callout;
      const bodyHtml = bodyRaw ? marked.parse(bodyRaw, { async: false }) as string : "";
      const { icon, label } = calloutStyle(type, isDark);
      // The heading is built here (title escaped), so its styles are ours;
      // the body is author markdown and gets none of its own. Ledger
      // callouts: a ruled box with a small uppercase label.
      const heading = styles.adopt(
        `<div style="font-size:11px;font-weight:700;letter-spacing:0.1em;text-transform:uppercase;display:flex;align-items:center;gap:0.45rem;color:${label}${bodyHtml ? ";margin-bottom:0.4rem" : ""}">${icon} ${escapeHtml(title)}</div>`,
      );
      return `<div class="callout"${styles.attr("border:1px solid var(--ledger-rule);padding:1rem 1.15rem;margin:1.4rem 0")}>
        ${heading}
        ${bodyHtml ? `<div${styles.attr("font-size:16px")}>${bodyHtml}</div>` : ""}
      </div>`;
    }
    return `<blockquote>${text}</blockquote>`;
  };

  // Languages to load: only those Shiki knows, or one unknown fence
  // makes createHighlighter throw and no block gets highlighted.
  // They come from Marked's own code tokens, so every fence it renders
  // (backticks or tildes, nested in lists or quotes) is found.
  const langs = loadableLanguages(codeLanguages(marked, marked.lexer(content)), bundledLanguages);

  if (langs.length > 0) {
    try {
      highlighter = await createHighlighter({
        themes: [shikiTheme],
        langs,
      });
    } catch {
      // Shiki failed to load, will use plain code blocks
    }
  }

  const raw = marked.parse(content, { renderer });
  const resolved = typeof raw === "string" ? raw : await raw;
  return sanitizeMarkdownHtml(DOMPurify, resolved, styles);
}

// Copy/check SVGs for code block buttons (14px)
export const copySvgSmall = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`;
export const checkSvgSmall = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`;

// Inline SVG icons for callouts (16px, Lucide-style stroke icons)
const svgIcon = (path: string) =>
  `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0">${path}</svg>`;

/** A callout's icon and label colour: Ledger orange for notes, the type's hue otherwise. */
function calloutStyle(type: string, isDark: boolean): { icon: string; label: string } {
  // [bg, accent/left-border, text]
  const c = (light: [string, string, string], dark: [string, string, string]) =>
    isDark ? { bg: dark[0], accent: dark[1], text: dark[2] } : { bg: light[0], accent: light[1], text: light[2] };

  const icons: Record<string, string> = {
    info:     '<circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/>',
    tip:      '<path d="M9 18h6"/><path d="M10 22h4"/><path d="M12 2a7 7 0 0 1 4 12.9V17H8v-2.1A7 7 0 0 1 12 2z"/>',
    warning:  '<path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
    danger:   '<polygon points="7.86 2 16.14 2 22 7.86 22 16.14 16.14 22 7.86 22 2 16.14 2 7.86 7.86 2"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/>',
    caution:  '<polygon points="7.86 2 16.14 2 22 7.86 22 16.14 16.14 22 7.86 22 2 16.14 2 7.86 7.86 2"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/>',
    note:     '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/>',
    abstract: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/>',
    summary:  '<line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/>',
    success:  '<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/>',
    question: '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
    failure:  '<circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/>',
    bug:      '<rect x="8" y="6" width="8" height="14" rx="4"/><path d="M19 10h2"/><path d="M3 10h2"/><path d="M19 14h2"/><path d="M3 14h2"/><path d="M17 4l2-2"/><path d="M5 4L3 2"/>',
    example:  '<path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/>',
    quote:    '<path d="M3 21c3 0 7-1 7-8V5c0-1.25-.756-2.017-2-2H4c-1.25 0-2 .75-2 1.972V11c0 1.25.75 2 2 2 1 0 1 0 1 1v1c0 1-1 2-2 2s-1 .008-1 1.031V21z"/><path d="M15 21c3 0 7-1 7-8V5c0-1.25-.757-2.017-2-2h-4c-1.25 0-2 .75-2 1.972V11c0 1.25.75 2 2 2h.75c0 2.25.25 4-2.75 4v3z"/>',
  };

  const defs: Record<string, { light: [string, string, string]; dark: [string, string, string] }> = {
    info:     { light: ["#f0f4f8", "#3b82f6", "#1e3a5f"], dark: ["#1e293b", "#3b82f6", "#e2e8f0"] },
    tip:      { light: ["#f0f9f4", "#22c55e", "#14532d"], dark: ["#1a2e1f", "#22c55e", "#e2e8f0"] },
    warning:  { light: ["#fef9e7", "#eab308", "#713f12"], dark: ["#2a2517", "#eab308", "#e2e8f0"] },
    danger:   { light: ["#fef2f2", "#ef4444", "#7f1d1d"], dark: ["#2a1717", "#ef4444", "#e2e8f0"] },
    caution:  { light: ["#fef2f2", "#ef4444", "#7f1d1d"], dark: ["#2a1717", "#ef4444", "#e2e8f0"] },
    note:     { light: ["#f5f5f5", "#737373", "#262626"], dark: ["#262626", "#737373", "#e2e8f0"] },
    abstract: { light: ["#ecfeff", "#06b6d4", "#164e63"], dark: ["#1a2a2e", "#06b6d4", "#e2e8f0"] },
    summary:  { light: ["#ecfeff", "#06b6d4", "#164e63"], dark: ["#1a2a2e", "#06b6d4", "#e2e8f0"] },
    success:  { light: ["#f0f9f4", "#22c55e", "#14532d"], dark: ["#1a2e1f", "#22c55e", "#e2e8f0"] },
    question: { light: ["#fef9e7", "#eab308", "#713f12"], dark: ["#2a2517", "#eab308", "#e2e8f0"] },
    failure:  { light: ["#fef2f2", "#ef4444", "#7f1d1d"], dark: ["#2a1717", "#ef4444", "#e2e8f0"] },
    bug:      { light: ["#fef2f2", "#ef4444", "#7f1d1d"], dark: ["#2a1717", "#ef4444", "#e2e8f0"] },
    example:  { light: ["#faf5ff", "#a855f7", "#581c87"], dark: ["#231a2e", "#a855f7", "#e2e8f0"] },
    quote:    { light: ["#f5f5f5", "#737373", "#262626"], dark: ["#262626", "#737373", "#e2e8f0"] },
  };
  const def = defs[type] || defs.note;
  const colors = c(def.light, def.dark);
  const iconPath = icons[type] || icons.note;
  const neutral = !defs[type] || ["note", "quote", "abstract", "summary", "example"].includes(type);
  return { icon: svgIcon(iconPath), label: neutral ? "var(--ledger-mark-ink)" : colors.accent };
}

