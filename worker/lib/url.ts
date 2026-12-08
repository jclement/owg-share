// Schemes that run code or read local data when a browser navigates to them.
// A link share redirects whoever opens it, from this app's origin.
const BLOCKED_SCHEMES = new Set(["javascript:", "data:", "vbscript:", "file:", "blob:"]);

/** Error message if `value` cannot be used as a link share target, else null. */
export function validateLinkUrl(value: string): string | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return "Invalid URL";
  }
  if (BLOCKED_SCHEMES.has(url.protocol)) {
    return `URLs with ${url.protocol} are not allowed`;
  }
  return null;
}
