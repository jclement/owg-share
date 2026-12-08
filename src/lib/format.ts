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
