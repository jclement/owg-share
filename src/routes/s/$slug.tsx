import { createFileRoute } from "@tanstack/react-router";
import { useState, useEffect, useCallback } from "react";
import { useQuery } from "@tanstack/react-query";
import { ApiError } from "../../api/client";
import { useTheme } from "../../components/ThemeProvider";
import { FullPageSpinner, Spinner } from "../../components/ui/Spinner";
import { Button, buttonBase, buttonVariants, buttonSizes } from "../../components/ui/Button";
import { Input } from "../../components/ui/Input";
import { AppMark } from "../../components/AppMark";
import { RetroPlayer } from "../../components/RetroPlayer";
import { useAuthStatus } from "../../api/hooks";
import { formatShortDate, formatCount } from "../../lib/format";
import {
  extractKeyFromHash, importKey, decryptText, decryptFile,
} from "../../lib/crypto";
import {
  Download, Copy, Check, Lock, Eye, Calendar,
  File, ChevronLeft, ChevronRight, X, FileCode, ExternalLink, Code as CodeIcon, Image as ImageIcon,
  type LucideIcon,
} from "lucide-react";
import { formatBytes, escapeHtml, inferLanguage } from "../../lib/format";
import { sanitizeMarkdownHtml, sanitizeMermaidSvg, isSafeLinkUrl, RendererStyles } from "../../lib/sanitize";
import { fenceLanguages, loadableLanguages, snippetLanguage } from "../../lib/highlight";
import { parseCallout } from "../../lib/callout";

export const Route = createFileRoute("/s/$slug")({
  component: PublicViewPage,
});

interface ShareData {
  id: string;
  slug: string;
  type: "link" | "markdown" | "code" | "file" | "gallery";
  title: string | null;
  encrypted: boolean;
  hits: number;
  max_hits: number | null;
  created_at: string;
  markdown?: { content: string };
  code?: { content: string; language: string | null; filename: string | null };
  file?: { filename: string; content_type: string; size: number; r2_key: string };
  gallery?: { id: string };
  images?: Array<{ id: string; filename: string; content_type: string; size: number; r2_key: string; sort_order: number; caption: string | null }>;
}

function PublicViewPage() {
  const { slug } = Route.useParams();

  const { data, isLoading, error } = useQuery({
    queryKey: ["public", slug],
    queryFn: async () => {
      const res = await fetch(`/s/data/${slug}`, { credentials: "same-origin" });
      const body = await res.json();
      if (!res.ok || !body.success) {
        throw new ApiError(body.error?.code || "UNKNOWN", body.error?.message || "Not found", res.status);
      }
      const data = body.data as ShareData & { link?: { url: string } };
      // If it's a link, redirect
      if (data.type === "link" && data.link?.url) {
        if (!isSafeLinkUrl(data.link.url)) {
          throw new ApiError("UNSAFE_URL", "This link points to an address that cannot be opened safely.", 400);
        }
        window.location.href = data.link.url;
        return null;
      }
      return data;
    },
    retry: false,
  });

  if (isLoading) return <FullPageSpinner />;

  if (error) {
    const apiErr = error as ApiError;
    const gone = apiErr.status === 410;
    return (
      <VaultFrame>
        <div className="text-center py-20">
          <div className="font-mono text-sm text-muted mb-3">{gone ? "410" : apiErr.status === 404 ? "404" : "Error"}</div>
          <h1 className="text-2xl font-semibold tracking-[-0.02em] mb-2">
            {gone ? "This share is no longer available" : apiErr.status === 404 ? "Nothing is shared here" : "This share can't be opened"}
          </h1>
          <p className="text-muted">{apiErr.message}</p>
        </div>
      </VaultFrame>
    );
  }

  if (!data) return null;

  return <PublicShare data={data} />;
}

/**
 * An encrypted share first asks for its key (or reads it from the #fragment);
 * once decrypted it renders like any other. Markdown gets the Ledger reading
 * layout; everything else the Vault page.
 */
function PublicShare({ data }: { data: ShareData }) {
  const appName = useAppName();
  const [plain, setPlain] = useState<{ data: ShareData; key: CryptoKey } | null>(null);

  if (data.encrypted && !plain) {
    return (
      <VaultFrame>
        <KeyPrompt data={data} onDecrypted={(d, key) => setPlain({ data: d, key })} />
      </VaultFrame>
    );
  }

  const shown = plain?.data ?? data;
  const decrypted = !!plain;

  if (shown.type === "markdown") {
    return <LedgerPage data={shown} decrypted={decrypted} />;
  }

  return (
    <VaultFrame decrypted={decrypted} wide={shown.type === "gallery" || shown.type === "code"}>
      {shown.type === "code" && <CodeRenderer data={shown} raw={!decrypted} />}
      {shown.type === "file" && shown.file && (
        <FileRenderer data={shown} file={shown.file} encrypted={shown.encrypted} cryptoKey={plain?.key} />
      )}
      {shown.type === "gallery" && (
        <GalleryRenderer data={shown} images={shown.images || []} encrypted={shown.encrypted} cryptoKey={plain?.key} />
      )}
      {!["code", "file", "gallery"].includes(shown.type) && <div className="text-muted">Unknown content type</div>}
      <p className="text-center text-[13px] text-muted mt-8">
        Shared privately with {appName}.{decrypted && " The key stayed in your browser."}
      </p>
    </VaultFrame>
  );
}

function useAppName() {
  const { data: auth } = useAuthStatus();
  return auth?.appName || "Share";
}

/** The Vault page around a shared file, snippet or gallery. */
function VaultFrame({ children, decrypted, wide }: { children: React.ReactNode; decrypted?: boolean; wide?: boolean }) {
  const appName = useAppName();
  return (
    <div className="min-h-screen bg-bg text-fg">
      <header className="flex items-center justify-between gap-3 h-14 px-4 sm:px-6 border-b border-line">
        <span className="flex items-center gap-2.5 text-[15px] text-muted min-w-0">
          <AppMark size={22} />
          <span className="truncate">{appName}</span>
        </span>
        {decrypted && (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-enc-bg text-enc whitespace-nowrap">
            <Lock size={11} strokeWidth={2.2} /> Decrypted in your browser
          </span>
        )}
      </header>
      <main className={`mx-auto px-4 sm:px-6 py-5 sm:py-11 ${wide ? "max-w-[1040px]" : "max-w-[780px]"}`}>{children}</main>
    </div>
  );
}

/** Title card: type tile, title, mono details, date and views, actions. */
function ShareHeader({ icon: Icon, title, detail, data, children }: {
  icon: LucideIcon;
  title: string;
  detail?: string;
  data: ShareData;
  children?: React.ReactNode;
}) {
  const limited = !!data.max_hits && data.hits >= data.max_hits;
  return (
    <section className="sm:bg-surface sm:border sm:border-line sm:rounded-[18px] sm:p-[26px]">
      <div className="flex items-center gap-4">
        <span className="w-14 h-14 rounded-xl bg-surface-2 sm:bg-surface-2 text-muted inline-flex items-center justify-center shrink-0 border border-line sm:border-0">
          <Icon size={24} strokeWidth={1.6} aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h1 className="text-xl sm:text-[26px] font-semibold tracking-[-0.02em] leading-tight break-words">{title}</h1>
          {detail && <div className="font-mono text-[13px] text-muted mt-1 truncate">{detail}</div>}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 mt-4 text-[13px] text-muted">
        <span className="hidden sm:inline-flex items-center gap-1.5"><Calendar size={14} /> Shared {formatShortDate(data.created_at)}</span>
        <span className={`inline-flex items-center gap-1.5 ${limited ? "text-danger" : ""}`}>
          <Eye size={14} /> {data.max_hits ? `${data.hits} of ${data.max_hits}` : formatCount(data.hits)} views
        </span>
      </div>
      {children && <div className="flex flex-wrap gap-2.5 mt-5">{children}</div>}
    </section>
  );
}

function CopyLinkButton({ className = "" }: { className?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      variant="secondary"
      className={`h-11 ${className}`}
      onClick={() => {
        navigator.clipboard.writeText(window.location.href);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }}
    >
      {copied ? <Check size={16} /> : <Copy size={16} />} {copied ? "Copied" : "Copy link"}
    </Button>
  );
}

function KeyPrompt({ data, onDecrypted }: { data: ShareData; onDecrypted: (d: ShareData, key: CryptoKey) => void }) {
  const [keyInput, setKeyInput] = useState("");
  const [error, setError] = useState("");
  const [decrypting, setDecrypting] = useState(false);

  const doDecrypt = useCallback(async (keyStr: string) => {
    setDecrypting(true);
    setError("");
    try {
      const key = await importKey(keyStr);
      const decrypted = { ...data, encrypted: false };

      if (data.markdown?.content) {
        const plaintext = await decryptText(data.markdown.content, key);
        decrypted.markdown = { content: plaintext };
      }
      if (data.code?.content) {
        const plaintext = await decryptText(data.code.content, key);
        decrypted.code = { ...data.code, content: plaintext };
      }

      onDecrypted(decrypted, key);
    } catch {
      setError("That key doesn't open this share. Check it and try again.");
    } finally {
      setDecrypting(false);
    }
  }, [data, onDecrypted]);

  // Auto-decrypt if key is in URL hash
  useEffect(() => {
    const hashKey = extractKeyFromHash();
    if (hashKey) {
      doDecrypt(hashKey);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submit = () => {
    // Extract key from pasted URL or use as-is
    const match = keyInput.match(/key=([A-Za-z0-9_-]+)/);
    doDecrypt(match ? match[1] : keyInput.trim());
  };

  if (decrypting && !keyInput) {
    return <div className="flex flex-col items-center gap-3 py-24 text-sm text-muted"><Spinner /> Decrypting in your browser…</div>;
  }

  return (
    <div className="max-w-md mx-auto sm:mt-10 bg-surface border border-line rounded-[18px] p-6 sm:p-7">
      <span className="w-12 h-12 rounded-xl bg-enc-bg text-enc inline-flex items-center justify-center mb-4">
        <Lock size={22} />
      </span>
      <h1 className="text-xl font-semibold tracking-[-0.01em]">This share is encrypted</h1>
      <p className="text-sm text-muted mt-1.5 mb-5">
        Paste the key, or the full link with <span className="font-mono text-xs">#key=</span>. It is used only in this browser.
      </p>
      {error && (
        <div className="mb-4 p-3 rounded-lg bg-danger-bg text-danger text-sm" role="alert">{error}</div>
      )}
      <Input
        aria-label="Decryption key"
        value={keyInput}
        onChange={(e) => setKeyInput(e.target.value)}
        placeholder="Key or full link"
        className="font-mono"
        autoFocus
        onKeyDown={(e) => { if (e.key === "Enter" && keyInput.trim()) submit(); }}
      />
      <Button onClick={submit} loading={decrypting} disabled={!keyInput.trim()} className="w-full mt-3 h-11">
        <Lock size={15} /> Decrypt
      </Button>
    </div>
  );
}

/** Ledger: the recipient's reading layout for shared markdown. */
function LedgerPage({ data, decrypted }: { data: ShareData; decrypted: boolean }) {
  const appName = useAppName();
  const content = data.markdown?.content || "";
  const [copied, setCopied] = useState<"text" | "link" | null>(null);
  const copy = (what: "text" | "link") => {
    navigator.clipboard.writeText(what === "text" ? content : window.location.href);
    setCopied(what);
    setTimeout(() => setCopied(null), 2000);
  };
  const space = appName.indexOf(" ");
  const wordmark = space > 0
    ? <>{appName.slice(0, space)}<span className="text-ledger-mark">/</span>{appName.slice(space + 1)}</>
    : appName;
  const limited = !!data.max_hits && data.hits >= data.max_hits;

  return (
    <div className="min-h-screen bg-ledger-bg text-ledger-fg font-ledger">
      <header className="max-w-[1200px] mx-auto flex items-center justify-between gap-4 h-14 sm:h-16 px-5 sm:px-10 border-b border-ledger-line">
        <span className="font-ledger-display font-bold text-[15px] tracking-[-0.03em] truncate">{wordmark}</span>
        <nav className="flex items-center gap-5 text-[13px] font-medium">
          <button type="button" onClick={() => copy("text")} className="underline decoration-ledger-line underline-offset-4 hover:decoration-ledger-mark cursor-pointer">
            {copied === "text" ? "Copied" : "Copy text"}
          </button>
          <button type="button" onClick={() => copy("link")} className="underline decoration-ledger-line underline-offset-4 hover:decoration-ledger-mark cursor-pointer">
            {copied === "link" ? "Copied" : "Copy link"}
          </button>
        </nav>
      </header>

      <article className="max-w-[672px] mx-auto px-5 sm:px-0 pt-9 sm:pt-14 pb-16">
        <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-ledger-muted">
          Markdown · Shared {formatShortDate(data.created_at)}
        </div>
        {data.title && (
          <h1 className="font-ledger-display font-bold text-[38px] sm:text-[56px] leading-[1.02] tracking-[-0.045em] mt-2.5 break-words">
            {data.title}
          </h1>
        )}
        <div className="border-t-2 border-ledger-rule mt-4" />
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 py-2.5 border-b border-ledger-line text-[13px] text-ledger-muted">
          <span className={limited ? "text-ledger-mark-ink" : ""}>
            {data.max_hits ? `${data.hits} of ${data.max_hits}` : formatCount(data.hits)} views
          </span>
          {decrypted && (
            <span className="inline-flex items-center gap-1.5 text-ledger-fg">
              <span className="px-1.5 py-px bg-ledger-mark text-[10px] font-bold tracking-[0.06em] text-black">E2E</span>
              Decrypted in your browser
            </span>
          )}
        </div>
        <div className="mt-7">
          <MarkdownRenderer content={content} />
        </div>
      </article>

      <footer className="max-w-[720px] mx-auto px-5 sm:px-6 pt-6 pb-12 border-t border-ledger-line text-[13px] text-ledger-muted">
        Shared privately with {appName}.
      </footer>
    </div>
  );
}

function MarkdownRenderer({ content }: { content: string }) {
  const [html, setHtml] = useState("");
  const { resolved: themeMode } = useTheme();
  const containerRef = useCallback((node: HTMLDivElement | null) => {
    if (!node) return;

    // Copy button click delegation
    node.addEventListener("click", (e) => {
      const btn = (e.target as HTMLElement).closest(".copy-code-btn");
      if (!btn) return;
      const pre = btn.closest(".code-block-wrapper")?.querySelector("pre");
      if (!pre) return;
      navigator.clipboard.writeText(pre.textContent || "");
      btn.innerHTML = checkSvgSmall;
      btn.classList.add("copied");
      setTimeout(() => {
        btn.innerHTML = copySvgSmall;
        btn.classList.remove("copied");
      }, 2000);
    });

    // Render mermaid diagrams after HTML is set
    const mermaidEls = node.querySelectorAll<HTMLElement>(".mermaid-block");
    if (mermaidEls.length === 0) return;
    Promise.all([import("mermaid"), import("dompurify")]).then(([{ default: mermaid }, { default: DOMPurify }]) => {
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: "strict",
        theme: themeMode === "dark" ? "dark" : "default",
        fontFamily: "inherit",
      });
      mermaidEls.forEach(async (el, i) => {
        try {
          const { svg } = await mermaid.render(`mermaid-${i}-${Date.now()}`, el.textContent || "");
          el.innerHTML = sanitizeMermaidSvg(DOMPurify, svg);
          el.classList.add("mermaid-rendered");
        } catch {
          el.classList.add("mermaid-error");
        }
      });
    });
  }, [html, themeMode]);

  useEffect(() => {
    (async () => {
      const [{ marked }, { default: DOMPurify }, { createHighlighter, bundledLanguages }] = await Promise.all([
        import("marked"),
        import("dompurify"),
        import("shiki"),
      ]);

      // Code follows the reading theme; the Ledger stylesheet sets the
      // block background to its own code tone.
      const isDark = themeMode === "dark";
      const shikiTheme = isDark ? "github-dark" : "github-light";
      let highlighter: Awaited<ReturnType<typeof createHighlighter>> | null = null;

      // Sanitizing strips every inline style; the renderer's own styles are
      // registered here and restored afterwards (see RendererStyles).
      const styles = new RendererStyles();
      const renderer = new marked.Renderer();
      const wrapCode = (html: string) =>
        `<div class="code-block-wrapper">${html}<button class="copy-code-btn" title="Copy">${copySvgSmall}</button></div>`;

      renderer.code = function ({ text, lang }: { text: string; lang?: string }) {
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
      const langs = loadableLanguages(fenceLanguages(content), bundledLanguages);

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
      setHtml(sanitizeMarkdownHtml(DOMPurify, resolved, styles));
    })();
  }, [content, themeMode]);

  return (
    <div
      ref={containerRef}
      className="[contain:paint] ledger-prose"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

// Copy/check SVGs for code block buttons (14px)
const copySvgSmall = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`;
const checkSvgSmall = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`;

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

function CodeRenderer({ data, raw = true }: { data: ShareData; raw?: boolean }) {
  const content = data.code?.content || "";
  const language = data.code?.language;
  const filename = data.code?.filename;
  const [highlighted, setHighlighted] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    import("shiki").then(async ({ createHighlighter, bundledLanguages }) => {
      const lang = snippetLanguage(language || inferLanguage(filename || "") || "text", bundledLanguages);
      try {
        const highlighter = await createHighlighter({
          themes: ["github-dark"],
          langs: [lang],
        });
        setHighlighted(highlighter.codeToHtml(content, { lang, theme: "github-dark" }));
      } catch {
        setHighlighted("");
      }
    });
  }, [content, language, filename]);

  const copyCode = () => {
    navigator.clipboard.writeText(content);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const lines = content.split("\n").length;
  const detail = [language || inferLanguage(filename || ""), `${lines} ${lines === 1 ? "line" : "lines"}`].filter(Boolean).join(" · ");

  return (
    <div className="space-y-4 sm:space-y-5">
      <ShareHeader icon={CodeIcon} title={data.title || filename || "Code snippet"} detail={detail} data={data}>
        <Button onClick={copyCode} className="h-11 flex-1 sm:flex-none">
          {copied ? <Check size={16} /> : <Copy size={16} />} {copied ? "Copied" : "Copy code"}
        </Button>
        {raw && (
          <a href={`/s/${data.slug}/raw`} target="_blank" rel="noopener noreferrer" className={`${buttonBase} ${buttonVariants.secondary} ${buttonSizes.md} h-11`}>
            <FileCode size={16} /> Raw
          </a>
        )}
        <CopyLinkButton className="max-sm:!hidden" />
      </ShareHeader>
      <div className="rounded-[14px] border border-line overflow-hidden bg-[#24292e]">
        {filename && (
          <div className="px-4 h-10 flex items-center border-b border-white/10 font-mono text-xs text-[#9aa2af]">{filename}</div>
        )}
        <div
          className="overflow-x-auto text-[13px] leading-relaxed [&_pre]:p-4 [&_pre]:m-0 [&_code]:font-mono"
          dangerouslySetInnerHTML={{ __html: highlighted || `<pre style="background:#24292e;color:#e1e4e8" class="p-4"><code>${escapeHtml(content)}</code></pre>` }}
        />
      </div>
    </div>
  );
}

function FileRenderer({ data, file, encrypted, cryptoKey }: { data: ShareData; file: NonNullable<ShareData["file"]>; encrypted: boolean; cryptoKey?: CryptoKey | null }) {
  const slug = data.slug;
  const [downloading, setDownloading] = useState(false);
  const [decryptedUrl, setDecryptedUrl] = useState<string | null>(null);
  const baseType = file.content_type.split(";")[0].trim().toLowerCase();
  const isImage = file.content_type.startsWith("image/");
  const isVideo = file.content_type.startsWith("video/");
  const isAudio = file.content_type.startsWith("audio/");
  const isPdf = file.content_type === "application/pdf";
  const isHtml = baseType === "text/html" || baseType === "application/xhtml+xml";

  const downloadUrl = `/s/${slug}/download`;
  const inlineUrl = `/s/${slug}/download?inline`;
  const rawUrl = `/s/${slug}/raw`;

  const handleEncryptedDownload = async () => {
    if (!cryptoKey) return;
    setDownloading(true);
    try {
      const res = await fetch(downloadUrl, { credentials: "same-origin" });
      if (!res.ok) throw new Error("Download failed");
      const ciphertext = await res.arrayBuffer();
      const plaintext = await decryptFile(ciphertext, cryptoKey);
      const blob = new Blob([plaintext], { type: file.content_type });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = file.filename;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      alert("Decryption failed");
    } finally {
      setDownloading(false);
    }
  };

  // Auto-decrypt for preview when we have the key
  useEffect(() => {
    if (!cryptoKey || encrypted) return;
    // cryptoKey is set but encrypted=false means EncryptedView already validated the key
    // Fetch and decrypt for inline preview
    if (isImage || isVideo || isAudio || isPdf || isHtml) {
      (async () => {
        try {
          const res = await fetch(downloadUrl, { credentials: "same-origin" });
          if (!res.ok) return;
          const ciphertext = await res.arrayBuffer();
          const plaintext = await decryptFile(ciphertext, cryptoKey);
          const blob = new Blob([plaintext], { type: file.content_type });
          setDecryptedUrl(URL.createObjectURL(blob));
        } catch {
          // Preview unavailable, download still works
        }
      })();
    }
    return () => { if (decryptedUrl) URL.revokeObjectURL(decryptedUrl); };
  }, [cryptoKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const previewUrl = decryptedUrl || (!cryptoKey ? (isPdf ? inlineUrl : isHtml ? rawUrl : downloadUrl) : null);

  const primary = `${buttonBase} ${buttonVariants.primary} ${buttonSizes.md} h-11 flex-1 sm:flex-none px-5`;
  const secondary = `${buttonBase} ${buttonVariants.secondary} ${buttonSizes.md} h-11`;
  const frame = "w-full rounded-[10px] border border-line";

  return (
    <div className="space-y-4 sm:space-y-5">
      <ShareHeader icon={File} title={data.title || file.filename} detail={`${file.content_type} · ${formatBytes(file.size)}`} data={data}>
        {cryptoKey ? (
          <Button onClick={handleEncryptedDownload} loading={downloading} className="h-11 flex-1 sm:flex-none px-5">
            <Download size={16} /> Download
          </Button>
        ) : (
          <a href={downloadUrl} download className={primary}>
            <Download size={16} /> Download
          </a>
        )}
        {isHtml && !cryptoKey && (
          <a href={rawUrl} target="_blank" rel="noopener noreferrer" className={secondary}>
            <ExternalLink size={16} /> View page
          </a>
        )}
        <CopyLinkButton className="max-sm:!hidden" />
      </ShareHeader>

      {previewUrl && (isImage || isVideo || isAudio || isPdf || isHtml) && (
        <section className="bg-surface-2/60 sm:bg-surface-2 border border-line rounded-[18px] p-3 sm:p-7 flex justify-center">
          {isImage && (
            <img src={previewUrl} alt={file.filename} className="max-w-full max-h-[75vh] rounded-[10px]" />
          )}
          {isVideo && (
            <video src={previewUrl} controls className="max-w-full max-h-[75vh] rounded-[10px]" />
          )}
          {isAudio && (
            <RetroPlayer src={previewUrl} title={data.title || file.filename} contentType={file.content_type} />
          )}
          {isPdf && (
            <iframe src={previewUrl} title={file.filename} className={`${frame} h-[72vh] bg-white`} />
          )}
          {isHtml && (
            <iframe
              src={previewUrl}
              title={file.filename}
              sandbox="allow-scripts allow-popups allow-forms allow-modals"
              className={`${frame} h-[72vh] bg-white`}
            />
          )}
        </section>
      )}
    </div>
  );
}

function DecryptedImage({ src, alt, className, cryptoKey, contentType }: { src: string; alt: string; className?: string; cryptoKey: CryptoKey; contentType: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let revoke: string | null = null;
    (async () => {
      try {
        const res = await fetch(src, { credentials: "same-origin" });
        if (!res.ok) return;
        const ciphertext = await res.arrayBuffer();
        const plaintext = await decryptFile(ciphertext, cryptoKey);
        const blob = new Blob([plaintext], { type: contentType });
        revoke = URL.createObjectURL(blob);
        setUrl(revoke);
      } catch { /* preview unavailable */ }
    })();
    return () => { if (revoke) URL.revokeObjectURL(revoke); };
  }, [src, cryptoKey, contentType]);
  if (!url) return <div className={`${className} bg-surface-2 flex items-center justify-center`}><Spinner size={20} /></div>;
  return <img src={url} alt={alt} className={className} />;
}

function GalleryRenderer({ data, images, encrypted, cryptoKey }: { data: ShareData; images: NonNullable<ShareData["images"]>; encrypted: boolean; cryptoKey?: CryptoKey | null }) {
  const slug = data.slug;
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  useEffect(() => {
    if (lightboxIndex === null) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") setLightboxIndex(null);
      if (e.key === "ArrowLeft") setLightboxIndex((i) => (i !== null && i > 0 ? i - 1 : i));
      if (e.key === "ArrowRight") setLightboxIndex((i) => (i !== null && i < images.length - 1 ? i + 1 : i));
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [lightboxIndex, images.length]);

  const imgSrc = (img: NonNullable<ShareData["images"]>[0]) => `/s/${slug}/image/${img.id}`;
  const header = (
    <ShareHeader icon={ImageIcon} title={data.title || "Gallery"} detail={`${images.length} ${images.length === 1 ? "image" : "images"}`} data={data}>
      <CopyLinkButton />
    </ShareHeader>
  );

  if (images.length === 0) {
    return <div className="space-y-5">{header}<div className="text-center py-12 text-muted">No images in this gallery</div></div>;
  }

  return (
    <div className="space-y-4 sm:space-y-5">
      {header}
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-2.5 sm:gap-4">
        {images.map((img, i) => (
          <div
            key={img.id}
            role="button"
            tabIndex={0}
            aria-label={`Open ${img.caption || img.filename}`}
            className="relative group cursor-pointer overflow-hidden rounded-xl border border-line bg-surface-2 hover:border-muted transition-colors"
            onClick={() => setLightboxIndex(i)}
            onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setLightboxIndex(i); } }}
          >
            {cryptoKey ? (
              <DecryptedImage
                src={imgSrc(img)}
                alt={img.caption || img.filename}
                className="w-full aspect-[4/3] object-cover transition-transform group-hover:scale-[1.03]"
                cryptoKey={cryptoKey}
                contentType={img.content_type}
              />
            ) : !encrypted ? (
              <img
                src={imgSrc(img)}
                alt={img.caption || img.filename}
                className="w-full aspect-[4/3] object-cover transition-transform group-hover:scale-[1.03]"
                loading="lazy"
              />
            ) : (
              <div className="w-full aspect-[4/3] bg-surface-2 flex items-center justify-center">
                <Lock size={24} className="text-enc" />
              </div>
            )}
            {img.caption && (
              <div className="absolute bottom-0 left-0 right-0 bg-linear-to-t from-black/80 to-transparent p-3">
                <p className="text-sm text-white">{img.caption}</p>
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Lightbox */}
      {lightboxIndex !== null && (
        <div className="fixed inset-0 z-50 bg-black/95 flex items-center justify-center" onClick={() => setLightboxIndex(null)}>
          <button onClick={() => setLightboxIndex(null)} className="absolute top-4 right-4 p-2 text-white/60 hover:text-white z-10">
            <X size={24} />
          </button>

          {lightboxIndex > 0 && (
            <button
              onClick={(e) => { e.stopPropagation(); setLightboxIndex(lightboxIndex - 1); }}
              className="absolute left-4 p-2 text-white/60 hover:text-white z-10"
            >
              <ChevronLeft size={32} />
            </button>
          )}

          {cryptoKey ? (
            <DecryptedImage
              src={imgSrc(images[lightboxIndex])}
              alt={images[lightboxIndex].caption || images[lightboxIndex].filename}
              className="max-w-[90vw] max-h-[90vh] object-contain"
              cryptoKey={cryptoKey}
              contentType={images[lightboxIndex].content_type}
            />
          ) : (
            <img
              src={imgSrc(images[lightboxIndex])}
              alt={images[lightboxIndex].caption || images[lightboxIndex].filename}
              className="max-w-[90vw] max-h-[90vh] object-contain"
              onClick={(e) => e.stopPropagation()}
            />
          )}

          {lightboxIndex < images.length - 1 && (
            <button
              onClick={(e) => { e.stopPropagation(); setLightboxIndex(lightboxIndex + 1); }}
              className="absolute right-4 p-2 text-white/60 hover:text-white z-10"
            >
              <ChevronRight size={32} />
            </button>
          )}

          {images[lightboxIndex].caption && (
            <div className="absolute bottom-8 left-0 right-0 text-center">
              <p className="text-white/80 text-sm bg-black/50 inline-block px-4 py-2 rounded-lg">
                {images[lightboxIndex].caption}
              </p>
            </div>
          )}

          <div className="absolute bottom-4 left-0 right-0 text-center text-white/40 text-xs">
            {lightboxIndex + 1} / {images.length}
          </div>
        </div>
      )}
    </div>
  );
}

