// Helpers for choosing which languages to hand Shiki.
//
// createHighlighter rejects the whole list when a single name is unknown, so
// one fence such as ```nosuchlang used to turn off highlighting for every
// block in the document. Names Shiki does not know are dropped here; their
// blocks fall back to plain code.

/** The language of a fence's info string: its first word ("ts title=x" -> "ts"). */
export function fenceLanguage(info: string | undefined): string {
  return (info ?? "").trim().split(/\s+/)[0] ?? "";
}

interface CodeToken { type: string; lang?: string }
interface Walker { walkTokens: (tokens: never, cb: (token: CodeToken) => void) => unknown }

/**
 * Language names of every code block Marked found in `tokens` (from
 * marked.lexer), nested ones included, mermaid excluded. Using Marked's own
 * tokens means tilde fences and names like objective-c are found exactly as
 * the renderer will see them.
 */
export function codeLanguages(marked: Walker, tokens: unknown): string[] {
  const langs = new Set<string>();
  marked.walkTokens(tokens as never, (token) => {
    if (token.type !== "code") return;
    const lang = fenceLanguage(token.lang);
    if (lang && lang !== "mermaid") langs.add(lang);
  });
  return [...langs];
}

/** The languages in `langs` that `known` (Shiki's bundledLanguages) can load. */
export function loadableLanguages(langs: Iterable<string>, known: Record<string, unknown>): string[] {
  return [...new Set(langs)].filter((lang) => Object.hasOwn(known, lang));
}

/** A language for one snippet: `lang` when Shiki knows it, else plain text. */
export function snippetLanguage(lang: string, known: Record<string, unknown>): string {
  return Object.hasOwn(known, lang) ? lang : "text";
}
