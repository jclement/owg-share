export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Escape text for use in HTML content and in quoted attribute values. */
export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * The MIME type to record for an uploaded file. Browsers report "" for types
 * they do not know (.dmg, .heic on some systems, extensionless files), and the
 * API refuses an empty content type, so those uploads used to fail.
 */
export function uploadContentType(browserType: string): string {
  return browserType.trim() || "application/octet-stream";
}

export function inferLanguage(filename: string): string | null {
  const ext = filename.split(".").pop()?.toLowerCase();
  const map: Record<string, string> = {
    ts: "typescript", tsx: "tsx", js: "javascript", jsx: "jsx",
    py: "python", rs: "rust", go: "go", java: "java",
    c: "c", cpp: "cpp", cs: "csharp", rb: "ruby",
    php: "php", swift: "swift", kt: "kotlin", sql: "sql",
    html: "html", css: "css", json: "json", yaml: "yaml", yml: "yaml",
    toml: "toml", md: "markdown", sh: "bash", bash: "bash",
    dockerfile: "dockerfile", xml: "xml", lua: "lua", zig: "zig",
  };
  return ext ? map[ext] || null : null;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * How an expiry reads in the share table: "in 30 days", "Never", "Expired".
 * `soon` marks the last week, shown with an amber dot.
 */
export function describeExpiry(expiresAt: string | null, now: number = Date.now()): { label: string; soon: boolean; expired: boolean } {
  if (!expiresAt) return { label: "Never", soon: false, expired: false };
  const ms = new Date(expiresAt).getTime() - now;
  if (Number.isNaN(ms)) return { label: "Never", soon: false, expired: false };
  if (ms <= 0) return { label: "Expired", soon: false, expired: true };
  const hours = Math.ceil(ms / (60 * 60 * 1000));
  if (hours < 24) return { label: hours === 1 ? "in 1 hour" : `in ${hours} hours`, soon: true, expired: false };
  const days = Math.round(ms / DAY_MS);
  return { label: days === 1 ? "in 1 day" : `in ${days} days`, soon: days <= 7, expired: false };
}

/** "Dec 6" this year, "Dec 6, 2025" otherwise. */
export function formatShortDate(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const sameYear = d.getFullYear() === now.getFullYear();
  return d.toLocaleDateString("en-US", sameYear ? { month: "short", day: "numeric" } : { month: "short", day: "numeric", year: "numeric" });
}

/** Thousands separators for counts: 2431 -> "2,431". */
export function formatCount(n: number): string {
  return n.toLocaleString("en-US");
}
