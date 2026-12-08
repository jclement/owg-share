import type { ReactNode } from "react";

export const fieldControl =
  "w-full h-10 px-3 bg-bg border border-line rounded-[9px] text-sm text-fg placeholder:text-muted/80 outline-none transition-colors focus:border-accent focus-visible:outline-none";

/** A form label in the Vault style: "Title · optional". */
export function FieldLabel({ htmlFor, children, hint }: { htmlFor?: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <label htmlFor={htmlFor} className="block text-[13px] font-medium text-fg mb-1.5">
      {children}
      {hint && <span className="font-normal text-muted"> · {hint}</span>}
    </label>
  );
}

export function FieldError({ children }: { children?: ReactNode }) {
  if (!children) return null;
  return <p className="text-[13px] text-danger mt-1.5">{children}</p>;
}

export function FieldNote({ children }: { children: ReactNode }) {
  return <p className="text-xs text-muted mt-1.5">{children}</p>;
}
