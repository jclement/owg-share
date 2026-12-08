import { type ButtonHTMLAttributes, forwardRef } from "react";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "danger" | "ghost";
  size?: "sm" | "md" | "lg";
  loading?: boolean;
}

export const buttonBase =
  "inline-flex items-center justify-center font-medium transition-colors whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer";

export const buttonVariants = {
  primary: "bg-accent text-accent-ink font-semibold hover:brightness-105 active:brightness-95",
  secondary: "bg-surface text-fg border border-line hover:bg-surface-2",
  danger: "bg-danger text-white dark:text-bg font-semibold hover:brightness-105",
  ghost: "text-muted hover:text-fg hover:bg-surface-2",
};

export const buttonSizes = {
  sm: "h-8 px-3 text-[13px] gap-1.5 rounded-lg",
  md: "h-10 px-4 text-sm gap-2 rounded-[10px]",
  lg: "h-12 px-6 text-[15px] gap-2 rounded-xl",
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ variant = "primary", size = "md", loading, children, className = "", disabled, type = "button", ...props }, ref) => {
    return (
      <button
        ref={ref}
        type={type}
        className={`${buttonBase} ${buttonVariants[variant]} ${buttonSizes[size]} ${className}`}
        disabled={disabled || loading}
        {...props}
      >
        {loading && (
          <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
          </svg>
        )}
        {children}
      </button>
    );
  }
);

Button.displayName = "Button";

/** A square icon-only button, as in the share table's action column. */
export const IconButton = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { tone?: "default" | "danger"; label: string }>(
  ({ tone = "default", label, className = "", type = "button", children, ...props }, ref) => (
    <button
      ref={ref}
      type={type}
      title={label}
      aria-label={label}
      className={`inline-flex items-center justify-center w-8 h-8 rounded-lg text-muted transition-colors cursor-pointer hover:bg-surface-2 ${tone === "danger" ? "hover:text-danger" : "hover:text-fg"} disabled:opacity-50 ${className}`}
      {...props}
    >
      {children}
    </button>
  )
);

IconButton.displayName = "IconButton";
