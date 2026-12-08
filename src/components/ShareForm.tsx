import type { ReactNode } from "react";
import { Lock } from "lucide-react";
import { Input } from "./ui/Input";
import { FieldLabel, FieldNote } from "./ui/Field";

// ---------------------------------------------------------------------------
// Building blocks shared by the New share dialog and the edit dialog.
// ---------------------------------------------------------------------------

const EXPIRY_CHOICES = [
  { value: "1d", label: "1 day" },
  { value: "5d", label: "5 days" },
  { value: "10d", label: "10 days" },
  { value: "30d", label: "30 days" },
  { value: "60d", label: "60 days" },
  { value: "90d", label: "90 days" },
];

/** A row of toggle chips, as in the Vault wizard's Expires row. */
export function ChoiceChips({ label, options, value, onChange }: {
  label: string;
  options: Array<{ value: string; label: string }>;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map((opt) => {
        const on = value === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(opt.value)}
            className={`h-8 px-3 rounded-lg border text-[13px] transition-colors cursor-pointer ${
              on ? "border-accent bg-surface-2 text-fg" : "border-line text-muted hover:text-fg hover:bg-surface-2/60"
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Expiry choice. Creating: "" means never. Editing (currentExpiresAt given,
 * even null): "" keeps the current expiry and "never" removes it.
 */
export function ExpiryField({ value, onChange, currentExpiresAt }: {
  value: string;
  onChange: (v: string) => void;
  currentExpiresAt?: string | null;
}) {
  const editing = currentExpiresAt !== undefined;
  const options = editing
    ? [{ value: "", label: "Keep" }, ...EXPIRY_CHOICES, { value: "never", label: "Never" }]
    : [...EXPIRY_CHOICES, { value: "", label: "Never" }];
  return (
    <div>
      <FieldLabel>Expires</FieldLabel>
      <ChoiceChips label="Expires" options={options} value={value} onChange={onChange} />
      {editing && (
        <FieldNote>
          {currentExpiresAt
            ? `Now expires ${new Date(currentExpiresAt).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}`
            : "Now set to never expire"}
        </FieldNote>
      )}
    </div>
  );
}

/** A segmented control: Short / Long / Custom. */
function Segmented({ label, options, value, onChange }: {
  label: string;
  options: Array<{ value: string; label: string }>;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex gap-0.5 p-1 rounded-[9px] border border-line">
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          role="radio"
          aria-checked={value === opt.value}
          onClick={() => onChange(opt.value)}
          className={`flex-1 h-8 rounded-[7px] text-[13px] transition-colors cursor-pointer ${
            value === opt.value ? "bg-surface-2 text-fg font-medium" : "text-muted hover:text-fg"
          }`}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

/**
 * Link length. The server gives every encrypted share a 32-character slug
 * whatever is asked (worker/routes/shares.ts), so with encryption on the
 * control is replaced by a line that says so.
 */
export function LinkLengthField({ encrypted, slugType, setSlugType, customSlug, setCustomSlug }: {
  encrypted: boolean;
  slugType: string;
  setSlugType: (v: string) => void;
  customSlug: string;
  setCustomSlug: (v: string) => void;
}) {
  if (encrypted) {
    return (
      <div>
        <FieldLabel>Link length</FieldLabel>
        <div className="h-10 flex items-center gap-2 px-3 rounded-[9px] border border-dashed border-line text-[13px] text-muted">
          <Lock size={13} className="text-enc shrink-0" aria-hidden="true" /> 32 characters
        </div>
        <FieldNote>Encrypted shares always get a 32-character link.</FieldNote>
      </div>
    );
  }
  return (
    <div>
      <FieldLabel>Link length</FieldLabel>
      <Segmented
        label="Link length"
        value={slugType}
        onChange={setSlugType}
        options={[
          { value: "short", label: "Short" },
          { value: "long", label: "Long" },
          { value: "custom", label: "Custom" },
        ]}
      />
      {slugType === "custom" ? (
        <div className="mt-2">
          <Input aria-label="Custom link" value={customSlug} onChange={(e) => setCustomSlug(e.target.value)} placeholder="my-custom-link" className="font-mono" />
        </div>
      ) : (
        <FieldNote>{slugType === "short" ? "8 characters, easy to type" : "24 characters, hard to guess"}</FieldNote>
      )}
    </div>
  );
}

/** A switch, in the accent colour. */
export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative shrink-0 w-10 h-6 rounded-full transition-colors cursor-pointer ${checked ? "bg-accent" : "bg-line"}`}
    >
      <span
        className={`absolute top-1 w-4 h-4 rounded-full transition-all ${checked ? "left-5 bg-accent-ink" : "left-1 bg-surface"}`}
        aria-hidden="true"
      />
    </button>
  );
}

/** The end-to-end encryption box: amber is reserved for encryption. */
export function EncryptToggle({ encrypted, setEncrypted, uploads }: { encrypted: boolean; setEncrypted: (v: boolean) => void; uploads?: boolean }) {
  return (
    <div
      className={`flex items-start gap-3.5 px-4 py-3.5 rounded-xl border transition-colors ${
        encrypted ? "border-enc bg-enc-bg" : "border-line"
      }`}
    >
      <Lock size={18} className={`mt-0.5 shrink-0 ${encrypted ? "text-enc" : "text-muted"}`} aria-hidden="true" />
      <div className="flex-1 min-w-0">
        <div className="text-sm font-semibold">End-to-end encrypt</div>
        <p className="text-[13px] text-muted mt-0.5 leading-snug">
          Encrypted in this browser with AES-256-GCM {uploads ? "before upload" : "before it is saved"}. The key only lives after
          the # in the link, so the server never sees it.
        </p>
      </div>
      <Switch checked={encrypted} onChange={setEncrypted} label="End-to-end encrypt" />
    </div>
  );
}

// ---------------------------------------------------------------------------
// The metadata block of the edit dialog.
// ---------------------------------------------------------------------------

interface ShareFormFieldsProps {
  showEncrypt?: boolean;
  showSlugType?: boolean;
  currentExpiresAt?: string | null;
  encrypted: boolean;
  setEncrypted: (v: boolean) => void;
  slugType: string;
  setSlugType: (v: string) => void;
  customSlug: string;
  setCustomSlug: (v: string) => void;
  title: string;
  setTitle: (v: string) => void;
  comment: string;
  setComment: (v: string) => void;
  expiresAt: string;
  setExpiresAt: (v: string) => void;
  maxHits: string;
  setMaxHits: (v: string) => void;
  children?: ReactNode;
}

export function ShareFormFields({
  showEncrypt = true,
  showSlugType = true,
  currentExpiresAt,
  encrypted,
  setEncrypted,
  slugType,
  setSlugType,
  customSlug,
  setCustomSlug,
  title,
  setTitle,
  comment,
  setComment,
  expiresAt,
  setExpiresAt,
  maxHits,
  setMaxHits,
  children,
}: ShareFormFieldsProps) {
  return (
    <div className="space-y-[18px]">
      <Input label="Title" hint="optional" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Untitled" />

      {children}

      <ExpiryField value={expiresAt} onChange={setExpiresAt} currentExpiresAt={currentExpiresAt} />

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-[18px] sm:gap-3.5">
        <Input
          label="Max views"
          type="number"
          inputMode="numeric"
          value={maxHits}
          onChange={(e) => setMaxHits(e.target.value)}
          placeholder="Unlimited"
          min="1"
        />
        {showSlugType && (
          <LinkLengthField encrypted={encrypted} slugType={slugType} setSlugType={setSlugType} customSlug={customSlug} setCustomSlug={setCustomSlug} />
        )}
      </div>

      <Input label="Notes" hint="private" value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Only you can see this" />

      {showEncrypt && <EncryptToggle encrypted={encrypted} setEncrypted={setEncrypted} />}
    </div>
  );
}

export function computeExpiresAt(value: string): string | null | undefined {
  if (!value) return undefined;
  if (value === "never") return null;
  const DAY = 24 * 60 * 60 * 1000;
  const ms: Record<string, number> = {
    "1d": DAY,
    "5d": 5 * DAY,
    "10d": 10 * DAY,
    "30d": 30 * DAY,
    "60d": 60 * DAY,
    "90d": 90 * DAY,
  };
  if (ms[value]) {
    return new Date(Date.now() + ms[value]).toISOString();
  }
  return undefined;
}
