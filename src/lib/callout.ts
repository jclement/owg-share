/**
 * Parse an Obsidian-style callout from a blockquote's text:
 * "[!type] Optional title\nBody". The title stops at the end of the first
 * line, so "> [!note]" followed by "> Body" has no title (and the body stays
 * the body, not the title).
 */
export function parseCallout(text: string): { type: string; title: string; body: string } | null {
  const m = text.match(/^\[!([\w-]+)\][ \t]*(.*?)(?:\n([\s\S]*))?$/);
  if (!m) return null;
  const type = m[1].toLowerCase();
  return {
    type,
    title: m[2]?.trim() || type.charAt(0).toUpperCase() + type.slice(1),
    body: m[3]?.trim() || "",
  };
}
