import { useState } from "react";
import { Copy, Check, ExternalLink, AlertTriangle, QrCode, Lock } from "lucide-react";
import { Button } from "./ui/Button";
import { QrCodeModal } from "./QrCodeModal";

export interface CreatedShare {
  slug: string;
  encrypted: boolean;
  key?: string;
  title: string;
  /** "in 30 days", or null for never. */
  expiresLabel: string | null;
}

function useCopy() {
  const [copied, setCopied] = useState(false);
  const copy = async (value: string) => {
    await navigator.clipboard.writeText(value);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return { copied, copy };
}

/** One link to copy: label, help line, the value in mono, QR and copy. */
function LinkCard({ label, description, value, primary, onShowQr }: {
  label: string;
  description: string;
  value: string;
  primary?: boolean;
  onShowQr?: () => void;
}) {
  const { copied, copy } = useCopy();
  return (
    <div className={`p-3.5 sm:p-4 rounded-xl border ${primary ? "border-accent bg-surface-2/40" : "border-line"}`}>
      <div className="text-sm font-semibold">{label}</div>
      <p className="text-xs text-muted mt-0.5 mb-2.5">{description}</p>
      <div className="flex items-center gap-2">
        <code className={`flex-1 min-w-0 text-[13px] leading-relaxed font-mono break-all bg-bg rounded-lg px-2.5 py-2 ${primary ? "text-accent" : "text-fg"}`}>
          {value}
        </code>
        {onShowQr && (
          <button
            type="button"
            onClick={onShowQr}
            title="Show QR code"
            aria-label={`QR code for ${label.toLowerCase()}`}
            className="w-11 h-11 shrink-0 inline-flex items-center justify-center rounded-[10px] border border-line text-fg hover:bg-surface-2 cursor-pointer"
          >
            <QrCode size={17} />
          </button>
        )}
        <button
          type="button"
          onClick={() => copy(value)}
          title="Copy"
          aria-label={`Copy ${label.toLowerCase()}`}
          className={`w-11 h-11 shrink-0 inline-flex items-center justify-center rounded-[10px] cursor-pointer ${
            primary ? "bg-accent text-accent-ink" : "bg-surface-2 text-fg hover:brightness-110"
          }`}
        >
          {copied ? <Check size={17} /> : <Copy size={17} />}
        </button>
      </div>
    </div>
  );
}

export function ShareResult({ share, onDone }: { share: CreatedShare; onDone: () => void }) {
  const [qr, setQr] = useState<{ url: string; title: string } | null>(null);
  const shareUrl = `${window.location.origin}/s/${share.slug}`;
  const withKey = share.encrypted && !!share.key;
  const fullUrl = withKey ? `${shareUrl}#key=${share.key}` : shareUrl;
  const status = [withKey ? "Encrypted" : null, share.expiresLabel ? `expires ${share.expiresLabel}` : "never expires"]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3.5 pb-2">
        <span className="w-12 h-12 rounded-full bg-accent text-accent-ink inline-flex items-center justify-center shrink-0">
          <Check size={24} strokeWidth={2.4} />
        </span>
        <div className="min-w-0">
          <div className="text-base font-semibold truncate">{share.title}</div>
          <span className={`mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium ${withKey ? "bg-enc-bg text-enc" : "bg-surface-2 text-muted"}`}>
            {withKey && <Lock size={11} strokeWidth={2.2} />}
            {status.charAt(0).toUpperCase() + status.slice(1)}
          </span>
        </div>
      </div>

      {withKey ? (
        <>
          <LinkCard
            primary
            label="Full link"
            description="Anyone with this link can open it"
            value={fullUrl}
            onShowQr={() => setQr({ url: fullUrl, title: "Full link" })}
          />
          <LinkCard
            label="Link without key"
            description="Safe to send separately from the key"
            value={shareUrl}
            onShowQr={() => setQr({ url: shareUrl, title: "Link without key" })}
          />
          <LinkCard label="Key only" description="Send it over a different channel" value={share.key!} />
          <div className="flex items-start gap-3 p-3.5 rounded-xl bg-enc-bg text-enc">
            <AlertTriangle size={17} className="mt-0.5 shrink-0" />
            <p className="text-sm leading-snug">The key can't be recovered. Keep the full link, or store the key somewhere safe.</p>
          </div>
        </>
      ) : (
        <LinkCard
          primary
          label="Link"
          description="Anyone with this link can open it"
          value={fullUrl}
          onShowQr={() => setQr({ url: fullUrl, title: "Link" })}
        />
      )}

      <div className="grid grid-cols-2 gap-3 pt-3">
        <Button variant="secondary" onClick={onDone} className="h-12 sm:h-10">Create another</Button>
        <a
          href={fullUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="h-12 sm:h-10 inline-flex items-center justify-center gap-2 rounded-[10px] bg-surface-2 text-fg text-sm font-medium hover:brightness-110"
        >
          <ExternalLink size={16} /> Open
        </a>
      </div>

      <QrCodeModal open={!!qr} onClose={() => setQr(null)} url={qr?.url ?? ""} title={qr?.title} />
    </div>
  );
}
