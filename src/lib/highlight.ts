// Helpers for choosing which languages to hand Shiki.
//
// createHighlighter rejects the whole list when a single name is unknown, so
// one fence such as ```nosuchlang used to turn off highlighting for every
// block in the document. Names Shiki does not know are dropped here; their
// blocks fall back to plain code.

/** Language names from a document's code fences, mermaid excluded. */
export function fenceLanguages(markdown: string): string[] {
  const langs = new Set<string>();
  const fence = /```(\w+)/g;
  let match;
  while ((match = fence.exec(markdown)) !== null) {
    if (match[1] !== "mermaid") langs.add(match[1]);
  }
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
