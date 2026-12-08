import type { ReactNode } from "react";
import { Lock } from "lucide-react";

interface BadgeProps {
  children: ReactNode;
  variant?: "default" | "primary" | "success" | "warning" | "danger";
}

const variants = {
  default: "bg-surface-2 text-muted",
  primary: "bg-accent/15 text-accent",
  success: "bg-accent/15 text-accent",
  warning: "bg-enc-bg text-enc",
  danger: "bg-danger-bg text-danger",
};

export function Badge({ children, variant = "default" }: BadgeProps) {
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium whitespace-nowrap ${variants[variant]}`}>
      {children}
    </span>
  );
}

/** The amber E2E pill: amber is reserved for encryption. */
export function E2EBadge({ label = "E2E" }: { label?: string }) {
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium whitespace-nowrap bg-enc-bg text-enc">
      <Lock size={11} strokeWidth={2.2} aria-hidden="true" />
      {label}
    </span>
  );
}
