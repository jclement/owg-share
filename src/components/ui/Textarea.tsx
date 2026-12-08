import { type TextareaHTMLAttributes, forwardRef } from "react";
import { FieldLabel, FieldError } from "./Field";

interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  error?: string;
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ label, error, className = "", id, ...props }, ref) => {
    const inputId = id || label?.toLowerCase().replace(/\s+/g, "-");

    return (
      <div>
        {label && <FieldLabel htmlFor={inputId}>{label}</FieldLabel>}
        <textarea
          ref={ref}
          id={inputId}
          className={`w-full px-3 py-2 bg-bg border border-line rounded-[9px] text-fg placeholder:text-muted/80 outline-none focus:border-accent transition-colors resize-y font-mono text-sm ${error ? "border-danger" : ""} ${className}`}
          {...props}
        />
        <FieldError>{error}</FieldError>
      </div>
    );
  }
);

Textarea.displayName = "Textarea";
