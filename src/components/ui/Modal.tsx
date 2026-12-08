import { useEffect, useId, type ReactNode } from "react";
import { X } from "lucide-react";

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
  /** Sticky footer row (actions), separated by a rule as in the Vault wizard. */
  footer?: ReactNode;
  size?: "default" | "medium" | "wide" | "full";
  dismissOnEscape?: boolean;
}

const sizeClasses = {
  default: "sm:max-w-lg",
  medium: "sm:max-w-[680px]",
  wide: "sm:max-w-3xl",
  full: "sm:max-w-5xl",
};

/**
 * A centred dialog on desktop; on a phone it fills the screen like a sheet,
 * with the close button on the left (vault-phone-new).
 */
export function Modal({ open, onClose, title, children, footer, size = "default", dismissOnEscape = true }: ModalProps) {
  const titleId = useId();

  useEffect(() => {
    if (!open || !dismissOnEscape) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [open, onClose, dismissOnEscape]);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-stretch sm:items-center justify-center sm:p-6">
      <div className="absolute inset-0 bg-overlay backdrop-blur-[2px]" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`relative flex flex-col w-full ${sizeClasses[size]} bg-surface text-fg sm:border sm:border-line sm:rounded-[18px] shadow-[0_24px_80px_rgba(0,0,0,0.35)] max-h-full sm:max-h-[min(90vh,960px)]`}
      >
        <div className="flex items-center gap-3 px-4 sm:px-6 pt-4 sm:pt-5 pb-3 sm:pb-4">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="sm:order-2 sm:ml-auto p-1.5 -ml-1.5 sm:-mr-1.5 rounded-lg text-muted hover:text-fg hover:bg-surface-2 transition-colors cursor-pointer"
          >
            <X size={18} />
          </button>
          <h2 id={titleId} className="text-[17px] font-semibold tracking-[-0.01em]">{title}</h2>
        </div>
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 pb-5">{children}</div>
        {footer && (
          <div className="border-t border-line px-4 sm:px-6 py-3.5 sm:py-4 pb-[max(0.875rem,env(safe-area-inset-bottom))]">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
