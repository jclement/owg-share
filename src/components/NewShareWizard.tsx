import { useState, useRef, useEffect } from "react";
import { HelpCircle, Lock, File as FileIcon, Images, Upload, X } from "lucide-react";
import { Modal } from "./ui/Modal";
import { Button } from "./ui/Button";
import { Input } from "./ui/Input";
import { Select } from "./ui/Select";
import { FieldLabel } from "./ui/Field";
import { CodeEditor } from "./ui/CodeEditor";
import { ExpiryField, LinkLengthField, EncryptToggle, computeExpiresAt } from "./ShareForm";
import { ShareResult, type CreatedShare } from "./ShareResult";
import { useToast } from "./ui/Toast";
import { SHARE_TYPES, type ShareType } from "./shareTypes";
import {
  useCreateLink, useCreateMarkdown, useCreateCode, useCreateFile,
  useCreateGallery, usePresignUpload,
} from "../api/hooks";
import { multipartUpload, MULTIPART_THRESHOLD } from "../api/client";
import { encryptText, encryptFile, generateEncryptionKey, exportKey } from "../lib/crypto";
import { formatSize, uploadContentType, describeExpiry } from "../lib/format";

interface NewShareWizardProps {
  open: boolean;
  onClose: () => void;
  initialFile?: File | null;
}

interface GalleryItem { file: File; preview: string; caption: string }

const LANGUAGES = [
  { value: "", label: "Auto-detect" },
  { value: "javascript", label: "JavaScript" }, { value: "typescript", label: "TypeScript" },
  { value: "python", label: "Python" }, { value: "rust", label: "Rust" },
  { value: "go", label: "Go" }, { value: "java", label: "Java" },
  { value: "c", label: "C" }, { value: "cpp", label: "C++" },
  { value: "csharp", label: "C#" }, { value: "ruby", label: "Ruby" },
  { value: "php", label: "PHP" }, { value: "swift", label: "Swift" },
  { value: "kotlin", label: "Kotlin" }, { value: "elixir", label: "Elixir" }, { value: "sql", label: "SQL" },
  { value: "html", label: "HTML" }, { value: "css", label: "CSS" },
  { value: "json", label: "JSON" }, { value: "yaml", label: "YAML" },
  { value: "toml", label: "TOML" }, { value: "bash", label: "Bash" },
  { value: "dockerfile", label: "Dockerfile" }, { value: "xml", label: "XML" },
  { value: "plaintext", label: "Plain Text" },
];

/** A link to a site gets a short slug by default; content gets a long one. */
const defaultSlugType = (type: ShareType) => (type === "link" ? "short" : "long");

/**
 * New share: a modal with every option on one screen (vault-wizard). The
 * type picker sits on top; switching type keeps the common fields.
 */
export function NewShareWizard({ open, onClose, initialFile }: NewShareWizardProps) {
  const [type, setType] = useState<ShareType>("link");
  const [result, setResult] = useState<CreatedShare | null>(null);

  // Common fields
  const [title, setTitle] = useState("");
  const [comment, setComment] = useState("");
  const [encryptedChoice, setEncrypted] = useState(false);
  const [slugType, setSlugType] = useState("short");
  const [slugTouched, setSlugTouched] = useState(false);
  const [customSlug, setCustomSlug] = useState("");
  const [expiresAt, setExpiresAt] = useState("90d");
  const [maxHits, setMaxHits] = useState("");
  const [moreOpen, setMoreOpen] = useState(false);

  // Per-type content
  const [url, setUrl] = useState("");
  const [markdown, setMarkdown] = useState("");
  const [code, setCode] = useState("");
  const [language, setLanguage] = useState("");
  const [filename, setFilename] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [gallery, setGallery] = useState<GalleryItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [showSyntaxGuide, setShowSyntaxGuide] = useState(false);

  const createLink = useCreateLink();
  const createMarkdown = useCreateMarkdown();
  const createCode = useCreateCode();
  const createFile = useCreateFile();
  const createGallery = useCreateGallery();
  const presignUpload = usePresignUpload();
  const { toast } = useToast();

  const canEncrypt = type !== "link";
  const encrypted = canEncrypt && encryptedChoice;

  const reset = () => {
    setType("link"); setResult(null);
    setTitle(""); setComment(""); setEncrypted(false); setSlugType("short"); setSlugTouched(false);
    setCustomSlug(""); setExpiresAt("90d"); setMaxHits(""); setMoreOpen(false);
    setUrl(""); setMarkdown(""); setCode(""); setLanguage(""); setFilename(""); setFile(null);
    setGallery((g) => { g.forEach((i) => URL.revokeObjectURL(i.preview)); return []; });
    setBusy(false); setProgress(null);
  };

  // A dropped file opens the dialog on the File type.
  useEffect(() => {
    if (open && initialFile) {
      setType("file");
      setFile(initialFile);
      if (!slugTouched) setSlugType("long");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialFile]);

  const close = () => {
    if (busy) return;
    reset();
    onClose();
  };

  const chooseType = (t: ShareType) => {
    setType(t);
    if (!slugTouched) setSlugType(defaultSlugType(t));
  };

  const common = () => ({
    title: title.trim() || undefined,
    comment: comment.trim() || undefined,
    slug_type: encrypted ? "encrypted" : slugType,
    custom_slug: !encrypted && slugType === "custom" ? customSlug : undefined,
    expires_at: computeExpiresAt(expiresAt),
    max_hits: maxHits ? parseInt(maxHits) : undefined,
  });

  const finish = (slug: string, wasEncrypted: boolean, key: string | undefined, fallbackTitle: string, message: string) => {
    setResult({
      slug,
      encrypted: wasEncrypted,
      key,
      title: title.trim() || fallbackTitle,
      expiresLabel: expiresAt ? describeExpiry(computeExpiresAt(expiresAt) ?? null).label : null,
    });
    toast("success", message);
  };

  const uploadOne = async (data: ArrayBuffer, name: string, contentType: string, onFraction?: (f: number) => void) => {
    if (data.byteLength > MULTIPART_THRESHOLD) {
      return multipartUpload(data, name, contentType, onFraction);
    }
    const { uploadId, r2Key } = await presignUpload.mutateAsync({ filename: name, contentType, size: data.byteLength });
    await new Promise<void>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.upload.onprogress = (e) => { if (e.lengthComputable) onFraction?.(e.loaded / e.total); };
      xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`Failed to upload ${name}`)));
      xhr.onerror = () => reject(new Error(`Failed to upload ${name}`));
      xhr.open("PUT", `/api/upload/file/${uploadId}`);
      xhr.withCredentials = true;
      xhr.send(data);
    });
    return r2Key;
  };

  const submit = async () => {
    if (busy) return;
    if (!encrypted && slugType === "custom" && !customSlug.trim()) { toast("error", "Enter the custom link"); return; }
    try {
      setBusy(true);
      switch (type) {
        case "link": {
          if (!url.trim()) { toast("error", "Enter the URL to share"); return; }
          const data = await createLink.mutateAsync({ url: url.trim(), ...common() });
          finish(data.slug, false, undefined, url.trim(), "Link created");
          return;
        }
        case "markdown": {
          if (!markdown.trim()) { toast("error", "Write something to share"); return; }
          let content = markdown;
          let key: string | undefined;
          if (encrypted) {
            const k = await generateEncryptionKey();
            key = await exportKey(k);
            content = await encryptText(markdown, k);
          }
          const data = await createMarkdown.mutateAsync({ content, encrypted, ...common() });
          finish(data.slug, data.encrypted, key, firstHeading(markdown) || "Markdown", "Document created");
          return;
        }
        case "code": {
          if (!code.trim()) { toast("error", "Paste the code to share"); return; }
          let content = code;
          let key: string | undefined;
          if (encrypted) {
            const k = await generateEncryptionKey();
            key = await exportKey(k);
            content = await encryptText(code, k);
          }
          const data = await createCode.mutateAsync({
            content, language: language || undefined, filename: filename.trim() || undefined, encrypted, ...common(),
          });
          finish(data.slug, data.encrypted, key, filename.trim() || "Code snippet", "Snippet created");
          return;
        }
        case "file": {
          if (!file) { toast("error", "Choose a file"); return; }
          if (file.size > 1024 * 1024 * 1024) { toast("error", "File too large (max 1 GB)"); return; }
          setProgress(0);
          let data = await file.arrayBuffer();
          let key: string | undefined;
          if (encrypted) {
            setProgress(5);
            const k = await generateEncryptionKey();
            key = await exportKey(k);
            data = await encryptFile(data, k);
            setProgress(15);
          }
          const contentType = encrypted ? "application/octet-stream" : uploadContentType(file.type);
          setProgress(20);
          const r2Key = await uploadOne(data, file.name, contentType, (f) => setProgress(20 + Math.round(f * 70)));
          setProgress(90);
          const share = await createFile.mutateAsync({
            filename: file.name, content_type: uploadContentType(file.type), size: file.size,
            r2_key: r2Key, encrypted, ...common(),
          });
          setProgress(100);
          finish(share.slug, share.encrypted, key, file.name, "File uploaded");
          return;
        }
        case "gallery": {
          if (gallery.length === 0) { toast("error", "Add at least one image"); return; }
          setProgress(0);
          let k: CryptoKey | undefined;
          let key: string | undefined;
          if (encrypted) {
            k = await generateEncryptionKey();
            key = await exportKey(k);
          }
          const images: Array<{ filename: string; content_type: string; size: number; r2_key: string; caption?: string }> = [];
          for (let i = 0; i < gallery.length; i++) {
            const { file: img, caption } = gallery[i];
            let data = await img.arrayBuffer();
            if (k) data = await encryptFile(data, k);
            const r2Key = await uploadOne(data, img.name, encrypted ? "application/octet-stream" : img.type);
            images.push({ filename: img.name, content_type: img.type, size: img.size, r2_key: r2Key, caption: caption || undefined });
            setProgress(Math.round(((i + 1) / gallery.length) * 90));
          }
          const share = await createGallery.mutateAsync({ encrypted, images, ...common() });
          setProgress(100);
          finish(share.slug, share.encrypted, key, `${gallery.length} ${gallery.length === 1 ? "image" : "images"}`, "Gallery created");
          return;
        }
      }
    } catch (e) {
      toast("error", e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  const uploads = type === "file" || type === "gallery";
  const submitLabel = encrypted
    ? uploads ? "Encrypt and upload" : "Encrypt and create"
    : { link: "Create link", markdown: "Create document", code: "Create snippet", file: "Upload and share", gallery: "Upload gallery" }[type];
  const wide = type === "markdown" || type === "code";

  if (result) {
    return (
      <Modal open={open} onClose={close} title="Share created" size="medium">
        <ShareResult share={result} onDone={() => reset()} />
      </Modal>
    );
  }

  return (
    <>
      <Modal
        open={open}
        onClose={close}
        title="New share"
        size={wide ? "full" : "medium"}
        dismissOnEscape={!wide && !busy}
        footer={
          <div>
            {progress !== null && (
              <div className="mb-3 flex items-center gap-3" aria-live="polite">
                <div className="flex-1 h-1.5 bg-surface-2 rounded-full overflow-hidden">
                  <div className={`h-full rounded-full transition-all duration-300 ${encrypted ? "bg-enc" : "bg-accent"}`} style={{ width: `${progress}%` }} />
                </div>
                <span className="text-xs font-mono text-muted tabular-nums w-9 text-right">{progress}%</span>
              </div>
            )}
            <div className="flex items-center gap-3">
              <LinkPreview encrypted={encrypted} slugType={slugType} customSlug={customSlug} />
              <Button variant="ghost" onClick={close} disabled={busy} className="max-sm:!hidden">Cancel</Button>
              <Button onClick={submit} loading={busy} className="flex-1 sm:flex-none h-12 sm:h-10 text-[15px] sm:text-sm">
                {encrypted && !busy && <Lock size={15} />} {submitLabel}
              </Button>
            </div>
          </div>
        }
      >
        <div className="space-y-[18px]">
          <TypePicker value={type} onChange={chooseType} disabled={busy} />

          {type === "link" && (
            <Input label="URL" type="url" inputMode="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com" autoFocus />
          )}

          {type === "markdown" && (
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <FieldLabel>Content</FieldLabel>
                <button type="button" onClick={() => setShowSyntaxGuide(true)} className="-mt-1.5 flex items-center gap-1 text-xs text-muted hover:text-fg cursor-pointer">
                  <HelpCircle size={13} /> Syntax guide
                </button>
              </div>
              <CodeEditor value={markdown} onChange={setMarkdown} language="markdown" placeholder={"# Hello\n\nWrite your markdown here..."} minHeight="320px" />
            </div>
          )}

          {type === "code" && (
            <>
              <div className="grid grid-cols-2 gap-3.5">
                <Select label="Language" value={language} onChange={(e) => setLanguage(e.target.value)} options={LANGUAGES} />
                <Input label="Filename" hint="optional" value={filename} onChange={(e) => setFilename(e.target.value)} placeholder="main.ts" className="font-mono" />
              </div>
              <div>
                <FieldLabel>Code</FieldLabel>
                <CodeEditor key={language} value={code} onChange={setCode} language={language || "javascript"} placeholder="// paste your code here" minHeight="340px" />
              </div>
            </>
          )}

          {type === "file" && <FilePicker file={file} onFile={setFile} disabled={busy} />}
          {type === "gallery" && <GalleryPicker items={gallery} setItems={setGallery} disabled={busy} />}

          <Input label="Title" hint="optional" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={titlePlaceholder(type, file, filename)} />

          <ExpiryField value={expiresAt} onChange={setExpiresAt} />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-[18px] sm:gap-3.5">
            <Input label="Max views" type="number" inputMode="numeric" min="1" value={maxHits} onChange={(e) => setMaxHits(e.target.value)} placeholder="Unlimited" />
            <div className={moreOpen ? "" : "hidden sm:block"}>
              <LinkLengthField
                encrypted={encrypted}
                slugType={slugType}
                setSlugType={(v) => { setSlugType(v); setSlugTouched(true); }}
                customSlug={customSlug}
                setCustomSlug={setCustomSlug}
              />
            </div>
          </div>

          <div className={moreOpen ? "" : "hidden sm:block"}>
            <Input label="Notes" hint="private" value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Only you can see this" />
          </div>

          {canEncrypt && <EncryptToggle encrypted={encrypted} setEncrypted={setEncrypted} uploads={uploads} />}

          {!moreOpen && (
            <button type="button" onClick={() => setMoreOpen(true)} className="sm:hidden text-sm text-accent cursor-pointer">
              More options: {encrypted ? "notes, link length (fixed)" : "link length, notes"}
            </button>
          )}
        </div>
      </Modal>
      <MarkdownSyntaxGuide open={showSyntaxGuide} onClose={() => setShowSyntaxGuide(false)} />
    </>
  );
}

function firstHeading(md: string): string | null {
  const m = md.match(/^#{1,3}\s+(.+)$/m);
  return m ? m[1].trim().slice(0, 120) : null;
}

function titlePlaceholder(type: ShareType, file: File | null, filename: string): string {
  if (type === "file" && file) return file.name;
  if (type === "code" && filename) return filename;
  return "Untitled";
}

/**
 * The five types as one row of compact tiles, icon over label. At 390px each
 * tile is about 70px wide, so the row fits without clipping (vault-phone-new
 * clipped five wide buttons in a single scrolling row).
 */
function TypePicker({ value, onChange, disabled }: { value: ShareType; onChange: (t: ShareType) => void; disabled?: boolean }) {
  return (
    <div role="radiogroup" aria-label="Share type" className="grid grid-cols-5 gap-1.5 sm:gap-2">
      {SHARE_TYPES.map((t) => {
        const on = t.type === value;
        return (
          <button
            key={t.type}
            type="button"
            role="radio"
            aria-checked={on}
            disabled={disabled}
            onClick={() => onChange(t.type)}
            className={`min-w-0 h-[60px] sm:h-16 flex flex-col items-center justify-center gap-1.5 rounded-[10px] border text-[11.5px] tracking-[-0.01em] sm:tracking-normal sm:text-[13px] transition-colors cursor-pointer disabled:cursor-not-allowed ${
              on ? "border-accent bg-surface-2 text-fg" : "border-line text-muted hover:text-fg hover:bg-surface-2/60"
            }`}
          >
            <t.icon size={17} strokeWidth={1.75} aria-hidden="true" />
            <span className="max-w-full truncate px-0.5">{t.label}</span>
          </button>
        );
      })}
    </div>
  );
}

function LinkPreview({ encrypted, slugType, customSlug }: { encrypted: boolean; slugType: string; customSlug: string }) {
  const slug = encrypted
    ? "••••••••…#key=•••"
    : slugType === "custom"
      ? customSlug.trim() || "your-link"
      : slugType === "long" ? "••••••••…" : "••••••••";
  return (
    <span className="hidden sm:block flex-1 min-w-0 truncate font-mono text-xs text-muted" title="What the link will look like">
      {window.location.host}/s/{slug}
    </span>
  );
}

function FilePicker({ file, onFile, disabled }: { file: File | null; onFile: (f: File | null) => void; disabled?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  return (
    <div
      className={`flex items-center gap-3.5 p-3.5 rounded-xl border border-dashed transition-colors ${over ? "border-accent bg-surface-2" : "border-line bg-bg/40"}`}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); e.stopPropagation(); setOver(false); const f = e.dataTransfer.files[0]; if (f) onFile(f); }}
    >
      <input ref={input} type="file" className="hidden" onChange={(e) => onFile(e.target.files?.[0] || null)} />
      <span className="w-11 h-11 rounded-[10px] bg-surface-2 text-muted inline-flex items-center justify-center shrink-0">
        {file ? <FileIcon size={20} strokeWidth={1.75} /> : <Upload size={20} strokeWidth={1.75} />}
      </span>
      {file ? (
        <button type="button" disabled={disabled} onClick={() => input.current?.click()} className="flex-1 min-w-0 text-left sm:pointer-events-none">
          <div className="text-sm font-medium truncate">{file.name}</div>
          <div className="font-mono text-xs text-muted truncate mt-0.5">
            <span className="hidden sm:inline">{file.type || "application/octet-stream"} · </span>{formatSize(file.size)}
            <span className="sm:hidden"> · tap to replace</span>
          </div>
        </button>
      ) : (
        <div className="flex-1 min-w-0">
          <div className="text-sm font-medium">Drop a file here</div>
          <div className="text-xs text-muted mt-0.5">Any type, up to 1 GB</div>
        </div>
      )}
      <Button variant="secondary" size="sm" onClick={() => input.current?.click()} disabled={disabled} className={file ? "max-sm:!hidden" : ""}>
        {file ? "Replace" : "Choose file"}
      </Button>
    </div>
  );
}

function GalleryPicker({ items, setItems, disabled }: { items: GalleryItem[]; setItems: React.Dispatch<React.SetStateAction<GalleryItem[]>>; disabled?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const add = (list: FileList) => {
    const images = Array.from(list).filter((f) => f.type.startsWith("image/"));
    setItems((prev) => [...prev, ...images.map((file) => ({ file, preview: URL.createObjectURL(file), caption: "" }))].slice(0, 50));
  };
  const remove = (i: number) => setItems((prev) => {
    URL.revokeObjectURL(prev[i].preview);
    return prev.filter((_, j) => j !== i);
  });
  return (
    <div
      className="rounded-xl border border-dashed border-line bg-bg/40 p-3.5"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => { e.preventDefault(); e.stopPropagation(); if (e.dataTransfer.files) add(e.dataTransfer.files); }}
    >
      <input ref={input} type="file" accept="image/*" multiple className="hidden" onChange={(e) => { if (e.target.files) add(e.target.files); e.target.value = ""; }} />
      <div className="flex items-center gap-3.5">
        <span className="w-11 h-11 rounded-[10px] bg-surface-2 text-muted inline-flex items-center justify-center shrink-0">
          <Images size={20} strokeWidth={1.75} />
        </span>
        <div className="flex-1 min-w-0">
          <div className="text-sm font-medium">{items.length ? `${items.length} ${items.length === 1 ? "image" : "images"}` : "Drop images here"}</div>
          <div className="text-xs text-muted mt-0.5">Up to 50 images</div>
        </div>
        <Button variant="secondary" size="sm" onClick={() => input.current?.click()} disabled={disabled || items.length >= 50}>
          Add images
        </Button>
      </div>
      {items.length > 0 && (
        <div className="grid grid-cols-4 sm:grid-cols-6 gap-2 mt-3.5">
          {items.map((item, i) => (
            <div key={item.preview} className="relative group aspect-square">
              <img src={item.preview} alt={item.file.name} className="w-full h-full object-cover rounded-lg border border-line" />
              <button
                type="button"
                onClick={() => remove(i)}
                disabled={disabled}
                aria-label={`Remove ${item.file.name}`}
                className="absolute top-1 right-1 w-6 h-6 rounded-full bg-black/70 text-white inline-flex items-center justify-center sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 cursor-pointer"
              >
                <X size={13} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function MarkdownSyntaxGuide({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} onClose={onClose} title="Markdown syntax" size="wide">
      <div className="space-y-6 text-sm">
        <Section title="Basic formatting">
          <Row syntax="**bold**" result="bold" />
          <Row syntax="*italic*" result="italic" />
          <Row syntax="~~strikethrough~~" result="strikethrough" />
          <Row syntax="`inline code`" result="inline code" />
          <Row syntax="[link text](url)" result="link" />
          <Row syntax="![alt](image-url)" result="image" />
        </Section>

        <Section title="Headings">
          <Code>{`# Heading 1\n## Heading 2\n### Heading 3`}</Code>
        </Section>

        <Section title="Lists">
          <Code>{`- Unordered item\n- Another item\n  - Nested item\n\n1. Ordered item\n2. Another item`}</Code>
        </Section>

        <Section title="Code blocks">
          <Code>{`\`\`\`javascript\nconst x = 42;\nconsole.log(x);\n\`\`\``}</Code>
          <p className="text-xs text-muted mt-1.5">Supports syntax highlighting for most languages.</p>
        </Section>

        <Section title="Tables">
          <Code>{`| Header | Header |\n|--------|--------|\n| Cell   | Cell   |\n| Cell   | Cell   |`}</Code>
        </Section>

        <Section title="Blockquotes">
          <Code>{`> This is a blockquote\n> with multiple lines`}</Code>
        </Section>

        <Section title="Horizontal rule">
          <Code>---</Code>
        </Section>

        <Section title="Task lists">
          <Code>{`- [ ] Unchecked\n- [x] Checked`}</Code>
        </Section>

        <Section title="Callouts">
          <p className="text-xs text-muted mb-2">
            Obsidian-style callouts using blockquote syntax. Supported types:
          </p>
          <Code>{`> [!info] Title\n> Callout body text here.\n\n> [!warning] Be careful\n> This is a warning callout.\n\n> [!tip]\n> Title is optional.`}</Code>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {["info", "tip", "warning", "danger", "caution", "note", "abstract", "summary", "success", "question", "failure", "bug", "example", "quote"].map((t) => (
              <span key={t} className="px-2 py-0.5 text-xs rounded-md bg-surface-2 font-mono">{t}</span>
            ))}
          </div>
        </Section>

        <Section title="Mermaid diagrams">
          <Code>{`\`\`\`mermaid\ngraph LR\n  A --> B --> C\n\`\`\``}</Code>
          <p className="text-xs text-muted mt-1.5">Renders flowcharts, sequence diagrams, and more.</p>
        </Section>

        <Section title="Math (LaTeX)">
          <Code>{`Inline: $E = mc^2$\n\nBlock:\n$$\n\\sum_{i=1}^{n} x_i\n$$`}</Code>
        </Section>
      </div>
    </Modal>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <h3 className="text-[13px] font-semibold mb-2">{title}</h3>
      {children}
    </div>
  );
}

function Row({ syntax, result }: { syntax: string; result: string }) {
  return (
    <div className="flex items-center gap-3 py-0.5">
      <code className="text-xs font-mono bg-surface-2 px-1.5 py-0.5 rounded">{syntax}</code>
      <span className="text-xs text-muted">&rarr;</span>
      <span className="text-xs">{result}</span>
    </div>
  );
}

function Code({ children }: { children: string }) {
  return (
    <pre className="text-xs font-mono bg-surface-2 rounded-lg p-3 overflow-x-auto whitespace-pre">{children}</pre>
  );
}
