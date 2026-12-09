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
import { sanitizeMermaidSvg, isSafeLinkUrl } from "../../lib/sanitize";
import { snippetLanguage } from "../../lib/highlight";
import { renderMarkdown, copySvgSmall, checkSvgSmall } from "../../lib/markdown";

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
    let cancelled = false;
    (async () => {
      const html = await renderMarkdown(content, themeMode === "dark");
      if (!cancelled) setHtml(html);
    })();
    return () => { cancelled = true; };
  }, [content, themeMode]);

  return (
    <div
      ref={containerRef}
      className="[contain:paint] ledger-prose"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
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
        <section className={`flex justify-center ${isAudio ? "" : "bg-surface-2/60 sm:bg-surface-2 border border-line rounded-[18px] p-3 sm:p-7"}`}>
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

